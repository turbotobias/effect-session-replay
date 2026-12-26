/**
 * What is drawn on a page's canvases, heard and copied (`src/canvas/take.ts`), in a browser made for it: a WebGL canvas
 * that is blank again once it was shown, copies as slow as asked for, and time that goes only when told to.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, afterEach, assert, beforeAll, beforeEach, describe, it, vi } from '@effect/vitest'

import { take_canvases } from '../src/canvas/take'

/** What a canvas, or a copy of one, shows: a word, or nothing. */
let shows = new WeakMap<object, string>()
/** Those a picture of another site's was drawn on, and every copy one of them was drawn on. */
let tainted = new WeakSet<object>()
let clock = 10_000
/** How long a copy takes. */
let copy_ms = 1
let timers: Array<{ readonly at: number; readonly ring: () => void }> = []
let drawings: Array<Drawing> = []

class Drawing {
  readonly isConnected = true
  readonly width = 300
  readonly height = 150
  /** WebGL's, whose picture is gone once it was shown; or one that keeps what a worker or a pen drew on it before. */
  readonly gl: { readonly alpha: boolean } | null
  readonly context: Gl
  constructor(gl: { readonly alpha: boolean } | null) {
    this.gl = gl
    this.context = new Gl(this)
    drawings.push(this)
    this.shown()
  }
  shown() {
    if (this.gl !== null) shows.set(this, this.gl.alpha ? '' : 'black')
  }
  matches() {
    return true
  }
  getContext() {
    // Asked for a pen: it has WebGL, or it has one.
    return this.gl === null ? { canvas: this } : null
  }
  transferControlToOffscreen() {}
}
class Gl {
  readonly canvas: Drawing
  constructor(canvas: Drawing) {
    this.canvas = canvas
  }
  getContextAttributes() {
    return this.canvas.gl
  }
  clear(word: string) {
    shows.set(this.canvas, word)
  }
  drawArrays() {}
}
class Copy {
  width = 0
  height = 0
  getContext() {
    return {
      clearRect: () => shows.delete(this),
      fillRect: () => {},
      drawImage: (from: object) => {
        clock += copy_ms
        if (tainted.has(from)) tainted.add(this)
        shows.set(this, shows.get(from) ?? '')
      },
      getImageData: () => {
        if (tainted.has(this)) throw new DOMException('tainted', 'SecurityError')
        return { data: [(shows.get(this) ?? '') === '' ? 0 : 255] }
      },
    }
  }
}
class Frame {
  readonly word: string
  constructor(copy: object) {
    if (tainted.has(copy)) throw new DOMException('tainted', 'SecurityError')
    this.word = shows.get(copy) ?? ''
  }
  close() {}
}
class Encoder {
  static isConfigSupported = () => Promise.resolve({ supported: true })
  state = 'configured'
  encodeQueueSize = 0
  readonly how: { readonly output: (chunk: object) => void }
  constructor(how: { readonly output: (chunk: object) => void }) {
    this.how = how
  }
  configure() {}
  close() {
    this.state = 'closed'
  }
  encode({ word }: Frame, { keyFrame }: { readonly keyFrame: boolean }) {
    const bytes = new TextEncoder().encode(word)
    timers.push({
      at: clock + 1,
      ring: () => {
        if (this.state !== 'closed') this.how.output({ type: keyFrame ? 'key' : 'delta', byteLength: bytes.length, copyTo: (into: Uint8Array) => into.set(bytes) })
      },
    })
  }
}

/** Everything a task leaves to be done at its end. */
const settled = () => new Promise<void>((done) => setImmediate(done))
/** `ms` go by: the timers due ring, each after the browser has shown what was drawn. */
const goes = async (ms: number) => {
  const till = clock + ms
  await settled()
  for (;;) {
    const [next] = timers.filter(({ at }) => at <= till).sort((a, b) => a.at - b.at)
    if (next === undefined) break
    timers = timers.filter((timer) => timer !== next)
    clock = Math.max(clock, next.at)
    for (const drawing of drawings) drawing.shown()
    next.ring()
    await settled()
  }
  clock = Math.max(clock, till)
  for (const drawing of drawings) drawing.shown()
}

/** The pictures recorded of what stands on the page, each once, by which canvas; and how often one could not be taken. */
const recording = async (page: ReadonlyArray<Drawing>) => {
  const pictures = new Map<number, Set<string>>()
  const failed: Array<string> = []
  vi.spyOn(document, 'querySelectorAll').mockReturnValue(Object.assign([...page], { item: () => null }) as never)
  take_canvases({
    select: 'canvas',
    name: (canvas) => page.findIndex((one) => Object.is(one, canvas)),
    say: (name, { bytes }) => pictures.set(name, (pictures.get(name) ?? new Set()).add(atob(bytes))),
    seen: () => true,
    later: (ms, ring) => void timers.push({ at: clock + ms, ring }),
    missed: (cause) => failed.push(String(cause)),
  })
  await settled()
  return { of: (name: number) => [...(pictures.get(name) ?? [])], failed }
}

/** Ten seconds of it, drawn on ten times each, another scene every two. */
const scenes = async ({ context }: Drawing) => {
  for (let at = 0; at < 100; at += 1) {
    context.clear(`scene ${Math.floor(at / 20)}`)
    await goes(100)
  }
}
const ALL = ['scene 0', 'scene 1', 'scene 2', 'scene 3', 'scene 4']

beforeAll(() => {
  GlobalRegistrator.register({ url: 'https://sample.test/' })
})
afterAll(() => GlobalRegistrator.unregister())
beforeEach(() => {
  shows = new WeakMap()
  tainted = new WeakSet()
  clock = 10_000
  copy_ms = 1
  timers = []
  drawings = []
  vi.stubGlobal('HTMLCanvasElement', Drawing)
  vi.stubGlobal('WebGLRenderingContext', Gl)
  vi.stubGlobal('OffscreenCanvas', Copy)
  vi.stubGlobal('VideoFrame', Frame)
  vi.stubGlobal('VideoEncoder', Encoder)
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a WebGL canvas', () => {
  it('is recorded for as long as it is drawn on', async () => {
    const game = new Drawing({ alpha: false })
    const { of } = await recording([game])
    await scenes(game)
    assert.includeMembers(of(0), ALL)
  })

  it('is recorded on, after a first copy that took all of its share', async () => {
    const game = new Drawing({ alpha: false })
    copy_ms = 30
    const { of } = await recording([game])
    copy_ms = 1
    await scenes(game)
    // It rests through the first of them.
    assert.includeMembers(of(0), ALL.slice(1))
  })

  it('is recorded on, when its first drawing ends a task longer than the next look', async () => {
    const game = new Drawing({ alpha: true })
    const { of } = await recording([game])
    await goes(300)
    // The game starts: no timer rings for as long as that takes.
    clock += 1_200
    game.context.clear('scene 0')
    await goes(100)
    await scenes(game)
    assert.includeMembers(of(0), ALL)
  })
})

describe('a canvas with a picture of another site’s', () => {
  it('is not read, is said once, and leaves the next to be', async () => {
    const [photo, chart] = [new Drawing(null), new Drawing(null)]
    shows.set(photo, 'photo').set(chart, 'chart')
    tainted.add(photo)
    const { of, failed } = await recording([photo, chart])
    await goes(60_000)
    assert.deepStrictEqual(of(0), [])
    assert.deepStrictEqual(of(1), ['chart'])
    assert.lengthOf(failed, 1)
  })
})
