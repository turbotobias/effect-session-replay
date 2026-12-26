/**
 * The server's Effect side: the bucket as a service (`ReplayObjects`) and its
 * Promise shape, the stores over it, health, the SQL objects, and what the
 * door reads off a request. Time is the TestClock's.
 */
import { SqliteClient } from '@effect/sql-sqlite-node'
import { assert, describe, it, layer } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Layer from 'effect/Layer'
import * as Num from 'effect/Number'
import * as Option from 'effect/Option'
import * as Record from 'effect/Record'
import * as Ref from 'effect/Ref'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import { HttpServerRequest } from 'effect/http'
import { SqlClient } from 'effect/sql'
import { TestClock } from 'effect/testing'

import { browser_of, device_of, os_of, replay_name, type TReplayHead } from '../src/domain/shape'
import { ReplayStorage, type TReplayBucket } from '../src/seams'
import {
  AT_ONCE,
  BlobBytes,
  BucketListing,
  BucketPage,
  CfSaid,
  ChunkComing,
  DELETE_MOST,
  DrawnMeta,
  ErrorBucket,
  MetaText,
  ReplayMigration,
  REPLAY_MIGRATIONS,
  ReplayObjects,
  Replays,
  base64_of,
  bucket_of_layer,
  bucket_over,
  cf_of,
  count_drawn,
  delete_all,
  drawn_key,
  gzipped,
  heard_at,
  id_in,
  keep_drawn,
  keys_under,
  listed,
  migrate,
  objects_of,
  objects_under,
  prefixed,
  row_of,
  sql_objects,
  sql_objects_layer,
  stored_head,
  sweep_drawn,
  unanswered,
  where_of,
  where_said,
  type TReplayObjects,
} from '../src/server'
import { MarksChunks, MarksStore, same_origin } from '../src/server-marks'
import { Kept, memory_bucket, memory_objects } from '../src/testing/bucket'
import { gives } from './serving'

const ID = 'a'.repeat(32)
const bytes = (...values: ReadonlyArray<number>) => new Uint8Array(values).buffer
const seen = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)]

const HEAD: Omit<TReplayHead, 'tags'> & { readonly chunks: number; readonly country: string; readonly device: 'phone'; readonly browser: string } = {
  started: 1_000,
  last: 2_000,
  pages: ['/'],
  opened: 1,
  events: 1,
  bytes: 4,
  width: 390,
  height: 844,
  signed_in: false,
  referrer: '',
  chunks: 1,
  country: '',
  device: 'phone',
  browser: '',
}

/** A bucket every call of which rejects. */
const broken: TReplayBucket = {
  put: () => Promise.reject(new Error('down')),
  get: () => Promise.reject(new Error('down')),
  list: () => Promise.reject(new Error('down')),
  delete: () => Promise.reject(new Error('down')),
}

