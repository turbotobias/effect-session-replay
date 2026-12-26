/**
 * The Worker's side, through the sample product's door: the conformance suite
 * green on it, what a visit begun is told with, where a visit came from as
 * Cloudflare reads it (and never where exactly), and the console's watch
 * routes read back through the wire's own client.
 */
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as MutableRef from 'effect/MutableRef'
import * as Result from 'effect/Result'
import { FetchHttpClient } from 'effect/http'
import { HttpApiClient } from 'effect/http-api'

import { replay_api } from '../src/api'
import { conformance, failures } from '../src/conformance'
import { HEAD_HEADER, head_header, replay_name, type TReplayHead } from '../src/domain/shape'
import { chunk_path, forget_path, type TReplayBucket } from '../src/seams'
import { where_of } from '../src/server'
import { memory_bucket, SAMPLE_BASE, SAMPLE_PRODUCT, sample_door } from '../src/testing'
import { gives, json_of } from './serving'

const ID = 'a'.repeat(32)
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'

const head = (started: number, over: Partial<TReplayHead> = {}): TReplayHead => ({
  started,
  last: started + 65_000,
  pages: ['/events/oslo'],
  opened: 1,
  events: 40,
  bytes: 12_000,
  width: 390,
  height: 844,
  signed_in: false,
  referrer: 'google.com',
  ...over,
})

const send = (
  door: ReturnType<typeof sample_door>,
  path: string,
  said: TReplayHead,
  cf?: Readonly<Record<string, string | number>>,
) => {
  const request = new Request(`http://sample.test${path}`, {
    method: 'POST',
    headers: { [HEAD_HEADER]: head_header(said), 'user-agent': PHONE },
    body: new Uint8Array([31, 139, 8, 0]),
  })
  // What Cloudflare reads off the address rides on the request as `cf`.
  if (cf !== undefined) Object.defineProperty(request, 'cf', { value: cf })
  return Effect.promise(() => door.fetch(request))
}

describe('a tab forgetting its replay', () => {
  it.live('forgets it in the store, and the product hears it, by its name', () =>
    Effect.gen(function* () {
      const door = sample_door()
      const started = (yield* Clock.currentTimeMillis) - 60_000
      assert.strictEqual((yield* send(door, chunk_path(SAMPLE_BASE, ID, 0), head(started))).status, 204)
      const forgot = yield* Effect.promise(() =>
        door.fetch(new Request(`http://sample.test${forget_path(SAMPLE_BASE, ID, started)}`, { method: 'POST' })),
      )
      assert.strictEqual(forgot.status, 204)
      assert.deepStrictEqual(door.forgot, [replay_name(started, ID)])
      const left = yield* Effect.promise(() => door.bucket.list({ prefix: '' }))
      assert.deepStrictEqual(Arr.map(left.objects, ({ key }) => key), [`forgotten/${replay_name(started, ID)}`], 'only that it was')
    }),
  )
})

describe('a visit its console forgets while it is still recorded', () => {
  it.live('stays forgotten, and its tab is told it is over', () =>
    Effect.gen(function* () {
      const door = sample_door()
      const started = (yield* Clock.currentTimeMillis) - 60_000
      yield* send(door, chunk_path(SAMPLE_BASE, ID, 0), head(started))
      yield* Effect.promise(() =>
        door.fetch(new Request(`http://sample.test${forget_path(SAMPLE_BASE, ID, started)}`, { method: 'POST' })),
      )
      const later = yield* send(door, chunk_path(SAMPLE_BASE, ID, 1), head(started))
      assert.strictEqual(later.status, 410)
      const heads = yield* Effect.promise(() => door.bucket.list({ prefix: 'heads/' }))
      assert.lengthOf(heads.objects, 0)
      const chunks = yield* Effect.promise(() => door.bucket.list({ prefix: 'chunks/' }))
      assert.lengthOf(chunks.objects, 0)
    }),
  )
})

describe('a chunk of a forgotten visit, come late', () => {
  it.live('leaves nothing of it with the product, which was asked before the store knew', () =>
    Effect.gen(function* () {
      const door = sample_door()
      const started = (yield* Clock.currentTimeMillis) - 60_000
      yield* send(door, chunk_path(SAMPLE_BASE, ID, 0), head(started))
      yield* Effect.promise(() => door.fetch(new Request(`http://sample.test${forget_path(SAMPLE_BASE, ID, started)}`, { method: 'POST' })))
      assert.strictEqual((yield* send(door, chunk_path(SAMPLE_BASE, ID, 1), head(started))).status, 410)
      const name = replay_name(started, ID)
      assert.deepStrictEqual(door.forgot, [name, name], 'told again: it may have written the visit down as the chunk came')
    }),
  )
})

describe('a bucket that will not say whether a visit was forgotten', () => {
  /** `memory_bucket`, whose first `many` looks for that fail. */
  const shy = (many: number): TReplayBucket => {
    const inner = memory_bucket()
    const failed = MutableRef.make(0)
    return {
      ...inner,
      get: (key) => {
        if (!key.startsWith('forgotten/') || MutableRef.get(failed) >= many) return inner.get(key)
        MutableRef.update(failed, (before) => before + 1)
        return Promise.reject(new Error('blip'))
      },
    }
  }
  it.live('is asked again; and what is kept by then is answered as kept, and told', () =>
    Effect.forEach(
      [1, 100],
      (many) =>
        Effect.gen(function* () {
          const door = sample_door(true, shy(many))
          const started = (yield* Clock.currentTimeMillis) - 60_000
          assert.strictEqual((yield* send(door, chunk_path(SAMPLE_BASE, ID, 0), head(started))).status, 204, `${many} failed`)
          assert.lengthOf(door.begun, 1, `${many} failed`)
        }),
      { concurrency: 1, discard: true },
    ),
  )
})

