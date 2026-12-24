/**
 * What a console makes of a visit's story (v0.4.0): its marks on the player's line, each said in
 * the console's words, the first problem to skip to, and the filters a visit list offers over each
 * visit's summary — had an error, rage tapped, a tap that did nothing, a request that failed, left
 * at a step, reached a step.
 *
 * Each format's marks are read by its own player (`player`, `player-dom`, `player-marks`): what
 * comes here is the same everywhere. `at` is in the player's own clock.
 *
 * Plain values and functions (R1), and no Schema: a console's player loads it.
 */
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Order from 'effect/Order'
import * as Record from 'effect/Record'
import * as Str from 'effect/String'

import { STEP_NAME } from '../say'
import { NO_ANSWER, is_problem, request_failed, type TStoryMark, type TStoryOf, type TStorySummary } from './mark'

/** One mark on a player's line, at its moment in that player's clock. */
// effect-allow(prefer-schema): a player's own value, never decoded, which a console's player loads, and it carries no Schema (this file's header)
export type TStoryMoment = { readonly at: number; readonly mark: TStoryMark; readonly problem: boolean }

/** The moments of a visit's marks, in time's order, each said whether it is a problem. */
export const story_moments = (marks: ReadonlyArray<{ readonly at: number; readonly mark: TStoryMark }>): ReadonlyArray<TStoryMoment> =>
  Arr.sortWith(
    Arr.map(marks, ({ at, mark }) => ({ at, mark, problem: is_problem(mark) })),
    (moment) => moment.at,
    Order.Number,
  )

/** The first problem at or after `from` (the visit's start by default): what "skip to the first problem" jumps to. */
export const first_problem = (moments: ReadonlyArray<TStoryMoment>, from = Number.NEGATIVE_INFINITY): TStoryMoment | undefined =>
  Option.getOrUndefined(Arr.findFirst(moments, (moment) => moment.problem && moment.at >= from))

/** The next problem after `at`: what a "next problem" control jumps to. */
export const next_problem = (moments: ReadonlyArray<TStoryMoment>, at: number): TStoryMoment | undefined =>
  Option.getOrUndefined(Arr.findFirst(moments, (moment) => moment.problem && moment.at > at))

/** A little before a mark, so the jump shows what led to it. */
export const LEAD_MS = 1_500

/* ── Words ───────────────────────────────────────────────────────────────── */

/**
 * Every word a console says of a story, by key: a product's language is a whole record of them,
 * so a missing key is a type error. `{…}` is what a mark names. A product's steps are its own
 * words (`steps`): a step it does not name is said as its name.
 */
// effect-allow(prefer-schema): words a console's player loads, which carries no Schema (this file's header)
export type TStoryWords = {
  readonly error: string
  readonly failed: string
  readonly no_answer: string
  readonly slow: string
  readonly rage: string
  readonly dead: string
  readonly dead_named: string
  readonly load: string
  readonly step: string
  /** The player's controls. */
  readonly first_problem: string
  readonly next_problem: string
  readonly no_problem: string
  /** The list's filters. */
  readonly any_problem: string
  readonly had_error: string
  readonly had_failed: string
  readonly had_slow: string
  readonly had_rage: string
  readonly had_dead: string
  readonly reached: string
  readonly left_at: string
  readonly all_visits: string
  /** A count of problems on a visit's row: `{n}`. */
  readonly problems: string
  /**
   * What each problem means, said whole where a player shows one picked (v0.8.3; owner, Keawloon,
   * 2026-12-09: "what did happen?"): the core's English where a product gives none.
   */
  readonly told?: Partial<TStoryTold>
}

/** What a problem means, by its kind: `{…}` as in its short words, and `{where}` an error's file. */
// effect-allow(prefer-schema): words a console's player loads, which carries no Schema (this file's header)
export type TStoryTold = {
  readonly error: string
  readonly failed: string
  readonly no_answer: string
  readonly slow: string
  readonly rage: string
  readonly dead: string
  readonly load: string
  /** An app left and come back to: no problem, and said on the line in these words too. */
  readonly away: string
}