describe('ReplayObjects', () => {
  it.effect('over a bucket in hand: keeps, reads, lists and deletes', () =>
    Effect.gen(function* () {
      const objects = yield* ReplayObjects.pipe(Effect.provide(ReplayObjects.layerFrom(memory_bucket())))
      yield* objects.put('k/1', bytes(1, 2), { at: '5' })
      yield* objects.put('k/2', null)
      yield* gives(Effect.map(objects.get('k/1'), Option.map(seen)), Option.some([1, 2]))
      yield* gives(objects.get('none'), Option.none())
      const page = yield* objects.list({ prefix: 'k/', include: ['customMetadata'] })
      assert.deepStrictEqual(page.objects, [{ key: 'k/1', customMetadata: { at: '5' } }, { key: 'k/2', customMetadata: undefined }])
      yield* objects.delete(['k/1'])
      yield* gives(keys_under(objects, ''), ['k/2'])
    }),
  )

  it.effect('over the product\'s ReplayStorage', () =>
    Effect.gen(function* () {
      const bucket = memory_bucket()
      const objects = yield* ReplayObjects.pipe(
        Effect.provide(ReplayObjects.layer.pipe(Layer.provide(ReplayStorage.layer(bucket)))),
      )
      yield* objects.put('x', bytes(7))
      assert.deepStrictEqual(Record.keys(bucket.objects), ['x'])
    }),
  )

  it.effect('a bucket that does not answer is an ErrorBucket, by call and key', () =>
    Effect.gen(function* () {
      const objects = objects_of(broken)
      const error = yield* Effect.flip(objects.put('k', null))
      assert.instanceOf(error, ErrorBucket)
      assert.deepStrictEqual([error.call, error.key], ['put', 'k'])
      assert.strictEqual((yield* Effect.flip(objects.get('g'))).call, 'get')
      assert.strictEqual((yield* Effect.flip(objects.list({ prefix: 'p' }))).key, 'p')
      assert.strictEqual((yield* Effect.flip(objects.delete(['d', 'e']))).call, 'delete')
      // Nothing to delete asks nothing of the bucket.
      yield* objects.delete([])
    }),
  )

  it.effect('objects_under keeps every key under a prefix, and lists them without it', () =>
    Effect.gen(function* () {
      const bucket = memory_bucket()
      const under = objects_under(objects_of(bucket), 'probe/')
      yield* under.put('heads/x', null, { head: 'h' })
      assert.deepStrictEqual(Record.keys(bucket.objects), ['probe/heads/x'])
      assert.deepStrictEqual((yield* under.list({ prefix: 'heads/', include: ['customMetadata'] })).objects, [
        { key: 'heads/x', customMetadata: { head: 'h' } },
      ])
      yield* under.delete(['heads/x'])
      assert.deepStrictEqual(Record.keys(bucket.objects), [])
    }),
  )

  it.effect('listed walks every page, as the bucket hands them over', () =>
    Effect.gen(function* () {
      const objects = memory_objects({}, 2)
      yield* Effect.forEach(['a', 'b', 'c', 'd', 'e'], (key) => objects.put(key, null), { concurrency: 1, discard: true })
      yield* gives(Stream.runCount(listed(objects, { prefix: '' })), 5)
      yield* gives(keys_under(objects, ''), ['a', 'b', 'c', 'd', 'e'])
    }),
  )

  it.effect('delete_all deletes a thousand keys a call, R2\'s ceiling', () =>
    Effect.gen(function* () {
      const calls: Array<number> = []
      const counting: TReplayObjects = {
        ...memory_objects({}),
        delete: (keys) => Effect.sync(() => void calls.push(keys.length)),
      }
      yield* delete_all(counting, Arr.makeBy(DELETE_MOST * 2 + 1, (at) => `k${at}`))
      assert.deepStrictEqual(calls, [1000, 1000, 1])
      yield* delete_all(counting, [])
      assert.lengthOf(calls, 3)
    }),
  )

  it.effect('its listing and page are Schemas', () =>
    Effect.gen(function* () {
      yield* gives(Schema.decodeEffect(BucketListing)({ prefix: 'p', limit: 2 }), { prefix: 'p', limit: 2 })
      yield* Effect.flip(Schema.decodeUnknownEffect(BucketListing)({ prefix: 'p', include: ['other'] }))
      const page = { objects: [{ key: 'k' }], truncated: false }
      yield* gives(Schema.decodeEffect(BucketPage)(page), page)
    }),
  )
})

describe('bucket_over and bucket_of_layer', () => {
  it.effect('are R2-shaped: null for nothing, bytes read later, a key or keys deleted', () =>
    Effect.gen(function* () {
      const kept = {}
      const bucket = bucket_of_layer(Layer.succeed(ReplayObjects, memory_objects(kept)))
      yield* Effect.promise(() => bucket.put('a', bytes(3), { customMetadata: { m: '1' } }))
      yield* Effect.promise(() => bucket.put('b', null))
      const got = yield* Effect.promise(() => bucket.get('a'))
      yield* gives(Effect.map(Effect.promise(() => got!.arrayBuffer()), seen), [3])
      yield* gives(Effect.promise(() => bucket.get('none')), null)
      assert.deepStrictEqual(
        (yield* Effect.promise(() => bucket.list({ prefix: '', include: ['customMetadata'] }))).objects,
        [{ key: 'a', customMetadata: { m: '1' } }, { key: 'b', customMetadata: undefined }],
      )
      yield* Effect.promise(() => bucket.delete('a'))
      yield* Effect.promise(() => bucket.delete(['b']))
      assert.deepStrictEqual(Record.keys(kept), [])
    }),
  )

  it.effect('rejects with the ErrorBucket the call failed with', () =>
    Effect.gen(function* () {
      const services = yield* Effect.context<never>()
      const bucket = bucket_over((use) => Effect.runPromiseWith(services)(use(objects_of(broken))))
      const error = yield* Effect.promise(() => bucket.put('k', null).then(() => undefined, (cause: unknown) => cause))
      assert.instanceOf(error, ErrorBucket)
    }),
  )
})

