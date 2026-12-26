/**
 * The page's canvases taken (`src/canvas/take.ts`), on a clock of the test's own: a browser whose pictures are words, so a
 * frame's bytes say what was drawn. When a frame goes, how many follow the last drawing, when an encoder is made and let go,
 * and what a canvas shows after it was off the page, or was left alone for a while. In a real browser: `canvas.test.ts`.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, afterEach, assert, beforeAll, beforeEach, describe, it, vi } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import { Base64 } from 'effect/encoding'
import * as Result from 'effect/Result'

import { take_canvases } from '../src/canvas/take'
import { wait } from './recorders'

/* ── A browser that draws words ──────────────────────────────────────────── */

const clock = { now: 0 }
const timers: Array<{ readonly at: number; readonly ring: () => void }> = []
const later = (ms: number, ring: () => void) => void timers.push({ at: clock.now + ms, ring })
/** `ms` go by: each timer at its time, and what the page does after it. */
const goes = Effect.fnUntraced(function* (ms: number) {
  const till = clock.now + ms
  yield* wait(0)
  for (;;) {
    const next = Arr.reduce(timers, undefined, (first: (typeof timers)[number] | undefined, one) => (one.at <= till && (first === undefined || one.at < first.at) ? one : first))
    if (next === undefined) break
    timers.splice(timers.indexOf(next), 1)
    clock.now = Math.max(clock.now, next.at)
    // What WebGL drew is gone once the browser has shown it.
    for (const { canvas } of drawn_by_gl) shows.delete(canvas)
    next.ring()
    yield* wait(0)
  }
  clock.now = till
})

/** What each canvas shows, a word; and how long copying one takes. */
const shows = new WeakMap<object, string>()
const copying = { ms: 0 }
const encoders: Array<Encoder> = []
/** What the encoder does with the next frames: it fails, as often as this. */
const fails = { left: 0 }
const drawn_by_gl: Array<Gl> = []

class Pen {
  readonly canvas: HTMLCanvasElement
  fillStyle = ''
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
  }
  fillRect() {
    shows.set(this.canvas, this.fillStyle)
  }
}
class Gl {
  readonly canvas: HTMLCanvasElement
  colour = ''
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
  }
  clear() {
    shows.set(this.canvas, this.colour)
  }
  drawArrays() {}
}
class Offscreen {
  width = 0
  height = 0
  getContext() {
    return {
      clearRect: () => shows.delete(this),
      fillRect: () => {},
      drawImage: (from: object) => {
        clock.now += copying.ms
        shows.set(this, shows.get(from) ?? '')
      },
      getImageData: () => ({ data: [(shows.get(this) ?? '') === '' ? 0 : 255] }),
    }
  }
}
class Frame {
  readonly bytes: Uint8Array
  constructor(copy: object) {
    const word = shows.get(copy) ?? ''
    if (word === 'another site’s') throw new DOMException('tainted', 'SecurityError')
    this.bytes = new TextEncoder().encode(word)
  }
  close() {}
}
type TChunk = { readonly type: 'key' | 'delta'; readonly byteLength: number; readonly copyTo: (into: Uint8Array) => void }
class Encoder {
  static isConfigSupported = () => Promise.resolve({ supported: true })
  state: 'configured' | 'closed' = 'configured'
  encodeQueueSize = 0
  readonly how: { readonly output: (chunk: TChunk) => void; readonly error: (cause: DOMException) => void }
  constructor(how: Encoder['how']) {
    this.how = how
    encoders.push(this)
  }
  configure() {}
  encode({ bytes }: Frame, { keyFrame }: { readonly keyFrame: boolean }) {
    later(1, () => {
      if (this.state === 'closed') return
      if (fails.left > 0) {
        fails.left -= 1
        this.state = 'closed'
        return this.how.error(new DOMException('it broke', 'EncodingError'))
      }
      this.how.output({ type: keyFrame ? 'key' : 'delta', byteLength: bytes.length, copyTo: (into) => into.set(bytes) })
    })
  }
  close() {
    this.state = 'closed'
  }
}

const pens = new WeakMap<object, Pen>()
/** A canvas's own pen: asked for again, the same. One a worker draws on has none, and says so. */
const pen_of = (canvas: HTMLCanvasElement): Pen => {
  const pen = pens.get(canvas) ?? new Pen(canvas)
  pens.set(canvas, pen)
  return pen
}

