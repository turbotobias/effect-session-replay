/**
 * `record()` and `recording()` (`effect-session-replay`, `src/browser`): nothing on a server, a tab
 * the gate turns away done at once, a tab it records recorded until its answer stops it, and the
 * options as their Schema reads them (`RecordOptions`).
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, assert, beforeAll, describe, it, vi } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

import { DOM_VISIT_KEY, visit_kept } from '../src/record-dom'
import { RecordOptions } from '../src/record-dom/shapes'
import { record, recording } from '../src/browser'
import { kept_log, until, wait } from './recorders'

/** The visit the recorder keeps in the tab. */
const visit_now = () => visit_kept(sessionStorage.getItem(DOM_VISIT_KEY))
/** The same, once it has begun one. */
const begun = Effect.map(until(() => Option.isSome(visit_now())), visit_now)

describe('recording, on a server', () => {
  it.live('does nothing where there is no document', () =>
    Effect.gen(function* () {
      assert.isUndefined(globalThis.document)
      const done = yield* recording().pipe(Effect.timeoutOption('1 second'))
      assert.isTrue(Option.isSome(done))
    }),
  )
})

describe('recording, in a tab', () => {
  beforeAll(() => {
    GlobalRegistrator.register({ url: 'https://sample.test/menu', width: 390, height: 844 })
  })
  afterAll(() => GlobalRegistrator.unregister())

  it.live('is done at once for a tab the gate turns away: a machine, the owner', () =>
    Effect.gen(function* () {
      sessionStorage.clear()
      // happy-dom says so in its user agent: a machine.
      const machine = yield* recording().pipe(Effect.timeoutOption('1 second'))
      assert.isTrue(Option.isSome(machine))
      document.cookie = 'replay=off; path=/'
      const owner = yield* recording({ cookie: 'replay' }).pipe(Effect.timeoutOption('1 second'))
      assert.isTrue(Option.isSome(owner))
      document.cookie = 'replay=; max-age=0; path=/'
      assert.isNull(sessionStorage.getItem(DOM_VISIT_KEY), 'nothing begun')
    }),
  )

  it.live('records a tab the gate lets through until it is interrupted, with the build said', () =>
    Effect.gen(function* () {
      sessionStorage.clear()
      // The probe's cookie lets a machine through, as the nightly probe records itself.
      document.cookie = 'rp_test=probe; path=/'
      document.body.innerHTML = '<p>The menu</p>'
      const fiber = yield* recording({ cookie: 'rp_test', build: 'b-1', tags: () => ({ plan: 'pro' }) }).pipe(Effect.forkChild)
      const visit = yield* begun
      assert.strictEqual(Option.getOrUndefined(visit)?.head.build, 'b-1')
      assert.isFalse(Option.getOrUndefined(visit)?.proved, 'held until a person touches it')
      assert.isUndefined(fiber.pollUnsafe(), 'still recording')
      yield* Fiber.interrupt(fiber)
      document.cookie = 'rp_test=; max-age=0; path=/'
    }),
  )

  it.live('says a recorder that did not load, and never fails the page’s own Effect', () => {
    const log = kept_log()
    return Effect.gen(function* () {
      document.cookie = 'rp_gone=probe; path=/'
      vi.resetModules()
      vi.doMock('../src/record-dom', () => assert.fail('the build is gone'))
      const again = yield* Effect.promise(() => import('../src/browser'))
      yield* again.recording({ cookie: 'rp_gone' })
      const [said, error] = log.said
      assert.strictEqual(said, 'replay: this page is not recorded')
      assert.instanceOf(error, again.ErrorReplayLoad)
      vi.doUnmock('../src/record-dom')
      document.cookie = 'rp_gone=; max-age=0; path=/'
    }).pipe(Effect.provide(log.layer))
  })

  it.live('record() starts it with no Effect of the page’s own, and its answer stops it', () =>
    Effect.gen(function* () {
      sessionStorage.clear()
      document.cookie = 'rp_plain=probe; path=/'
      const stop = record({ cookie: 'rp_plain', private: /^\/account/, tags: { plan: 'free' } })
      const visit = yield* begun
      assert.isTrue(Option.isSome(visit))
      stop()
      stop()
      yield* wait(20)
      document.cookie = 'rp_plain=; max-age=0; path=/'
    }),
  )

  it.live('record() stopped before its recorder has loaded records nothing', () =>
    Effect.gen(function* () {
      sessionStorage.clear()
      document.cookie = 'rp_early=probe; path=/'
      record({ cookie: 'rp_early' })()
      yield* Effect.promise(() => import('../src/record-dom/engine'))
      yield* wait(20)
      assert.isNull(sessionStorage.getItem(DOM_VISIT_KEY))
      document.cookie = 'rp_early=; max-age=0; path=/'
    }),
  )

  it.live('record() says a page it could not capture, with the selector at fault, and throws nothing', () =>
    Effect.gen(function* () {
      sessionStorage.clear()
      document.cookie = 'rp_mask=probe; path=/'
      const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const stop = record({ cookie: 'rp_mask', mask: '[' })
      yield* until(() => warned.mock.calls.length > 0)
      const [said, why] = warned.mock.calls[0] ?? []
      assert.strictEqual(said, 'replay: this page is not recorded')
      assert.propertyVal(why, 'personal', '[')
      stop()
      warned.mockRestore()
      document.cookie = 'rp_mask=; max-age=0; path=/'
    }),
  )
})

describe('what record() can be told (RecordOptions)', () => {
  const decode = Schema.decodeUnknownOption(RecordOptions)

  it('reads every option a page may give, and refuses an endpoint that is not a path', () => {
    assert.isTrue(Option.isSome(decode({})))
    assert.isTrue(
      Option.isSome(
        decode({ endpoint: '/api', private: /^\/account/, cookie: 'replay', mask: '.me', block: '.chat', build: 'b', tags: { a: 'b' } }),
      ),
    )
    assert.isTrue(Option.isSome(decode({ endpoint: '', tags: () => ({ a: 'b' }) })))
    assert.isTrue(Option.isNone(decode({ endpoint: 'api' })))
    assert.isTrue(Option.isNone(decode({ private: '/account' })))
    assert.isTrue(Option.isNone(decode({ tags: { a: 1 } })))
  })
})
