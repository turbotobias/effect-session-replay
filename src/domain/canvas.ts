/**
 * What was drawn on a `<canvas>`, as both formats carry it: a film of a few frames a second, made by the
 * browser's own video encoder (`../canvas/take.ts`) and read by its decoder (`../canvas/screen.ts`).
 *
 * Its shapes are Schemas (`./shape.ts`: `CanvasFrame`, `CanvasKey`), read here as types alone: the
 * recorder and the player carry no Schema.
 */
import * as Predicate from 'effect/Predicate'

import type { CanvasColours, CanvasFrame, CanvasKey } from './shape'

/**
 * The kinds of film a frame may be of, the first a browser can make being the one it makes: VP9, VP8,
 * then H.264, each up to 1,280 by 1,600 pixels. Every browser that makes one of them plays all three.
 */
export const CANVAS_CODECS = ['vp09.00.40.08', 'vp8', 'avc1.42E028'] as const
export type TCanvasCodec = (typeof CANVAS_CODECS)[number]

/**
 * What a film's colours mean, as WebCodecs names it: an encoder says it, and a decoder that is not told takes
 * another, whose colours are a little off.
 */
export const COLOUR_MATRIX = ['rgb', 'bt709', 'bt470bg', 'smpte170m'] as const
export const COLOUR_PRIMARIES = ['bt709', 'bt470bg', 'smpte170m'] as const
export const COLOUR_TRANSFER = ['bt709', 'smpte170m', 'iec61966-2-1'] as const

const one_of = <T extends string, A>(names: ReadonlyArray<T>, value: A): value is A & T => {
  const all: ReadonlyArray<string> = names
  return Predicate.isString(value) && all.includes(value)
}

/** A colour space the wire carries, read from what an encoder said or a frame holds; nothing for one said in part. */
export const colours_in = <A>(said: A): TCanvasColours | undefined => {
  if (!Predicate.hasProperty(said, 'matrix') || !Predicate.hasProperty(said, 'primaries') || !Predicate.hasProperty(said, 'transfer') || !Predicate.hasProperty(said, 'fullRange'))
    return undefined
  const { matrix, primaries, transfer, fullRange } = said
  if (!one_of(COLOUR_MATRIX, matrix) || !one_of(COLOUR_PRIMARIES, primaries) || !one_of(COLOUR_TRANSFER, transfer) || !Predicate.isBoolean(fullRange)) return undefined
  return { matrix, primaries, transfer, fullRange }
}
export type TCanvasColours = typeof CanvasColours.Type

/** How a frame that stands by itself, and those after it, are read (`CanvasKey`). */
export type TCanvasKey = typeof CanvasKey.Type

/** One frame (`CanvasFrame`). */
export type TCanvasFrame = typeof CanvasFrame.Type