beforeAll(() => {
  GlobalRegistrator.register({ url: 'https://sample.test/' })
  // oxlint-disable-next-line typescript/unbound-method -- the browser's own: called as `getContext.call(this, …)`
  const { getContext } = HTMLCanvasElement.prototype
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value(this: HTMLCanvasElement) {
      getContext.call(this, '2d')
      return pen_of(this)
    },
  })
  vi.stubGlobal('VideoEncoder', Encoder)
  vi.stubGlobal('VideoFrame', Frame)
  vi.stubGlobal('OffscreenCanvas', Offscreen)
  vi.stubGlobal('CanvasRenderingContext2D', Pen)
  vi.stubGlobal('WebGLRenderingContext', Gl)
})
afterAll(() => {
  vi.unstubAllGlobals()
  return GlobalRegistrator.unregister()
})
beforeEach(() => {
  clock.now = 10_000
  copying.ms = fails.left = 0
  timers.length = encoders.length = drawn_by_gl.length = stops.length = 0
  document.body.innerHTML = ''
  vi.spyOn(performance, 'now').mockImplementation(() => clock.now)
})
afterEach(() => {
  for (const stop of stops) stop()
  vi.restoreAllMocks()
})

/** What each test put on the page, taken off after it. */
const stops: Array<() => void> = []
/** The page's canvases taken: each frame's picture, when it came, and whether it stands by itself. */
const taking = Effect.fnUntraced(function* (page: ReadonlyArray<HTMLCanvasElement> = []) {
  const said: Array<{ readonly at: number; readonly picture: string; readonly alone: boolean }> = []
  const missed: Array<string> = []
  const from = clock.now
  document.body.append(...page)
  const { found, stop } = take_canvases({
    select: 'canvas',
    name: (canvas) => (canvas.isConnected ? 1 : undefined),
    say: (_name, { bytes, n }) => void said.push({ at: clock.now - from, picture: Result.getOrThrow(Base64.decodeString(bytes)), alone: n === 0 }),
    seen: () => true,
    later,
    missed: (cause) => void missed.push(String(cause)),
  })
  stops.push(stop)
  yield* wait(0)
  /** Put on the page, as its recorder tells of it. */
  const put = (canvas: HTMLCanvasElement) => {
    document.body.append(canvas)
    found(canvas)
  }
  return { said, missed, put, stop, pictures: () => Arr.dedupe(Arr.map(said, ({ picture }) => picture)) }
})
const made = () => document.createElement('canvas')
const draw = (canvas: HTMLCanvasElement, word: string) => {
  const pen = pen_of(canvas)
  pen.fillStyle = word
  pen.fillRect()
}
const working = () => Arr.filter(encoders, ({ state }) => state !== 'closed').length

describe('a canvas that is drawn on', () => {
  it.effect('is said at once, at most four times a second, twice more once it rests, and then no more', () =>
    Effect.gen(function* () {
      const canvas = made()
      const { said, stop } = yield* taking([canvas])
      for (const word of ['one', 'two', 'three', 'four', 'five']) {
        draw(canvas, word)
        yield* goes(100)
      }
      yield* goes(20_000)
      assert.deepStrictEqual(
        Arr.map(said, ({ at, picture, alone }) => [at, picture, alone]),
        [
          [1, 'one', true],
          [251, 'three', false],
          [501, 'five', false],
          [751, 'five', false],
          [1_001, 'five', false],
        ],
      )
      assert.lengthOf(encoders, 1)
      assert.strictEqual(working(), 0, 'its encoder is let go once it has rested')
      draw(canvas, 'six')
      yield* goes(10)
      assert.deepInclude(said.at(-1), { picture: 'six', alone: true })
      stop()
      assert.strictEqual(working(), 0)
      const count = said.length
      draw(canvas, 'seven')
      yield* goes(5_000)
      assert.lengthOf(said, count, 'and nothing is once it is stopped')
    }),
  )

  it.effect('is tried again when its encoder fails, three times in a row at most', () =>
    Effect.gen(function* () {
      const canvas = made()
      const { missed, pictures } = yield* taking([canvas])
      fails.left = 2
      draw(canvas, 'one')
      yield* goes(2_000)
      assert.deepStrictEqual([pictures(), missed], [['one'], []])
      fails.left = 100
      for (const word of ['two', 'three', 'four', 'five']) {
        draw(canvas, word)
        yield* goes(1_000)
      }
      assert.deepStrictEqual(pictures(), ['one'])
      assert.lengthOf(missed, 1, 'said once')
      assert.strictEqual(100 - fails.left, 3)
      assert.strictEqual(working(), 0)
    }),
  )

  it.effect('is never read once it holds a picture of another site’s', () =>
    Effect.gen(function* () {
      const canvas = made()
      const { said, missed } = yield* taking([canvas])
      draw(canvas, 'another site’s')
      yield* goes(1_000)
      draw(canvas, 'one')
      yield* goes(1_000)
      assert.lengthOf(said, 0)
      assert.lengthOf(missed, 1)
      assert.strictEqual(working(), 0)
    }),
  )

  it.effect('shows what was drawn last, though copying it took more than its share of the page', () =>
    Effect.gen(function* () {
      const canvas = made()
      const { pictures } = yield* taking([canvas])
      copying.ms = 15
      draw(canvas, 'one')
      yield* goes(16)
      draw(canvas, 'the last')
      yield* goes(10_000)
      assert.deepStrictEqual(pictures(), ['one', 'the last'])
    }),
  )
})

