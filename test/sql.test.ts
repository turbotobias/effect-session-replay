/**
 * `ReplayStorage`'s SqlClient half on SQLite, as a product's D1 is:
 * the store's own logic over a table of the core's — a head kept, listed a
 * page at a time newest first, opened, read back, forgotten and swept — and
 * the conformance suite green on the sample product's rrweb pages with its
 * replays in SQL.
 */
import { SqliteClient } from '@effect/sql-sqlite-node'
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import { SqlClient, SqlSchema } from 'effect/sql'

import { conformance, failures } from '../src/conformance'
import { chunks_prefix, replay_name, type TReplay } from '../src/domain/shape'
import { REPLAY_MIGRATIONS, Replays, migrate, migration_sql, sql_bucket } from '../src/server'
import { SAMPLE_PRODUCT, sample_dom_product } from '../src/testing'
import { gives } from './serving'

/** A database of its own, the core's tables in it. */
const database = () => Layer.effectDiscard(migrate()).pipe(Layer.provideMerge(SqliteClient.layer({ filename: ':memory:' })))

/** A fresh database's bucket, in the test's scope. */
const fresh_bucket = Effect.gen(function* () {
  const context = yield* Layer.build(database())
  return yield* sql_bucket().pipe(Effect.provideContext(context))
})

const ID = 'c'.repeat(32)
const head = (started: number): Omit<TReplay, 'name'> => ({
  started,
  last: started + 5_000,
  pages: ['/'],
  opened: 1,
  events: 3,
  bytes: 8,
  width: 390,
  height: 844,
  signed_in: false,
  referrer: '',
  format: 'rrweb',
  chunks: 1,
  country: 'TH',
  device: 'phone',
  browser: 'Safari',
})
const bytes = (n: number) => new Uint8Array([31, 139, n, 1, 2, 3]).buffer

describe('the store in SQL', () => {
  it.effect('keeps, lists newest first a page at a time, opens, reads back, forgets and sweeps', () =>
    Effect.gen(function* () {
      const bucket = yield* fresh_bucket
      const replays = yield* Replays.pipe(Effect.provide(Replays.layerFrom(bucket)))
      const ids = Arr.map(['a', 'b', 'c'], (letter) => letter.repeat(32))
      for (const [at, id] of ids.entries()) {
        const name = replay_name(1_000_000 + at, id)
        yield* replays.put({ name, seq: 0, body: bytes(at), head: head(1_000_000 + at) })
        yield* replays.put({ name, seq: 1, body: bytes(at + 10), head: { ...head(1_000_000 + at), chunks: 2 } })
      }
      const first = yield* replays.list(null, 2)
      assert.deepStrictEqual(
        Arr.map(first.replays, (row) => row.name),
        [replay_name(1_000_002, ids[2] ?? ''), replay_name(1_000_001, ids[1] ?? '')],
      )
      assert.isNotNull(first.cursor)
      const second = yield* replays.list(first.cursor, 2)
      assert.deepStrictEqual(Arr.map(second.replays, (row) => row.name), [replay_name(1_000_000, ids[0] ?? '')])
      assert.isNull(second.cursor)
      assert.strictEqual(second.replays[0]?.chunks, 2)
      assert.strictEqual(second.replays[0]?.format, 'rrweb')

      const name = replay_name(1_000_001, ids[1] ?? '')
      assert.deepStrictEqual((yield* replays.open(name)).chunks, [0, 1])
      const chunk = yield* replays.chunk(name, 1)
      assert.deepStrictEqual([...new Uint8Array(chunk)], [31, 139, 11, 1, 2, 3])
      const missing = yield* Effect.flip(replays.chunk(name, 7))
      assert.strictEqual(missing.reason, 'not_found')

      yield* replays.forget(name)
      assert.strictEqual((yield* replays.list(null)).replays.length, 2)
      assert.strictEqual((yield* Effect.flip(replays.open(name))).reason, 'not_found')
      // Retention: the visit that ended first goes, the newer stays.
      yield* gives(replays.sweep(1_000_000 + 5_000 + 1), 1)
      const left = yield* replays.list(null)
      assert.deepStrictEqual(Arr.map(left.replays, (row) => row.name), [replay_name(1_000_002, ids[2] ?? '')])
    }).pipe(Effect.scoped),
  )

  it.effect('deletes more keys than one statement binds', () =>
    Effect.gen(function* () {
      const bucket = yield* fresh_bucket
      const replays = yield* Replays.pipe(Effect.provide(Replays.layerFrom(bucket)))
      const name = replay_name(2_000_000, ID)
      for (let seq = 0; seq < 205; seq += 1)
        yield* replays.put({ name, seq, body: bytes(seq % 200), head: { ...head(2_000_000), chunks: seq + 1 } })
      assert.lengthOf((yield* replays.open(name)).chunks, 205)
      yield* replays.forget(name)
      assert.lengthOf((yield* Effect.promise(() => bucket.list({ prefix: chunks_prefix(ID) }))).objects, 0)
    }).pipe(Effect.scoped),
  )

  it.effect('makes its table again without harm, and writes it as one migration file', () =>
    Effect.gen(function* () {
      yield* migrate()
      const sql = yield* SqlClient.SqlClient
      const tables = SqlSchema.findAll({
        Request: Schema.String,
        Result: Schema.Struct({ name: Schema.String }),
        execute: (name) => sql`select name from sqlite_master where type = 'table' and name = ${name}`,
      })
      yield* gives(tables('replay_object'), [{ name: 'replay_object' }])
      assert.strictEqual(REPLAY_MIGRATIONS.length, 1)
      assert.include(migration_sql(), 'create table if not exists replay_object')
    }).pipe(Effect.provide(database())),
  )
})

describe('conformance, rrweb and SQL', () => {
  it.effect('the sample product with rrweb pages, in memory: every check green', () =>
    Effect.gen(function* () {
      const checks = yield* conformance(sample_dom_product())
      assert.deepStrictEqual(failures(checks), [])
      assert.lengthOf(checks, 36)
    }),
  )

  it.effect('the sample product with rrweb pages, its replays in SQL: every check green', () =>
    Effect.gen(function* () {
      // A database for each door the suite opens, as a fresh Worker's would be.
      const buckets = yield* Effect.forEach(Arr.range(1, 16), () => fresh_bucket, { concurrency: 1 })
      let next = 0
      const checks = yield* conformance({
        ...sample_dom_product(() => {
          const bucket = buckets[next]
          next += 1
          if (bucket === undefined) throw new Error('more doors than databases')
          return bucket
        }),
        sql: database(),
      })
      assert.deepStrictEqual(failures(checks), [])
      assert.lengthOf(checks, 38)
    }).pipe(Effect.scoped),
  )

  it.effect('a product that hands the suite nothing new still answers its twenty-eight', () =>
    Effect.gen(function* () {
      const checks = yield* conformance(SAMPLE_PRODUCT)
      assert.lengthOf(checks, 28)
    }),
  )
})
