/**
 * `ReplayStorage`'s SqlClient half: the heads and the chunks in the
 * product's own database, for a product that keeps its visits there and asks
 * of them in SQL (Keawloon's Visitors, on D1).
 *
 * It is a bucket, the store's own shape (`TReplayBucket`), over one table, so
 * `Replays` reads and writes it exactly as it does R2: a head is a row with no
 * body and its metadata as JSON, a chunk a row with its gzipped bytes, and the
 * keys are the store's (`heads/<newest-first>-<id>`, `chunks/<id>/<seq>`), so
 * the table's order by key is the list's. The store's logic is written once.
 *
 * The table is the core's, made by {@link REPLAY_MIGRATIONS}: a product
 * applies them with its own migrator (D1's: written out as its next numbered
 * file), and its conformance run proves its database has them.
 *
 * Retention: a database has no lifecycle rule, so the product calls
 * `Replays.sweep(before)` from its own schedule.
 *
 * D1 keeps a value up to 2,000,000 bytes: a chunk heavier than that (the core
 * takes up to `MAX_CHUNK_BYTES`) is not kept, and the tab is answered 502.
 *
 * @see ./store.ts — what reads and writes it
 */
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Num from 'effect/Number'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as SchemaGetter from 'effect/SchemaGetter'
import * as Str from 'effect/String'
import { SqlClient, SqlError, SqlSchema } from 'effect/sql'

import { ReplayStorage, type TReplayBucket } from '../seams'
import {
  AT_ONCE,
  BucketMeta,
  bucket_over,
  ErrorBucket,
  LIST_MOST,
  ReplayObjects,
  type TBucketCall,
  type TBucketListing,
} from './bucket'

/** The table, as the core names it. */
export const REPLAY_TABLE = 'replay_object'

/** One of the core's migrations: its number, its name, and its statements in the order they run. */
export const ReplayMigration = Schema.Struct({
  id: Schema.Int,
  name: Schema.String,
  statements: Schema.Array(Schema.String),
})
export type TReplayMigration = typeof ReplayMigration.Type

/**
 * The core's tables, as SQL statements in the order they run: what a
 * product's migrator applies. Only ever added to, `if not exists`, so a
 * product applies them again without harm.
 */
export const REPLAY_MIGRATIONS: ReadonlyArray<TReplayMigration> = [
  {
    id: 1,
    name: 'replay_object',
    statements: [
      `create table if not exists ${REPLAY_TABLE} (
  key text primary key not null,
  body blob,
  meta text
)`,
    ],
  },
]

/** Every statement of every migration, in the order they run. */
const STATEMENTS = Arr.flatMap(REPLAY_MIGRATIONS, (migration) => migration.statements)

/** The migrations as one file's SQL, as a product writes it under its next number. */
export const migration_sql = (): string =>
  `-- effect-session-replay's tables (REPLAY_MIGRATIONS in effect-session-replay/server): written by the core, never edited.\n${Arr.join(
    Arr.map(STATEMENTS, (statement) => `${statement};\n`),
    '',
  )}`

/** Every migration run, in order: for a test's database, or a product without a migrator of its own. */
export const migrate = Effect.fn('replay.sql.migrate')(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* Effect.annotateCurrentSpan({ 'replay.statements': STATEMENTS.length })
  // One after the other: a statement may stand on the one before it.
  yield* Effect.forEach(STATEMENTS, (statement) => sql.unsafe(statement), { concurrency: 1, discard: true })
})

/** How many keys one statement names: D1 binds at most 100 values. */
const KEYS_A_STATEMENT = 90

/** The first key past every key that starts with `prefix`, for a range: none for the empty prefix. */
const past = (prefix: string): Option.Option<string> =>
  Option.map(
    Str.charCodeAt(prefix, prefix.length - 1),
    (last) => `${prefix.slice(0, -1)}${String.fromCharCode(last + 1)}`,
  )

/** Any view of bytes a driver hands back: node's `Uint8Array` (a `Buffer`), or another. */
const BytesView = Schema.declare((input): input is ArrayBufferView => ArrayBuffer.isView(input))

/** Bytes, whichever way they came, as an `ArrayBuffer` of their own. */
const buffer_of = (blob: ArrayBuffer | ArrayBufferView | ReadonlyArray<number>): ArrayBuffer =>
  blob instanceof ArrayBuffer
    ? blob
    : ArrayBuffer.isView(blob)
      ? new Uint8Array(blob.buffer, blob.byteOffset, blob.byteLength).slice().buffer
      : Uint8Array.from(blob).buffer

/** A blob as a driver reads it back — node's `Uint8Array`, an `ArrayBuffer`, or D1's array of bytes — as the bytes. */
export const BlobBytes = Schema.Union([
  Schema.instanceOf(ArrayBuffer),
  BytesView,
  Schema.Array(Schema.Finite),
]).pipe(
  Schema.decodeTo(Schema.instanceOf(ArrayBuffer), {
    decode: SchemaGetter.transform(buffer_of),
    encode: SchemaGetter.transform((bytes: ArrayBuffer) => bytes),
  }),
)

/** A head's metadata as a row keeps it: JSON of strings, or `null` for none. */
const MetaJson = BucketMeta.pipe(Schema.fromJsonString, Schema.NullOr)

/** The same as it is read: JSON of strings — or nothing, for none or for anything else. */
export const MetaText = MetaJson.pipe(Schema.catchDecoding(() => Effect.succeedSome(null)))

/** A row read for its bytes: `null`, a head's. */
const BodyRow = Schema.Struct({ key: Schema.String, body: Schema.NullOr(BlobBytes) })

/** A row read for a listing. */
const ListedRow = Schema.Struct({ key: Schema.String, meta: MetaText })

