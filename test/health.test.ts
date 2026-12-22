/**
 * Did a replay draw: each format's check names what is wrong, the gate records the
 * nightly probe, and the store keeps the probe's visit apart and what the players heard.
 */
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Order from 'effect/Order'
import * as Record from 'effect/Record'

import { page_problem } from '../src/domain/drawn'
import type { TLogChunk } from '../src/domain/log'
import { replay_name } from '../src/domain/shape'
import { not_recorded, type TTab } from '../src/gate'
import { drawn_path } from '../src/health'
import type { TMarkEvent } from '../src/marks'
import { drawn_or_problem, log_problem, visit_log_of } from '../src/player'
import { marks_drawn_problem, marks_problem, stage_of } from '../src/player-marks'
import { DRAWN, PROBES, Replays } from '../src/server'
import { MarksStore } from '../src/server-marks'
import { memory_bucket, SAMPLE_BASE, sample_door, SAMPLE_RULES } from '../src/testing'
import { gives, json_of } from './serving'

/** A drawn document, as the checks read one. */
const doc = (elements: number) => ({ documentElement: {}, body: { childElementCount: elements } })

describe('a page drawn (every format)', () => {
  it('is fine with something in its body', () => assert.isUndefined(page_problem(doc(3))))
  it('is blank with nothing in it, and gone when there is no page', () => {
    assert.strictEqual(page_problem(doc(0)), 'blank')
    assert.strictEqual(page_problem({ documentElement: {}, body: null }), 'blank')
    assert.strictEqual(page_problem(null), 'no-page')
    assert.strictEqual(page_problem({ documentElement: null, body: null }), 'no-page')
  })
  it('is gone when the site answered an error, whatever its error page drew', () =>
    assert.strictEqual(page_problem(doc(5), 404), 'no-page'))
})

describe('a marks visit drawn', () => {
  const page: TMarkEvent = { t: 0, k: 'page', path: '/', title: 'Home', w: 390, h: 844, dh: 2000 }
  const move: TMarkEvent = { t: 400, k: 'move', x: 100, y: 200 }

  it('has nothing wrong with marks on a page, over a page that drew', () => {
    const stage = stage_of([page, move])
    assert.isUndefined(marks_problem(stage))
    assert.isUndefined(marks_drawn_problem(stage, doc(4), 200))
  })
  it('names marks there are none of, and marks with nowhere to go', () => {
    assert.strictEqual(marks_problem(stage_of([])), 'no-marks')
    assert.strictEqual(marks_problem(stage_of([move])), 'unplaced')
    assert.strictEqual(marks_problem(stage_of([{ ...page, w: 0, h: 0 }, move])), 'unplaced')
  })
  it('names today’s page when it did not load or drew white', () => {
    const stage = stage_of([page, move])
    assert.strictEqual(marks_drawn_problem(stage, doc(4), 404), 'no-page')
    assert.strictEqual(marks_drawn_problem(stage, null), 'no-page')
    assert.strictEqual(marks_drawn_problem(stage, doc(0)), 'blank')
  })
})

describe('a log visit played', () => {
  const chunk = (frames: ReadonlyArray<unknown>): TLogChunk => ({ format: 'eui-log', wire: 1, build: 'b1', frames, side: [] })
  const mounted = { _tag: 'Mounted', at: 1, path: '/App/Home', model: { n: 1 }, props: {} }

  it('has nothing wrong with every chunk read and a part mounted', () =>
    assert.isUndefined(log_problem({ chunks: 1, read: 1, log: visit_log_of([chunk([mounted])]) })))
  it('names a chunk that did not read, a log of nothing, and a page that never mounted', () => {
    assert.strictEqual(log_problem({ chunks: 2, read: 1, log: visit_log_of([chunk([mounted])]) }), 'unreadable')
    assert.strictEqual(log_problem({ chunks: 1, read: 1, log: visit_log_of([chunk([])]) }), 'no-log')
    assert.strictEqual(
      log_problem({ chunks: 1, read: 1, log: visit_log_of([chunk([{ _tag: 'Update', at: 2, path: '/App/Home' }])]) }),
      'no-picture',
    )
  })
  it('names a drawing that threw', () => {
    assert.deepStrictEqual(drawn_or_problem(() => 7), { drawn: 7 })
    assert.deepStrictEqual(
      drawn_or_problem(() => {
        throw new Error('the player’s own')
      }),
      { problem: 'throws' },
    )
  })
})

