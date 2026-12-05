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
 * Total and synchronous, so plain functions (R1).
 *
 * @see ../domain/log.ts — a chunk's shape
 * @see ../domain/trim.ts — what the recorder leaves out, and its marks
 */
import { filled, stand_ins, type TLogChunk, type TSide } from '../domain/log'
import type { TReplayProblem } from '../domain/drawn'
import { WORDS_EN, type TReplayWords } from '../seams'
import { story_moments, type TStoryMoment } from '../story/model'

export { REPLAY_PROBLEMS, type TDrawnReport, type TReplayProblem } from '../domain/drawn'

/** A visit's log, every chunk's frames and samples in order, and the build that recorded it. */
export type TVisitLog = {
  readonly frames: ReadonlyArray<unknown>
  readonly side: ReadonlyArray<TSide>
  readonly build: string
}

/** The visit's chunks, in their order, as one log: the build is the first chunk's. */
export const visit_log_of = (chunks: ReadonlyArray<TLogChunk>): TVisitLog => ({
  frames: filled(chunks.flatMap((chunk) => chunk.frames)).map(stand_ins),
  side: chunks.flatMap((chunk) => chunk.side),
  build: chunks[0]?.build ?? '',
})

/** A field of a frame, whatever the frame is. */
const field = (frame: unknown, key: string): unknown =>
  typeof frame === 'object' && frame !== null ? Reflect.get(frame, key) : undefined

const number_of = (value: unknown): number | undefined =>
  typeof value === 'number' ? value : undefined

const string_of = (value: unknown): string => (typeof value === 'string' ? value : '')

/** When a frame or a sample happened, ms since 1970. */
const at_of = (frame: unknown): number | undefined => number_of(field(frame, 'at'))

/** The visit's first and last moments, over the log and the samples beside it. */
export const span_of = (log: TVisitLog): { readonly start: number; readonly end: number } => {
  const times = [...log.frames.map(at_of), ...log.side.map((item) => item.at)].filter(
    (at): at is number => at !== undefined,
  )
  if (times.length === 0) return { start: 0, end: 0 }
  return { start: Math.min(...times), end: Math.max(...times) }
}

/** A part's name, as its path ends: `/App/EventPage[/oslo]/EventView` → `EventView`. */
export const part_name = (path: string): string =>
  path
    .replaceAll(/\[[^\]]*\]/g, '')
    .split('/')
    .at(-1) ?? path

/** A part of the page the log names, by its path, and when it was first there. */
export type TPart = { readonly path: string; readonly name: string; readonly at: number }

/** Every part the log mounted, in the order it first came. */
export const parts_of = (log: TVisitLog): ReadonlyArray<TPart> => {
  const seen: Record<string, true> = {}
  const parts: Array<TPart> = []
  for (const frame of log.frames) {
    if (field(frame, '_tag') !== 'Mounted') continue
    const path = string_of(field(frame, 'path'))
    if (path === '' || seen[path] === true) continue
    seen[path] = true
    parts.push({ path, name: part_name(path), at: at_of(frame) ?? 0 })
  }
  return parts
}

/** One part's state at a moment, as the log sent it. */
export type TPartState = {
  readonly model: unknown
  readonly props: unknown
  readonly queries: unknown
  readonly updates: number
  readonly mounted: boolean
}

/** The state `path` was in at `at`: its last Model, props and results the log sent before it. */
export const state_at = (log: TVisitLog, path: string, at: number): TPartState | null => {
  let state: TPartState | null = null
  for (const frame of log.frames) {
    if ((at_of(frame) ?? 0) > at) break
    if (field(frame, 'path') !== path) continue
    state = stepped(state, frame)
  }
  return state
}

/** A part's state after one frame of its own. A frame that sends no results keeps the last ones. */
const stepped = (state: TPartState | null, frame: unknown): TPartState | null => {
  const tag = field(frame, '_tag')
  const sent = field(frame, 'queries')
  const queries = sent === undefined ? (state?.queries ?? null) : sent
  if (tag === 'Mounted')
    return {
      model: field(frame, 'model'),
      props: field(frame, 'props'),
      queries,
      updates: 0,
      mounted: true,
    }
  if (state === null) return null
  if (tag === 'Update')
    return {
      ...state,
      model: field(frame, 'model'),
      props: field(frame, 'props'),
      queries,
      updates: state.updates + 1,
    }
  if (tag === 'PropsChanged') return { ...state, props: field(frame, 'props') }
  if (tag === 'Unmounted') return { ...state, mounted: false }
  return state
}

