/**
 * One visit recorded as marks (`tt1`), as a console's player reads it: the
 * whole recording in order and what it says the reader did, and at any moment
 * the frame to draw — the page they were on, their window, how far it was
 * scrolled, where the pointer or the finger was (gliding between two places
 * close in time), the clicks that just happened, and whether they were away
 * in another tab. Playing skips the idle stretches when asked.
 *
 * The plain part of a product's player: the product draws it with its own
 * components (turbotobias: its page in a frame, the pointer and the ripples
 * over it), and says it in its own words (`ReplayMarksWords`).
 *
 * A visit turbotobias.com recorded with rrweb before December 2026 is read
 * here for what it says the reader did (`rrweb_visit_of`); drawing its pages
 * is the DOM player's.
 *
 * Total and synchronous, so plain functions (R1), over Schemas' types: what it
 * makes of a visit (`MarksVisit`, `MarksStage`, `MarksFrame`) is a Schema, as the
 * events are (`../marks`).
 *
 * @see ../marks — the events and the tally
 */
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Order from 'effect/Order'
import * as Schema from 'effect/Schema'

import {
  ClickMark,
  HiddenMark,
  MarkEvent,
  MoveMark,
  PageMark,
  ResizeMark,
  ScrollMark,
  TouchMark,
  VisibleMark,
  events_of,
  type TMarkEvent,
  type TMarkOf,
} from '../marks/format'
import { MarksMoment, MarksPage, new_tally, rrweb_time, tally_rrweb, type TMarksMoment, type TMarksPage } from '../marks/tally'
import { MarksSummary, type TMarksSummary } from '../marks/visit'
import { page_problem, type TDrawnDocument, type TReplayProblem } from '../domain/drawn'
import { MARKS_WORDS_EN, type TMarksWords } from '../seams'
import { RAGE_TAPS, burst_of, type TTap } from '../story/mark'
import { story_moments, type TStoryMoment } from '../story/model'

export { page_problem, REPLAY_PROBLEMS, type TDrawnDocument, type TDrawnReport, type TReplayProblem } from '../domain/drawn'

/** A gap longer than this, with skipping on, is jumped over. */
export const SKIP_MS = 3000

/** Where a skip lands: a moment before the next thing happens. */
const SKIP_LEAD_MS = 300

/** The pointer glides between two places this close in time. */
export const GLIDE_MS = 250

/** A finger shows this long after it touched. */
export const TOUCH_MS = 600

/** Clicks ripple only when the player moved on a little, not when it jumped. */
const RIPPLE_SPAN_MS = 1000

/** What a recording says the reader did, counted from all of it. */
export const MarksVisit = Schema.Struct({
  events: Schema.Array(MarkEvent),
  summary: MarksSummary,
  pages: Schema.Array(MarksPage),
  moments: Schema.Array(MarksMoment),
})
export type TMarksVisit = typeof MarksVisit.Type

/** What an rrweb recording says the reader did: its events as rrweb wrote them, counted as a marks visit's. */
export const RrwebVisit = Schema.Struct({ ...MarksVisit.fields, events: Schema.Array(Schema.Unknown) })
export type TRrwebVisit = typeof RrwebVisit.Type

const by_time = /* @__PURE__ */ Order.mapInput(Order.Number, (event: TMarkEvent) => event.t)

/** A visit's chunks, each as its JSON read (an array of events), as one visit: every event in time's order, counted. */
// effect-allow(no-unknown): the input a Schema decodes (`MarkEvent`, by `events_of`): each chunk as its JSON read
export const marks_visit_of = (chunks: ReadonlyArray<unknown>): TMarksVisit => {
  const events = Arr.sort(Arr.flatMap(chunks, (chunk) => events_of(chunk)), by_time)
  const tally = new_tally()
  Arr.forEach(events, tally.add)
  return { events, summary: tally.summary(), pages: tally.pages(), moments: tally.moments() }
}

/** An rrweb visit's chunks, each an array of rrweb's events, as one: every event in time's order, and what it says they did. */
// effect-allow(no-unknown): the input a Schema decodes (`RrwebEvent`, by `tally_rrweb`): each chunk as its JSON read
export const rrweb_visit_of = (chunks: ReadonlyArray<unknown>): TRrwebVisit => {
  const events = Arr.sortWith(
    Arr.flatMap(chunks, (chunk) => (Arr.isArray(chunk) ? chunk : [])),
    rrweb_time,
    Order.Number,
  )
  const tally = tally_rrweb(events)
  return { events, summary: tally.summary(), pages: tally.pages(), moments: tally.moments() }
}