describe('memory_objects', () => {
  it.effect('pages by `page`, never more than asked, with a cursor while there is more', () =>
    Effect.gen(function* () {
      const kept = {}
      const objects = memory_objects(kept, 2)
      yield* Effect.forEach(['c', 'a', 'b'], (key) => objects.put(key, bytes(1)), { concurrency: 1, discard: true })
      yield* gives(objects.list({ prefix: '' }), {
        objects: [{ key: 'a', customMetadata: undefined }, { key: 'b', customMetadata: undefined }],
        truncated: true,
        cursor: '2',
      })
      yield* gives(objects.list({ prefix: '', cursor: '2' }), {
        objects: [{ key: 'c', customMetadata: undefined }],
        truncated: false,
      })
      assert.lengthOf((yield* objects.list({ prefix: '', limit: 1 })).objects, 1)
      assert.isTrue(Schema.is(Kept)(Reflect.get(kept, 'a')))
    }),
  )
})

describe('a cursor of the core\'s own buckets', () => {
  it.effect('that is not one of theirs fails the listing, and is never taken as the first page', () =>
    Effect.gen(function* () {
      const objects = memory_objects({ a: { body: null } })
      yield* Effect.forEach(
        ['heads/x', '-1', '0.5', 'NaN'],
        (cursor) =>
          objects.list({ prefix: '', cursor }).pipe(
            Effect.flip,
            Effect.map((error) => assert.strictEqual(error.call, 'list')),
          ),
        { concurrency: 1, discard: true },
      )
    }),
  )
})

describe('health', () => {
  const report = { player: 'web', problem: 'no-page' } as const

  it.effect('keys a report by visit, player and problem; reads its time, or none', () =>
    Effect.gen(function* () {
    assert.strictEqual(drawn_key('v', report), 'drawn/v/web/no-page')
    yield* gives(Schema.encodeEffect(DrawnMeta)({ at: 5 }), { at: '5' })
    assert.deepStrictEqual(heard_at({ key: 'k', customMetadata: { at: '42' } }), Option.some(42))
    assert.isTrue(Option.isNone(heard_at({ key: 'k' })))
    assert.isTrue(Option.isNone(heard_at({ key: 'k', customMetadata: { at: 'soon' } })))
    assert.strictEqual(base64_of(new Uint8Array([1, 2, 3])), 'AQID')
    }),
  )

  it.effect('keeps a report at the clock\'s now, counts since, and sweeps before', () =>
    Effect.gen(function* () {
      const objects = memory_objects({})
      yield* TestClock.setTime(5_000)
      yield* keep_drawn(objects, 'v1', report)
      yield* TestClock.setTime(9_000)
      yield* keep_drawn(objects, 'v2', report)
      yield* gives(count_drawn(objects, 5_000), 2)
      yield* gives(count_drawn(objects, 5_001), 1)
      yield* gives(sweep_drawn(objects, 9_000), 1)
      yield* gives(keys_under(objects, ''), ['drawn/v2/web/no-page'])
    }),
  )

  it.effect('a report whose time does not read is never counted, and goes with the first sweep', () =>
    Effect.gen(function* () {
      const objects = memory_objects({})
      yield* TestClock.setTime(5_000)
      yield* keep_drawn(objects, 'v1', report)
      yield* objects.put('drawn/v2/web/blank', null, { at: 'soon' })
      yield* gives(count_drawn(objects, 0), 1)
      yield* gives(sweep_drawn(objects, 0), 1)
      yield* gives(keys_under(objects, ''), ['drawn/v1/web/no-page'])
    }),
  )

  it.effect('prefixed is the same bucket, every key under a prefix', () =>
    Effect.gen(function* () {
      const bucket = memory_bucket()
      const probes = prefixed(bucket, 'probe/')
      yield* Effect.promise(() => probes.put('x', bytes(1)))
      assert.deepStrictEqual(Record.keys(bucket.objects), ['probe/x'])
      const page = yield* Effect.promise(() => probes.list({ prefix: '' }))
      assert.deepStrictEqual(Arr.map(page.objects, (object) => object.key), ['x'])
    }),
  )
})

