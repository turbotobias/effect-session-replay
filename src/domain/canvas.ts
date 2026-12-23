/**
 * What was drawn on a `<canvas>`, as both formats carry it: a film of a few frames a second, made by the
 * browser's own video encoder (`../canvas/take.ts`) and read by its decoder (`../canvas/screen.ts`).
 *
 * Its shapes are Schemas (`./shape.ts`: `CanvasFrame`, `CanvasKey`), read here as types alone: the
 * recorder and the player carry no Schema.
 */
import type { CanvasFrame, CanvasKey } from './shape'

/**
 * The kinds of film a frame may be of, the first a browser can make being the one it makes: VP9, VP8,
 * then H.264, each up to 1,280 by 1,600 pixels. Every browser that makes one of them plays all three.
 */
export const CANVAS_CODECS = ['vp09.00.40.08', 'vp8', 'avc1.42E028'] as const
export type TCanvasCodec = (typeof CANVAS_CODECS)[number]

/** How a frame that stands by itself, and those after it, are read (`CanvasKey`). */
export type TCanvasKey = typeof CanvasKey.Type

/** One frame (`CanvasFrame`). */
export type TCanvasFrame = typeof CanvasFrame.Type