/** How many of `times`, in order, are at or before `t`: halving what lies between `low` and `high`. */
const passed = (times: ReadonlyArray<number>, t: number, low = 0, high = times.length): number => {
  if (low >= high) return low
  const middle = (low + high) >> 1
  return (times[middle] ?? Infinity) <= t ? passed(times, t, middle + 1, high) : passed(times, t, low, middle)
}

/** The index of the last time at or before `t`, or -1. */
export const last_at = (times: ReadonlyArray<number>, t: number): number => passed(times, t) - 1

/** Events of some kinds, in order, with their times beside them for finding a moment quickly. */
const Track = <S extends Schema.Top>(events: S) => Schema.Struct({ events: Schema.Array(events), times: Schema.Array(Schema.Finite) })
export type TTrack<K extends TMarkEvent['k']> = ReturnType<typeof Track<Schema.Codec<TMarkOf<K>>>>['Type']

const track = <K extends TMarkEvent['k']>(events: ReadonlyArray<TMarkEvent>, kinds: ReadonlyArray<K>): TTrack<K> => {
  const list = Arr.filter(events, (event): event is TMarkOf<K> => Arr.some(kinds, (kind) => kind === event.k))
  return { events: list, times: Arr.map(list, (event) => event.t) }
}

/** The last event of a track at or before `t`. */
const on_at = <K extends TMarkEvent['k']>(on: TTrack<K>, t: number): Option.Option<TMarkOf<K>> => Arr.get(on.events, last_at(on.times, t))

/** A visit laid out to be played: each kind of event on its own track, and how long it lasts. */
export const MarksStage = Schema.Struct({
  pages: Track(PageMark),
  views: Track(Schema.Union([PageMark, ResizeMark])),
  scrolls: Track(ScrollMark),
  pointers: Track(Schema.Union([MoveMark, TouchMark, ClickMark])),
  clicks: Track(ClickMark),
  shown: Track(Schema.Union([HiddenMark, VisibleMark])),
  times: Schema.Array(Schema.Finite),
  duration: Schema.Finite,
})
export type TMarksStage = typeof MarksStage.Type

/** The stage of a visit's events, in order; `duration` is what the product kept, when longer than the last event. */
export const stage_of = (events: ReadonlyArray<TMarkEvent>, duration = 0): TMarksStage => ({
  pages: track(events, ['page']),
  views: track(events, ['page', 'resize']),
  scrolls: track(events, ['scroll']),
  pointers: track(events, ['move', 'touch', 'click']),
  clicks: track(events, ['click']),
  shown: track(events, ['hidden', 'visible']),
  times: Arr.map(events, (event) => event.t),
  duration: Option.match(Arr.last(events), { onNone: () => duration, onSome: (event) => Math.max(event.t, duration) }),
})

const Place = Schema.Struct({ x: Schema.Finite, y: Schema.Finite })

/** What to draw at a moment. */
export const MarksFrame = Schema.Struct({
  /** The page they were on, and which of the visit's it was, to load it only when it changes; none, and -1, in a visit without pages. */
  page: Schema.UndefinedOr(PageMark),
  page_index: Schema.Int,
  /** Their window's size, as the page opened or it was last resized. */
  view: Schema.UndefinedOr(Schema.Struct({ w: Schema.Finite, h: Schema.Finite })),
  /** How far the page was scrolled: none on this page yet is the top. */
  scroll: Place,
  /** Where the pointer was, in their window's pixels; `touch` a finger, `pressing` while it shows. None before it moved. */
  pointer: Schema.UndefinedOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite, touch: Schema.Boolean, pressing: Schema.Boolean })),
  /** The clicks since the last frame, when the player moved on a little: each one ripples. */
  ripples: Schema.Array(Place),
  /** In another tab or app. */
  away: Schema.Boolean,
})
export type TMarksFrame = typeof MarksFrame.Type

/** Where the pointer was at `to`: gliding toward the next place when it came within {@link GLIDE_MS}. */
const pointer_at = ({ pointers }: TMarksStage, to: number): Option.Option<NonNullable<TMarksFrame['pointer']>> =>
  Option.map(on_at(pointers, to), (here) => {
    const next = Option.filter(Arr.get(pointers.events, passed(pointers.times, to)), (one) => one.k === here.k && one.t - here.t < GLIDE_MS)
    const { x, y } = Option.match(next, {
      onNone: () => here,
      onSome: (there) => {
        const glide = Math.min(1, (to - here.t) / (there.t - here.t))
        return { x: here.x + (there.x - here.x) * glide, y: here.y + (there.y - here.y) * glide }
      },
    })
    const touch = here.k === 'touch'
    return { x, y, touch, pressing: touch && to - here.t <= TOUCH_MS }
  })