describe('Replays', () => {
  const name = replay_name(HEAD.started, ID)

  it('reads a visit\'s id off its name, branded; a row off its head', () => {
    assert.deepStrictEqual(id_in(name), Option.some(ID))
    assert.isTrue(Option.isNone(id_in('not-a-name')))
    assert.isTrue(Option.isNone(row_of(`heads/${name}`, { head: '{' })))
    assert.isTrue(Option.isNone(row_of('heads/nope', undefined)))
  })

  it.effect('keeps, lists, opens, reads and forgets a replay', () =>
    Effect.gen(function* () {
      const replays = yield* Replays
      yield* replays.put({ name, seq: 0, body: bytes(1), head: HEAD })
      yield* replays.put({ name, seq: 1, body: bytes(2), head: { ...HEAD, chunks: 2 } })
      const page = yield* replays.list(null)
      assert.deepStrictEqual(Arr.map(page.replays, (row) => [row.name, row.chunks]), [[name, 2]])
      assert.isNull(page.cursor)
      assert.deepStrictEqual((yield* replays.open(name)).chunks, [0, 1])
      yield* gives(Effect.map(replays.chunk(name, 1), seen), [2])
      assert.strictEqual((yield* Effect.flip(replays.chunk(name, 9))).reason, 'not_found')
      yield* replays.forget(name)
      assert.strictEqual((yield* Effect.flip(replays.open(name))).reason, 'not_found')
    }).pipe(Effect.provide(Replays.layerTest())),
  )

  it.effect('a replay forgotten while its tab still sends stays forgotten', () =>
    Effect.gen(function* () {
      const replays = yield* Replays
      yield* replays.put({ name, seq: 0, body: bytes(1), head: HEAD })
      yield* replays.forget(name)
      const late = yield* Effect.exit(replays.put({ name, seq: 1, body: bytes(2), head: { ...HEAD, chunks: 2 } }))
      const { replays: rows } = yield* replays.list(null)
      assert.deepStrictEqual(rows, [], 'not back in the list')
      const opened = yield* Effect.flip(replays.open(name))
      assert.strictEqual(opened.reason, 'not_found')
      assert.isTrue(Exit.isFailure(late), 'and its tab is told')
    }).pipe(Effect.provide(Replays.layerTest())),
  )

  it.effect('a name that is not one names nothing; a bucket that fails is `store`', () =>
    Effect.gen(function* () {
      const replays = yield* Replays
      assert.strictEqual((yield* Effect.flip(replays.forget('nope'))).reason, 'not_found')
      assert.strictEqual((yield* Effect.flip(replays.drawn('nope', { player: 'web', problem: 'blank' }))).reason, 'not_found')
      const down = yield* Replays.pipe(Effect.provide(Replays.layerFrom(broken)))
      assert.strictEqual((yield* Effect.flip(down.list(null))).reason, 'store')
      const said = yield* ErrorBucket.make({ call: 'get', key: 'k', cause: null }).pipe(unanswered, Effect.flip)
      assert.deepStrictEqual([said.reason, said.key], ['store', 'k'])
    }).pipe(Effect.provide(Replays.layerTest())),
  )

  it.effect('a page holds `size` rows, with a cursor to the next', () =>
    Effect.gen(function* () {
      const replays = yield* Replays
      yield* Effect.forEach(
        ['1', '2', '3'],
        (digit) => replays.put({ name: replay_name(HEAD.started + Number(digit), digit.repeat(32)), seq: 0, body: bytes(1), head: HEAD }),
        { concurrency: 1, discard: true },
      )
      const first = yield* replays.list(null, 2)
      assert.lengthOf(first.replays, 2)
      assert.isNotNull(first.cursor)
      const second = yield* replays.list(first.cursor, 2)
      assert.lengthOf(second.replays, 1)
      assert.isNull(second.cursor)
    }).pipe(Effect.provide(Replays.layerTest())),
  )

  it.effect('sweeps what ended before, with the probe\'s leftovers and the reports', () =>
    Effect.gen(function* () {
      const bucket = memory_bucket()
      const replays = yield* Replays.pipe(Effect.provide(Replays.layerFrom(bucket)))
      yield* replays.put({ name, seq: 0, body: bytes(1), head: HEAD })
      yield* replays.probe.put({ name, seq: 0, body: bytes(1), head: HEAD })
      yield* replays.drawn(name, { player: 'web', problem: 'blank' })
      yield* gives(replays.undrawn(0), 1)
      yield* gives(replays.sweep(HEAD.last), 1)
      yield* gives(replays.sweep(HEAD.last + 1), 2)
      assert.deepStrictEqual(Record.keys(bucket.objects), [])
    }),
  )
})

