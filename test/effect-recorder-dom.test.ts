/**
 * The DOM recorder on Effect's clock (`src/record-dom`): the capture's waits and beats on `TestClock`
 * (the pointer's last place, its samples each half second, a scroll at rest, the window's size),
 * everything it hears let go as its Scope closes, its events read by the Schemas that say them
 * (`shapes.ts`), the recorder's chunk every 2.5 s and its mark of a page still there, the visit the
 * tab kept read as `DomVisit` reads it, and `record_page` until it is interrupted.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, afterEach, assert, beforeAll, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Fiber from 'effect/Fiber'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as Scope from 'effect/Scope'
import { TestClock } from 'effect/testing'

import { ALIVE_TAG, DOM_EVENT, DOM_SOURCE, type TDomEvent } from '../src/domain/dom'
import {
  ALIVE_MS,
  DOM_VISIT_KEY,
  FLUSH_MS,
  record_page,
  start_dom_recording,
  visit_kept,
  type TDomOptions,
} from '../src/record-dom'
import { capture, capture_dom, every } from '../src/record-dom/capture'
import { listen } from '../src/record-dom/listen'
import { DomCustom, DomIncremental, DomMeta, DomOptions, DomSnapshot, DomVisit } from '../src/record-dom/shapes'
import { ReplayMask, ReplayShare } from '../src/seams'
import { SAMPLE_MASK, sample_seams } from '../src/testing'

const ID = 'c'.repeat(32)

/** What a capture made: every event, and the changes after the picture of one source. */
const kept = () => {
  const events: Array<TDomEvent> = []
  const of = (source: number) =>
    events.flatMap((event) =>
      event.type === DOM_EVENT.IncrementalSnapshot && Schema.is(DomIncremental)(event.data) && event.data.source === source
        ? [event.data]
        : [],
    )
  return { events, emit: (event: TDomEvent) => void events.push(event), of }
}

const options = (emit: (event: TDomEvent) => void) => ({
  emit,
  personal: '[data-replay-mask]',
  blocked: '[data-replay-block]',
  now: () => 1_000,
})

const pointer = (type: string, x: number) =>
  document.dispatchEvent(new PointerEvent(type, { pointerType: 'mouse', clientX: x, clientY: 5, bubbles: true }))

beforeAll(() => {
  GlobalRegistrator.register({ url: 'https://sample.test/menu', width: 390, height: 844 })
})
afterAll(() => GlobalRegistrator.unregister())
afterEach(() => sessionStorage.clear())

describe('the capture, on Effect’s clock', () => {
  it.effect('takes the picture at once, as its Schemas read it', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<main><p>The menu</p><input value="typed"></main>'
      const made = kept()
      yield* capture(options(made.emit))
      // As the wire carries them: JSON, where a value a browser left undefined is no field.
      const [meta, picture] = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Array(Schema.Struct({ data: Schema.Unknown }))))(
        JSON.stringify(made.events),
      )
      assert.isTrue(Schema.is(DomMeta)(meta?.data))
      assert.isTrue(Schema.is(DomSnapshot)(picture?.data))
      assert.notInclude(JSON.stringify(picture), 'typed')
    }).pipe(Effect.scoped),
  )

  it.effect('sends the pointer’s samples each half second, its last place kept when the time is up', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<p>x</p>'
      const made = kept()
      yield* capture(options(made.emit))
      pointer('pointermove', 10)
      pointer('pointermove', 20)
      assert.lengthOf(made.of(DOM_SOURCE.MouseMove), 0, 'held')
      yield* TestClock.adjust(50)
      yield* TestClock.adjust(450)
      const [moves] = made.of(DOM_SOURCE.MouseMove)
      assert.isTrue(moves !== undefined && 'positions' in moves)
      assert.deepStrictEqual(
        moves !== undefined && 'positions' in moves ? moves.positions.map((position) => position.x) : [],
        [10, 20],
      )
    }).pipe(Effect.scoped),
  )

  it.effect('says where a scroll came to rest, and the window’s size once it keeps it', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<p>x</p>'
      const made = kept()
      yield* capture(options(made.emit))
      document.dispatchEvent(new Event('scroll'))
      document.dispatchEvent(new Event('scroll'))
      window.dispatchEvent(new Event('resize'))
      yield* TestClock.adjust(100)
      assert.lengthOf(made.of(DOM_SOURCE.Scroll), 1, 'once, at rest')
      window.dispatchEvent(new Event('resize'))
      yield* TestClock.adjust(150)
      assert.lengthOf(made.of(DOM_SOURCE.ViewportResize), 0, 'still resizing')
      yield* TestClock.adjust(50)
      assert.lengthOf(made.of(DOM_SOURCE.ViewportResize), 1)
    }).pipe(Effect.scoped),
  )

  it.effect('hears nothing once its Scope closes: no press, no wait, no beat', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<button>Book</button>'
      const made = kept()
      const scope = yield* Scope.make()
      const { custom } = yield* capture(options(made.emit)).pipe(Scope.provide(scope))
      custom('story', { k: 'step', at: 1_000, name: 'booked' })
      pointer('pointerdown', 3)
      window.dispatchEvent(new Event('resize'))
      yield* Scope.close(scope, Exit.void)
      const count = made.events.length
      pointer('pointerdown', 4)
      pointer('pointermove', 4)
      custom('story', { k: 'step', at: 1_000, name: 'after' })
      yield* TestClock.adjust(1_000)
      assert.strictEqual(made.events.length, count)
      assert.lengthOf(made.of(DOM_SOURCE.MouseInteraction), 1)
      assert.lengthOf(made.of(DOM_SOURCE.ViewportResize), 0, 'the wait went with the Scope')
      const custom_events = made.events.filter((event) => event.type === DOM_EVENT.Custom)
      assert.isTrue(custom_events.every((event) => Schema.is(DomCustom)(event.data)))
    }),
  )

  it.effect('fails on a selector the browser cannot read, having taken nothing', () =>
    Effect.gen(function* () {
      const made = kept()
      const tried = yield* capture({ ...options(made.emit), blocked: '[[nope' }).pipe(Effect.scoped, Effect.exit)
      assert.isTrue(Exit.isFailure(tried))
      assert.lengthOf(made.events, 0)
    }),
  )

  it('capture_dom: the same, as a plain call, its presses heard until it stops', () => {
    document.body.innerHTML = '<button>Book</button>'
    const made = kept()
    const page = capture_dom(options(made.emit))
    pointer('pointerdown', 1)
    page.stop()
    pointer('pointerdown', 2)
    assert.lengthOf(made.of(DOM_SOURCE.MouseInteraction), 1)
  })
})

