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
 * Total and synchronous, so plain functions (R1).
 *
 * @see ../marks — the events and the tally
 */
import * as Option from 'effect/Option'

import { events_of, type TMarkEvent, type TMarkOf } from '../marks/format'
import { new_tally, rrweb_time, tally_rrweb, type TMarksMoment, type TMarksPage } from '../marks/tally'
import type { TMarksSummary } from '../marks/visit'
import { page_problem, type TDrawnDocument, type TReplayProblem } from '../domain/drawn'
import { MARKS_WORDS_EN, type TMarksWords } from '../seams'
import { RAGE_MS, RAGE_PX, RAGE_TAPS, type TStoryMark } from '../story/mark'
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
export type TMarksVisit = {
  readonly events: ReadonlyArray<TMarkEvent>
  readonly summary: TMarksSummary
  readonly pages: ReadonlyArray<TMarksPage>
  readonly moments: ReadonlyArray<TMarksMoment>
}

/** A visit's chunks, each as its JSON read (an array of events), as one visit: every event in time's order, counted. */
export const marks_visit_of = (chunks: ReadonlyArray<unknown>): TMarksVisit => {
  const events = chunks.flatMap(events_of).toSorted((a, b) => a.t - b.t)
  const tally = new_tally()
  for (const event of events) tally.add(event)
  return { events, summary: tally.summary(), pages: tally.pages(), moments: tally.moments() }
}

/** An rrweb visit's chunks, each an array of rrweb's events, as one: every event in time's order, and what it says they did. */
export const rrweb_visit_of = (
  chunks: ReadonlyArray<unknown>,
): Omit<TMarksVisit, 'events'> & { readonly events: ReadonlyArray<unknown> } => {
  const events = chunks
    .flatMap((chunk): ReadonlyArray<unknown> => (Array.isArray(chunk) ? chunk : []))
    .toSorted((a, b) => rrweb_time(a) - rrweb_time(b))
  const tally = tally_rrweb(events)
  return { events, summary: tally.summary(), pages: tally.pages(), moments: tally.moments() }
}

/** The index of the last time at or before `t`, or -1. */
export const last_at = (times: ReadonlyArray<number>, t: number): number => {
  let low = 0
  let high = times.length - 1
  let found = -1
  while (low <= high) {
    const middle = (low + high) >> 1
    if ((times[middle] ?? Infinity) <= t) {
      found = middle
      low = middle + 1
    } else high = middle - 1
  }
  return found
}

/** Events of some kinds, in order, with their times beside them for finding a moment quickly. */
export type TTrack<K extends TMarkEvent['k']> = {
  readonly events: ReadonlyArray<TMarkOf<K>>
  readonly times: ReadonlyArray<number>
}

const track = <K extends TMarkEvent['k']>(events: ReadonlyArray<TMarkEvent>, kinds: ReadonlyArray<K>): TTrack<K> => {
  const list = events.filter((event): event is TMarkOf<K> => kinds.some((kind) => kind === event.k))
  return { events: list, times: list.map((event) => event.t) }
}

/** A visit laid out to be played: each kind of event on its own track, and how long it lasts. */
export type TMarksStage = {
  readonly pages: TTrack<'page'>
  readonly views: TTrack<'page' | 'resize'>
  readonly scrolls: TTrack<'scroll'>
  readonly pointers: TTrack<'move' | 'touch' | 'click'>
  readonly clicks: TTrack<'click'>
  readonly shown: TTrack<'hidden' | 'visible'>
  readonly times: ReadonlyArray<number>
  readonly duration: number
}

/** The stage of a visit's events, in order; `duration` is what the product kept, when longer than the last event. */
export const stage_of = (events: ReadonlyArray<TMarkEvent>, duration = 0): TMarksStage => ({
  pages: track(events, ['page']),
  views: track(events, ['page', 'resize']),
  scrolls: track(events, ['scroll']),
  pointers: track(events, ['move', 'touch', 'click']),
  clicks: track(events, ['click']),
  shown: track(events, ['hidden', 'visible']),
  times: events.map((event) => event.t),
  duration: Math.max(events.at(-1)?.t ?? 0, duration),
})

/** What to draw at a moment. */
export type TMarksFrame = {
  /** The page they were on, and which of the visit's it was (to load it only when it changes); none before the first. */
  readonly page: TMarkOf<'page'> | undefined
  readonly page_index: number
  /** Their window's size, as the page opened or it was last resized. */
  readonly view: { readonly w: number; readonly h: number } | undefined
  /** How far the page was scrolled: none on this page yet is the top. */
  readonly scroll: { readonly x: number; readonly y: number }
  /** Where the pointer was, in their window's pixels; `touch` a finger, `pressing` while it shows. None before it moved. */
  readonly pointer:
    | { readonly x: number; readonly y: number; readonly touch: boolean; readonly pressing: boolean }
    | undefined
  /** The clicks since the last frame, when the player moved on a little: each one ripples. */
  readonly ripples: ReadonlyArray<{ readonly x: number; readonly y: number }>
  /** In another tab or app. */
  readonly away: boolean
}