/** A bucket in memory that keeps the calls made of it, each taking a turn of the clock, and how many ran at once. */
const watched_bucket = () => {
  const calls: Array<string> = []
  const running = { now: 0, most: 0 }
  const inner = memory_objects({}, 1_000)
  const counted = <A, E>(call: string, effect: Effect.Effect<A, E>) =>
    Effect.acquireUseRelease(
      Effect.sync(() => {
        calls.push(call)
        running.now += 1
        running.most = Math.max(running.most, running.now)
      }),
      () => Effect.andThen(Effect.yieldNow, effect),
      () =>
        Effect.sync(() => {
          running.now -= 1
        }),
    )
  const objects: TReplayObjects = {
    put: (key, body, meta) => counted(`put ${key}`, inner.put(key, body, meta)),
    get: (key) => counted(`get ${key}`, inner.get(key)),
    list: (listing) => counted(`list ${listing.prefix}`, inner.list(listing)),
    delete: (keys) => counted(`delete ${Arr.join(keys, ' ')}`, inner.delete(keys)),
  }
  return { calls, running, objects }
}

describe('the store, its calls of the bucket', () => {
  const names = Arr.makeBy(3, (at) => replay_name(HEAD.started + at, `${at}`.repeat(32)))

  it.effect('a probe is read six chunks at a time, in the visit\'s order', () =>
    Effect.gen(function* () {
      const { objects, running } = watched_bucket()
      const context = yield* Effect.context<never>()
      const replays = yield* Replays.pipe(
        Effect.provide(Replays.layerFrom(bucket_over((use) => Effect.runPromiseWith(context)(use(objects))))),
      )
      const name = replay_name(HEAD.started, ID)
      yield* Effect.forEach(
        Arr.range(0, 19),
        (seq) => replays.probe.put({ name, seq, body: bytes(seq), head: { ...HEAD, chunks: seq + 1 } }),
        { concurrency: 1, discard: true },
      )
      running.most = 0
      const taken = yield* replays.probe.take(name)
      assert.deepStrictEqual(Arr.map(taken.chunks, seen), Arr.map(Arr.range(0, 19), (seq) => [seq]))
      assert.strictEqual(running.most, AT_ONCE)
    }),
  )

  it.effect('a sweep takes each visit whole, its chunks before its head', () =>
    Effect.gen(function* () {
      const { calls, objects } = watched_bucket()
      const context = yield* Effect.context<never>()
      const replays = yield* Replays.pipe(
        Effect.provide(Replays.layerFrom(bucket_over((use) => Effect.runPromiseWith(context)(use(objects))))),
      )
      yield* Effect.forEach(names, (name) => replays.put({ name, seq: 0, body: bytes(1), head: HEAD }), {
        concurrency: 1,
        discard: true,
      })
      yield* gives(replays.sweep(HEAD.last + 1), 3)
      const at = (key: string) => Arr.findFirstIndex(calls, (call) => call.startsWith(`delete ${key}`))
      for (const [visit, name] of names.entries()) {
        const [chunks, head] = [at(`chunks/${`${visit}`.repeat(32)}/`), at(`heads/${name}`)]
        assert.isTrue(Option.isSome(chunks) && Option.isSome(head) && chunks.value < head.value)
      }
      yield* gives(keys_under(objects, ''), [])
    }),
  )

  it.effect('a sweep cut short has made room, and the next goes on from there', () =>
    Effect.gen(function* () {
      const inner = memory_objects({}, 1000)
      const left = yield* Ref.make(Number.MAX_SAFE_INTEGER)
      const counted = <A>(ask: Effect.Effect<A, ErrorBucket>) =>
        Ref.updateAndGet(left, Num.decrement).pipe(
          Effect.flatMap((calls) => (calls < 0 ? Effect.fail(ErrorBucket.make({ call: 'list', key: '', cause: 'the most calls a run may make' })) : ask)),
        )
      const objects: TReplayObjects = {
        put: (key, body, options) => counted(inner.put(key, body, options)),
        get: (key) => counted(inner.get(key)),
        list: (listing) => counted(inner.list(listing)),
        delete: (keys) => counted(inner.delete(keys)),
      }
      const context = yield* Effect.context<never>()
      const replays = yield* Replays.pipe(
        Effect.provide(Replays.layerFrom(bucket_over((use) => Effect.runPromiseWith(context)(use(objects))))),
      )
      const many = Arr.makeBy(40, (at) => replay_name(HEAD.started + at, `${at}`.padStart(32, '0')))
      yield* Effect.forEach(many, (name) => replays.put({ name, seq: 0, body: bytes(1), head: HEAD }), { concurrency: 1 })
      yield* Ref.set(left, 50)
      yield* Effect.flip(replays.sweep(HEAD.last + 1))
      const kept = yield* keys_under(inner, 'heads/')
      assert.isBelow(kept.length, 40)
      assert.isAbove(kept.length, 0)
      yield* Ref.set(left, Number.MAX_SAFE_INTEGER)
      yield* gives(replays.sweep(HEAD.last + 1), kept.length)
      yield* gives(keys_under(inner, ''), [])
    }),
  )

  it.effect('a head whose tags are none a head may carry is not kept, and says so', () =>
    Effect.gen(function* () {
      const bucket = memory_bucket()
      const replays = yield* Replays.pipe(Effect.provide(Replays.layerFrom(bucket)))
      const name = replay_name(HEAD.started, ID)
      // A product that blanks a tag, rather than leaving it out.
      const head = { ...HEAD, tags: { user: '' } }
      const error = yield* Effect.flip(replays.put({ name, seq: 0, body: bytes(1), head }))
      assert.deepStrictEqual([error.reason, error.key], ['head', `heads/${name}`])
      assert.deepStrictEqual(Record.keys(bucket.objects), [])
    }),
  )
})

