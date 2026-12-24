/**
 * A replay's chunk as Effect UI's message log records it: what
 * the recorder sends (`../record`), the Worker keeps as sent, and a console's
 * player reads (`../player`).
 *
 * A chunk is ten seconds or so of a visit, gzipped by the tab:
 *
 * - **`frames`**: the message log's entries as `MessageLog.makeEncoded` wrote
 *   them — the versioned Wire of `@effect/ui`, every Model, message, prop and
 *   query result encoded through its component's own Schemas, every
 *   `Schema.Redacted` in them sent as `{ "~redacted": true }`. A message keeps
 *   its `_tag` in clear, so what readers did can be counted across visits.
 * - **`side`**: what the Model does not hold, sampled — where the page is
 *   scrolled to, where the pointer is (a mouse's, a few times a second), each
 *   press, the window's size and whether the tab is in sight.
 *
 * Total and synchronous, so plain values and Schemas (R1).
 *
 * @see ./shape.ts — the head every chunk travels with
 */
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Rec from 'effect/Record'
import * as Schema from 'effect/Schema'

import { CanvasFrame, LOG_FORMAT } from './shape'
import { StoryMark } from './story'

/** A moment, as `Date.now()` and Effect's clock say it in a browser: ms since 1970. */
const At = Schema.Finite

/** A distance on the page, in CSS pixels, rounded. */
const Px = Schema.Int

/**
 * One thing the tab saw beside the log:
 *
 * - `Scroll` — the page's scroll position (`scrollX`, `scrollY`), at most
 *   every {@link SCROLL_MS}, and the page's height then (v0.14.0);
 * - `Pointer` — a mouse's or a pen's place in the window, at most every
 *   {@link POINTER_MS} (a finger has none until it presses);
 * - `Press` — a press of any pointer, where in the window: a finger's that scrolls is one too;
 * - `Tap` — a click or a tap (v0.14.0), where in the window, the page's height then, and whether it was on
 *   something that stays in place as the page scrolls (a bar, a header): what a heatmap places (`../heat`);
 * - `Viewport` — the window's inner size, as the visit starts and after it changes;
 * - `Visibility` — the tab hidden or in sight again;
 * - `Page` — the page the tab is on, as the router moves it;
 * - `Story` — a mark of the visit's story (`effect-session-replay/story`): an error, a request
 *   failed or slow, a rage or dead tap, the page's load, the product's step;
 * - `Canvas` — a frame of what was drawn on a canvas the product asked for (`./canvas.ts`), the canvas by a
 *   number of its own, and where it is: on the page, not in the window, so it moves as the page is scrolled;
 * - `CanvasGone` — that canvas is no longer on the page.
 *
 * A member a player does not know is left out, never the chunk (`log_chunk_of`).
 */
export const Side = Schema.Union([
  Schema.TaggedStruct('Scroll', { at: At, x: Px, y: Px, height: Schema.optionalKey(Px) }),
  Schema.TaggedStruct('Pointer', { at: At, x: Px, y: Px }),
  Schema.TaggedStruct('Press', { at: At, x: Px, y: Px }),
  Schema.TaggedStruct('Tap', { at: At, x: Px, y: Px, height: Px, fixed: Schema.Boolean }),
  Schema.TaggedStruct('Viewport', { at: At, width: Px, height: Px }),
  Schema.TaggedStruct('Visibility', { at: At, visible: Schema.Boolean }),
  Schema.TaggedStruct('Page', { at: At, path: Schema.String }),
  Schema.TaggedStruct('Story', { at: At, mark: StoryMark }),
  Schema.TaggedStruct('Canvas', { at: At, id: Schema.Int, x: Px, y: Px, width: Px, height: Px, ...CanvasFrame.fields }),
  Schema.TaggedStruct('CanvasGone', { at: At, id: Schema.Int }),
])
export type TSide = typeof Side.Type

/** How often the scroll position is sampled while the page moves. */
export const SCROLL_MS = 150

/** How often a mouse's place is sampled while it moves. */
export const POINTER_MS = 100

/**
 * One chunk. `wire` is the Wire's version the frames are in
 * (`MessageLog.wireVersion`), `build` the build that recorded them (the
 * product's build name; empty under `vite dev`). The frames are read by the
 * player through `MessageLog.Wire`, frame by frame: one it cannot read is
 * left out, never the chunk.
 */
export const LogChunk = Schema.Struct({
  format: Schema.Literal(LOG_FORMAT),
  wire: Schema.Int,
  build: Schema.String,
  frames: Schema.Array(Schema.Unknown),
  side: Schema.Array(Side),
})
export type TLogChunk = typeof LogChunk.Type

/** A chunk as its bytes say it, unzipped: JSON. */
export const LogChunkJson = Schema.fromJsonString(LogChunk)

