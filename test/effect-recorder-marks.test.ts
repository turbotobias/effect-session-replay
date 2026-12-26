/**
 * The marks recorder on Effect's clock (`src/record-marks`): its five-second beat and its throttles
 * on `TestClock`, everything it hears let go as it stops, the browser's tab on `Clock`, what the
 * device says (`describe_client`), the page's first idle moment, and its options as a Schema.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, afterEach, assert, beforeAll, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'
import { TestClock } from 'effect/testing'

import { MarksClient, MarkEvent, MarksAddress } from '../src/marks'
import {
  MARKS_FLUSH_MS,
  MARKS_VISIT_KEY,
  MarksOptions,
  MarksVisit,
  describe_client,
  marks_tab,
  page_idle,
  record_marks,
  start_marks,
  type TMarksTab,
} from '../src/record-marks'
import { ReplayMarksTags } from '../src/seams'
import { sample_seams } from '../src/testing'
import { fake_worker, gunzip, json, until, wait } from './recorders'

const decode_events = Schema.decodeEffect(MarkEvent.pipe(Schema.Array, Schema.fromJsonString))
const decode_address = Schema.decodeUnknownEffect(MarksAddress)
const decode_visit = Schema.decodeUnknownEffect(Schema.fromJsonString(MarksVisit))

/** The Worker, faked: every chunk's address and events, read back as the Worker reads them. */
const worker = () => {
  const { layer, sent } = fake_worker()
  const chunks = Effect.suspend(() =>
    Effect.forEach(sent, ({ url, body }) => gunzip(body).pipe(Effect.flatMap(decode_events), Effect.map((events) => ({ url, events }))), {
      concurrency: 1,
    }),
  )
  return { layer, chunks, count: () => sent.length }
}

/** Real time, for what goes off the test's clock: a gzip. */
const settle = wait(30)
const until_sent = (chunks: () => number, count: number) => until(() => chunks() >= count)

/** happy-dom's window, on a clock the test moves, a beacon it keeps. */
const tab_of = (path = '/en/me') => {
  const state = { now: 1_000_000, path, beacons: 0 }
  const tab: TMarksTab = {
    window,
    document,
    now: () => state.now,
    path: () => state.path,
    beacon: () => {
      state.beacons += 1
      return true
    },
  }
  return { state, tab }
}

/** Time passes, on the tab's clock and on the one its waits are on. */
const pass = (state: { now: number }, ms: number) =>
  Effect.suspend(() => {
    state.now += ms
    return TestClock.adjust(ms)
  })

const wrote = { value: false }
const seams = Layer.mergeAll(sample_seams(), Layer.succeed(ReplayMarksTags, { language: () => 'en', wrote: () => wrote.value }))

beforeAll(() => {
  GlobalRegistrator.register({ url: 'https://sample.test/en/me?utm_source=news&utm_medium=&gclid=abc', width: 390, height: 844 })
})
afterAll(() => GlobalRegistrator.unregister())
afterEach(() => {
  sessionStorage.clear()
  wrote.value = false
})

describe('the marks recorder, on Effect’s clock', () => {
  it.effect('sends what is gathered every five seconds of its clock, and nothing when nothing happened', () => {
    const fake = worker()
    return Effect.gen(function* () {
      const { state, tab } = tab_of()
      const recording = yield* start_marks({ tab }).pipe(Effect.provide(seams))
      yield* pass(state, 1_000)
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }))
      assert.isAbove(recording.pending(), 0)
      yield* pass(state, MARKS_FLUSH_MS - 1_001)
      yield* settle
      assert.strictEqual(fake.count(), 0, 'not before five seconds')
      yield* pass(state, 1)
      yield* until_sent(fake.count, 1)
      const [first] = yield* fake.chunks
      // How far down the page they got is marked as the beat comes, before the chunk goes.
      assert.deepStrictEqual(
        Arr.map(first?.events ?? [], (event) => event.k),
        ['start', 'page', 'key', 'depth'],
      )
      const address = yield* decode_address(Record.fromEntries(first?.url.searchParams ?? []))
      assert.strictEqual(address.seq, 0)
      // The next beat five seconds on: what was done since goes then, not a beat later.
      yield* pass(state, 1_000)
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }))
      yield* pass(state, MARKS_FLUSH_MS - 1_000)
      yield* until_sent(fake.count, 2)
      assert.strictEqual(fake.count(), 2, 'at ten seconds')
      yield* pass(state, MARKS_FLUSH_MS)
      yield* settle
      assert.strictEqual(fake.count(), 2, 'a quiet beat sends nothing')
      recording.stop()
    }).pipe(Effect.provide(fake.layer))
  })

  it.effect('keeps the last of a quick run of moves, once its time is up', () => {
    const fake = worker()
    return Effect.gen(function* () {
      const { state, tab } = tab_of()
      const recording = yield* start_marks({ tab }).pipe(Effect.provide(seams))
      const moved = (x: number) => window.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', clientX: x, clientY: 5 }))
      const before = recording.pending()
      moved(10)
      state.now += 40
      moved(20)
      moved(30)
      assert.strictEqual(recording.pending(), before + 1, 'the first at once, the rest held')
      state.now += 60
      yield* TestClock.adjust(60)
      assert.strictEqual(recording.pending(), before + 2, 'the last, kept')
      recording.flush(false)
      yield* until_sent(fake.count, 1)
      const chunks = yield* fake.chunks
      const moves = Arr.filter(Arr.flatMap(chunks, (chunk) => chunk.events), (event) => event.k === 'move')
      assert.deepStrictEqual(
        Arr.map(moves, (event) => [event.x, event.t]),
        [
          [10, 0],
          [30, 100],
        ],
        'the last as of when its time was up',
      )
      recording.stop()
    }).pipe(Effect.provide(fake.layer))
  })

  it.effect('hears nothing after it stops: its listeners off, its beat gone, its visit kept as stopped', () => {
    const fake = worker()
    return Effect.gen(function* () {
      const { state, tab } = tab_of()
      const recording = yield* start_marks({ tab }).pipe(Effect.provide(seams))
      recording.stop()
      yield* settle
      const sent = fake.count()
      yield* pass(state, 5_000)
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }))
      window.dispatchEvent(new PointerEvent('pointerdown', { clientX: 1, clientY: 1 }))
      assert.strictEqual(recording.pending(), 0)
      yield* pass(state, MARKS_FLUSH_MS * 3)
      yield* settle
      assert.strictEqual(fake.count(), sent)
      const kept = yield* decode_visit(sessionStorage.getItem(MARKS_VISIT_KEY))
      assert.isTrue(kept.stopped)
    }).pipe(Effect.provide(fake.layer))
  })

  it.effect('says they wrote in the chat before a hidden page’s last chunk goes', () => {
    const fake = worker()
    return Effect.gen(function* () {
      const { state, tab } = tab_of()
      const recording = yield* start_marks({ tab }).pipe(Effect.provide(seams))
      wrote.value = true
      state.now += 1_000
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
      assert.strictEqual(state.beacons, 1, 'a small last chunk goes by beacon, before the event is over')
      recording.stop()
    }).pipe(Effect.provide(fake.layer))
  })
})