describe('MarksStore', () => {
  const id = '11111111-1111-4111-8111-111111111111'

  it.effect('keeps chunks with their format, opens them in order, and forgets them', () =>
    Effect.gen(function* () {
      const store = yield* MarksStore
      yield* store.put({ id, seq: 1, body: bytes(2), format: 'tt1' })
      yield* store.put({ id, seq: 0, body: bytes(1), format: undefined })
      yield* gives(store.open(id), { seqs: [0, 1], format: 'tt1' })
      yield* gives(Effect.map(store.chunk(id, 0), seen), [1])
      assert.strictEqual((yield* Effect.flip(store.chunk(id, 5))).reason, 'not_found')
      yield* gives(store.forget(id), 2)
      yield* gives(store.open(id), { seqs: [], format: 'rrweb' })
      assert.strictEqual((yield* Effect.flip(store.probe.take(id))).reason, 'not_found')
      assert.isTrue(Schema.is(MarksChunks)({ seqs: [0], format: 'tt1' }))
    }).pipe(Effect.provide(MarksStore.layerTest())),
  )

  it.effect('a visit forgotten while its tab still sends stays forgotten', () =>
    Effect.gen(function* () {
      const store = yield* MarksStore
      yield* store.put({ id, seq: 0, body: bytes(1), format: 'tt1' })
      yield* store.forget(id)
      const late = yield* Effect.exit(store.put({ id, seq: 1, body: bytes(2), format: 'tt1' }))
      yield* gives(store.open(id), { seqs: [], format: 'rrweb' })
      assert.isTrue(Exit.isFailure(late), 'and the door is told')
    }).pipe(Effect.provide(MarksStore.layerTest())),
  )

  it.effect('says of a chunk whether it is the first kept of its visit', () =>
    Effect.gen(function* () {
      const store = yield* MarksStore
      const kept = (seq: number) => store.put({ id, seq, body: bytes(1), format: 'tt1' })
      yield* gives(kept(2), { first: true })
      yield* gives(kept(3), { first: false })
    }).pipe(Effect.provide(MarksStore.layerTest())),
  )

  it.effect('over the product\'s ReplayStorage, a report at the clock\'s now', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(100)
      const store = yield* MarksStore.pipe(
        Effect.provide(MarksStore.layer.pipe(Layer.provide(ReplayStorage.layer(memory_bucket())))),
      )
      yield* store.drawn(id, { player: 'marks', problem: 'no-marks' })
      yield* gives(store.undrawn(100), 1)
      yield* gives(store.undrawn(101), 0)
    }),
  )
})