/** The frame at `to`, the player coming from `from` (the same moment, for a jump). */
export const frame_at = (stage: TMarksStage, from: number, to: number): TMarksFrame => {
  // Before the first page opened, it is that one already.
  const index = Math.max(0, last_at(stage.pages.times, to))
  const page = Arr.get(stage.pages.events, index)
  const view = Option.orElse(on_at(stage.views, to), () => page)
  const scrolled = Option.filter(on_at(stage.scrolls, to), (one) => Option.exists(page, (on) => one.t >= on.t))
  const clicked = to > from && to - from < RIPPLE_SPAN_MS ? stage.clicks.events.slice(passed(stage.clicks.times, from), passed(stage.clicks.times, to)) : []
  return {
    page: Option.getOrUndefined(page),
    page_index: Option.isSome(page) ? index : -1,
    view: Option.match(view, { onNone: () => undefined, onSome: ({ w, h }) => ({ w, h }) }),
    scroll: Option.match(scrolled, { onNone: () => ({ x: 0, y: 0 }), onSome: ({ x, y }) => ({ x, y }) }),
    pointer: Option.getOrUndefined(pointer_at(stage, to)),
    ripples: Arr.map(clicked, ({ x, y }) => ({ x, y })),
    away: Option.exists(on_at(stage.shown, to), (one) => one.k === 'hidden'),
  }
}

/**
 * Where the player is after one step from `from`, `elapsed` ms of the
 * visit later (the frame's time times the speed): over an idle stretch when
 * `skip`, to a moment before the next thing happens; never past the end.
 */
export const played_to = (stage: TMarksStage, from: number, elapsed: number, skip: boolean): number => {
  const next = Option.filter(Arr.get(stage.times, passed(stage.times, from)), (at) => skip && at - from > SKIP_MS)
  return Math.min(
    stage.duration,
    Option.match(next, { onNone: () => from + elapsed, onSome: (at) => Math.max(from + elapsed, at - SKIP_LEAD_MS) }),
  )
}

/* ── Did it draw ─────────────────────────────────────────────────────────── */

/** What can be wrong with a marks visit as a player draws it: one of every format's problems (`../domain/drawn.ts`). */
export type TMarksProblem = Extract<TReplayProblem, 'no-marks' | 'unplaced' | 'no-page' | 'blank'>

/** The marks' own problems, before any page: `marks_problem`'s answer. */
export type TMarksOwnProblem = Extract<TMarksProblem, 'no-marks' | 'unplaced'>

/**
 * What is wrong with the marks themselves, before any page is drawn: none at
 * all (`no-marks`), or nothing to place them on — no page they were on, or no
 * window with a size (`unplaced`).
 *
 * Its return type is the alias, not `Extract<…> | undefined` written inline: a
 * product's Vite reads this file's exports with es-module-lexer, which stops at
 * `> | undefined =>`, and the JSX it tries next fails on TypeScript
 * (`test/lexed.test.ts`).
 */
export const marks_problem = (stage: TMarksStage): TMarksOwnProblem | undefined => {
  if (stage.times.length === 0) return 'no-marks'
  return Arr.isReadonlyArrayNonEmpty(stage.pages.events) && Arr.some(stage.views.events, (event) => event.w > 0 && event.h > 0)
    ? undefined
    : 'unplaced'
}

/**
 * What is wrong with a marks visit as a player drew it, or nothing (v0.5.0): the
 * marks (`marks_problem`), then today's page in its frame (`page_problem`) — the
 * frame's `contentDocument` once it loaded, and the status the site answered
 * when the player asked for the page itself. A player asks it each time its
 * frame loads a page, and tells its product what it hears, once a visit
 * (`tell_drawn`, `../health`).
 */
export const marks_drawn_problem = (
  stage: TMarksStage,
  doc: TDrawnDocument | null | undefined,
  status?: number,
): TMarksProblem | undefined => marks_problem(stage) ?? page_problem(doc, status)

/* ── The visit's line ────────────────────────────────────────────────────── */

/** A page or a moment on the visit's line, in time's order. */
export const MarksLineItem = Schema.Union([
  Schema.Struct({ type: Schema.Literal('page'), at: Schema.Finite, page: MarksPage }),
  Schema.Struct({ type: Schema.Literal('moment'), at: Schema.Finite, moment: MarksMoment }),
])
export type TMarksLineItem = typeof MarksLineItem.Type

