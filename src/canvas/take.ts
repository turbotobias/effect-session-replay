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
 *   worker draws on, which nothing on the page can hear, is looked at now and then: every second while
 *   it stays as it was.
 *
 * Two machines hold a canvas's life: how its drawing comes to be seen (`./sight.machine.ts`), and its film, frame by
 * frame, with the encoder's (`./film.machine.ts`). What is asked for every drawing is no machine's: one comparison,
 * and a word on each canvas ({@link TEar}).
 *
 * It keeps blank what no page may read (a canvas with a picture of another site's on it), and every canvas
 * in a browser with no video encoder: Safari before 16.4, Firefox on Android.
 */
// effect-allow-file(no-loop, no-let, no-nullish-compare, no-try, no-in, no-promise, no-base64, prefer-schema): runs on a visitor's page between the page's own frames, with no Effect (docs/effect-rules.md, hot paths)
// @effect-diagnostics preferEffectArray:off preferEffectRecord:off preferEffectString:off the same
import { CANVAS_CODECS, colours_in, type TCanvasCodec, type TCanvasColours, type TCanvasFrame, type TCanvasKey } from '../domain/canvas'
import { start, type Hosted } from '../host'
import { EVERY_MS, Film, type Event as TFilmEvent, type State as TFilmState } from './film.written'
import { Sight, type Command as TSightCommand, type Event as TSightEvent, type State as TSightState } from './sight.written'

/** How many pixels a frame has at most: a window of 1,280 by 800 at three quarters of its size. */
const MOST_PIXELS = 560_000
/** What the encoder aims for: 25 kB a second at the very most, while all of it moves. */
const BITRATE = 200_000
/** How many frames follow one that stands by itself: ten seconds of them, which is as far as a jump has to read. */
const RUN_FRAMES = 40
/** Frames taken again once the drawing stops: the encoder spends them on making the last one sharp. */
const SETTLE_FRAMES = 2
/** How much of the page's thread copying may take, and how much it may take at once after a rest, in ms. */
const SHARE = 0.02
const BURST_MS = 20
/** How long a canvas that may not be taken now (off the page, not asked for) is left alone. */
const PASS_MS = 1_000
/** A frame of a canvas a worker draws on that is no larger than this changed nothing. */
const STILL_BYTES = 400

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
type TReel = {
  readonly encoder: VideoEncoder
  readonly name: number
  readonly width: number
  readonly height: number
  readonly alpha: boolean
  /** Frames given to it. */
  given: number
}

/**
 * Is a canvas's drawing asked about? `open`: the next is taken. `shut`: not now, as its copy is about to be made, or it
 * has had its share. `missed`: not now, and it was drawn on since.
 */
type TEar = 'open' | 'shut' | 'missed'

/** A canvas of the page. */
type TCanvas = {
  readonly canvas: HTMLCanvasElement
  readonly sight: Hosted<TSightState, TSightEvent, null>
  readonly film: Hosted<TFilmState, TFilmEvent, null>
  /** What the page draws on it with, once it has been seen to. */
  context: object | null
  /** Its last copy: how large the canvas was, and whether it has colours that can be seen through under them. */
  readonly copy: OffscreenCanvas
  readonly pen: OffscreenCanvasRenderingContext2D | null
  width: number
  height: number
  alpha: boolean
  ear: TEar
  /** Of its share of the thread, what is left, and when that was so. */
  spare: number
  spent_at: number
  /** The encoder its film stands with, made as a frame needs it. */
  reel: TReel | null
  /** The bytes of the last frame that came out. */
  size: number
}

/** Bytes as text. */
const base64 = (bytes: Uint8Array): string => {
  let text = ''
  for (let at = 0; at < bytes.length; at += 8_192) text += String.fromCharCode(...bytes.subarray(at, at + 8_192))
  return btoa(text)
}

/** Does what this draws stay on its canvas? WebGL's and WebGPU's is gone once the browser has shown it. */
const lasts = (context: object): boolean => !('drawArrays' in context || 'getCurrentTexture' in context)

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

/** The page's canvases taken, from now until `stop`: none before the browser has said that it can make a film. */
export const take_canvases = (options: TTakeOptions): TTaking => {
  if (!('VideoEncoder' in globalThis) || !('OffscreenCanvas' in globalThis)) return { found: () => {}, stop: () => {} }
  let stopped = false
  const undo: Array<() => void> = []
  /** The recorder's own work, whatever it waited for: none once it is stopped, and a throw of it never reaches the page. */
  const quietly = (work: () => void) => {
    try {
      if (!stopped) work()
    } catch (cause) {
      options.missed(cause)
    }
  }
  /** Told of each canvas found, once they are taken: those already there are looked for then. */
  let found: TTaking['found'] = () => {}
  void codec_made().then(
    (codec) =>
      quietly(() => {
        if (codec !== undefined) found = taken(options, codec, quietly, undo)
      }),
    (cause) => options.missed(cause),
  )
  return {
    found: (canvas) => found(canvas),
    stop: () => {
      stopped = true
      for (const off of undo) off()
    },
  }
}

/** The canvases taken, by a browser that makes films of `codec`: what puts the page back as it was goes to `undo`. */
const taken = (options: TTakeOptions, codec: TCanvasCodec, quietly: (work: () => void) => void, undo: Array<() => void>): TTaking['found'] => {
  const soon = (ms: number, then: () => void) => options.later(ms, () => quietly(then))
  const now = () => performance.now()

  const canvases = new WeakMap<HTMLCanvasElement, TCanvas>()
  /** The encoders at work. */
  const encoders = new Set<VideoEncoder>()
  undo.push(() => {
    for (const encoder of encoders) if (encoder.state !== 'closed') encoder.close()
  })

  const canvas_of = (canvas: HTMLCanvasElement): TCanvas => {
    const had = canvases.get(canvas)
    if (had !== undefined) return had
    const copy = new OffscreenCanvas(2, 2)
    const one: TCanvas = {
      canvas,
      sight: start(Sight, { start: { _tag: 'Away' }, now, later: soon, tell: ({ _tag }) => sees[_tag](one) }),
      film: start(Film, { start: { _tag: 'Blank' }, now, later: soon, tell: ({ _tag }) => (_tag === 'Give' ? give(one) : let_go(one)) }),
      context: null,
      copy,
      pen: copy.getContext('2d'),
      width: 0,
      height: 0,
      alpha: true,
      ear: 'open',
      spare: BURST_MS,
      spent_at: now(),
      reel: null,
      size: 0,
    }
    canvases.set(canvas, one)
    return one
  }

  /* ── The film ──────────────────────────────────────────────────────────── */

  const let_go = (one: TCanvas) => {
    const { reel } = one
    if (reel === null) return
    one.reel = null
    encoders.delete(reel.encoder)
    if (reel.encoder.state !== 'closed') reel.encoder.close()
  }
  /** An encoder for its last copy, that says each frame as it comes out. */
  const reel_of = (one: TCanvas, name: number): TReel => {
    const { canvas, copy, width, height, alpha, film } = one
    /** Frames come out since the last that stands by itself; before the first, none is read. */
    let n: number | undefined
    /** What its encoder said its colours mean, with its first frame. */
    let colours: TCanvasColours | undefined
    const encoder = new VideoEncoder({
      output: (chunk, about) =>
        quietly(() => {
          const alone = chunk.type === 'key'
          if (!alone && n === undefined) return
          n = alone || n === undefined ? 0 : n + 1
          const bytes = new Uint8Array(chunk.byteLength)
          chunk.copyTo(bytes)
          film.send({ _tag: 'Came' })
          one.size = bytes.length
          const said = { n, bytes: base64(bytes) }
          colours = colours_in(about?.decoderConfig?.colorSpace) ?? colours
          const key: TCanvasKey = { codec, width, height, ...(alpha ? { alpha } : {}), ...(colours === undefined ? {} : { colours }) }
          options.say(name, alone ? { ...said, key } : said, canvas)
        }),
      error: (cause) => {
        // Of one let go since, nothing is asked.
        if (one.reel?.encoder !== encoder) return
        // One the browser took back, for a page that left it unused, is made again as it is needed.
        film.send({ _tag: cause.name === 'QuotaExceededError' ? 'TakenBack' : 'Broke' })
        if (film.state._tag === 'Never') quietly(() => options.missed(cause))
      },
    })
    encoder.configure(configured(codec, copy.width, copy.height))
    encoders.add(encoder)
    return { encoder, name, width, height, alpha, given: 0 }
  }

  /** The copy given to the encoder: the one it has, or another for another film. */
  const give = (one: TCanvas) => {
    const { canvas, copy, width, height, alpha, film } = one
    const name = options.name(canvas)
    if (name === undefined) return film.send({ _tag: 'Away' })
    if (!options.seen()) film.send({ _tag: 'Unseen' })
    const { reel: was } = one
    if (was !== null && (was.name !== name || was.width !== width || was.height !== height || was.alpha !== alpha)) let_go(one)
    const reel = (one.reel ??= reel_of(one, name))
    if (reel.encoder.encodeQueueSize > 2) return film.send({ _tag: 'Behind' })
    let frame: VideoFrame
    try {
      frame = new VideoFrame(copy, { timestamp: Math.round(now() * 1_000), alpha: 'discard' })
    } catch (cause) {
      // A picture of another site's was drawn on it: no page may read it, now or later.
      film.send({ _tag: 'Refused' })
      return options.missed(cause)
    }
    reel.encoder.encode(frame, { keyFrame: reel.given % RUN_FRAMES === 0 })
    reel.given += 1
    frame.close()
  }

  /* ── A frame copied ────────────────────────────────────────────────────── */

  /** The canvas as it is now, small; one that can be seen through has how much of each colour there is under them. */
  const copied = (one: TCanvas) => {
    const { canvas, copy, pen } = one
    if (pen === null || canvas.width === 0 || canvas.height === 0) return false
    one.width = canvas.width
    one.height = canvas.height
    const scale = Math.min(1, Math.sqrt(MOST_PIXELS / (canvas.width * canvas.height)))
    const width = even(canvas.width * scale)
    const height = even(canvas.height * scale)
    one.alpha = seen_through(one.context)
    const whole = one.alpha ? height * 2 : height
    if (copy.width !== width || copy.height !== whole) {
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
  /** Its next drawing is heard, by an ear that is `open` or one that only marks it `missed`. */
  const listens = (one: TCanvas, ear: TEar) => {
    one.ear = ear
    // Whoever drew last: one that need not have been asked of again is asked once more, and no canvas goes unheard.
    asked = null
  }
  /** Not asked about for `ms`. What was drawn on it meanwhile is taken then, where it is still there: it may be the last of it. */
  const rest = (one: TCanvas, ms: number) => {
    listens(one, 'shut')
    soon(ms, () => {
      const { ear, context } = one
      listens(one, 'open')
      if (ear === 'missed' && context !== null && lasts(context)) take(one)
    })
  }
  /** Copied, if there is anything to copy; and a rest after it, if that took more than its share. */
  const copied_in_time = (one: TCanvas): boolean => {
    const from = now()
    one.spare = Math.min(BURST_MS, one.spare + (from - one.spent_at) * SHARE)
    const made = copied(one)
    one.spent_at = now()
    one.spare -= one.spent_at - from
    if (one.spare > 0) listens(one, 'open')
    else rest(one, -one.spare / SHARE)
    return made
  }
  /** Its frame taken: the page's own code has ended, and the browser has not shown it yet. */
  const take = (one: TCanvas, left = SETTLE_FRAMES) => {
    const { canvas, film } = one
    if (film.state._tag === 'Never') return
    if (options.name(canvas) === undefined) return rest(one, PASS_MS)
    if (!copied_in_time(one)) return
    const { state } = film
    // One that waits already goes as it is by then: most of what a busy canvas draws.
    if (state._tag !== 'Filming' || !state.fresh || state.left !== left) film.send({ _tag: 'Copied', left })
  }
  /** Something was drawn, with this. */
  const drew = (context: object) => {
    const canvas = 'canvas' in context ? context.canvas : null
    if (!(canvas instanceof HTMLCanvasElement)) return
    const one = canvas_of(canvas)
    asked = context
    one.context = context
    if (one.ear !== 'open') {
      one.ear = 'missed'
      return
    }
    if (one.sight.state._tag !== 'Heard') one.sight.send({ _tag: 'Drawn' })
    one.ear = 'shut'
    queueMicrotask(() => quietly(() => take(one)))
  }

  /* ── Drawn before this came, by a worker, or off the page ──────────────── */

  const glass = () => new OffscreenCanvas(16, 16).getContext('2d', { willReadFrequently: true })
  let looking = glass()
  /** Is there anything on it: asked once of a canvas nothing has been seen to draw on. */
  const blank = ({ canvas, film }: TCanvas): boolean => {
    if (looking === null || canvas.width === 0 || canvas.height === 0) return true
    looking.clearRect(0, 0, 16, 16)
    looking.drawImage(canvas, 0, 0, 16, 16)
    try {
      return looking.getImageData(0, 0, 16, 16).data.every((value) => value === 0)
    } catch (cause) {
      // A picture of another site's was drawn on it: no page may read it, nor what it was looked at through.
      looking = glass()
      film.send({ _tag: 'Refused' })
      options.missed(cause)
      return true
    }
  }
  const sees: Readonly<Record<TSightCommand['_tag'], (one: TCanvas) => void>> = {
    /** What stands on it already, which no drawing says: of WebGL and WebGPU, mostly nothing until they draw again. */
    Look: (one) => {
      const { canvas, film, sight } = one
      if (film.state._tag === 'Never' || !canvas.isConnected) return void sight.send({ _tag: 'Left' })
      if (options.name(canvas) === undefined || blank(one)) return
      try {
        // It has something on it, so it has what drew it: asked for, that is given, or `null` for another
        // kind, which its next drawing tells; a canvas handed to a worker says so.
        one.context ??= canvas.getContext('2d')
      } catch {
        return void sight.send({ _tag: 'Handed' })
      }
      sight.send({ _tag: 'Drawn' })
      take(one)
    },
    /** One a worker draws on. Sharp enough as it is: the next look sees to it. */
    Take: (one) => {
      const { canvas, film, sight, size } = one
      if (film.state._tag === 'Never' || !canvas.isConnected) return void sight.send({ _tag: 'Left' })
      if (document.visibilityState === 'visible') take(one, 0)
      sight.send({ _tag: size > 0 && size <= STILL_BYTES ? 'Same' : 'Moved' })
    },
    /** Moved in its page, or the page told anew. What it shows is copied where it is still there, or is its last copy. */
    Again: (one) => {
      const { canvas, context, film, sight } = one
      if (film.state._tag === 'Never' || options.name(canvas) === undefined) return
      listens(one, 'open')
      if (sight.state._tag === 'Afar' || (context !== null && lasts(context))) {
        if (copied_in_time(one)) film.send({ _tag: 'Anew', left: SETTLE_FRAMES })
      } else if (film.state._tag !== 'Blank') film.send({ _tag: 'Anew', left: 0 })
      else if (!blank(one)) take(one)
    },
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

  const tell = (canvas: HTMLCanvasElement, _tag: 'Found' | 'Handed') => quietly(() => void canvas_of(canvas).sight.send({ _tag }))
  quietly(() => {
    for (const name in DRAWS) {
      // effect-allow(no-unknown): a class this browser may not have
      const kind: unknown = Reflect.get(globalThis, name)
      if (kind instanceof Function) for (const draws of DRAWS[name] ?? []) hook(kind.prototype, draws, heard)
    }
    hook(HTMLCanvasElement.prototype, 'transferControlToOffscreen', (canvas) => {
      if (canvas instanceof HTMLCanvasElement) tell(canvas, 'Handed')
    })
    for (const canvas of document.querySelectorAll('canvas')) if (canvas.matches(options.select)) tell(canvas, 'Found')
  })

  // The page is telling what it added: looked at once that is done.
  return (canvas) => {
    if (canvas.matches(options.select)) queueMicrotask(() => tell(canvas, 'Found'))
  }
}