describe('SQL objects', () => {
  const database = Layer.effectDiscard(migrate()).pipe(Layer.provideMerge(SqliteClient.layer({ filename: ':memory:' })))

  layer(sql_objects_layer.pipe(Layer.provideMerge(database)))((it) => {
    it.effect('keep, read, list by range and page, delete more than one statement names', () =>
      Effect.gen(function* () {
        const objects = yield* ReplayObjects
        yield* objects.put('a/1', bytes(1, 2), { head: 'h' })
        yield* objects.put('a/2', null)
        yield* objects.put('b/1', bytes(3))
        yield* gives(Effect.map(objects.get('a/1'), Option.map(seen)), Option.some([1, 2]))
        yield* gives(objects.get('a/2'), Option.none())
        const first = yield* objects.list({ prefix: 'a/', limit: 1, include: ['customMetadata'] })
        assert.deepStrictEqual(first, { objects: [{ key: 'a/1', customMetadata: { head: 'h' } }], truncated: true, cursor: 'a/1' })
        const second = yield* objects.list({ prefix: 'a/', cursor: 'a/1' })
        assert.deepStrictEqual(second, { objects: [{ key: 'a/2', customMetadata: undefined }], truncated: false })
        const many = Arr.makeBy(200, (at) => `m/${String(at).padStart(3, '0')}`)
        yield* Effect.forEach(many, (key) => objects.put(key, null), { concurrency: 1, discard: true })
        yield* gives(keys_under(objects, 'm/'), many)
        yield* objects.delete(many)
        yield* gives(keys_under(objects, ''), ['a/1', 'a/2', 'b/1'])
      }),
    )

    it.effect('a body that is no blob is the store failing, never a chunk there is not', () =>
      Effect.gen(function* () {
        const objects = yield* ReplayObjects
        const sql = yield* SqlClient.SqlClient
        yield* sql`insert into replay_object (key, body) values ('odd', 'text')`
        const error = yield* Effect.flip(objects.get('odd'))
        assert.deepStrictEqual([error.call, error.key], ['get', 'odd'])
        yield* objects.delete(['odd'])
      }),
    )

    it.effect('sql_objects is the same over the client in hand', () =>
      Effect.gen(function* () {
        const objects = yield* sql_objects()
        yield* objects.put('z', bytes(9))
        yield* gives(Effect.map(objects.get('z'), Option.map(seen)), Option.some([9]))
      }),
    )
  })

  it.effect('reads a blob however a driver hands it back, and metadata that is not JSON of strings as none', () =>
    Effect.gen(function* () {
      const decode = Schema.decodeUnknownEffect(BlobBytes)
      yield* gives(Effect.map(decode(bytes(1, 2)), seen), [1, 2])
      yield* gives(Effect.map(decode(new Uint8Array([0, 5, 6]).subarray(1)), seen), [5, 6])
      yield* gives(Effect.map(decode([7, 8]), seen), [7, 8])
      yield* Effect.flip(decode('text'))
      const meta = Schema.decodeEffect(MetaText)
      yield* gives(meta('{"head":"x"}'), { head: 'x' })
      yield* gives(meta('{nope'), null)
      yield* gives(meta('{"n":1}'), null)
      yield* gives(meta(null), null)
      assert.isTrue(Arr.every(REPLAY_MIGRATIONS, Schema.is(ReplayMigration)))
    }),
  )
})

