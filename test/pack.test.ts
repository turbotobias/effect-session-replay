/**
 * A chunk's gzip (`src/record-dom/pack.ts`): small ones on the page's own thread, big ones by the
 * worker, and by the page again where it is refused, which the tab remembers.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, afterEach, assert, beforeAll, describe, it, vi } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import { gunzipSync, gzipSync } from 'node:zlib'

import { WORKER_CHARS, packer } from '../src/record-dom/pack'
import { Packs } from '../src/record-dom/pack.machine'

const { ANSWER_MS, REST_MS } = Packs.shape.constants
const SMALL = 'a few words'
const BIG = 'a page '.repeat(WORKER_CHARS)
const words = (bytes: ArrayBuffer) => gunzipSync(new Uint8Array(bytes)).toString()
const packed = (pack: ReturnType<typeof packer>, text: string) => Effect.promise(() => pack(text)).pipe(Effect.map(words))

/** The browser's worker in this test's place: what was asked of each, and whether it was ended. */
const workers = new Array<{ readonly asked: Array<number>; ended: boolean }>()
/** How a page lets a worker be: it answers, it is refused as it is made, or as it loads, or nothing is heard of it. */
type TPolicy = 'allowed' | 'refused' | 'refused as it loads' | 'silent'
const stubbed = (policy: TPolicy) => {
  class Stub {
    readonly said = { asked: new Array<number>(), ended: false }
    onmessage: ((event: { readonly data: ArrayBuffer }) => void) | null = null
    onerror: ((event: Event) => void) | null = null
    constructor() {
      if (policy === 'refused') throw new DOMException('worker-src', 'SecurityError')
      workers.push(this.said)
    }
    postMessage(text: string) {
      this.said.asked.push(text.length)
      if (policy === 'silent') return
      queueMicrotask(() => {
        if (policy === 'allowed') this.onmessage?.({ data: new Uint8Array(gzipSync(text)).buffer })
        else this.onerror?.(new Event('error', { cancelable: true }))
      })
    }
    terminate() {
      this.said.ended = true
    }
  }
  vi.stubGlobal('Worker', Stub)
}

beforeAll(() => {
  GlobalRegistrator.register({ url: 'https://sample.test/' })
})
afterAll(() => GlobalRegistrator.unregister())
afterEach(() => {
  workers.splice(0)
  sessionStorage.clear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/** What waits, and the time it waits for, moved by the test. */
const time_faked = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })

describe('a chunk gzipped', () => {
  it.live('on the page’s own thread when it is small, or when the recorder is told so', () =>
    Effect.gen(function* () {
      stubbed('allowed')
      const small = yield* packed(packer(true), SMALL)
      const told = yield* packed(packer(false), BIG)
      assert.deepStrictEqual([small, told], [SMALL, BIG])
      assert.lengthOf(workers, 0)
    }),
  )

  it.live('by one worker when it is big, each in turn, the worker ended once it rests', () =>
    Effect.gen(function* () {
      stubbed('allowed')
      time_faked()
      const pack = packer(true)
      const both = yield* Effect.all([packed(pack, BIG), packed(pack, `${BIG}!`)], { concurrency: 'unbounded' })
      assert.deepStrictEqual(both, [BIG, `${BIG}!`])
      assert.deepStrictEqual(workers, [{ asked: [BIG.length, BIG.length + 1], ended: false }])
      vi.advanceTimersByTime(REST_MS)
      assert.isTrue(workers[0]?.ended)
      const next = yield* packed(pack, BIG)
      assert.strictEqual(next, BIG)
      assert.lengthOf(workers, 2, 'another, for the next')
    }),
  )

  it.live('by the page where its policy refuses a worker, asked once a tab', () =>
    Effect.gen(function* () {
      for (const policy of ['refused', 'refused as it loads'] as const) {
        sessionStorage.clear()
        stubbed(policy)
        const pack = packer(true)
        const first = yield* packed(pack, BIG)
        stubbed('allowed')
        workers.splice(0)
        const second = yield* packed(pack, BIG)
        const next_page = yield* packed(packer(true), BIG)
        assert.deepStrictEqual([first, second, next_page], [BIG, BIG, BIG], policy)
        assert.lengthOf(workers, 0, policy)
      }
    }),
  )

  it.live('by the page when its worker says nothing in time, and by another worker the next time', () =>
    Effect.gen(function* () {
      stubbed('silent')
      time_faked()
      const pack = packer(true)
      const waited = pack(BIG)
      yield* Effect.promise(() => vi.advanceTimersByTimeAsync(ANSWER_MS))
      const by_page = yield* Effect.promise(() => waited)
      assert.strictEqual(words(by_page), BIG)
      assert.isTrue(workers[0]?.ended, 'the one that said nothing')
      stubbed('allowed')
      const next = yield* packed(pack, BIG)
      assert.strictEqual(next, BIG)
      assert.lengthOf(workers, 2, 'silence is no refusal: a page asleep hears nothing either')
      yield* packed(packer(true), BIG)
      assert.lengthOf(workers, 3, 'nor does the tab remember one')
    }),
  )
})
