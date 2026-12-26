/**
 * Effect UI's recorder on Effect's clock (`src/record`): its ten-second beat, the window's size said
 * once it rests, what is gathered sent as the Scope closes, `recorded` handing the page its log, the
 * browser's tab on `Clock`, what the browser says of itself, and the options and failures as Schemas.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { MessageLog } from '@effect/ui'
import { afterAll, afterEach, assert, beforeAll, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import * as Scope from 'effect/Scope'
import { TestClock } from 'effect/testing'

import { LogChunkJson } from '../src/domain/log'
import { HEAD_HEADER, ReplayHead } from '../src/domain/shape'
import {
  ErrorReplaySend,
  FLUSH_MS,
  RecorderOptions,
  browser_said,
  browser_tab,
  recorded,
  start_recording,
  type TTabWindow,
} from '../src/record'
import { ReplayIdentity } from '../src/seams'
import { sample_seams } from '../src/testing'
import { fake_worker, gunzip, kept_log, until, type TAnswer } from './recorders'

const decode_chunk = Schema.decodeEffect(LogChunkJson)
const decode_head = Schema.decodeUnknownEffect(Schema.fromJsonString(ReplayHead))

/** The Worker, faked: each chunk, its head and what it carries, read back as the Worker reads them. */
const worker = (answer?: () => TAnswer) => {
  const { sent, layer } = fake_worker(answer)
  const chunks = () => Arr.filter(sent, ({ url }) => /^\/api\/replay\/[0-9a-f]{32}\/\d+$/.test(url.pathname))
  /** The first chunk, once it came: a gzip is off the test's clock. */
  const first = Effect.gen(function* () {
    yield* until(() => chunks().length > 0)
    const [came] = chunks()
    if (came === undefined) return assert.fail('no chunk')
    const head = yield* decode_head(came.headers[HEAD_HEADER])
    const text = yield* gunzip(came.body)
    const chunk = yield* decode_chunk(text)
    return { path: came.url.pathname, head, chunk }
  })
  /** The number of each chunk, in the order they came. */
  const numbers = () => Arr.map(chunks(), ({ url }) => Number(url.pathname.replace(/^.*\//, '')))
  const forgets = () => Arr.filter(sent, ({ url }) => url.pathname.endsWith('/forget')).length
  return { sent, layer, first, count: () => chunks().length, numbers, forgets }
}

const tab_of = () => {
  const state = { now: 1_000_000, path: '/oslo/marathon' }
  const tab: TTabWindow = { window, document, now: () => state.now, path: () => state.path }
  return { state, tab }
}

const seams = sample_seams()

beforeAll(() => {
  GlobalRegistrator.register({ url: 'https://sample.test/oslo/marathon', width: 390, height: 844 })
})
afterAll(() => GlobalRegistrator.unregister())
afterEach(() => sessionStorage.clear())

describe('the recorder, on Effect’s clock', () => {
  it.effect('sends the first chunk at ten seconds of its clock, and not before', () => {
    const fake = worker()
    return Effect.gen(function* () {
      const { tab } = tab_of()
      const recording = yield* start_recording({ tab, build: 'b-1' }).pipe(Effect.provide(seams))
      assert.deepStrictEqual(recording.pending(), { frames: 0, side: 3 }, 'the page, its size and its scroll')
      yield* TestClock.adjust(FLUSH_MS - 1)
      assert.strictEqual(fake.count(), 0)
      yield* TestClock.adjust(1)
      const first = yield* fake.first
      assert.match(first.path, /\/0$/)
      assert.strictEqual(first.head.build, 'b-1')
      assert.deepStrictEqual(
        Arr.map(first.chunk.side, (item) => item._tag),
        ['Page', 'Viewport', 'Scroll'],
      )
    }).pipe(Effect.scoped, Effect.provide(fake.layer))
  })

  it.effect('says the window’s size once it has kept it a quarter of a second', () => {
    const fake = worker()
    return Effect.gen(function* () {
      const { tab } = tab_of()
      const recording = yield* start_recording({ tab }).pipe(Effect.provide(seams))
      const before = recording.pending().side
      window.dispatchEvent(new Event('resize'))
      yield* TestClock.adjust(200)
      window.dispatchEvent(new Event('resize'))
      yield* TestClock.adjust(200)
      assert.strictEqual(recording.pending().side, before, 'still resizing')
      yield* TestClock.adjust(50)
      assert.strictEqual(recording.pending().side, before + 1, 'once')
    }).pipe(Effect.scoped, Effect.provide(fake.layer))
  })

  it.effect('says where the page came to rest when it scrolls faster than its rate', () => {
    const fake = worker()
    return Effect.gen(function* () {
      const { state, tab } = tab_of()
      const recording = yield* start_recording({ tab }).pipe(Effect.provide(seams))
      const before = recording.pending().side
      state.now += 1_000
      window.dispatchEvent(new Event('scroll'))
      window.dispatchEvent(new Event('scroll'))
      window.dispatchEvent(new Event('scroll'))
      assert.strictEqual(recording.pending().side, before + 1, 'the first at once')
      state.now += 1_000
      yield* TestClock.adjust(1_000)
      assert.strictEqual(recording.pending().side, before + 2, 'and where it rested')
    }).pipe(Effect.scoped, Effect.provide(fake.layer))
  })

  it.effect('sends what is gathered as its Scope closes, and hears nothing after', () => {
    const fake = worker()
    return Effect.gen(function* () {
      const { tab } = tab_of()
      const scope = yield* Scope.make()
      const recording = yield* start_recording({ tab }).pipe(Effect.provide(seams), Scope.provide(scope))
      yield* Scope.close(scope, Exit.void)
      yield* until(() => fake.count() > 0)
      assert.strictEqual(fake.count(), 1)
      window.dispatchEvent(new PointerEvent('pointerdown', { clientX: 1, clientY: 1 }))
      assert.deepStrictEqual(recording.pending(), { frames: 0, side: 0 })
    }).pipe(Effect.provide(fake.layer))
  })
})

describe('a page going while a chunk is on its way', () => {
  it.effect('sends what it gathered since once that one has landed', () => {
    const fake = worker()
    return Effect.gen(function* () {
      const { tab } = tab_of()
      const scope = yield* Scope.make()
      const recording = yield* start_recording({ tab }).pipe(Effect.provide(seams), Scope.provide(scope))
      yield* Effect.forkScoped(recording.flush(false), { startImmediately: true })
      assert.strictEqual(fake.count(), 0, 'still being gzipped')
      window.dispatchEvent(new PointerEvent('pointerdown', { clientX: 7, clientY: 8 }))
      yield* Scope.close(scope, Exit.void)
      yield* until(() => fake.count() > 1)
      const texts = yield* Effect.forEach(fake.sent, (each) => gunzip(each.body), { concurrency: 1 })
      assert.deepStrictEqual(Arr.map(texts, (text) => text.includes('"Press"')), [false, true])
    }).pipe(Effect.scoped, Effect.provide(fake.layer))
  })
})

const press = () => window.dispatchEvent(new PointerEvent('pointerdown', { clientX: 7, clientY: 8 }))
const texts_of = (sent: ReturnType<typeof fake_worker>['sent']) => Effect.forEach(sent, (each) => gunzip(each.body), { concurrency: 1 })

describe('a page going while its own beat’s chunk is on its way', () => {
  it.effect('loses neither that chunk nor what it gathered since', () => {
    const fake = worker()
    return Effect.gen(function* () {
      const { tab } = tab_of()
      const scope = yield* Scope.make()
      yield* start_recording({ tab }).pipe(Effect.provide(seams), Scope.provide(scope))
      yield* TestClock.adjust(FLUSH_MS)
      assert.strictEqual(fake.count(), 0, 'still being gzipped')
      press()
      yield* Scope.close(scope, Exit.void)
      yield* until(() => fake.count() > 1)
      const texts = yield* texts_of(fake.sent)
      assert.deepStrictEqual(Arr.map(texts, (text) => text.includes('"Press"')), [false, true])
      assert.deepStrictEqual(fake.numbers(), [0, 1])
    }).pipe(Effect.scoped, Effect.provide(fake.layer))
  })
})

describe('a chunk’s number', () => {
  it.effect('is never the next page’s too, when this one went before it heard its chunk had landed', () => {
    const fake = worker(() => 'waits')
    return Effect.gen(function* () {
      const { tab } = tab_of()
      const one = yield* start_recording({ tab }).pipe(Effect.provide(seams))
      yield* Effect.forkScoped(one.flush(true), { startImmediately: true })
      yield* until(() => fake.count() === 1)
      const two = yield* start_recording({ tab }).pipe(Effect.provide(seams))
      yield* Effect.forkScoped(two.flush(false), { startImmediately: true })
      yield* until(() => fake.count() === 2)
      assert.deepStrictEqual(fake.numbers(), [0, 1])
    }).pipe(Effect.scoped, Effect.provide(fake.layer))
  })

  it.effect('is never one another page has used, once this one is back from the back-forward cache', () => {
    const fake = worker()
    return Effect.gen(function* () {
      const { tab } = tab_of()
      const one = yield* start_recording({ tab }).pipe(Effect.provide(seams))
      yield* one.flush(true)
      const two = yield* start_recording({ tab }).pipe(Effect.provide(seams), Effect.scoped)
      yield* until(() => fake.count() === 2)
      assert.strictEqual(two.pending().side, 0)
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
      press()
      yield* one.flush(false)
      assert.deepStrictEqual(fake.numbers(), [0, 1, 2])
      const [, , last = ''] = yield* texts_of(fake.sent)
      assert.include(last, '"Page"', 'and it says which page they are on again')
    }).pipe(Effect.scoped, Effect.provide(fake.layer))
  })
})

describe('what did not reach the Worker', () => {
  it.effect('says which chunk it refused, keeps what it held, and sends it again', () => {
    const answers = { status: 503 }
    const fake = worker(() => answers.status)
    const log = kept_log()
    return Effect.gen(function* () {
      const { tab } = tab_of()
      const recording = yield* start_recording({ tab }).pipe(Effect.provide(seams))
      yield* recording.flush(false)
      const [, error] = log.said
      assert.instanceOf(error, ErrorReplaySend)
      assert.deepInclude(error, { reason: 'status 503', seq: 0 })
      assert.strictEqual(recording.pending().side, 3, 'kept')
      answers.status = 204
      yield* recording.flush(false)
      assert.strictEqual(fake.count(), 2)
      assert.strictEqual(recording.pending().side, 0)
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(fake.layer, log.layer)))
  })

  it.effect('says an owner’s visit it could not delete: which, and why', () => {
    const answers = { status: 204 }
    const fake = worker(() => answers.status)
    const log = kept_log()
    return Effect.gen(function* () {
      const { tab } = tab_of()
      const recording = yield* start_recording({ tab }).pipe(Effect.provide(seams))
      yield* recording.flush(false)
      const { path } = yield* fake.first
      answers.status = 500
      recording.told(true)
      yield* until(() => log.said.length > 0)
      const [said, error] = log.said
      assert.strictEqual(said, 'replay: the owner’s visit was not deleted')
      assert.instanceOf(error, ErrorReplaySend)
      assert.strictEqual(error.reason, 'status 500')
      assert.include(path, error.visit ?? 'none')
      document.cookie = 'sample_replay=; Max-Age=0; Path=/'
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(fake.layer, log.layer)))
  })
})

describe('the owner’s visit', () => {
  const tidy = Effect.addFinalizer(() => Effect.sync(() => void (document.cookie = 'sample_replay=; Max-Age=0; Path=/')))

  it.effect('is deleted when all the tab knows of its first chunk is that nothing answered', () => {
    const answers: { now: TAnswer } = { now: 'lost' }
    const fake = worker(() => answers.now)
    const log = kept_log()
    return Effect.gen(function* () {
      yield* tidy
      const { tab } = tab_of()
      const recording = yield* start_recording({ tab }).pipe(Effect.provide(seams))
      yield* recording.flush(false)
      assert.strictEqual(fake.count(), 1, 'it may have landed')
      answers.now = 204
      recording.told(true)
      yield* until(() => fake.forgets() > 0)
      assert.strictEqual(fake.forgets(), 1)
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(fake.layer, log.layer)))
  })

  it.effect('is deleted, and their browser marked, when sending had been given up before they signed in', () => {
    const answers: { now: TAnswer } = { now: 204 }
    const fake = worker(() => answers.now)
    const log = kept_log()
    return Effect.gen(function* () {
      yield* tidy
      const { tab } = tab_of()
      const recording = yield* start_recording({ tab }).pipe(Effect.provide(seams))
      yield* recording.flush(false)
      answers.now = 503
      press()
      yield* recording.flush(false)
      yield* recording.flush(false)
      yield* recording.flush(false)
      assert.deepStrictEqual(recording.pending(), { frames: 0, side: 0 }, 'given up')
      answers.now = 204
      recording.told(true)
      yield* until(() => fake.forgets() > 0)
      assert.include(document.cookie, 'sample_replay=off')
      assert.strictEqual(fake.forgets(), 1)
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(fake.layer, log.layer)))
  })
})

describe('recorded', () => {
  it.effect('hands the page the recording’s log and its ear for who signed in', () => {
    const fake = worker()
    return Effect.gen(function* () {
      const { tab } = tab_of()
      const mount = Effect.gen(function* () {
        const log = yield* MessageLog.MessageLog
        const identity = yield* ReplayIdentity
        identity.told(false)
        return log.enabled
      })
      const enabled = yield* recorded(mount, { tab }).pipe(Effect.provide(seams))
      assert.isTrue(enabled)
      yield* TestClock.adjust(FLUSH_MS)
      const first = yield* fake.first
      assert.isTrue(first.head.signed_in)
    }).pipe(Effect.scoped, Effect.provide(fake.layer))
  })
})

describe('the tab and what it says', () => {
  it.effect('reads the time from Effect’s clock', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(7_000)
      const clock = yield* Clock.Clock
      const tab = browser_tab(() => '/here', clock)
      assert.strictEqual(tab.now(), 7_000)
      assert.strictEqual(tab.path(), '/here')
      assert.strictEqual(tab.window, window)
    }),
  )

  it('says what the browser says of itself, each part alone', () => {
    const said = browser_said()
    assert.isString(said.language)
    assert.isString(said.time_zone)
    assert.strictEqual(said.search, '')
    assert.isBoolean(said.standalone)
  })

  it('reads its options and its failures as Schemas', () => {
    const { tab } = tab_of()
    assert.isTrue(Schema.is(RecorderOptions)({ tab, build: 'b', visit_key: 'k' }))
    assert.isTrue(Schema.is(RecorderOptions)({}))
    assert.isFalse(Schema.is(RecorderOptions)({ tab: { window, document } }))
    assert.strictEqual(ErrorReplaySend.make({ reason: 'status 503' }).reason, 'status 503')
    assert.isTrue(Schema.is(ErrorReplaySend)(ErrorReplaySend.make({ reason: 'gzip' })))
  })
})