describe('conformance', () => {
  it.effect('the sample product is the core', () =>
    Effect.gen(function* () {
      const checks = yield* conformance(SAMPLE_PRODUCT)
      assert.deepStrictEqual(failures(checks), [])
      assert.isAbove(checks.length, 15)
    }),
  )
})

describe('a visit begun', () => {
  it.live('is told of the first chunk that is kept, whatever its number: one before it may never have come', () =>
    Effect.gen(function* () {
      const door = sample_door()
      const started = (yield* Clock.currentTimeMillis) - 60_000
      yield* send(door, chunk_path(SAMPLE_BASE, ID, 2), head(started))
      yield* send(door, chunk_path(SAMPLE_BASE, ID, 3), head(started))
      assert.deepStrictEqual(Arr.map(door.begun, ({ name }) => name), [replay_name(started, ID)])
    }),
  )

  it.live('is told once, with its name, its head and where it came from — never where exactly', () =>
    Effect.gen(function* () {
    const door = sample_door()
    const started = yield* Clock.currentTimeMillis
    const cf = {
      country: 'NO',
      city: 'Oslo',
      region: 'Oslo County',
      continent: 'EU',
      asOrganization: 'Telenor Norge AS',
      asn: 2119,
      colo: 'OSL',
      clientTcpRtt: 12,
      postalCode: '0150',
      latitude: '59.91',
      longitude: '10.75',
    }
    assert.strictEqual((yield* send(door, chunk_path(SAMPLE_BASE, ID, 0), head(started), cf)).status, 204)
    assert.strictEqual((yield* send(door, chunk_path(SAMPLE_BASE, ID, 1), head(started), cf)).status, 204)
    assert.lengthOf(door.begun, 1)
    const [visit] = door.begun
    assert.strictEqual(visit?.name, replay_name(started, ID))
    assert.deepStrictEqual(visit?.head.pages, ['/events/oslo'])
    assert.deepInclude(visit?.where, {
      country: 'NO',
      city: 'Oslo',
      device: 'phone',
      browser: 'Safari',
      os: 'iOS',
      network: 'Telenor Norge AS',
      asn: 2119,
      colo: 'OSL',
      rtt_ms: 12,
    })
    const text = yield* json_of(visit)
    for (const never of ['0150', '59.91', '10.75', 'postal', 'latitude'])
      assert.notInclude(text, never)
    }),
  )

  it.live('from a robot’s network is kept and said to be one: the product decides whom to tell', () =>
    Effect.gen(function* () {
    const door = sample_door()
    const started = yield* Clock.currentTimeMillis
    yield* send(door, chunk_path(SAMPLE_BASE, ID, 0), head(started), { country: 'US', asn: 15169 })
    assert.isTrue(door.begun[0]?.where.bot)
    assert.isUndefined(where_of({ country: 'NO', asn: 2119 }, PHONE).bot)
    }),
  )
})

describe('the console', () => {
  it.live('lists, opens, reads and forgets what the tab sent, through the wire’s client', () =>
    Effect.gen(function* () {
      const started = yield* Clock.currentTimeMillis
      const bytes = new Uint8Array([31, 139, 8, 0, 9, 9])
      const name = replay_name(started, ID)
      const client = yield* HttpApiClient.make(replay_api(SAMPLE_BASE, `${SAMPLE_BASE}/admin`), {
        baseUrl: 'http://sample.test',
      })
      const said = head(started)
      yield* client.ingest.chunk({ params: { id: ID, seq: 0 }, headers: { [HEAD_HEADER]: said }, payload: bytes })
      yield* client.ingest.chunk({ params: { id: ID, seq: 1 }, headers: { [HEAD_HEADER]: said }, payload: bytes })

      const list = yield* client.watch.list({ query: {} })
      assert.deepStrictEqual(
        Arr.map(list.replays, (row) => [row.name, row.chunks]),
        [[name, 2]],
      )
      const opened = yield* client.watch.open({ params: { name } })
      assert.deepStrictEqual(opened.chunks, [0, 1])
      const chunk = yield* client.watch.chunk({ params: { name, seq: 1 } })
      assert.deepStrictEqual([...chunk], [...bytes])

      const missing = yield* Effect.result(client.watch.open({ params: { name: replay_name(started, 'b'.repeat(32)) } }))
      assert.isTrue(Result.isFailure(missing) && missing.failure._tag === 'ReplayNotFound')

      yield* gives(client.watch.forget({ params: { name } }), { forgotten: true })
      assert.lengthOf((yield* client.watch.list({ query: {} })).replays, 0)
    }).pipe(
      Effect.provide(FetchHttpClient.layer),
      Effect.provideService(FetchHttpClient.Fetch, (input, init) => sample_door_fetch(input, init)),
    ),
  )
})

/** One door for the console's test, its fetch as `FetchHttpClient.Fetch` takes one. */
const console_door = sample_door()
const sample_door_fetch = (input: RequestInfo | URL, init?: RequestInit) => console_door.fetch(new Request(input, init))