/** The frame at `to`, the player coming from `from` (the same moment, for a jump). */
export const frame_at = (stage: TMarksStage, from: number, to: number): TMarksFrame => {
  const index = Math.max(0, last_at(stage.pages.times, to))
  const page = stage.pages.events[index]
  const view = stage.views.events[last_at(stage.views.times, to)] ?? page
  const scrolled = stage.scrolls.events[last_at(stage.scrolls.times, to)]
  const scroll =
    scrolled !== undefined && page !== undefined && scrolled.t >= page.t
      ? { x: scrolled.x, y: scrolled.y }
      : { x: 0, y: 0 }

  const at = last_at(stage.pointers.times, to)
  const here = stage.pointers.events[at]
  const next = stage.pointers.events[at + 1]
  const pointer = (() => {
    if (here === undefined) return undefined
    const glide =
      next !== undefined && next.k === here.k && next.t - here.t < GLIDE_MS ? (to - here.t) / (next.t - here.t) : 0
    const toward = (a: number, b: number) => a + (glide > 0 ? (b - a) * Math.min(1, glide) : 0)
    const touch = here.k === 'touch'
    return {
      x: toward(here.x, next?.x ?? here.x),
      y: toward(here.y, next?.y ?? here.y),
      touch,
      pressing: touch && to - here.t <= TOUCH_MS,
    }
  })()

  const ripples: Array<{ readonly x: number; readonly y: number }> = []
  if (to > from && to - from < RIPPLE_SPAN_MS)
    for (let i = last_at(stage.clicks.times, from) + 1; i <= last_at(stage.clicks.times, to); i++) {
      const click = stage.clicks.events[i]
      if (click !== undefined) ripples.push({ x: click.x, y: click.y })
    }

  return {
    page,
    page_index: page === undefined ? -1 : index,
    view: view === undefined ? undefined : { w: view.w, h: view.h },
    scroll,
    pointer,
    ripples,
    away: stage.shown.events[last_at(stage.shown.times, to)]?.k === 'hidden',
  }
}

/**
 * Where the player is after one step from `from`, `elapsed` ms of the
 * visit later (the frame's time times the speed): over an idle stretch when
 * `skip`, to a moment before the next thing happens; never past the end.
 */
export const played_to = (stage: TMarksStage, from: number, elapsed: number, skip: boolean): number => {
  let to = from + elapsed
  if (skip) {
    const next = stage.times[last_at(stage.times, from) + 1]
    if (next !== undefined && next - from > SKIP_MS) to = Math.max(to, next - SKIP_LEAD_MS)
  }
  return Math.min(stage.duration, to)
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
  const page = stage.pages.events[0]
  if (page === undefined) return 'unplaced'
  const view = stage.views.events.find((event) => event.w > 0 && event.h > 0)
  return view === undefined ? 'unplaced' : undefined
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
export type TMarksLineItem =
  | { readonly type: 'page'; readonly at: number; readonly page: TMarksPage }
  | { readonly type: 'moment'; readonly at: number; readonly moment: TMarksMoment }

/** The pages, with what happened on each between them. */
export const line_of = (
  pages: ReadonlyArray<TMarksPage>,
  moments: ReadonlyArray<TMarksMoment>,
): Array<TMarksLineItem> =>
  [
    ...pages.map((page): TMarksLineItem => ({ type: 'page', at: page.at, page })),
    ...moments.map((moment): TMarksLineItem => ({ type: 'moment', at: moment.at, moment })),
  ].sort((a, b) => a.at - b.at || (a.type === 'page' ? -1 : 1))

/** Until the recording loads: the pages and their times, as the recorder last sent them. */
export const summary_pages = (summary: TMarksSummary | null): Array<TMarksPage> => {
  let at = 0
  return (summary?.pages ?? []).map(([path, ms]) => {
    const page = { path, at, ms, depth: null }
    at += ms
    return page
  })
}

/** An address, read; none when it is not one. Not `URL.canParse`: Safari before 17 has none. */
const parse_url = Option.liftThrowable((href: string) => new URL(href))
const url_of = (href: string): URL | undefined => Option.getOrUndefined(parse_url(href))

/** A moment, as the player's words say it. */
export const moment_said = (moment: TMarksMoment, words: TMarksWords = MARKS_WORDS_EN): string => {
  const fill = (said: string, values: Readonly<Record<string, string>>) =>
    said.replaceAll(/\{(\w+)\}/g, (all, key: string) => values[key] ?? all)
  switch (moment.kind) {
    case 'link': {
      const href = moment.href ?? ''
      const url = url_of(href)
      const host =
        url === undefined ? href : url.protocol === 'mailto:' ? url.pathname : url.hostname.replace(/^www\./, '')
      return moment.text
        ? fill(words.left_for_named, { host, text: moment.text })
        : fill(words.left_for, { host })
    }
    case 'chat':
      return words.opened_chat
    case 'wrote':
      return words.wrote_chat
    case 'copy':
      return moment.text ? fill(words.copied, { text: moment.text }) : words.copied_plain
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
  const marks: Array<{ readonly at: number; readonly mark: TStoryMark }> = []
  let recent: Array<readonly [number, number, number]> = []
  for (const event of events) {
    const at = event.t
    switch (event.k) {
      case 'error':
        marks.push({ at, mark: { k: 'error', at, what: event.what, where: event.where } })
        break
      case 'request':
        marks.push({ at, mark: { k: 'request', at, method: event.method, path: event.path, status: event.status, ms: event.ms } })
        break
      case 'dead':
        marks.push({ at, mark: { k: 'dead', at, x: event.x, y: event.y, tag: event.tag, text: event.text } })
        break
      case 'load':
        marks.push({ at, mark: { k: 'load', at, path: event.path, ms: event.ms } })
        break
      case 'step':
        marks.push({ at, mark: { k: 'step', at, name: event.name } })
        break
      case 'click': {
        recent = recent.filter(([when, x, y]) => at - when < RAGE_MS && Math.hypot(x - event.x, y - event.y) < RAGE_PX)
        recent.push([at, event.x, event.y])
        if (recent.length === RAGE_TAPS) marks.push({ at, mark: { k: 'rage', at, x: event.x, y: event.y } })
        break
      }
      default:
        break
    }
  }
  return story_moments(marks)
}