/** Something the reader did or the page did, on the visit's line. */
export type TMoment = { readonly at: number; readonly what: string; readonly kind: TMomentKind }
export type TMomentKind = 'message' | 'page' | 'press' | 'away' | 'back'

/** A message's name: its `_tag`, which the log keeps in clear whatever it carries. */
const message_tag = (message: unknown): string => string_of(field(message, '_tag'))

/**
 * The visit's moments, in order: each message a part was sent (by its name and
 * the part's), each page opened (as the product names it), each press, the
 * tab hidden and back.
 */
export const moments_of = (
  log: TVisitLog,
  words: TReplayWords = WORDS_EN,
  label: (path: string) => string = (path) => path,
): ReadonlyArray<TMoment> => {
  const moments: Array<TMoment> = []
  for (const frame of log.frames) {
    if (field(frame, '_tag') !== 'Update') continue
    const tag = message_tag(field(frame, 'message'))
    if (tag === '') continue
    moments.push({
      at: at_of(frame) ?? 0,
      what: `${part_name(string_of(field(frame, 'path')))} · ${tag}`,
      kind: 'message',
    })
  }
  for (const item of log.side) {
    if (item._tag === 'Page') moments.push({ at: item.at, what: label(item.path), kind: 'page' })
    else if (item._tag === 'Press') moments.push({ at: item.at, what: words.pressed, kind: 'press' })
    else if (item._tag === 'Visibility')
      moments.push({
        at: item.at,
        what: item.visible ? words.back_tab : words.left_tab,
        kind: item.visible ? 'back' : 'away',
      })
  }
  return moments.toSorted((a, b) => a.at - b.at)
}

/** The last sample of a kind at or before `at`. */
const last_at = <T extends TSide['_tag']>(
  log: TVisitLog,
  tag: T,
  at: number,
): Extract<TSide, { readonly _tag: T }> | undefined => {
  let found: Extract<TSide, { readonly _tag: T }> | undefined
  for (const item of log.side) {
    if (item.at > at) break
    if (is_tag(item, tag)) found = item
  }
  return found
}

const is_tag = <T extends TSide['_tag']>(
  item: TSide,
  tag: T,
): item is Extract<TSide, { readonly _tag: T }> => item._tag === tag

/** The window the reader had before the visit said, a laptop's. */
export const WINDOW_FIRST = { width: 1280, height: 800 } as const

/** How long a press stays drawn on the stage. */
export const PRESS_MS = 600

/** What the stage draws at a moment: the window, the page, where it was scrolled, the pointer, presses. */
export type TStage = {
  readonly width: number
  readonly height: number
  readonly path: string
  readonly scroll: { readonly x: number; readonly y: number }
  readonly pointer: { readonly x: number; readonly y: number } | null
  readonly presses: ReadonlyArray<{ readonly x: number; readonly y: number; readonly age: number }>
  readonly visible: boolean
}

export const stage_at = (log: TVisitLog, at: number): TStage => {
  const viewport = last_at(log, 'Viewport', at)
  const page = last_at(log, 'Page', at)
  const scroll = last_at(log, 'Scroll', at)
  const pointer = last_at(log, 'Pointer', at)
  const visibility = last_at(log, 'Visibility', at)
  return {
    width: viewport?.width ?? WINDOW_FIRST.width,
    height: viewport?.height ?? WINDOW_FIRST.height,
    path: page?.path ?? '',
    scroll: { x: scroll?.x ?? 0, y: scroll?.y ?? 0 },
    pointer: pointer === undefined ? null : { x: pointer.x, y: pointer.y },
    presses: log.side.flatMap((item) =>
      item._tag === 'Press' && item.at <= at && at - item.at < PRESS_MS
        ? [{ x: item.x, y: item.y, age: at - item.at }]
        : [],
    ),
    visible: visibility?.visible ?? true,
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
 * What is wrong with a log visit as a player read it, or nothing (v0.4.0): a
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
export const drawn_or_problem = <A>(draw: () => A): { readonly drawn: A } | { readonly problem: 'throws' } => {
  try {
    return { drawn: draw() }
  } catch {
    return { problem: 'throws' }
  }
}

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
  story_moments(log.side.flatMap((item) => (item._tag === 'Story' ? [{ at: item.at, mark: item.mark }] : [])))
