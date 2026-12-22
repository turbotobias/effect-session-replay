/**
 * One visit recorded as Effect UI's message log, as a console's player reads
 * it: the frames of every chunk in order, the state each part of the page was
 * in at a moment, and what the reader did around it — the plain part of a
 * product's player, which draws it with its own components (Pace's
 * `views/admin-detail/log-player.ts`).
 *
 * The state is the log's own: each part's Model as its last `Mounted` or
 * `Update` before the moment sent it, its props as its last `Mounted`,
 * `PropsChanged` or `Update` gave them (`~same` put back first, `filled`), every
 * redacted value a stand-in (`stand_ins`). Nothing is run again: a Model is
 * what the reader's build computed, so a console on another build reads it as
 * it was.
 *
 * Its words are `ReplayWords`', English unless a product gives its own; a
 * screen is named by the product's `ReplayPages.label`.
 *
 * Total and synchronous, so plain functions (R1), over Schemas' types: a frame is
 * what the log Schema says it is (`LogChunk`: anything), read field by field with
 * `Predicate` and `Option`; what a player makes of it is a Schema of its own.
 *
 * @see ../domain/log.ts — a chunk's shape
 * @see ../domain/trim.ts — what the recorder leaves out, and its marks
 */
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Order from 'effect/Order'
import * as Predicate from 'effect/Predicate'
import * as Result from 'effect/Result'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { Side, filled, stand_ins, type TLogChunk, type TSide } from '../domain/log'
import type { TReplayProblem } from '../domain/drawn'
import { WORDS_EN, type TReplayWords } from '../seams'
import { story_moments, type TStoryMoment } from '../story/model'

export { REPLAY_PROBLEMS, type TDrawnReport, type TReplayProblem } from '../domain/drawn'

/** A visit's log, every chunk's frames and samples in order, and the build that recorded it. */
export const VisitLog = Schema.Struct({ frames: Schema.Array(Schema.Unknown), side: Schema.Array(Side), build: Schema.String })
export type TVisitLog = typeof VisitLog.Type

/** One frame of the log, as its Schema says: anything, read field by field. */
type TFrame = TVisitLog['frames'][number]

/** The visit's chunks, in their order, as one log: the build is the first chunk's. */
export const visit_log_of = (chunks: ReadonlyArray<TLogChunk>): TVisitLog => ({
  frames: Arr.map(filled(Arr.flatMap(chunks, (chunk) => chunk.frames)), stand_ins),
  side: Arr.flatMap(chunks, (chunk) => chunk.side),
  build: chunks[0]?.build ?? '',
})

/** A field of a frame, whatever the frame is. */
const field = (frame: TFrame, key: string): TFrame => (Predicate.hasProperty(frame, key) ? frame[key] : undefined)

/** Words a frame says under `key`; none for anything else. */
const string_of = (frame: TFrame, key: string): string => {
  const said = field(frame, key)
  return Predicate.isString(said) ? said : ''
}

/** When a frame happened, ms since 1970; none for one that does not say. */
const at_of = (frame: TFrame): Option.Option<number> => Option.liftPredicate(field(frame, 'at'), Predicate.isNumber)

/** The visit's first and last moments, over the log and the samples beside it. */
export const span_of = (log: TVisitLog): { readonly start: number; readonly end: number } => {
  const times = [...Arr.getSomes(Arr.map(log.frames, at_of)), ...Arr.map(log.side, (item) => item.at)]
  return Arr.isReadonlyArrayNonEmpty(times)
    ? { start: Arr.min(times, Order.Number), end: Arr.max(times, Order.Number) }
    : { start: 0, end: 0 }
}

/** A part's name, as its path ends: `/App/EventPage[/oslo]/EventView` → `EventView`. */
export const part_name = (path: string): string =>
  Arr.lastNonEmpty(Str.split(path.replaceAll(/\[[^\]]*\]/g, ''), '/'))

/** A part of the page the log names, by its path, and when it was first there: 0 where its frame does not say. */
export const Part = Schema.Struct({ path: Schema.String, name: Schema.String, at: Schema.Finite })
export type TPart = typeof Part.Type

/** Every part the log mounted, in the order it first came. */
export const parts_of = (log: TVisitLog): ReadonlyArray<TPart> => {
  const mounted = Arr.flatMap(log.frames, (frame): ReadonlyArray<TPart> => {
    const path = string_of(frame, 'path')
    return field(frame, '_tag') === 'Mounted' && path !== ''
      ? [{ path, name: part_name(path), at: Option.getOrElse(at_of(frame), () => 0) }]
      : []
  })
  // The first of each path, in the order each first came.
  return Arr.dedupeWith(mounted, (a, b) => a.path === b.path)
}

