/**
 * What is drawn on the page's canvases, taken as a film of a few frames a second (`../domain/canvas.ts`):
 * a 2D canvas, WebGL and WebGPU alike, whoever draws on it (a game or a map compiled to WebAssembly too).
 *
 * Its own chunk, which a page loads only when it has a canvas the product asked to record. Plain code, no
 * Effect, on a page that may be drawing sixty times a second. What it holds to:
 *
 * - **The page's thread does almost nothing.** A frame is copied small by the GPU (0.1 ms) and handed to
 *   the browser's video encoder, which works on a thread of its own. Nothing is read back to memory.
 * - **It is taken when it is drawn.** WebGL and WebGPU keep a picture only until the browser has shown it:
 *   read any later, it is blank. So the calls that draw are heard ({@link DRAWS}), and the copy is made as
 *   soon as the page's own code has ended. Hearing one costs some nanoseconds.
 * - **It never takes more than its share**: past {@link SHARE} of the thread, frames are let go by.
 * - **Nothing beats on a still canvas.** A frame is timed by the one drawn before it. Only a canvas a
 *   worker draws on, which nothing on the page can hear, is looked at now and then: every
 *   {@link LOOK_MOST_MS} while it stays as it was.
 *
 * It keeps blank what no page may read (a canvas with a picture of another site's on it), and every canvas
 * in a browser with no video encoder: Safari before 16.4, Firefox on Android.
 */
// effect-allow-file(no-loop, no-let, no-nullish-compare, no-try, no-in, no-promise, no-base64, prefer-schema): runs on a visitor's page between the page's own frames, with no Effect (docs/effect-rules.md, hot paths)
// @effect-diagnostics preferEffectArray:off preferEffectRecord:off preferEffectString:off the same
import { CANVAS_CODECS, colours_in, type TCanvasCodec, type TCanvasColours, type TCanvasFrame, type TCanvasKey } from '../domain/canvas'

/** How long from one frame to the next: four a second. */
export const EVERY_MS = 250
/** The same while no person has been seen on the page, whose recording is held and may be dropped. */
const HELD_MS = 2_000
/** How many pixels a frame has at most: a window of 1,280 by 800 at three quarters of its size. */
const MOST_PIXELS = 560_000
/** What the encoder aims for: 25 kB a second at the very most, while all of it moves. */
const BITRATE = 200_000
/** How many frames follow one that stands by itself: ten seconds of them, which is as far as a jump has to read. */
const RUN_FRAMES = 40
/** Frames taken again once the drawing stops: the encoder spends them on making the last one sharp. */
const SETTLE_FRAMES = 2
/** An encoder with nothing to do for this long is let go, with the memory it holds. */
const IDLE_MS = 5_000
/** How much of the page's thread copying may take, and how much it may take at once after a rest, in ms. */
const SHARE = 0.02
const BURST_MS = 20
/** How long a canvas that may not be taken now (off the page, not asked for) is left alone. */
const PASS_MS = 1_000
/** A canvas a worker draws on, looked at again after this long at most; and a frame no larger than this changed nothing. */
const LOOK_MOST_MS = 1_000
const STILL_BYTES = 400
/** An encoder that fails this often in a row is not made again. */
const FAILS_MOST = 3

/** The calls that draw, by what they are called on. A frame makes one of them at least. */
const GL = ['clear', 'drawArrays', 'drawElements']
const DRAWS: Readonly<Record<string, ReadonlyArray<string>>> = {
  CanvasRenderingContext2D: ['clearRect', 'drawImage', 'fill', 'fillRect', 'fillText', 'putImageData', 'reset', 'stroke', 'strokeRect', 'strokeText'],
  WebGLRenderingContext: GL,
  WebGL2RenderingContext: [...GL, 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'clearBufferfv', 'blitFramebuffer'],
  GPUCanvasContext: ['getCurrentTexture'],
  ImageBitmapRenderingContext: ['transferFromImageBitmap'],
}

