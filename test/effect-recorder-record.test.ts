/**
 * Effect UI's recorder on Effect's clock (`src/record`): its ten-second beat, the window's size said
 * once it rests, what is gathered sent as the Scope closes, `recorded` handing the page its log, the
 * browser's tab on `Clock`, what the browser says of itself, and the options and failures as Schemas.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { MessageLog } from '@effect/ui'
import { afterAll, afterEach, assert, beforeAll, describe, it } from '@effect/vitest'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import * as Scope from 'effect/Scope'
import { HttpClient, HttpClientResponse } from 'effect/http'
import { TestClock } from 'effect/testing'

import { LogChunkJson, type TLogChunk } from '../src/domain/log'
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

type TChunk = { readonly path: string; readonly head: typeof ReplayHead.Type; readonly chunk: TLogChunk }

const decode_chunk = Schema.decodeUnknownSync(LogChunkJson)
const decode_head = Schema.decodeUnknownSync(Schema.fromJsonString(ReplayHead))

/** The Worker, faked: each chunk, its head and what it carries, read back as the Worker reads them. */
const worker = () => {
  const chunks: Array<Promise<TChunk>> = []
  const layer = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request, url) =>
      Effect.sync(() => {
        const body = request.body._tag === 'Uint8Array' ? request.body.body : new Uint8Array(0)
        if (/^\/api\/replay\/[0-9a-f]{32}\/\d+$/.test(url.pathname))
          chunks.push(
            new Response(new Blob([new Uint8Array(body)]).stream().pipeThrough(new DecompressionStream('gzip')))
              .text()
              .then((text) => ({ path: url.pathname, head: decode_head(request.headers[HEAD_HEADER]), chunk: decode_chunk(text) })),
          )
        return HttpClientResponse.fromWeb(request, new Response(null, { status: 204 }))
      }),
    ),
  )
  return { layer, count: () => chunks.length, chunks: Effect.promise(() => Promise.all(chunks)) }
}

/** Until `count` chunks came, or two seconds of real time: a gzip is off the test's clock. */
const until_sent = (count: () => number, at_least: number) =>
  Effect.promise(async () => {
    for (let waited = 0; count() < at_least && waited < 2_000; waited += 5)
      await new Promise<void>((resolve) => setTimeout(resolve, 5))
  })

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
      yield* until_sent(fake.count, 1)
      const [first] = yield* fake.chunks
      assert.match(first?.path ?? '', /\/0$/)
      assert.strictEqual(first?.head.build, 'b-1')
      assert.deepStrictEqual(
        first?.chunk.side.map((item) => item._tag),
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
      yield* until_sent(fake.count, 1)
      assert.strictEqual(fake.count(), 1)
      window.dispatchEvent(new PointerEvent('pointerdown', { clientX: 1, clientY: 1 }))
      assert.deepStrictEqual(recording.pending(), { frames: 0, side: 0 })
    }).pipe(Effect.provide(fake.layer))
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
      assert.isTrue(yield* recorded(mount, { tab }).pipe(Effect.provide(seams)))
      yield* TestClock.adjust(FLUSH_MS)
      yield* until_sent(fake.count, 1)
      const [first] = yield* fake.chunks
      assert.isTrue(first?.head.signed_in)
    }).pipe(Effect.scoped, Effect.provide(fake.layer))
  })
})

describe('the tab and what it says', () => {
  it.effect('reads the time from Effect’s clock', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(7_000)
      const tab = browser_tab(() => '/here', yield* Clock.Clock)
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
    assert.strictEqual(new ErrorReplaySend({ reason: 'status 503' }).reason, 'status 503')
    assert.isTrue(Schema.is(ErrorReplaySend)(new ErrorReplaySend({ reason: 'gzip' })))
  })
})
