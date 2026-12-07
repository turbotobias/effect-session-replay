/**
 * `ReplayStorage`'s SqlClient half (v0.2.0): the heads and the chunks in the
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
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import { SqlClient } from 'effect/sql'

import { ReplayStorage, type TReplayBucket } from '../seams'

/** The table, as the core names it. */
export const REPLAY_TABLE = 'replay_object'

/**
 * The core's tables, as SQL statements in the order they run: what a
 * product's migrator applies. Only ever added to, `if not exists`, so a
 * product applies them again without harm.
 */
export const REPLAY_MIGRATIONS: ReadonlyArray<{
  readonly id: number
  readonly name: string
  readonly statements: ReadonlyArray<string>
}> = [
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

/** The migrations as one file's SQL, as a product writes it under its next number. */
export const migration_sql = (): string =>
  `-- effect-session-replay's tables (REPLAY_MIGRATIONS in effect-session-replay/server): written by the core, never edited.\n${REPLAY_MIGRATIONS.flatMap(
    (migration) => migration.statements.map((statement) => `${statement};\n`),
  ).join('')}`

/** Every migration run, in order: for a test's database, or a product without a migrator of its own. */
export const migrate = Effect.fn('replay.sql.migrate')(function* () {
  const sql = yield* SqlClient.SqlClient
  for (const migration of REPLAY_MIGRATIONS)
    for (const statement of migration.statements) yield* sql.unsafe(statement)
})

/** How many keys one statement names: D1 binds at most 100 values. */
const KEYS_A_STATEMENT = 90

/** What a listing hands back when it is not told how many: R2's own default. */
const LIST_DEFAULT = 1000

/** The first key past every key that starts with `prefix`, for a range: none for the empty prefix. */
const past = (prefix: string): Option.Option<string> =>
  prefix === ''
    ? Option.none()
    : Option.some(`${prefix.slice(0, -1)}${String.fromCharCode(prefix.charCodeAt(prefix.length - 1) + 1)}`)

/** A blob as a driver reads it back: node's `Uint8Array`, an `ArrayBuffer`, or D1's array of bytes. */
const bytes_of = (value: unknown): Option.Option<ArrayBuffer> => {
  if (value instanceof ArrayBuffer) return Option.some(value)
  if (ArrayBuffer.isView(value))
    return Option.some(new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice().buffer)
  if (Array.isArray(value) && value.every((byte) => typeof byte === 'number'))
    return Option.some(Uint8Array.from(value).buffer)
  return Option.none()
}

/** A head's metadata as a row keeps it: JSON of strings, or nothing. */
const meta_of = (value: unknown): Record<string, string> | undefined => {
  if (typeof value !== 'string') return undefined
  const parsed = Option.liftThrowable((text: string): unknown => JSON.parse(text))(value)
  if (Option.isNone(parsed) || typeof parsed.value !== 'object' || parsed.value === null) return undefined
  const kept: Record<string, string> = {}
  for (const [key, said] of Object.entries(parsed.value)) if (typeof said === 'string') kept[key] = said
  return kept
}

type TRow = { readonly key: string; readonly body?: unknown; readonly meta?: unknown }

/**
 * The bucket over the `SqlClient` in hand: each call one statement (or a few,
 * for a long delete), in its own span. Promises, as the store's buckets are.
 */
export const sql_bucket = Effect.fn('replay.sql.bucket')(function* () {
  const sql = yield* SqlClient.SqlClient
  const context = yield* Effect.context<never>()
  const run = Effect.runPromiseWith(context)

  const put = Effect.fn('replay.sql.put')(function* (
    key: string,
    body: ArrayBuffer | null,
    meta: Record<string, string> | undefined,
  ) {
    yield* Effect.annotateCurrentSpan({ 'replay.key': key, 'replay.bytes': body?.byteLength ?? 0 })
    const blob = body === null ? null : new Uint8Array(body)
    const text = meta === undefined ? null : JSON.stringify(meta)
    yield* sql`insert into replay_object (key, body, meta) values (${key}, ${blob}, ${text})
      on conflict (key) do update set body = excluded.body, meta = excluded.meta`
  })

  const get = Effect.fn('replay.sql.get')(function* (key: string) {
    const rows = yield* sql<TRow>`select key, body from replay_object where key = ${key}`
    const found = rows[0]
    return found === undefined ? Option.none() : bytes_of(found.body)
  })

  const list = Effect.fn('replay.sql.list')(function* (options: {
    readonly prefix: string
    readonly limit?: number
    readonly cursor?: string
    readonly include?: Array<'customMetadata'>
  }) {
    const limit = Math.max(1, Math.min(options.limit ?? LIST_DEFAULT, LIST_DEFAULT))
    const from = options.cursor !== undefined && options.cursor > options.prefix ? options.cursor : undefined
    const upper = past(options.prefix)
    const clauses = [
      from === undefined ? sql`key >= ${options.prefix}` : sql`key > ${from}`,
      ...Option.match(upper, { onNone: () => [], onSome: (to) => [sql`key < ${to}`] }),
    ]
    // One more than asked: whether there is a page after this one.
    const rows = yield* sql<TRow>`select key, meta from replay_object where ${sql.and(clauses)} order by key limit ${limit + 1}`
    const page = rows.slice(0, limit)
    const truncated = rows.length > limit
    const last = page.at(-1)
    return {
      objects: page.map((row) => ({
        key: row.key,
        customMetadata: options.include?.includes('customMetadata') ? meta_of(row.meta) : undefined,
      })),
      truncated,
      ...(truncated && last !== undefined ? { cursor: last.key } : {}),
    }
  })

  const remove = Effect.fn('replay.sql.delete')(function* (keys: ReadonlyArray<string>) {
    yield* Effect.annotateCurrentSpan({ 'replay.keys': keys.length })
    for (let at = 0; at < keys.length; at += KEYS_A_STATEMENT)
      yield* sql`delete from replay_object where ${sql.in('key', keys.slice(at, at + KEYS_A_STATEMENT))}`
  })

  const bucket: TReplayBucket = {
    put: (key, body, options) => run(put(key, body, options?.customMetadata)),
    get: (key) =>
      run(get(key)).then((found) =>
        Option.match(found, { onNone: () => null, onSome: (bytes) => ({ arrayBuffer: async () => bytes }) }),
      ),
    list: (options) => run(list(options)),
    delete: (keys) => run(remove(typeof keys === 'string' ? [keys] : keys)),
  }
  return bucket
})

/** `ReplayStorage` in the product's database, over its `SqlClient`. */
export const sql_storage: Layer.Layer<ReplayStorage, never, SqlClient.SqlClient> = Layer.effect(
  ReplayStorage,
  sql_bucket(),
)