export type TTakeOptions = {
  /** Which canvases, as a CSS selector. */
  readonly select: string
  /** What the recording calls this canvas; nothing while it may not be taken: off the page, or in a part left out or masked. */
  readonly name: (canvas: HTMLCanvasElement) => number | undefined
  /** A frame of the canvas called `name`. */
  readonly say: (name: number, frame: TCanvasFrame, canvas: HTMLCanvasElement) => void
  /** Has a person been seen on the page? */
  readonly seen: () => boolean
  readonly later: (ms: number, then: () => void) => void
  /** A frame that could not be taken, with what was thrown: the page goes on, and so does the recording. */
  // effect-allow(no-unknown): whatever the browser threw, carried to the log and never read
  readonly missed: (cause: unknown) => void
}

/** An encoder at work, and what it is making: another name or another size is another film. */
type TFilming = {
  readonly encoder: VideoEncoder
  readonly name: number
  readonly width: number
  readonly height: number
  readonly alpha: boolean
  /** Frames given since the last that stands by itself, and come out since; before the first, -1. */
  given: number
  n: number
  /** What its encoder said its colours mean, with its first frame. */
  colours: TCanvasColours | undefined
}

/** A canvas of the page. */
type TCanvas = {
  readonly canvas: HTMLCanvasElement
  /** What the page draws on it with, once it has been seen to. */
  context: object | null
  /** Its last copy, and whether that has colours that can be seen through under them. */
  readonly copy: OffscreenCanvas
  readonly pen: OffscreenCanvasRenderingContext2D | null
  alpha: boolean
  /** It is not to be asked of now: its copy is about to be made, or it has had its share. */
  rests: boolean
  /** Of its share of the thread, what is left, and when that was so. */
  spare: number
  spent_at: number
  /** The copy has not been encoded; when it may be; and whether a timer waits for that. */
  fresh: boolean
  due: number
  waits: boolean
  settles: number
  filming: TFilming | null
  fails: number
  /** The bytes of the last frame that came out. */
  size: number
  /** A worker draws on it. */
  afar: boolean
  /** No page may read it, or no encoder can be made of it. */
  never: boolean
}

/** Bytes as text. */
const base64 = (bytes: Uint8Array): string => {
  let text = ''
  for (let at = 0; at < bytes.length; at += 8_192) text += String.fromCharCode(...bytes.subarray(at, at + 8_192))
  return btoa(text)
}

/** Can the page be seen through what this draws? Yes, unless it says that it cannot. */
const seen_through = (context: object | null): boolean => {
  if (context === null) return true
  if ('getContextAttributes' in context && context.getContextAttributes instanceof Function) return context.getContextAttributes()?.alpha !== false
  if ('getConfiguration' in context && context.getConfiguration instanceof Function) return context.getConfiguration()?.alphaMode !== 'opaque'
  return true
}

/** The first codec this browser can make a film in, asked once a page. */
const codec_made = (codecs: ReadonlyArray<TCanvasCodec> = CANVAS_CODECS): Promise<TCanvasCodec | undefined> => {
  const [codec, ...others] = codecs
  if (codec === undefined) return Promise.resolve(undefined)
  return VideoEncoder.isConfigSupported(configured(codec, 960, 1_160)).then(({ supported }) => (supported === true ? codec : codec_made(others)))
}
const configured = (codec: TCanvasCodec, width: number, height: number): VideoEncoderConfig => ({
  codec,
  width,
  height,
  bitrate: BITRATE,
  framerate: 1_000 / EVERY_MS,
  latencyMode: 'realtime',
  // Each key frame then says how the rest are read, and no word of it is needed beside the film.
  ...(codec.startsWith('avc1') ? { avc: { format: 'annexb' } } : {}),
})

/** An even number of pixels, as a film's sides are. */
const even = (pixels: number): number => Math.max(2, Math.round(pixels / 2) * 2)

/** What takes the page's canvases. */
export type TTaking = {
  /** A canvas is on the page: one that was not, or one that was there first. */
  readonly found: (canvas: HTMLCanvasElement) => void
  readonly stop: () => void
}

