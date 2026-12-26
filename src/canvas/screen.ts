/**
 * What was drawn on a canvas, drawn again: a film's frames (`../domain/canvas.ts`) through the browser's own
 * video decoder, which works off the page's thread. Both players draw with it: the DOM player into its
 * frame (`../player-dom/film.ts`), a console of its own onto a canvas ({@link draw_film}).
 *
 * A moment of a film is a frame and those it was drawn over, back to one that stands by itself: a player
 * holds that chain ({@link TFilm}), and a screen reads only what it has not read yet of it. So playing
 * on costs a frame each, and a jump anywhere ten seconds of frames at most.
 */
// effect-allow-file(no-loop, no-let, no-nullish-compare, no-try, no-base64, prefer-schema): the player's work per frame of a film (docs/effect-rules.md, "Hot paths"), called from the Effect that builds the player
// @effect-diagnostics preferEffectArray:off preferEffectString:off the same
import * as Predicate from 'effect/Predicate'

import { CANVAS_CODECS, colours_in, type TCanvasCodec, type TCanvasFrame, type TCanvasKey } from '../domain/canvas'
import { start } from '../host'
import { Screen } from './screen.written'

/** A frame, how it is read, and the one it is drawn over; none before one that stands by itself. */
export type TFilm = { readonly before: TFilm | null; readonly n: number; readonly bytes: string; readonly key: TCanvasKey }

/** The film with one more frame. One that does not follow (what came between was lost) is left out, until one that stands by itself. */
export const film_on = (film: TFilm | null, { n, bytes, key }: TCanvasFrame): TFilm | null => {
  if (key !== undefined) return { before: null, n: 0, bytes, key }
  return film !== null && n === film.n + 1 ? { before: film, n, bytes, key: film.key } : film
}

const is_codec = <A>(value: A): value is A & TCanvasCodec => CANVAS_CODECS.some((codec) => codec === value)
const is_side = <A>(value: A): value is A & number => Predicate.isNumber(value) && Number.isInteger(value) && value > 0
/** A frame of the wire, read field by field; nothing for what is not one (rrweb's own canvas event). */
export const frame_in = <A>(data: A): TCanvasFrame | undefined => {
  if (!Predicate.hasProperty(data, 'bytes') || !Predicate.hasProperty(data, 'n')) return undefined
  const { bytes, n } = data
  if (!Predicate.isString(bytes) || !Predicate.isNumber(n)) return undefined
  if (!Predicate.hasProperty(data, 'key')) return { n, bytes }
  const { key } = data
  if (!Predicate.hasProperty(key, 'codec') || !Predicate.hasProperty(key, 'width') || !Predicate.hasProperty(key, 'height')) return undefined
  const { codec, width, height } = key
  if (!is_codec(codec) || !is_side(width) || !is_side(height)) return undefined
  const colours = Predicate.hasProperty(key, 'colours') ? colours_in(key.colours) : undefined
  const alpha = Predicate.hasProperty(key, 'alpha') && key.alpha === true
  return { n, bytes, key: { codec, width, height, ...(alpha ? { alpha } : {}), ...(colours === undefined ? {} : { colours }) } }
}

export type TScreen = {
  /** The film as it stood after this frame, drawn once it is read; nothing when it is what was asked for last. */
  readonly show: (film: TFilm) => void
  readonly close: () => void
}
export type TScreenOptions = {
  /** A picture, ready: the canvas it is on is the screen's, and drawn over by the next. */
  readonly draw: (picture: OffscreenCanvas, key: TCanvasKey) => void
  /** This browser cannot read it: said once, and again only once it has read another. */
  readonly failed: (cause: TCause) => void
}
/** What went wrong. */
// effect-allow(no-unknown): whatever the browser threw, carried to the log and never read
export type TCause = unknown

/** What a film can be seen through, put back: its lower half is how much there is of the colours in its upper. */
const seen_through = (pen: OffscreenCanvasRenderingContext2D, width: number, height: number): ImageData => {
  const picture = pen.getImageData(0, 0, width, height)
  const { data } = picture
  const much = pen.getImageData(0, height, width, height).data
  for (let at = 0; at < data.length; at += 4) {
    const said = much[at] ?? 0
    // Nearly all and nearly none are all and none: a film's white and black are not quite so.
    const alpha = said < 10 ? 0 : said > 245 ? 255 : said
    // The array keeps each within 0 and 255 itself.
    if (alpha > 0 && alpha < 255) for (let of = at; of < at + 3; of += 1) data[of] = ((data[of] ?? 0) * 255) / alpha
    data[at + 3] = alpha
  }
  return picture
}

/** How a film is read: two whose texts are the same are read by one decoder. */
const read_by = ({ codec, colours }: TCanvasKey): string =>
  [codec, colours?.matrix, colours?.primaries, colours?.transfer, colours?.fullRange].join(' ')