/** The pages, with what happened on each between them. */
export const line_of = (
  pages: ReadonlyArray<TMarksPage>,
  moments: ReadonlyArray<TMarksMoment>,
): Array<TMarksLineItem> =>
  // Sorted by time alone, what is at one moment stays in this order: a page before what happened on it.
  Arr.sortWith(
    [
      ...Arr.map(pages, (page): TMarksLineItem => ({ type: 'page', at: page.at, page })),
      ...Arr.map(moments, (moment): TMarksLineItem => ({ type: 'moment', at: moment.at, moment })),
    ],
    (item) => item.at,
    Order.Number,
  )

/** Until the recording loads: the pages and their times, as the recorder last sent them. */
export const summary_pages = (summary: TMarksSummary | null): Array<TMarksPage> =>
  Arr.mapAccum(summary?.pages ?? [], 0, (at, [path, ms]): readonly [number, TMarksPage] => [at + ms, { path, at, ms, depth: null }])[1]

/** An address, read; none when it is not one. Not `URL.canParse`: Safari before 17 has none. */
const url_of = Option.liftThrowable((href: string) => new URL(href))

/** A moment, as the player's words say it. */
export const moment_said = (moment: TMarksMoment, words: TMarksWords = MARKS_WORDS_EN): string => {
  const fill = (said: string, values: Readonly<Record<string, string>>) =>
    said.replaceAll(/\{(\w+)\}/g, (all, key: string) => values[key] ?? all)
  /** The words it names, when it names any. */
  const named = Option.filter(Option.fromUndefinedOr(moment.text), (text) => text !== '')
  switch (moment.kind) {
    case 'link': {
      const href = moment.href ?? ''
      const host = Option.match(url_of(href), {
        onNone: () => href,
        onSome: (url) => (url.protocol === 'mailto:' ? url.pathname : url.hostname.replace(/^www\./, '')),
      })
      return Option.match(named, {
        onNone: () => fill(words.left_for, { host }),
        onSome: (text) => fill(words.left_for_named, { host, text }),
      })
    }
    case 'chat':
      return words.opened_chat
    case 'wrote':
      return words.wrote_chat
    case 'copy':
      return Option.match(named, { onNone: () => words.copied_plain, onSome: (text) => fill(words.copied, { text }) })
    case 'hidden':
      return words.left_tab
    case 'back':
      return words.came_back
    case 'rage':
      return words.rage
  }
}

/* ── The visit's story (v0.4.0) ──────────────────────────────────────────── */

/**
 * The visit's story on its line: the marks' own kinds (`error`, `request`, `dead`, `load`,
 * `step`), and rage from the clicks themselves — as the tally counts it, so a visit from before
 * v0.4.0 has its rage too — each at its `t`, the marks player's clock.
 */
export const story_of_marks = (events: ReadonlyArray<TMarkEvent>): ReadonlyArray<TStoryMoment> => {
  const no_taps: ReadonlyArray<TTap> = []
  const [, marks] = Arr.mapAccum(events, no_taps, (recent, event): readonly [ReadonlyArray<TTap>, ReadonlyArray<TMarked>] => {
    const at = event.t
    switch (event.k) {
      case 'error':
        return [recent, [{ at, mark: { k: 'error', at, what: event.what, where: event.where } }]]
      case 'request':
        return [recent, [{ at, mark: { k: 'request', at, method: event.method, path: event.path, status: event.status, ms: event.ms } }]]
      case 'dead':
        return [recent, [{ at, mark: { k: 'dead', at, x: event.x, y: event.y, tag: event.tag, text: event.text } }]]
      case 'load':
        return [recent, [{ at, mark: { k: 'load', at, path: event.path, ms: event.ms } }]]
      case 'step':
        return [recent, [{ at, mark: { k: 'step', at, name: event.name } }]]
      case 'click': {
        const burst = burst_of(recent, [at, event.x, event.y])
        return [burst, burst.length === RAGE_TAPS ? [{ at, mark: { k: 'rage', at, x: event.x, y: event.y } }] : []]
      }
      case 'start':
      case 'page':
      case 'resize':
      case 'scroll':
      case 'move':
      case 'touch':
      case 'key':
      case 'hidden':
      case 'visible':
      case 'link':
      case 'chat':
      case 'wrote':
      case 'copy':
      case 'depth':
        return [recent, []]
    }
  })
  return story_moments(Arr.flatten(marks))
}

/** A mark, at its moment on the line. */
type TMarked = Parameters<typeof story_moments>[0][number]