describe('every, and listen', () => {
  it.effect('beats every so often of Effect’s clock, the first after one wait, until the Scope closes', () =>
    Effect.gen(function* () {
      const beats = { count: 0 }
      const scope = yield* Scope.make()
      yield* every(100, () => void (beats.count += 1)).pipe(Scope.provide(scope))
      yield* TestClock.adjust(99)
      assert.strictEqual(beats.count, 0)
      yield* TestClock.adjust(1)
      yield* TestClock.adjust(100)
      assert.strictEqual(beats.count, 2)
      yield* Scope.close(scope, Exit.void)
      yield* TestClock.adjust(500)
      assert.strictEqual(beats.count, 2)
    }),
  )

  it.effect('hears each type named with one handler, and none after the Scope closes', () =>
    Effect.gen(function* () {
      const heard: Array<string> = []
      const scope = yield* Scope.make()
      yield* listen(window, ['keydown', 'wheel'], (event) => void heard.push(event.type)).pipe(Scope.provide(scope))
      window.dispatchEvent(new Event('keydown'))
      window.dispatchEvent(new Event('wheel'))
      yield* Scope.close(scope, Exit.void)
      window.dispatchEvent(new Event('keydown'))
      assert.deepStrictEqual(heard, ['keydown', 'wheel'])
    }),
  )
})