/** A screen for one canvas's film. In a browser with no video decoder it says so once, and draws nothing. */
export const screen = ({ draw, failed }: TScreenOptions): TScreen => {
  const picture = new OffscreenCanvas(2, 2)
  const pen = picture.getContext('2d')
  /** Where a film that can be seen through is read back. */
  let read: OffscreenCanvasRenderingContext2D | null = null
  let decoder: VideoDecoder | null = null
  /** What was asked for last, and the number its frame has in the decoder: the only one drawn when it comes out. */
  let last: TFilm | null = null
  let given = 0
  /** Why it could not be read, for whom it is said to. */
  let why: TCause

  const drawn = (frame: VideoFrame, { key }: TFilm) => {
    const { displayWidth: width, displayHeight: whole } = frame
    const height = key.alpha === true ? whole / 2 : whole
    if (picture.width !== width || picture.height !== height) {
      picture.width = width
      picture.height = height
    }
    if (pen === null) return
    if (key.alpha === true) {
      read ??= new OffscreenCanvas(width, whole).getContext('2d', { willReadFrequently: true })
      if (read === null) return
      if (read.canvas.width !== width || read.canvas.height !== whole) {
        read.canvas.width = width
        read.canvas.height = whole
      }
      read.drawImage(frame, 0, 0)
      pen.putImageData(seen_through(read, width, height), 0, 0)
    } else pen.drawImage(frame, 0, 0)
    draw(picture, key)
  }
  const output = (frame: VideoFrame) => {
    try {
      if (last === null || frame.timestamp !== given) return
      drawn(frame, last)
      if (reading.state._tag === 'Retrying') reading.send({ _tag: 'Drew' })
    } catch (cause) {
      failed(cause)
    } finally {
      frame.close()
    }
  }
  /** A decoder for films read as this one is; the answer closes it. */
  const opened = ({ codec, colours }: TCanvasKey, broke: (cause: TCause) => void): (() => void) => {
    let made: VideoDecoder | null = null
    try {
      made = new VideoDecoder({ output, error: broke })
      made.configure({ codec, optimizeForLatency: true, ...(colours === undefined ? {} : { colorSpace: colours }) })
      decoder = made
    } catch (cause) {
      broke(cause)
    }
    return () => {
      if (made !== null && made.state !== 'closed') made.close()
      if (decoder === made) decoder = null
    }
  }
  /** Is it read, and how (`./screen.machine.ts`)? */
  const reading = start(Screen, {
    start: { _tag: 'Shut' },
    tell: () => failed(why),
    work: {
      decode: (_, answer) =>
        last === null
          ? undefined
          : opened(last.key, (cause) => {
              why = cause
              answer({ _tag: 'Broke' })
            }),
    },
  })

  return {
    show: (film) => {
      if (film === last) return
      const { state } = reading
      const by = read_by(film.key)
      // What a decoder has read is read on from; for another, it is all read again.
      const on = (state._tag === 'Reading' || state._tag === 'Retrying') && state.by === by
      const frames: Array<TFilm> = []
      for (let at: TFilm | null = film; at !== null && !(on && at === last); at = at.before) frames.push(at)
      last = film
      if (!on) reading.send({ _tag: 'Ask', by })
      try {
        for (const { n, bytes } of frames.reverse()) {
          // None in this browser, which was said.
          if (decoder === null) return
          given += 1
          const data = Uint8Array.from(atob(bytes), (letter) => letter.charCodeAt(0))
          decoder.decode(new EncodedVideoChunk({ type: n === 0 ? 'key' : 'delta', timestamp: given, data }))
        }
      } catch (cause) {
        why = cause
        reading.send({ _tag: 'Broke' })
      }
    },
    close: () => {
      last = null
      reading.send({ _tag: 'Close' })
    },
  }
}

/* ── Onto a canvas of a console's own ────────────────────────────────────── */

const screens = new WeakMap<HTMLCanvasElement, TScreen>()

/**
 * A film as it stood after this frame, drawn onto a canvas of a console's own page once it is read; nothing,
 * and the canvas is wiped. Called as often as the console draws: the same frame again costs nothing.
 */
export const draw_film = (canvas: HTMLCanvasElement, film: TFilm | null, failed: TScreenOptions['failed'] = () => {}): void => {
  const pen = canvas.getContext('2d')
  if (pen === null) return
  const had = screens.get(canvas)
  if (film === null) {
    if (had === undefined) return
    had.close()
    screens.delete(canvas)
    return pen.clearRect(0, 0, canvas.width, canvas.height)
  }
  const one =
    had ??
    screen({
      failed,
      draw: (picture) => {
        if (screens.get(canvas) !== one) return
        canvas.width = picture.width
        canvas.height = picture.height
        pen.drawImage(picture, 0, 0)
      },
    })
  screens.set(canvas, one)
  one.show(film)
}