describe('a canvas taken off the page', () => {
  it.effect('lets its encoder go, though a frame of it was waiting', () =>
    Effect.gen(function* () {
      const canvas = made()
      yield* taking([canvas])
      draw(canvas, 'one')
      yield* goes(20)
      draw(canvas, 'two')
      yield* goes(20)
      assert.strictEqual(working(), 1)
      canvas.remove()
      yield* goes(20_000)
      assert.strictEqual(working(), 0)
    }),
  )

  it.effect('shows what was drawn on it meanwhile once it is put back', () =>
    Effect.gen(function* () {
      const canvas = made()
      const { pictures, put } = yield* taking([canvas])
      draw(canvas, 'one')
      yield* goes(5_000)
      canvas.remove()
      draw(canvas, 'two')
      yield* goes(100)
      put(canvas)
      yield* goes(5_000)
      assert.deepStrictEqual(pictures(), ['one', 'two'])
    }),
  )

  it.effect('is heard again from the moment it is put back', () =>
    Effect.gen(function* () {
      const canvas = made()
      const { pictures, put } = yield* taking([canvas])
      draw(canvas, 'one')
      yield* goes(5_000)
      canvas.remove()
      draw(canvas, 'two')
      yield* goes(100)
      put(canvas)
      yield* goes(300)
      draw(canvas, 'three')
      yield* goes(5_000)
      assert.deepStrictEqual(pictures(), ['one', 'two', 'three'])
    }),
  )

  it.effect('says its last picture again once it is put back, by a frame that stands by itself', () =>
    Effect.gen(function* () {
      const canvas = made()
      const gl = new Gl(canvas)
      drawn_by_gl.push(gl)
      const { said, put } = yield* taking([canvas])
      gl.colour = 'one'
      gl.clear()
      yield* goes(5_000)
      const count = said.length
      canvas.remove()
      put(canvas)
      yield* goes(5_000)
      assert.deepInclude(said[count], { picture: 'one', alone: true })
      assert.lengthOf(encoders, 2)
    }),
  )
})

describe('a canvas a worker draws on', () => {
  it.effect('is looked at now and then, less often while it stays as it was', () =>
    Effect.gen(function* () {
      const canvas = made()
      const { said, pictures } = yield* taking([canvas])
      shows.set(canvas, 'one')
      canvas.transferControlToOffscreen()
      yield* goes(5_000)
      const count = said.length
      assert.isAtMost(count, 8)
      assert.isAtLeast(count, 5)
      shows.set(canvas, 'two')
      yield* goes(1_100)
      assert.deepStrictEqual(pictures(), ['one', 'two'])
    }),
  )

  it.effect('is looked at again once it is put back on the page', () =>
    Effect.gen(function* () {
      const canvas = made()
      const { pictures, put } = yield* taking([canvas])
      shows.set(canvas, 'one')
      canvas.transferControlToOffscreen()
      yield* goes(3_000)
      canvas.remove()
      yield* goes(3_000)
      shows.set(canvas, 'two')
      put(canvas)
      yield* goes(3_000)
      shows.set(canvas, 'three')
      yield* goes(3_000)
      assert.deepStrictEqual(pictures(), ['one', 'two', 'three'])
    }),
  )
})

describe('a canvas nothing was heard to draw on', () => {
  it.effect('is said as it stands, and asked again less and less while there is nothing on it', () =>
    Effect.gen(function* () {
      const [before, blank] = [made(), made()]
      draw(before, 'before')
      const { pictures } = yield* taking([before, blank])
      yield* goes(100)
      assert.deepStrictEqual(pictures(), ['before'])
      yield* goes(3_500)
      // Drawn by what nothing hears.
      shows.set(blank, 'unheard')
      yield* goes(4_000)
      assert.deepStrictEqual(pictures(), ['before', 'unheard'])
    }),
  )
})