/** A recorder on the sample's seams, sharing one visit: what it sent. */
const recorder = (more: TDomOptions = {}) => {
  const sent: Array<{ readonly url: string; readonly init: RequestInit }> = []
  const seams = Layer.mergeAll(
    sample_seams(),
    Layer.succeed(ReplayShare, { now: () => ({ _tag: 'Shared', id: ID, started: 1_000 }), heard: () => () => {} }),
    Layer.succeed(ReplayMask, SAMPLE_MASK),
  )
  const fetch = (url: string, init: RequestInit) => {
    sent.push({ url, init })
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  return { sent, start: start_dom_recording({ person: () => true, fetch, now: () => 2_000, ...more }).pipe(Effect.provide(seams)) }
}

/** Until `count` sends, or two seconds of real time: a gzip is off the test's clock. */
const until_sent = (sent: ReadonlyArray<unknown>, count: number) =>
  Effect.promise(async () => {
    for (let waited = 0; sent.length < count && waited < 2_000; waited += 5)
      await new Promise<void>((resolve) => setTimeout(resolve, 5))
  })

describe('the DOM recorder, on Effect’s clock', () => {
  it.effect('sends what a person’s page did every 2.5 seconds, and says a still page is there', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<p>The menu</p>'
      const { sent, start } = recorder()
      const recording = yield* start
      window.dispatchEvent(new Event('keydown'))
      yield* until_sent(sent, 1)
      assert.lengthOf(sent, 1, 'a person proved: what was held goes')
      document.body.append('more')
      yield* Effect.yieldNow
      yield* TestClock.adjust(FLUSH_MS)
      yield* until_sent(sent, 2)
      assert.lengthOf(sent, 2, 'the beat')
      assert.match(sent[1]?.url ?? '', /\/1$/)
      yield* TestClock.adjust(ALIVE_MS - FLUSH_MS - 1)
      const before = recording.pending()
      yield* TestClock.adjust(1)
      yield* until_sent(sent, 3)
      const body = sent.at(-1)?.init.body
      const text = yield* Effect.promise(() =>
        new Response(new Blob([body instanceof ArrayBuffer ? body : '']).stream().pipeThrough(new DecompressionStream('gzip'))).text(),
      )
      assert.strictEqual(before, 0)
      assert.include(text, `"tag":"${ALIVE_TAG}"`, 'a page still there says so')
    }).pipe(Effect.scoped),
  )

  it.effect('starts a closing page’s last chunk before the page’s handler returns', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<p>The menu</p>'
      const { sent, start } = recorder()
      yield* start
      window.dispatchEvent(new Event('keydown'))
      yield* until_sent(sent, 1)
      document.body.append('the last of it')
      yield* Effect.yieldNow
      window.dispatchEvent(new Event('pagehide'))
      assert.lengthOf(sent, 2, 'on its way already')
      assert.strictEqual(new Headers(sent[1]?.init.headers).get('content-type'), 'application/json')
      assert.isTrue(sent[1]?.init.keepalive)
    }).pipe(Effect.scoped),
  )

  it.effect('sends what is left as its Scope closes, and starts nothing after', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<p>The menu</p>'
      const { sent, start } = recorder()
      const scope = yield* Scope.make()
      const recording = yield* start.pipe(Scope.provide(scope))
      window.dispatchEvent(new Event('keydown'))
      yield* until_sent(sent, 1)
      document.body.append('the last of it')
      yield* Effect.yieldNow
      yield* Scope.close(scope, Exit.void)
      assert.lengthOf(sent, 2, 'the last chunk, started as the Scope closed')
      recording.sync()
      window.dispatchEvent(new Event('keydown'))
      assert.isTrue(Option.isNone(recording.visit()))
      assert.lengthOf(sent, 2)
    }),
  )

  it.effect('keeps the visit it records as DomVisit reads it, and reads back only that', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<p>x</p>'
      const { start } = recorder({ build: 'b-2' })
      yield* start
      const text = sessionStorage.getItem(DOM_VISIT_KEY)
      const visit = visit_kept(text)
      assert.isTrue(Option.isSome(visit))
      assert.isTrue(Schema.is(DomVisit)(Option.getOrUndefined(visit)))
      assert.strictEqual(Option.getOrUndefined(visit)?.head.build, 'b-2')
    }).pipe(Effect.scoped),
  )

  it.effect('record_page records until it is interrupted', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<p>x</p>'
      const seams = Layer.mergeAll(
        sample_seams(),
        Layer.succeed(ReplayShare, { now: () => ({ _tag: 'Shared', id: ID, started: 1_000 }), heard: () => () => {} }),
      )
      const fiber = yield* record_page({ now: () => 2_000 }).pipe(Effect.provide(seams), Effect.forkChild)
      yield* Effect.yieldNow
      assert.isTrue(Option.isSome(visit_kept(sessionStorage.getItem(DOM_VISIT_KEY))))
      assert.isUndefined(fiber.pollUnsafe())
      yield* Fiber.interrupt(fiber)
    }),
  )
})

describe('the visit a tab kept (visit_kept)', () => {
  const head = { started: 5, last: 9, format: 'rrweb', pages: ['/a', 7, '/b'], referrer: 'r'.repeat(100), build: 'b' }
  const json = (value: object) => JSON.stringify(value)

  it('reads what the recorder wrote, field by field, and nothing else', () => {
    const read = visit_kept(json({ id: ID, seq: 2, proved: true, head: { ...head, events: 4, extra: 'x' }, extra: 1 }))
    assert.isTrue(Option.isSome(read))
    const visit = Option.getOrThrow(read)
    assert.isTrue(Schema.is(DomVisit)(visit))
    assert.deepStrictEqual(visit.head.pages, ['/a', '/b'])
    assert.lengthOf(visit.head.referrer, 80)
    assert.strictEqual(visit.head.events, 4)
    assert.strictEqual(visit.head.opened, 0)
    assert.notProperty(visit.head, 'extra')
  })

  it('refuses one that is not the recorder’s: no id, a bad count, another format, not JSON', () => {
    for (const text of [
      null,
      'not json',
      'null',
      json({ seq: 0, head }),
      json({ id: 'x', seq: 0, head }),
      json({ id: ID, seq: -1, head }),
      json({ id: ID, seq: 1.5, head }),
      json({ id: ID, seq: 0, head: { ...head, format: 'tt1' } }),
      json({ id: ID, seq: 0, head: { ...head, started: '5' } }),
      json({ id: ID, seq: 0 }),
    ])
      assert.isTrue(Option.isNone(visit_kept(text)), String(text))
    assert.isFalse(Option.getOrThrow(visit_kept(json({ id: ID, seq: 0, proved: 'yes', head }))).proved)
  })

  it('reads the recorder’s options as a Schema: a fetch, a test of a person and a clock are functions', () => {
    assert.isTrue(Schema.is(DomOptions)({ build: 'b', fetch: () => Promise.resolve(new Response()), now: () => 1 }))
    assert.isFalse(Schema.is(DomOptions)({ now: 1 }))
  })
})