/** One part's state at a moment, as the log sent it: its Model, props and results are the product's own. */
export const PartState = Schema.Struct({
  model: Schema.Unknown,
  props: Schema.Unknown,
  queries: Schema.Unknown,
  updates: Schema.Finite,
  mounted: Schema.Boolean,
})
export type TPartState = typeof PartState.Type

/** The state `path` was in at `at`: its last Model, props and results the log sent before it. */
export const state_at = (log: TVisitLog, path: string, at: number): TPartState | null =>
  Option.getOrNull(
    Arr.reduce(
      Arr.takeWhile(log.frames, (frame) => !Option.exists(at_of(frame), (when) => when > at)),
      Option.none<TPartState>(),
      (state, frame) => (field(frame, 'path') === path ? stepped(state, frame) : state),
    ),
  )

/** A part's state after one frame of its own. A frame that sends no results keeps the last ones. */
const stepped = (state: Option.Option<TPartState>, frame: TFrame): Option.Option<TPartState> => {
  const tag = field(frame, '_tag')
  const sent = field(frame, 'queries')
  const queries = Predicate.isUndefined(sent) ? Option.match(state, { onNone: () => null, onSome: (had) => had.queries ?? null }) : sent
  if (tag === 'Mounted') return Option.some({ model: field(frame, 'model'), props: field(frame, 'props'), queries, updates: 0, mounted: true })
  return Option.map(state, (had): TPartState => {
    if (tag === 'Update') return { ...had, model: field(frame, 'model'), props: field(frame, 'props'), queries, updates: had.updates + 1 }
    if (tag === 'PropsChanged') return { ...had, props: field(frame, 'props') }
    if (tag === 'Unmounted') return { ...had, mounted: false }
    return had
  })
}

/** What kind of moment it was: a message a part was sent, a page, a press, the tab left and back. */
export const MomentKind = Schema.Literals(['message', 'page', 'press', 'away', 'back'])
export type TMomentKind = typeof MomentKind.Type

/** Something the reader did or the page did, on the visit's line. */
export const Moment = Schema.Struct({ at: Schema.Finite, what: Schema.String, kind: MomentKind })
export type TMoment = typeof Moment.Type

/**
 * The visit's moments, in order: each message a part was sent (by its name and
 * the part's), each page opened (as the product names it), each press, the
 * tab hidden and back. A message that does not say when has no place on the line.
 */
export const moments_of = (
  log: TVisitLog,
  words: TReplayWords = WORDS_EN,
  label: (path: string) => string = (path) => path,
): ReadonlyArray<TMoment> => {
  const sent = Arr.flatMap(log.frames, (frame): ReadonlyArray<TMoment> => {
    // A message's name: its `_tag`, which the log keeps in clear whatever it carries.
    const tag = field(frame, '_tag') === 'Update' ? string_of(field(frame, 'message'), '_tag') : ''
    if (tag === '') return []
    const what = `${part_name(string_of(frame, 'path'))} · ${tag}`
    return at_of(frame).pipe(
      Option.map((at): TMoment => ({ at, what, kind: 'message' })),
      Option.toArray,
    )
  })
  const done = Arr.flatMap(log.side, (item): ReadonlyArray<TMoment> => {
    switch (item._tag) {
      case 'Page':
        return [{ at: item.at, what: label(item.path), kind: 'page' }]
      case 'Press':
        return [{ at: item.at, what: words.pressed, kind: 'press' }]
      case 'Visibility':
        return [{ at: item.at, what: item.visible ? words.back_tab : words.left_tab, kind: item.visible ? 'back' : 'away' }]
      case 'Scroll':
      case 'Pointer':
      case 'Viewport':
      case 'Story':
        return []
    }
  })
  return Arr.sortWith([...sent, ...done], (moment) => moment.at, Order.Number)
}

/** The last sample of a kind at or before `at`. */
const last_at = <T extends TSide['_tag']>(log: TVisitLog, tag: T, at: number): Option.Option<Extract<TSide, { readonly _tag: T }>> =>
  Arr.findLast(
    Arr.takeWhile(log.side, (item) => item.at <= at),
    (item): item is Extract<TSide, { readonly _tag: T }> => item._tag === tag,
  )

/** The window the reader had before the visit said, a laptop's. */
export const WINDOW_FIRST = { width: 1280, height: 800 } as const

/** How long a press stays drawn on the stage. */
export const PRESS_MS = 600

const Place = Schema.Struct({ x: Schema.Finite, y: Schema.Finite })