describe('the door', () => {
  const agent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'
  const plain = { device: device_of(agent), browser: browser_of(agent), os: os_of(agent) }

  it.effect('keeps of Cloudflare\'s word only what is what its name says', () =>
    Effect.gen(function* () {
    const said = { country: 'NO', city: ' Oslo ', region: 'Oslo', continent: 'EU', asOrganization: 'Telenor', asn: 2119, colo: 'OSL', clientTcpRtt: 12, postalCode: '0150' }
    const where = { ...plain, country: 'NO', city: 'Oslo', region: 'Oslo', continent: 'EU', network: 'Telenor', asn: 2119, colo: 'OSL', rtt_ms: 12 }
    assert.deepStrictEqual(where_of(said, agent), where)
    const cloudflare = yield* Schema.decodeEffect(CfSaid)(said)
    assert.deepStrictEqual(where_said(cloudflare, agent), where)
    assert.deepStrictEqual(where_of({ city: 3, asn: 0.5, clientTcpRtt: 0, continent: 'europe', colo: 'osl' }, agent), { ...plain, country: '' })
    assert.deepStrictEqual(where_of(undefined, agent), { ...plain, country: '' })
    }),
  )

  it('reads `cf` off the request the platform handed over, and nothing where there is none', () => {
    const web = new Request('https://example.com/')
    Object.defineProperty(web, 'cf', { value: { country: 'TH', asn: 'x' } })
    assert.deepStrictEqual(cf_of(HttpServerRequest.fromWeb(web)), { country: 'TH' })
    assert.deepStrictEqual(cf_of(HttpServerRequest.fromWeb(new Request('https://example.com/'))), {})
  })

  it('keeps only the tags the product says to keep', () => {
    const head = { ...HEAD, tags: { user: 'ada', plan: 'pro' } }
    const keep_user = { stored: (tags: Readonly<Record<string, string>>) => (tags['user'] === undefined ? {} : { user: tags['user'] }) }
    assert.deepStrictEqual(stored_head(head, { ...keep_user, coming: () => Effect.succeed('keep'), kept: () => Effect.void, forgotten: () => Effect.void }).tags, { user: 'ada' })
    const none = stored_head(head, { stored: () => ({}), coming: () => Effect.succeed('keep'), kept: () => Effect.void, forgotten: () => Effect.void })
    assert.notProperty(none, 'tags')
  })

  it.effect('gzips a chunk that came plain, and keeps one that came gzipped', () =>
    Effect.gen(function* () {
      const plain_chunk = new TextEncoder().encode('[{"t":0}]')
      const zipped = yield* Effect.map(gzipped(plain_chunk), (buffer) => new Uint8Array(buffer))
      assert.deepStrictEqual([zipped[0], zipped[1]], [0x1f, 0x8b])
      yield* gives(Effect.map(gzipped(zipped), seen), [...zipped])
      // A chunk that is part of a larger buffer is kept alone.
      const part = new Uint8Array([9, 9, ...zipped]).subarray(2)
      yield* gives(Effect.map(gzipped(part), seen), [...zipped])
    }),
  )

  it('a marks chunk is the product\'s own page\'s: Sec-Fetch-Site, or the Origin with none', () => {
    const url = new URL('https://example.com/replays')
    const request = (headers: Record<string, string>) => HttpServerRequest.fromWeb(new Request(url, { method: 'POST', headers }))
    assert.isTrue(same_origin(request({ 'sec-fetch-site': 'same-origin' }), url))
    assert.isFalse(same_origin(request({ 'sec-fetch-site': 'cross-site', origin: url.origin }), url))
    assert.isTrue(same_origin(request({ origin: url.origin }), url))
    assert.isFalse(same_origin(request({}), url))
  })

  it('the seams\' data are Schemas', () => {
    const chunk = { id: ID, name: 'n', seq: 0, head: HEAD, where: { country: '', device: 'phone', browser: '' }, agent, bytes: 3 }
    assert.isTrue(Schema.is(ChunkComing)(chunk))
    assert.isFalse(Schema.is(ChunkComing)({ ...chunk, seq: 0.5 }))
  })
})