describe('the nightly probe, at the gate', () => {
  const MACHINE: TTab = {
    cookie: `${SAMPLE_RULES.cookie}=probe`,
    agent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0 Safari/537.36',
    brands: undefined,
    automated: true,
    asked_not: false,
    able: true,
    path: '/',
  }
  it('records a machine whose browser says probe', () => assert.isNull(not_recorded(MACHINE, SAMPLE_RULES)))
  it('still keeps the product’s private pages, and a tab that cannot', () => {
    assert.strictEqual(not_recorded({ ...MACHINE, path: '/console' }, SAMPLE_RULES), 'private')
    assert.strictEqual(not_recorded({ ...MACHINE, able: false }, SAMPLE_RULES), 'unable')
  })
  it('records no other machine', () =>
    assert.strictEqual(not_recorded({ ...MACHINE, cookie: '' }, SAMPLE_RULES), 'machine'))
})

describe('what a player heard, at the door', () => {
  const ID = 'c'.repeat(32)
  const name = replay_name(1_760_000_000_000, ID)
  /** A report sent to `door`: the status it is answered with. */
  const report = Effect.fnUntraced(function* (door: ReturnType<typeof sample_door>, body: unknown, at = name) {
    const said = yield* json_of(body)
    const answer = yield* Effect.promise(() =>
      door.fetch(
        new Request(`http://sample.test${drawn_path(`${SAMPLE_BASE}/admin`, at)}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: said,
        }),
      ),
    )
    return answer.status
  })

  it.live('is kept once a replay, player and problem, counted, and says nothing of the visit', () =>
    Effect.gen(function* () {
      const door = sample_door()
      yield* gives(report(door, { player: 'web', problem: 'blank' }), 204)
      yield* gives(report(door, { player: 'web', problem: 'blank' }), 204)
      yield* gives(report(door, { player: 'thumb', problem: 'blank' }), 204)
      const answer = yield* Effect.promise(() => door.fetch(new Request(`http://sample.test${SAMPLE_BASE}/replay/health`)))
      const said: object = yield* Effect.promise(() => answer.json())
      assert.strictEqual(Reflect.get(said, 'undrawn'), 2)
      assert.deepStrictEqual(Arr.sort(Record.keys({ ...said }), Order.String), ['since', 'undrawn'])
      const kept = yield* Effect.promise(() => door.bucket.list({ prefix: DRAWN }))
      assert.deepStrictEqual(Arr.sort(Arr.map(kept.objects, (object) => object.key), Order.String), [
        `${DRAWN}${name}/thumb/blank`,
        `${DRAWN}${name}/web/blank`,
      ])
    }),
  )

  it.effect('refuses what is not a report: a problem no player names, a player that is not a name', () =>
    Effect.gen(function* () {
      const door = sample_door()
      yield* gives(report(door, { player: 'web', problem: 'sad' }), 400)
      yield* gives(report(door, { player: '<b>', problem: 'blank' }), 400)
      yield* gives(report(door, { player: 'web', problem: 'blank' }, 'nobody'), 400)
      assert.lengthOf((yield* Effect.promise(() => door.bucket.list({ prefix: '' }))).objects, 0)
    }),
  )
})

describe('the store, for the probe and the reports', () => {
  it.live('keeps a probe’s visit apart, gives it back once, and sweeps what a probe left behind', () =>
    Effect.gen(function* () {
      const bucket = memory_bucket()
      const replays = yield* Replays.pipe(Effect.provide(Replays.layerFrom(bucket)))
      const now = yield* Clock.currentTimeMillis
      const started = now - 40 * 86_400_000
      const name = replay_name(started, 'd'.repeat(32))
      const head = {
        started,
        last: started + 1_000,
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
        device: 'phone' as const,
        browser: '',
        os: '',
      }
      yield* replays.probe.put({ name, seq: 0, body: new Uint8Array([1, 2]).buffer, head })
      assert.lengthOf((yield* replays.list(null)).replays, 0)
      assert.isTrue((yield* Effect.promise(() => bucket.list({ prefix: PROBES }))).objects.length > 0)
      yield* replays.drawn(name, { player: 'web', problem: 'no-page' })
      yield* gives(replays.undrawn(0), 1)
      yield* gives(Effect.flatMap(Clock.currentTimeMillis, (later) => replays.sweep(later + 1)), 2)
      assert.lengthOf((yield* Effect.promise(() => bucket.list({ prefix: '' }))).objects, 0)
    }),
  )

  it.effect('a marks probe is read back with its format, then gone', () =>
    Effect.gen(function* () {
      const store = yield* MarksStore.pipe(Effect.provide(MarksStore.layerTest()))
      const id = '11111111-1111-4111-8111-111111111111'
      yield* store.probe.put({ id, seq: 0, body: new Uint8Array([31, 139]).buffer, format: 'tt1' })
      assert.deepStrictEqual((yield* store.open(id)).seqs, [])
      const taken = yield* store.probe.take(id)
      assert.strictEqual(taken.format, 'tt1')
      assert.lengthOf(taken.chunks, 1)
      const again = yield* Effect.result(store.probe.take(id))
      assert.strictEqual(again._tag, 'Failure')
    }),
  )
})
