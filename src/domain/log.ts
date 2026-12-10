/**
 * A replay's chunk as Effect UI's message log records it (Pace's D598): what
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
import * as Schema from 'effect/Schema'

import { LOG_FORMAT } from './shape'
import { StoryMark } from './story'

/** A moment, as `Date.now()` and Effect's clock say it in a browser: ms since 1970. */
const At = Schema.Finite

/** A distance on the page, in CSS pixels, rounded. */
const Px = Schema.Int

/**
 * One thing the tab saw beside the log:
 *
 * - `Scroll` — the page's scroll position (`scrollX`, `scrollY`), at most
 *   every {@link SCROLL_MS};
 * - `Pointer` — a mouse's or a pen's place in the window, at most every
 *   {@link POINTER_MS} (a finger has none until it presses);
 * - `Press` — a press of any pointer, where in the window;
 * - `Viewport` — the window's inner size, as the visit starts and after it changes;
 * - `Visibility` — the tab hidden or in sight again;
 * - `Page` — the page the tab is on, as the router moves it;
 * - `Story` — a mark of the visit's story (v0.4.0, `effect-session-replay/story`): an error, a request
 *   failed or slow, a rage or dead tap, the page's load, the product's step.
 *
 * A member a player does not know is left out, never the chunk (`log_chunk_of`).
 */
export const Side = Schema.Union([
  Schema.TaggedStruct('Scroll', { at: At, x: Px, y: Px }),
  Schema.TaggedStruct('Pointer', { at: At, x: Px, y: Px }),
  Schema.TaggedStruct('Press', { at: At, x: Px, y: Px }),
  Schema.TaggedStruct('Viewport', { at: At, width: Px, height: Px }),
  Schema.TaggedStruct('Visibility', { at: At, visible: Schema.Boolean }),
  Schema.TaggedStruct('Page', { at: At, path: Schema.String }),
  Schema.TaggedStruct('Story', { at: At, mark: StoryMark }),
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
 * A chunk read as a player reads it (v0.4.0): the chunk, its side samples one by one, so one a
 * newer recorder sent that this player does not know is left out, never the chunk. None for what
 * is not a chunk.
 */
// effect-allow(no-unknown): the input LogChunk decodes, whatever a fetched chunk's JSON held
export const log_chunk_of = (value: unknown): Option.Option<TLogChunk> =>
  Option.map(decode_shell(value), (shell) => ({
    ...shell,
    side: shell.side.flatMap((item) => Option.toArray(decode_side(item))),
  }))

/**
 * A frame as the log's Schema leaves it, `MessageLog.Wire`'s to read (`LogChunk.frames`), and any
 * value in one: what the player reads field by field.
 */
type TFrame = TLogChunk['frames'][number]

/** A frame's field, whatever the frame is: nothing of what is not an object. */
const field_of = <A>(frame: A, key: string) => (Predicate.isObject(frame) ? frame[key] : undefined)

/** `{ "~same": true }`: an update's props, sent as the ones its instance already had (`./trim.ts`). */
const is_same = <A>(value: A): boolean => {
  if (!Predicate.isObject(value)) return false
  const keys = Object.keys(value)
  return keys.length === 1 && keys[0] === '~same'
}

/**
 * The frames with every `~same` put back as the props its instance last had,
 * from its `Mounted`, `PropsChanged` or an earlier `Update`: as the runtime
 * gave them, so `Story.fromLog` and a player read every frame whole. A
 * `~same` whose instance never said its props stays as it is.
 */
export const filled = (frames: TLogChunk['frames']): TLogChunk['frames'] => {
  /** Each instance's last props, by its number. */
  const last = new Map<number, TFrame>()
  return frames.map((frame) => {
    const instance = field_of(frame, 'instance')
    if (!Predicate.isNumber(instance) || !Predicate.isObject(frame)) return frame
    if (frame['_tag'] === 'Unmounted') {
      last.delete(instance)
      return frame
    }
    const props = frame['props']
    if (Predicate.isUndefined(props)) return frame
    if (!is_same(props)) {
      last.set(instance, props)
      return frame
    }
    return Option.match(Option.fromUndefinedOr(last.get(instance)), {
      onNone: () => frame,
      onSome: (had) => ({ ...frame, props: had }),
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
 * reads it, and the player keeps the state it had (`../player`).
 */
export const stand_ins = (value: TFrame): TFrame => {
  if (Arr.isArray(value)) return value.map(stand_ins)
  if (!Predicate.isObject(value)) return value
  const keys = Object.keys(value)
  if (keys.length === 1 && keys[0] === '~redacted') return STAND_IN
  return Object.fromEntries(keys.map((key) => [key, stand_ins(value[key])]))
}
