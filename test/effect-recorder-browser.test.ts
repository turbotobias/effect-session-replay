/**
 * `record()` and `recording()` (`effect-session-replay`, `src/browser`): nothing on a server, a tab
 * the gate turns away done at once, a tab it records recorded until its answer stops it, and the
 * options as their Schema reads them (`RecordOptions`).
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, assert, beforeAll, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

import { DOM_VISIT_KEY, visit_kept } from '../src/record-dom'
import { RecordOptions } from '../src/record-dom/shapes'
import { record, recording } from '../src/browser'

const wait = (ms: number) => Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, ms)))

/** The visit the recorder keeps in the tab, once it has begun one; two seconds at most. */
const kept_visit = Effect.promise(async () => {
  for (let waited = 0; waited < 2_000; waited += 10) {
    const visit = visit_kept(sessionStorage.getItem(DOM_VISIT_KEY))
    if (Option.isSome(visit)) return visit
    await new Promise<void>((resolve) => setTimeout(resolve, 10))
  }
  return Option.none()
})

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
      assert.isTrue(Option.isSome(yield* recording().pipe(Effect.timeoutOption('1 second'))))
      document.cookie = 'replay=off; path=/'
      assert.isTrue(Option.isSome(yield* recording({ cookie: 'replay' }).pipe(Effect.timeoutOption('1 second'))))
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
      const visit = yield* kept_visit
      assert.strictEqual(Option.getOrUndefined(visit)?.head.build, 'b-1')
      assert.isFalse(Option.getOrUndefined(visit)?.proved, 'held until a person touches it')
      assert.isUndefined(fiber.pollUnsafe(), 'still recording')
      yield* Fiber.interrupt(fiber)
      document.cookie = 'rp_test=; max-age=0; path=/'
    }),
  )

  it.live('record() starts it with no Effect of the page’s own, and its answer stops it', () =>
    Effect.gen(function* () {
      sessionStorage.clear()
      document.cookie = 'rp_plain=probe; path=/'
      const stop = record({ cookie: 'rp_plain', private: /^\/account/, tags: { plan: 'free' } })
      assert.isTrue(Option.isSome(yield* kept_visit))
      stop()
      stop()
      yield* wait(20)
      document.cookie = 'rp_plain=; max-age=0; path=/'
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