describe('a page back from the back-forward cache', () => {
  it.effect('leaves alone the visit another page began meanwhile, and records no more of its own', () => {
    const fake = worker()
    return Effect.gen(function* () {
      const first = tab_of()
      const one = yield* start_marks({ tab: first.tab }).pipe(Effect.provide(seams))
      window.dispatchEvent(new Event('pagehide'))
      // Another page of the tab, a new visit: this one had been quiet too long.
      const theirs = { ...(yield* decode_visit(sessionStorage.getItem(MARKS_VISIT_KEY))), id: '0190f3a2-0000-7000-8000-000000000001', seq: 4 }
      sessionStorage.setItem(MARKS_VISIT_KEY, json(theirs))
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
      const kept = yield* decode_visit(sessionStorage.getItem(MARKS_VISIT_KEY))
      assert.strictEqual(kept.id, theirs.id)
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }))
      assert.strictEqual(one.pending(), 0)
      const next = yield* start_marks({ tab: tab_of('/en/work').tab }).pipe(Effect.provide(seams))
      assert.strictEqual(next.id(), theirs.id, 'the next page records on in it')
      next.stop()
    }).pipe(Effect.provide(fake.layer))
  })
})

describe('a private page a script turned to', () => {
  it.effect('has nothing of it marked, and the next goes on', () => {
    const fake = worker()
    return Effect.gen(function* () {
      const { state, tab } = tab_of('/en/shop')
      const recording = yield* start_marks({ tab }).pipe(Effect.provide(seams))
      const before = recording.pending()
      state.path = '/account'
      window.dispatchEvent(new MouseEvent('click', { clientX: 5, clientY: 5 }))
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }))
      assert.strictEqual(recording.pending(), before)
      state.path = '/en/shoes'
      window.dispatchEvent(new MouseEvent('click', { clientX: 5, clientY: 5 }))
      assert.strictEqual(recording.pending(), before + 1)
      recording.stop()
    }).pipe(Effect.provide(fake.layer))
  })
})

describe('the tab, the device, the page’s moment', () => {
  it.effect('reads the time from Effect’s clock', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(42_000)
      const clock = yield* Clock.Clock
      const tab = marks_tab(() => '/here', clock)
      assert.strictEqual(tab.now(), 42_000)
      assert.strictEqual(tab.path(), '/here')
    }),
  )

  it('says what the device is and how they came: a campaign’s tags, an ad’s name and never its id', () => {
    const client = describe_client(window, true)
    assert.deepStrictEqual(client.utm, { source: 'news' })
    assert.strictEqual(client.ad, 'gclid')
    assert.notInclude(json(client), 'abc')
    assert.strictEqual(client.landing, '/en/me')
    assert.isTrue(client.chatted_before)
    assert.isTrue(Option.isSome(Schema.decodeOption(MarksClient)(client)))
  })

  it.effect('waits for the page’s first moment to spare, and records from there', () => {
    const fake = worker()
    return Effect.gen(function* () {
      const idle = yield* Effect.forkChild(page_idle)
      yield* TestClock.adjust(3_000)
      yield* Fiber.join(idle)
      const { tab } = tab_of()
      const started = yield* Effect.forkChild(record_marks({ tab }).pipe(Effect.provide(seams)))
      yield* TestClock.adjust(3_000)
      const recording = yield* Fiber.join(started)
      assert.isString(recording.id())
      recording.stop()
    }).pipe(Effect.provide(fake.layer))
  })

  it('reads its options as a Schema: a tab must be one', () => {
    const { tab } = tab_of()
    assert.isTrue(Schema.is(MarksOptions)({ tab, visit_key: 'tt-replay' }))
    assert.isTrue(Schema.is(MarksOptions)({}))
    assert.isFalse(Schema.is(MarksOptions)({ tab: { window } }))
    assert.isFalse(Schema.is(MarksOptions)({ visit_key: 7 }))
  })
})