/** The core's English for {@link TStoryTold}. */
export const STORY_TOLD_EN: TStoryTold = {
  error: 'A script of the page stopped with this error ({where}). What it was doing then may not have happened.',
  failed: 'The page asked the server for {method} {path}, and the server answered {status} after {s}: it did not get what it asked for.',
  no_answer:
    'The page asked the server for {method} {path}, and no answer came back ({s}). The connection dropped, or the page was being left or reloaded. What comes next shows whether it mattered.',
  slow: 'The page asked the server for {method} {path}, and waited {s} for the answer.',
  rage: 'Three taps or more on one spot within a second, and the page did not change: they expected something to happen.',
  dead: 'They tapped what looks tappable, and for a second nothing changed: no new page, nothing on it, nothing sent.',
  load: 'From opening the page to its first words or picture on the screen took {s}.',
  away: 'Left the app, back after {s}',
}

/** The core's English. */
export const STORY_WORDS_EN: TStoryWords = {
  error: 'Error: {what}',
  failed: '{method} {path} failed ({status})',
  no_answer: '{method} {path} got no answer',
  slow: '{method} {path} took {s}',
  rage: 'Tapped one spot over and over',
  dead: 'Tapped a {tag}, nothing happened',
  dead_named: 'Tapped “{text}”, nothing happened',
  load: 'Took {s} to show the page',
  step: '{step}',
  first_problem: 'Skip to the first problem',
  next_problem: 'Next problem',
  no_problem: 'No problems',
  any_problem: 'Had a problem',
  had_error: 'Had an error',
  had_failed: 'A request failed',
  had_slow: 'Waited on a slow answer',
  had_rage: 'Rage tapped',
  had_dead: 'Tapped what did nothing',
  reached: 'Reached {step}',
  left_at: 'Left at {step}',
  all_visits: 'All visits',
  problems: '{n} problems',
}

const fill = (said: string, values: Readonly<Record<string, string>>) =>
  said.replaceAll(/\{(\w+)\}/g, (all, key: string) => values[key] ?? all)