/** A chunk as a player first reads it: the chunk, its side samples not yet read one by one. */
const LogChunkShell = Schema.Struct({ ...LogChunk.fields, side: Schema.Array(Schema.Unknown) })

const decode_shell = Schema.decodeUnknownOption(LogChunkShell)
const decode_side = Schema.decodeUnknownOption(Side)

/**
 * A chunk read as a player reads it: its side samples one by one, so one a newer recorder sent
 * that this player does not know is left out, never the chunk. None for what is not a chunk.
 */
// effect-allow(no-unknown): the input LogChunk decodes, whatever a fetched chunk's JSON held
export const log_chunk_of = (value: unknown): Option.Option<TLogChunk> =>
  Option.map(decode_shell(value), (shell) => ({
    ...shell,
    side: Arr.getSomes(Arr.map(shell.side, (item) => decode_side(item))),
  }))

/**
 * A frame as the log's Schema leaves it, `MessageLog.Wire`'s to read (`LogChunk.frames`), and any
 * value in one: what the player reads field by field.
 */
type TFrame = TLogChunk['frames'][number]

/** Is this a mark the recorder put in a value's place: an object with that one key (`{ "~same": true }`, `./trim.ts`). */
const is_mark = <K extends '~same' | '~redacted' | '~moved'>(value: TFrame, key: K): value is { readonly [key in K]: TFrame } =>
  Predicate.isObject(value) && Predicate.isNotUndefined(value[key]) && Rec.size(value) === 1

/** The values of a frame the recorder may say in part (`../record/frames.ts`). */
const FILLED = ['props', 'model', 'queries'] as const
/** An instance's last ones, each whole. */
type TLast = { -readonly [field in (typeof FILLED)[number]]?: TFrame }

/** A value put back whole from the last one its instance had: a mark with no last one stays as it is. */
const put_back = (value: TFrame, last: TFrame): TFrame => {
  if (Predicate.isUndefined(last)) return value
  if (is_mark(value, '~same')) return last
  if (!is_mark(value, '~moved') || !Predicate.isObject(last)) return value
  const fields = value['~moved']
  return Predicate.isObject(fields) ? { ...last, ...fields } : value
}

/**
 * The frames whole again, as the runtime gave them, so `Story.fromLog` and a player read each alone: a
 * `~same` put back as the props (or Model) its instance last had, from any earlier frame of its own, and
 * a `~moved` as the last ones with those fields moved. A mark whose instance never said the value before
 * stays as it is.
 */
export const filled = (frames: TLogChunk['frames']): TLogChunk['frames'] => {
  /** What each instance last had, by its number. */
  const instances = new Map<number, TLast>()
  return Arr.map(frames, (frame) => {
    if (!Predicate.isObject(frame)) return frame
    const { _tag, instance } = frame
    if (!Predicate.isNumber(instance)) return frame
    if (_tag === 'Unmounted') {
      instances.delete(instance)
      return frame
    }
    const last = instances.get(instance) ?? {}
    instances.set(instance, last)
    return Arr.reduce(FILLED, frame, (whole, field) => {
      const said = frame[field]
      if (Predicate.isUndefined(said)) return whole
      const value = put_back(said, last[field])
      // A mark nothing was put back for is no value to put back later.
      if (value !== said || !(is_mark(said, '~same') || is_mark(said, '~moved'))) last[field] = value
      return value === said ? whole : { ...whole, [field]: value }
    })
  })
}

/** What a player draws where the log says `{ "~redacted": true }`: never what was there. */
export const STAND_IN = '•••'

/**
 * A frame with every redacted value put back as {@link STAND_IN}, so its
 * component's Schemas read it — a `Schema.Redacted(Schema.String)` takes a
 * string from JSON — and a player draws the field as filled, never with what
 * filled it. A truncated or unserialisable value stays what it is: nothing
 * reads it, and the player keeps the state it had (`../player`). A value with
 * nothing redacted in it is handed back itself, not a copy.
 */
export const stand_ins = (value: TFrame): TFrame => {
  if (Arr.isArray(value)) {
    // effect-allow(no-let): copied only once something in it is redacted, and most lists hold nothing that is
    let drawn: Array<TFrame> | undefined
    // effect-allow(no-loop): every value of a visit's log goes through here as a player opens it
    for (const [at, item] of value.entries()) {
      const shown = stand_ins(item)
      if (shown !== item) (drawn ??= Arr.copy(value))[at] = shown
    }
    return drawn ?? value
  }
  if (!Predicate.isObject(value)) return value
  if (is_mark(value, '~redacted')) return STAND_IN
  // effect-allow(no-let): as above
  let drawn: Record<string, TFrame> | undefined
  // effect-allow(no-loop): as above
  for (const key of Rec.keys(value)) {
    const shown = stand_ins(value[key])
    if (shown !== value[key]) (drawn ??= { ...value })[key] = shown
  }
  return drawn ?? value
}