/** What the stage draws at a moment: the window, the page, where it was scrolled, the pointer, presses. */
export const Stage = Schema.Struct({
  width: Schema.Finite,
  height: Schema.Finite,
  path: Schema.String,
  scroll: Place,
  pointer: Schema.NullOr(Place),
  presses: Schema.Array(Schema.Struct({ x: Schema.Finite, y: Schema.Finite, age: Schema.Finite })),
  visible: Schema.Boolean,
})
export type TStage = typeof Stage.Type

export const stage_at = (log: TVisitLog, at: number): TStage => {
  const viewport = last_at(log, 'Viewport', at)
  const scroll = last_at(log, 'Scroll', at)
  return {
    width: Option.match(viewport, { onNone: () => WINDOW_FIRST.width, onSome: (said) => said.width }),
    height: Option.match(viewport, { onNone: () => WINDOW_FIRST.height, onSome: (said) => said.height }),
    path: Option.match(last_at(log, 'Page', at), { onNone: () => '', onSome: (page) => page.path }),
    scroll: Option.match(scroll, { onNone: () => ({ x: 0, y: 0 }), onSome: ({ x, y }) => ({ x, y }) }),
    pointer: Option.match(last_at(log, 'Pointer', at), { onNone: () => null, onSome: ({ x, y }) => ({ x, y }) }),
    presses: Arr.flatMap(log.side, (item) =>
      item._tag === 'Press' && item.at <= at && at - item.at < PRESS_MS ? [{ x: item.x, y: item.y, age: at - item.at }] : [],
    ),
    visible: Option.match(last_at(log, 'Visibility', at), { onNone: () => true, onSome: (said) => said.visible }),
  }
}

/** What a console says when the visit was recorded on another build than the one it runs. */
export const build_said = (
  recorded: string,
  here: string,
  words: TReplayWords = WORDS_EN,
): string | null =>
  recorded === '' || here === '' || recorded === here
    ? null
    : words.build_moved.replace('{recorded}', recorded).replace('{here}', here)

/** What a console says of a visit that sent no part of the page, in English. */
export const NOTHING_RECORDED = WORDS_EN.nothing_recorded

/* ── Did it play ─────────────────────────────────────────────────────────── */

/** What can be wrong with a log visit as a player reads it: one of every format's problems (`../domain/drawn.ts`). */
export type TLogProblem = Extract<TReplayProblem, 'unreadable' | 'no-log' | 'no-picture' | 'throws'>

/**
 * What is wrong with a log visit as a player read it, or nothing (v0.5.0): a
 * chunk it fetched that did not read (`read` fewer than `chunks`), a log with
 * no frame and no sample (`no-log`), or one where no part of the page ever
 * mounted, so there is no state to show (`no-picture`). A player asks it once
 * the chunks are in, and tells its product what it hears (`tell_drawn`,
 * `../health`).
 */
export const log_problem = (input: {
  readonly chunks: number
  readonly read: number
  readonly log: TVisitLog
}): TLogProblem | undefined => {
  if (input.read < input.chunks) return 'unreadable'
  if (input.log.frames.length === 0 && input.log.side.length === 0) return 'no-log'
  if (input.log.frames.length > 0 && parts_of(input.log).length === 0) return 'no-picture'
  return undefined
}

/**
 * A player's drawing, run: what it drew, or `throws` when it threw — the
 * player's own error, which a console would otherwise show as nothing.
 */
export const drawn_or_problem = <A>(draw: () => A): { readonly drawn: A } | { readonly problem: 'throws' } =>
  Result.match(Result.try(draw), {
    onSuccess: (drawn) => ({ drawn }),
    onFailure: () => ({ problem: 'throws' }),
  })

/* ── The clock ───────────────────────────────────────────────────────────── */

/** A moment in the visit as a clock says it: `0:07`, `12:30`, `1:02:03`. */
export const clock_said = (ms: number): string => {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const s = String(seconds % 60).padStart(2, '0')
  const minutes = Math.floor(seconds / 60)
  return minutes < 60
    ? `${minutes}:${s}`
    : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${s}`
}

/** The speeds a player plays at. */
export const SPEEDS = [1, 2, 4, 8] as const

/** The play button's word: pause while playing, play again at the end, play before. */
export const play_said = (
  playing: boolean,
  time: number,
  total: number,
  words: TReplayWords = WORDS_EN,
): string => (playing ? words.pause : time >= total && total > 0 ? words.play_again : words.play)

/**
 * The visit's story on its line (v0.4.0): each mark sampled beside the log (`Story`), at its
 * moment, in the log's own clock (ms since 1970, as `span_of`). A visit from before has none.
 */
export const story_of_log = (log: TVisitLog): ReadonlyArray<TStoryMoment> =>
  story_moments(Arr.filter(log.side, (item) => item._tag === 'Story'))