/** The page's canvases taken, from now until `stop`. */
export const take_canvases = (options: TTakeOptions): TTaking => {
  const { later } = options
  if (!('VideoEncoder' in globalThis) || !('OffscreenCanvas' in globalThis)) return { found: () => {}, stop: () => {} }

  let stopped = false
  const undo: Array<() => void> = []
  const quietly = (work: () => void) => {
    try {
      if (!stopped) work()
    } catch (cause) {
      options.missed(cause)
    }
  }
  const soon = (ms: number, then: () => void) => later(ms, () => quietly(then))

  const canvases = new WeakMap<HTMLCanvasElement, TCanvas>()
  const filming = new Set<TFilming>()
  let codec: TCanvasCodec | undefined

  const canvas_of = (canvas: HTMLCanvasElement): TCanvas => {
    const had = canvases.get(canvas)
    if (had !== undefined) return had
    const copy = new OffscreenCanvas(2, 2)
    const one: TCanvas = {
      canvas,
      context: null,
      copy,
      pen: copy.getContext('2d'),
      alpha: true,
      rests: false,
      spare: BURST_MS,
      spent_at: performance.now(),
      fresh: false,
      due: 0,
      waits: false,
      settles: 0,
      filming: null,
      fails: 0,
      size: 0,
      afar: false,
      never: false,
    }
    canvases.set(canvas, one)
    return one
  }

  /* ── The film ──────────────────────────────────────────────────────────── */

  const let_go = (one: TCanvas) => {
    const { filming: was } = one
    if (was === null) return
    one.filming = null
    filming.delete(was)
    if (was.encoder.state !== 'closed') was.encoder.close()
  }
  const film = (one: TCanvas, name: number, made_in: TCanvasCodec): TFilming => {
    const { canvas, copy, alpha } = one
    const { width, height } = canvas
    const encoder = new VideoEncoder({
      output: (chunk, about) =>
        quietly(() => {
          const alone = chunk.type === 'key'
          // Before the first that stands by itself, nothing can be read.
          if (!alone && now.n < 0) return
          now.n = alone ? 0 : now.n + 1
          const bytes = new Uint8Array(chunk.byteLength)
          chunk.copyTo(bytes)
          one.fails = 0
          one.size = bytes.length
          const said = { n: now.n, bytes: base64(bytes) }
          now.colours = colours_in(about?.decoderConfig?.colorSpace) ?? now.colours
          const key: TCanvasKey = { codec: made_in, width, height, ...(alpha ? { alpha } : {}), ...(now.colours === undefined ? {} : { colours: now.colours }) }
          options.say(name, alone ? { ...said, key } : said, canvas)
        }),
      error: (cause) => {
        if (one.filming === now) let_go(one)
        // One the browser took back, for a page that left it unused, is made again as it is needed.
        if (cause.name === 'QuotaExceededError') return
        one.fails += 1
        if (one.fails < FAILS_MOST) return
        one.never = true
        quietly(() => options.missed(cause))
      },
    })
    const now: TFilming = { encoder, name, width, height, alpha, given: 0, n: -1, colours: undefined }
    encoder.configure(configured(made_in, copy.width, copy.height))
    filming.add(now)
    return now
  }

  /** The copy given to the encoder. */
  const encode = (one: TCanvas) => {
    const { canvas, copy, alpha } = one
    const name = options.name(canvas)
    if (name === undefined || codec === undefined || one.never) return
    const was = one.filming
    if (was !== null && (was.name !== name || was.width !== canvas.width || was.height !== canvas.height || was.alpha !== alpha)) let_go(one)
    one.filming ??= film(one, name, codec)
    const now = one.filming
    const at = performance.now()
    one.due = at + (options.seen() ? EVERY_MS : HELD_MS)
    // It is behind: this frame waits, and a newer one may take its place.
    if (now.encoder.encodeQueueSize > 2) return wait(one)
    one.fresh = false
    let frame: VideoFrame
    try {
      frame = new VideoFrame(copy, { timestamp: Math.round(at * 1_000), alpha: 'discard' })
    } catch (cause) {
      // A picture of another site's was drawn on it: no page may read it, now or later.
      one.never = true
      let_go(one)
      return options.missed(cause)
    }
    now.encoder.encode(frame, { keyFrame: now.given % RUN_FRAMES === 0 })
    now.given += 1
    frame.close()
    wait(one)
  }
  /** When the next frame may go: what was drawn since goes, or the last again until it is sharp. */
  const wait = (one: TCanvas) => {
    if (one.waits) return
    one.waits = true
    soon(Math.max(0, one.due - performance.now()), () => {
      one.waits = false
      if (one.fresh) return encode(one)
      if (one.settles > 0) {
        one.settles -= 1
        return encode(one)
      }
      const now = one.filming
      const given = now?.given
      soon(IDLE_MS, () => {
        if (now !== null && one.filming === now && now.given === given) let_go(one)
      })
    })
  }

  /* ── A frame copied ────────────────────────────────────────────────────── */

  /** The canvas as it is now, small; one that can be seen through has how much of each colour there is under them. */
  const copied = (one: TCanvas) => {
    const { canvas, copy, pen } = one
    if (pen === null || canvas.width === 0 || canvas.height === 0) return false
    const scale = Math.min(1, Math.sqrt(MOST_PIXELS / (canvas.width * canvas.height)))
    const width = even(canvas.width * scale)
    const height = even(canvas.height * scale)
    one.alpha = seen_through(one.context)
    const whole = one.alpha ? height * 2 : height
    if (copy.width !== width || copy.height !== whole) {
      // Another size is another film, begun with this frame.
      let_go(one)
      copy.width = width
      copy.height = whole
    }
    pen.globalCompositeOperation = 'copy'
    if (!one.alpha) {
      pen.drawImage(canvas, 0, 0, width, height)
      return true
    }
    pen.drawImage(canvas, 0, height, width, height)
    pen.globalCompositeOperation = 'source-in'
    pen.fillStyle = '#fff'
    pen.fillRect(0, 0, width, whole)
    pen.globalCompositeOperation = 'source-over'
    pen.drawImage(canvas, 0, 0, width, height)
    pen.globalCompositeOperation = 'destination-over'
    pen.fillStyle = '#000'
    pen.fillRect(0, 0, width, whole)
    return true
  }

  /** What last drew and need not be asked of again for now: a page draws a thousand times a frame, and is asked once. */
  let asked: object | null = null
  const wakes = (one: TCanvas) => {
    one.rests = false
    if (asked === one.context) asked = null
  }
  /** Its frame taken: the page's own code has ended, and the browser has not shown it yet. */
  const take = (one: TCanvas) => {
    if (one.never) return
    if (options.name(one.canvas) === undefined)
      return soon(PASS_MS, () => wakes(one))
    const from = performance.now()
    one.spare = Math.min(BURST_MS, one.spare + (from - one.spent_at) * SHARE)
    if (copied(one)) {
      one.fresh = true
      one.settles = SETTLE_FRAMES
    }
    one.spent_at = performance.now()
    one.spare -= one.spent_at - from
    if (one.spare > 0) wakes(one)
    else soon(-one.spare / SHARE, () => wakes(one))
    if (!one.waits && one.fresh) {
      if (from >= one.due) encode(one)
      else wait(one)
    }
  }
  /** Something was drawn, with this. */
  const drew = (context: object) => {
    const canvas = 'canvas' in context ? context.canvas : null
    if (!(canvas instanceof HTMLCanvasElement)) return
    const one = canvas_of(canvas)
    if (one.rests) return
    one.context = context
    one.rests = true
    asked = context
    queueMicrotask(() => quietly(() => take(one)))
  }

  /* ── Drawn before this came, or by a worker ────────────────────────────── */

  const looking = new OffscreenCanvas(16, 16).getContext('2d', { willReadFrequently: true })
  /** Is there anything on it: asked once of a canvas nothing has been seen to draw on. */
  const blank = (canvas: HTMLCanvasElement): boolean => {
    if (looking === null || canvas.width === 0 || canvas.height === 0) return true
    looking.clearRect(0, 0, 16, 16)
    looking.drawImage(canvas, 0, 0, 16, 16)
    return looking.getImageData(0, 0, 16, 16).data.every((value) => value === 0)
  }
  /** A canvas a worker draws on: its frame now, and again the sooner the more it moves. */
  const look = (one: TCanvas, ms: number) => {
    if (one.never || !one.canvas.isConnected) {
      one.afar = false
      return
    }
    const still = one.size > 0 && one.size <= STILL_BYTES
    if (document.visibilityState === 'visible') take(one)
    // Sharp enough as it is: the next look sees to it.
    one.settles = 0
    const next = still ? Math.min(ms * 2, LOOK_MOST_MS) : EVERY_MS
    soon(next, () => look(one, next))
  }
  /** Drawn on by a worker from now on. */
  const afar = (one: TCanvas) => {
    if (one.afar) return
    one.afar = true
    look(one, EVERY_MS)
  }
  /** What stands on it already, which no drawing says: of WebGL and WebGPU, mostly nothing until they draw again. */
  const find = (canvas: HTMLCanvasElement, again = PASS_MS) => {
    const one = canvas_of(canvas)
    if (one.afar || one.never || !canvas.isConnected) return
    if (options.name(canvas) === undefined || blank(canvas)) {
      // Nothing yet, or no longer to be read. A worker may draw on it later, which nothing here would hear: asked
      // again, half as often each time, until something here is heard to.
      if (one.context === null) {
        soon(again, () => {
          if (one.context === null) find(canvas, again * 2)
        })
      }
      return
    }
    if (one.context === null) {
      try {
        // It has something on it, so it has what drew it: asked for, that is given, or `null` for another
        // kind; a canvas handed to a worker says so.
        one.context = canvas.getContext('2d')
      } catch {
        return afar(one)
      }
    }
    take(one)
  }

  const hook = (proto: object, name: string, heard: (self: object) => void) => {
    const own = Object.getOwnPropertyDescriptor(proto, name)
    // effect-allow(no-unknown): a method of the browser's, called as the page called it and answered as it answers
    const call: unknown = own?.value
    if (own === undefined || !(call instanceof Function)) return
    Object.defineProperty(proto, name, {
      ...own,
      // effect-allow(no-unknown): as above
      value(this: object, ...given: ReadonlyArray<unknown>) {
        // effect-allow(no-unknown): as above
        const result: unknown = call.apply(this, given)
        heard(this)
        return result
      },
    })
    undo.push(() => Object.defineProperty(proto, name, own))
  }
  const heard = (context: object) => {
    if (context !== asked) quietly(() => drew(context))
  }

  void codec_made().then(
    (made) => {
      if (stopped || made === undefined) return
      codec = made
      quietly(() => {
        for (const name in DRAWS) {
          // effect-allow(no-unknown): a class this browser may not have
          const kind: unknown = Reflect.get(globalThis, name)
          if (kind instanceof Function) for (const draws of DRAWS[name] ?? []) hook(kind.prototype, draws, heard)
        }
        hook(HTMLCanvasElement.prototype, 'transferControlToOffscreen', (canvas) => {
          if (canvas instanceof HTMLCanvasElement) quietly(() => afar(canvas_of(canvas)))
        })
        for (const canvas of document.querySelectorAll('canvas')) if (canvas.matches(options.select)) quietly(() => find(canvas))
      })
    },
    (cause) => options.missed(cause),
  )

  return {
    // The page is telling what it added: looked at once that is done.
    found: (canvas) => {
      if (codec === undefined || !canvas.matches(options.select)) return
      queueMicrotask(() =>
        quietly(() => {
          const one = canvas_of(canvas)
          if (one.due === 0) return find(canvas)
          // Moved in its page, or the page told anew: what it shows is said again, from its last copy.
          let_go(one)
          one.fresh = true
          if (!one.waits) wait(one)
        }),
      )
    },
    stop: () => {
      stopped = true
      for (const put_back of undo) put_back()
      for (const { encoder } of filming) if (encoder.state !== 'closed') encoder.close()
      filming.clear()
    },
  }
}