/** Seconds, as a mark says them: `1.4 s`, `12 s`. */
export const seconds_said = (ms: number): string => (ms < 10_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`)

/** How long somebody was away: seconds, and minutes from the second one. */
const away_said = (ms: number): string => (ms < 120_000 ? seconds_said(ms) : `${Math.round(ms / 60_000)} min`)

/** What a product calls its steps, by their names. */
type TStepWords = Readonly<Record<string, string>>

/** A step, in the product's words: its own name when it gives none. */
export const step_said = (name: string, steps: TStepWords = {}): string => Option.getOrElse(Record.get(steps, name), () => name)

/** A request's mark in the words for how it went: no answer, a failed one, or a slow one. */
const request_said = (mark: TStoryOf<'request'>, words: Pick<TStoryTold, 'no_answer' | 'failed' | 'slow'>): string =>
  fill(mark.status === NO_ANSWER ? words.no_answer : request_failed(mark) ? words.failed : words.slow, {
    method: mark.method,
    path: mark.path,
    status: String(mark.status),
    s: seconds_said(mark.ms),
  })

/** A mark, as the console's words say it. */
export const story_said = (
  mark: TStoryMark,
  words: TStoryWords = STORY_WORDS_EN,
  steps: TStepWords = {},
): string => {
  switch (mark.k) {
    case 'error':
      return fill(words.error, { what: mark.what })
    case 'request':
      return request_said(mark, words)
    case 'rage':
      return words.rage
    case 'dead':
      return mark.text === '' ? fill(words.dead, { tag: mark.tag }) : fill(words.dead_named, { text: mark.text })
    case 'load':
      return fill(words.load, { s: seconds_said(mark.ms) })
    case 'step':
      return fill(words.step, { step: step_said(mark.name, steps) })
    case 'away':
      return fill(words.told?.away ?? STORY_TOLD_EN.away, { s: away_said(mark.ms) })
  }
}

/** What a mark means, said whole (v0.8.3): a player shows it under a problem picked. A step and a time away say nothing more. */
export const story_told = (mark: TStoryMark, words: TStoryWords = STORY_WORDS_EN): string => {
  const told = { ...STORY_TOLD_EN, ...words.told }
  switch (mark.k) {
    case 'error':
      return fill(told.error, { what: mark.what, where: mark.where === '' ? '?' : mark.where })
    case 'request':
      return request_said(mark, told)
    case 'rage':
      return told.rage
    case 'dead':
      return told.dead
    case 'load':
      return fill(told.load, { s: seconds_said(mark.ms) })
    case 'step':
    case 'away':
      return ''
  }
}

/* ── The list's filters ──────────────────────────────────────────────────── */

/**
 * What a visit list can be filtered by, over each visit's summary. In an address (`?story=…`) a
 * filter is its tag in lowercase, a step's after a colon: `problem`, `error`, `failed`, `slow`,
 * `rage`, `dead`, `reached:booked`, `left:deposit-asked`.
 */
export type TStoryFilter =
  | { readonly _tag: 'Problem' }
  | { readonly _tag: 'Error' }
  | { readonly _tag: 'Failed' }
  | { readonly _tag: 'Slow' }
  | { readonly _tag: 'Rage' }
  | { readonly _tag: 'Dead' }
  | { readonly _tag: 'Reached'; readonly step: string }
  | { readonly _tag: 'LeftAt'; readonly step: string }

/** The filters that name no step. */
type TPlainFilter = Exclude<TStoryFilter, { readonly step: string }>

/** Each by its word in an address: one without a word does not compile. */
const PLAIN: { readonly [F in TPlainFilter as Lowercase<F['_tag']>]: F } = {
  problem: { _tag: 'Problem' },
  error: { _tag: 'Error' },
  failed: { _tag: 'Failed' },
  slow: { _tag: 'Slow' },
  rage: { _tag: 'Rage' },
  dead: { _tag: 'Dead' },
}

/** A filter from an address's word; none for one that is not. */
export const story_filter_of = (said: string | null | undefined): TStoryFilter | undefined =>
  Option.fromNullishOr(said).pipe(
    Option.flatMap((word) => Option.orElse(Record.get<string, TStoryFilter>(PLAIN, word), () => step_filter(word))),
    Option.getOrUndefined,
  )

/** A step's filter, from its word: `reached:booked`, `left:deposit-asked`. */
const step_filter = (word: string): Option.Option<TStoryFilter> => {
  const [way, step = '', ...rest] = Str.split(word, ':')
  if (rest.length > 0 || !STEP_NAME.test(step)) return Option.none()
  return way === 'reached' ? Option.some({ _tag: 'Reached', step }) : way === 'left' ? Option.some({ _tag: 'LeftAt', step }) : Option.none()
}

/** A filter as an address says it: what {@link story_filter_of} reads back. */
export const story_filter_said = (filter: TStoryFilter): string => {
  switch (filter._tag) {
    case 'Reached':
      return `reached:${filter.step}`
    case 'LeftAt':
      return `left:${filter.step}`
    case 'Problem':
    case 'Error':
    case 'Failed':
    case 'Slow':
    case 'Rage':
    case 'Dead':
      return Str.toLowerCase(filter._tag)
  }
}

/** A filter, in the console's words. */
export const story_filter_named = (
  filter: TStoryFilter,
  words: TStoryWords = STORY_WORDS_EN,
  steps: TStepWords = {},
): string => {
  switch (filter._tag) {
    case 'Problem':
      return words.any_problem
    case 'Error':
      return words.had_error
    case 'Failed':
      return words.had_failed
    case 'Slow':
      return words.had_slow
    case 'Rage':
      return words.had_rage
    case 'Dead':
      return words.had_dead
    case 'Reached':
      return fill(words.reached, { step: step_said(filter.step, steps) })
    case 'LeftAt':
      return fill(words.left_at, { step: step_said(filter.step, steps) })
  }
}

/**
 * Does a visit's summary say what the filter asks? A visit recorded before v0.4.0 has no summary,
 * and matches none. `LeftAt` is the last step the visit reached.
 */
export const story_matches = (summary: TStorySummary | undefined, filter: TStoryFilter): boolean =>
  Option.exists(Option.fromUndefinedOr(summary), (said) => summary_matches(said, filter))

const summary_matches = (summary: TStorySummary, filter: TStoryFilter): boolean => {
  switch (filter._tag) {
    case 'Problem':
      return problems_of(summary) > 0
    case 'Error':
      return summary.errors > 0
    case 'Failed':
      return summary.failed > 0
    case 'Slow':
      return summary.slow > 0
    case 'Rage':
      return summary.rage > 0
    case 'Dead':
      return summary.dead > 0
    case 'Reached':
      return summary.steps.includes(filter.step)
    case 'LeftAt':
      return Option.contains(Arr.last(summary.steps), filter.step)
  }
}

/** How many problems a visit's summary counts: what a row shows beside the visit. */
export const problems_of = (summary: TStorySummary | undefined): number =>
  Option.match(Option.fromUndefinedOr(summary), {
    onNone: () => 0,
    onSome: (said) => said.errors + said.failed + said.slow + said.rage + said.dead,
  })