/** A row as it is written: the bytes, and the metadata as JSON. */
const WrittenRow = Schema.Struct({
  key: Schema.String,
  body: Schema.NullOr(Schema.Uint8Array),
  meta: MetaJson,
})

/** A listing as the table answers it: from where, to where, how many. */
const Range = Schema.Struct({
  from: Schema.String,
  after: Schema.Boolean,
  to: Schema.NullOr(Schema.String),
  limit: Schema.Int,
})

/**
 * `ReplayObjects` over the `SqlClient` in hand: each call one statement (or a
 * few, for a long delete), in its own span, its rows decoded by Schema.
 */
export const sql_objects = Effect.fnUntraced(function* () {
  const sql = yield* SqlClient.SqlClient
  const failed =
    (call: TBucketCall, key: string) =>
    (cause: Schema.SchemaError | SqlError.SqlError): ErrorBucket =>
      ErrorBucket.make({ call, key, cause })

  const write = SqlSchema.void({
    Request: WrittenRow,
    execute: (row) => sql`insert into replay_object (key, body, meta) values (${row.key}, ${row.body}, ${row.meta})
      on conflict (key) do update set body = excluded.body, meta = excluded.meta`,
  })
  const read = SqlSchema.findOneOption({
    Request: Schema.String,
    Result: BodyRow,
    execute: (key) => sql`select key, body from replay_object where key = ${key}`,
  })
  const range = SqlSchema.findAll({
    Request: Range,
    Result: ListedRow,
    execute: ({ from, after, to, limit }) =>
      sql`select key, meta from replay_object where ${sql.and([
        after ? sql`key > ${from}` : sql`key >= ${from}`,
        ...Option.match(Option.fromNullOr(to), { onNone: () => [], onSome: (upper) => [sql`key < ${upper}`] }),
      ])} order by key limit ${limit}`,
  })

  const put = Effect.fn('replay.sql.put')(function* (key: string, body: ArrayBuffer | null, meta?: typeof BucketMeta.Type) {
    yield* Effect.annotateCurrentSpan({ 'replay.key': key, 'replay.bytes': body?.byteLength ?? 0 })
    yield* write({
      key,
      body: Option.match(Option.fromNullOr(body), { onNone: () => null, onSome: (bytes) => new Uint8Array(bytes) }),
      meta: meta ?? null,
    }).pipe(Effect.mapError(failed('put', key)))
  })

  const get = Effect.fn('replay.sql.get')(function* (key: string) {
    yield* Effect.annotateCurrentSpan({ 'replay.key': key })
    const row = yield* read(key).pipe(Effect.mapError(failed('get', key)))
    return Option.flatMap(row, (found) => Option.fromNullOr(found.body))
  })

  const list = Effect.fn('replay.sql.list')(function* (listing: TBucketListing) {
    const limit = Num.clamp(listing.limit ?? LIST_MOST, { minimum: 1, maximum: LIST_MOST })
    const from = Option.filter(Option.fromUndefinedOr(listing.cursor), (cursor) => cursor > listing.prefix)
    // One more than asked: whether there is a page after this one.
    const rows = yield* range({
      from: Option.getOrElse(from, () => listing.prefix),
      after: Option.isSome(from),
      to: Option.getOrNull(past(listing.prefix)),
      limit: limit + 1,
    }).pipe(Effect.mapError(failed('list', listing.prefix)))
    const page = rows.slice(0, limit)
    const truncated = rows.length > limit
    const metadata = listing.include?.includes('customMetadata') ?? false
    yield* Effect.annotateCurrentSpan({ 'replay.prefix': listing.prefix, 'replay.keys': page.length })
    return {
      objects: Arr.map(page, (row) => ({
        key: row.key,
        customMetadata: metadata ? Option.getOrUndefined(Option.fromNullOr(row.meta)) : undefined,
      })),
      truncated,
      ...Option.match(truncated ? Arr.last(page) : Option.none(), {
        onNone: () => ({}),
        onSome: (last) => ({ cursor: last.key }),
      }),
    }
  })

  const remove = Effect.fn('replay.sql.delete')(function* (keys: ReadonlyArray<string>) {
    yield* Effect.annotateCurrentSpan({ 'replay.keys': keys.length })
    yield* Effect.forEach(
      Arr.chunksOf(keys, KEYS_A_STATEMENT),
      (some) =>
        sql`delete from replay_object where ${sql.in('key', some)}`.pipe(
          Effect.mapError(failed('delete', some[0])),
        ),
      { concurrency: AT_ONCE, discard: true },
    )
  })

  return ReplayObjects.of({ put, get, list, delete: remove })
})

/** `ReplayObjects` in the product's database, over its `SqlClient`. */
export const sql_objects_layer: Layer.Layer<ReplayObjects, never, SqlClient.SqlClient> = Layer.effect(
  ReplayObjects,
  sql_objects(),
)

/**
 * The bucket over the `SqlClient` in hand, as R2's Promise shape: each call
 * one run, in the services it was made in (its tracer, its logger).
 */
export const sql_bucket = Effect.fnUntraced(function* () {
  const objects = yield* sql_objects()
  const services = yield* Effect.context<never>()
  // effect-allow(no-run): the edge: R2's Promise-shaped bucket, called from outside Effect, runs in this one's services
  const run = Effect.runPromiseWith(services)
  const bucket: TReplayBucket = bucket_over((use) => run(use(objects)))
  return bucket
})

/** `ReplayStorage` in the product's database, over its `SqlClient`. */
export const sql_storage: Layer.Layer<ReplayStorage, never, SqlClient.SqlClient> = Layer.effect(
  ReplayStorage,
  sql_bucket(),
)
