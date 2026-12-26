/**
 * The marks format's Worker half (`tt1`), through the sample product's door:
 * the marks conformance suite green on it, what a chunk's address tells the
 * product's visits and its events, a plain JSON chunk kept gzipped, and the
 * watch wire's manifest as Desk reads it.
 */
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Order from 'effect/Order'
import * as Record from 'effect/Record'

import { conformance_marks, failures } from '../src/conformance-marks'
import { MARKS_FORMAT, marks_chunk_key } from '../src/marks'
import { SAMPLE_MARKS_PRODUCT, SAMPLE_WATCHER_KEY, sample_marks_door } from '../src/testing'
import { MarksStore } from '../src/server-marks'
import { json_of } from './serving'

const ID = '0b8f9f8e-4a7c-4d2e-9f1a-2b3c4d5e6f70'

/** A chunk of `events` sent to `door`, as plain JSON. */
const send = Effect.fnUntraced(function* (
  door: ReturnType<typeof sample_marks_door>,
  query: Readonly<Record<string, string>>,
  events: ReadonlyArray<object>,
) {
  const body = yield* json_of(events)
  return yield* Effect.promise(() =>
    door.fetch(
      new Request(`http://sample.test/api/replays?${new URLSearchParams(query)}`, {
        method: 'POST',
        headers: { 'sec-fetch-site': 'same-origin', 'user-agent': 'Mozilla/5.0 (iPhone)' },
        body,
      }),
    ),
  )
})

describe('marks conformance', () => {
  it.effect('the sample product is the core', () =>
    Effect.gen(function* () {
      const checks = yield* conformance_marks(SAMPLE_MARKS_PRODUCT)
      assert.deepStrictEqual(failures(checks), [])
      assert.isAbove(checks.length, 20)
    }),
  )
})

describe('a marks chunk coming in', () => {
  it.effect('tells the product’s visits what its address says, and its events once', () =>
    Effect.gen(function* () {
      const door = sample_marks_door()
      const first = yield* send(
        door,
        { id: ID, seq: '0', d: '4200', paths: '/,/en/me', f: MARKS_FORMAT, lang: 'nb', w: '390', h: '844' },
        [{ k: 'start', t: 0, format: MARKS_FORMAT }],
      )
      const second = yield* send(door, { id: ID, seq: '1', d: '9000', paths: '/,/en/me,/nb' }, [{ k: 'key', t: 9000 }])
      assert.strictEqual(first.status, 204)
      assert.strictEqual(second.status, 204)
      const row = door.rows[ID]
      assert.strictEqual(row?.chunks, 2)
      assert.strictEqual(row?.duration, 9000)
      assert.strictEqual(row?.lang, 'nb')
      assert.deepStrictEqual(row?.paths, ['/', '/en/me', '/nb'])
      assert.strictEqual(door.begun.length, 1)
      assert.strictEqual(door.begun[0]?.address.w, 390)
      // A chunk without a format is kept without one: the store reads it as rrweb's.
      const listed = yield* Effect.promise(() =>
        door.bucket.list({ prefix: `${ID}/`, include: ['customMetadata'] }),
      )
      assert.deepStrictEqual(
        Arr.map(listed.objects, (object) => [object.key, object.customMetadata?.['format'] ?? null]),
        [[marks_chunk_key(ID, 0), MARKS_FORMAT], [marks_chunk_key(ID, 1), null]],
      )
    }),
  )

  it.effect('keeps nothing of a visit that was forgotten, tells the product nothing of it, and answers as though it did', () =>
    Effect.gen(function* () {
      const door = sample_marks_door()
      const sent = (seq: string) => send(door, { id: ID, seq, d: '4200', paths: '/', f: MARKS_FORMAT }, [{ k: 'key', t: 0 }])
      yield* sent('0')
      yield* MarksStore.use((store) => store.forget(ID)).pipe(Effect.provide(MarksStore.layerFrom(door.bucket)))
      const before = door.rows[ID]?.chunks
      assert.strictEqual((yield* sent('1')).status, 204)
      assert.strictEqual(door.rows[ID]?.chunks, before)
      const listed = yield* Effect.promise(() => door.bucket.list({ prefix: `${ID}/` }))
      assert.lengthOf(listed.objects, 0)
    }),
  )

  it.effect('serves Desk’s manifest: rrweb when no chunk says tt1, the window left out when unsaid', () =>
    Effect.gen(function* () {
      const door = sample_marks_door()
      yield* send(door, { id: ID, seq: '0', d: '1000', paths: '/' }, [{ type: 4, timestamp: 1 }])
      const response = yield* Effect.promise(() =>
        door.fetch(
          new Request(`http://sample.test/api/watch/replays/${ID}`, { headers: { authorization: SAMPLE_WATCHER_KEY } }),
        ),
      )
      const manifest: object = yield* Effect.promise(() => response.json())
      assert.strictEqual(response.status, 200)
      assert.deepStrictEqual(Arr.sort(Record.keys({ ...manifest }), Order.String), ['chunks', 'durationMs', 'format', 'live', 'startedAt'])
      assert.strictEqual(Reflect.get(manifest, 'format'), 'rrweb')
      assert.strictEqual(Reflect.get(manifest, 'durationMs'), 1000)
    }),
  )
})
