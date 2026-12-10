/**
 * The marks recorder on Effect's clock (`src/record-marks`): its five-second beat and its throttles
 * on `TestClock`, everything it hears let go as it stops, the browser's tab on `Clock`, what the
 * device says (`describe_client`), the page's first idle moment, and its options as a Schema.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, afterEach, assert, beforeAll, describe, it } from '@effect/vitest'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import { HttpClient, HttpClientResponse } from 'effect/http'
import { TestClock } from 'effect/testing'

import { MarksClient, MarkEvent, MarksAddress, type TMarkEvent } from '../src/marks'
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

type TChunk = { readonly url: URL; readonly events: ReadonlyArray<TMarkEvent> }

const decode_events = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Array(MarkEvent)))
const decode_address = Schema.decodeUnknownSync(MarksAddress)

/** The Worker, faked: every chunk's address and events, read back as the Worker reads them. */
const worker = () => {
  const chunks: Array<Promise<TChunk>> = []
  const layer = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request, url) =>
      Effect.sync(() => {
        const body = request.body._tag === 'Uint8Array' ? request.body.body : new Uint8Array(0)
        chunks.push(
          new Response(new Blob([new Uint8Array(body)]).stream().pipeThrough(new DecompressionStream('gzip')))
            .text()
            .then((text) => ({ url, events: decode_events(text) })),
        )
        return HttpClientResponse.fromWeb(request, new Response(null, { status: 204 }))
      }),
    ),
  )
  return { layer, chunks: Effect.promise(() => Promise.all(chunks)), count: () => chunks.length }
}

/** Real time, for what goes off the test's clock: a gzip. */
const settle = Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, 30)))

/** Until `count` chunks came, or two seconds of real time: a gzip is off the test's clock. */
const until_sent = (chunks: () => number, count: number) =>
  Effect.promise(async () => {
    for (let waited = 0; chunks() < count && waited < 2_000; waited += 5) await new Promise<void>((resolve) => setTimeout(resolve, 5))
  })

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
      state.now += 1_000
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }))
      assert.isAbove(recording.pending(), 0)
      yield* TestClock.adjust(MARKS_FLUSH_MS - 1)
      yield* settle
      assert.lengthOf(yield* fake.chunks, 0, 'not before five seconds')
      yield* TestClock.adjust(1)
      yield* until_sent(fake.count, 1)
      const [first] = yield* fake.chunks
      // How far down the page they got is marked as the beat comes, before the chunk goes.
      assert.deepStrictEqual(
        first?.events.map((event) => event.k),
        ['start', 'page', 'key', 'depth'],
      )
      assert.strictEqual(decode_address(Object.fromEntries(first?.url.searchParams ?? [])).seq, 0)
      // The next beat five seconds on: what was done since goes then, not a beat later.
      state.now += 1_000
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }))
      yield* TestClock.adjust(MARKS_FLUSH_MS)
      yield* until_sent(fake.count, 2)
      assert.lengthOf(yield* fake.chunks, 2, 'at ten seconds')
      yield* TestClock.adjust(MARKS_FLUSH_MS)
      yield* settle
      assert.lengthOf(yield* fake.chunks, 2, 'a quiet beat sends nothing')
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
      const moves = (yield* fake.chunks).flatMap((chunk) => chunk.events).filter((event) => event.k === 'move')
      assert.deepStrictEqual(
        moves.map((event) => event.x),
        [10, 30],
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
      const sent = (yield* fake.chunks).length
      state.now += 5_000
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }))
      window.dispatchEvent(new PointerEvent('pointerdown', { clientX: 1, clientY: 1 }))
      assert.strictEqual(recording.pending(), 0)
      yield* TestClock.adjust(MARKS_FLUSH_MS * 3)
      yield* settle
      assert.lengthOf(yield* fake.chunks, sent)
      const kept = Schema.decodeUnknownSync(Schema.fromJsonString(MarksVisit))(sessionStorage.getItem(MARKS_VISIT_KEY))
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

describe('the tab, the device, the page’s moment', () => {
  it.effect('reads the time from Effect’s clock', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(42_000)
      const tab = marks_tab(() => '/here', yield* Clock.Clock)
      assert.strictEqual(tab.now(), 42_000)
      assert.strictEqual(tab.path(), '/here')
    }),
  )

  it('says what the device is and how they came: a campaign’s tags, an ad’s name and never its id', () => {
    const client = describe_client(window, true)
    assert.deepStrictEqual(client.utm, { source: 'news' })
    assert.strictEqual(client.ad, 'gclid')
    assert.notInclude(JSON.stringify(client), 'abc')
    assert.strictEqual(client.landing, '/en/me')
    assert.isTrue(client.chatted_before)
    assert.isTrue(Option.isSome(Schema.decodeUnknownOption(MarksClient)(client)))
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
