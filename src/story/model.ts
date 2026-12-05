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
import { NO_ANSWER, is_problem, request_failed, type TStoryMark, type TStorySummary } from './mark'

/** One mark on a player's line, at its moment in that player's clock. */
export type TStoryMoment = { readonly at: number; readonly mark: TStoryMark; readonly problem: boolean }

/** The moments of a visit's marks, in time's order, each said whether it is a problem. */
export const story_moments = (marks: ReadonlyArray<{ readonly at: number; readonly mark: TStoryMark }>): ReadonlyArray<TStoryMoment> =>
  marks
    .map(({ at, mark }) => ({ at, mark, problem: is_problem(mark) }))
    .toSorted((a, b) => a.at - b.at)

/** The first problem at or after `from` (the visit's start by default): what "skip to the first problem" jumps to. */
export const first_problem = (moments: ReadonlyArray<TStoryMoment>, from = Number.NEGATIVE_INFINITY): TStoryMoment | undefined =>
  moments.find((moment) => moment.problem && moment.at >= from)

/** The next problem after `at`: what a "next problem" control jumps to. */
export const next_problem = (moments: ReadonlyArray<TStoryMoment>, at: number): TStoryMoment | undefined =>
  moments.find((moment) => moment.problem && moment.at > at)

/** A little before a mark, so the jump shows what led to it. */
export const LEAD_MS = 1_500

/* ── Words ───────────────────────────────────────────────────────────────── */

/**
 * Every word a console says of a story, by key: a product's language is a whole record of them,
 * so a missing key is a type error. `{…}` is what a mark names. A product's steps are its own
 * words (`steps`): a step it does not name is said as its name.
 */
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
  load: 'Page loaded in {s}',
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

/** A step, in the product's words: its own name when it gives none. */
export const step_said = (name: string, steps: Readonly<Record<string, string>> = {}): string => steps[name] ?? name

/** A mark, as the console's words say it. */
export const story_said = (
  mark: TStoryMark,
  words: TStoryWords = STORY_WORDS_EN,
  steps: Readonly<Record<string, string>> = {},
): string => {
  switch (mark.k) {
    case 'error':
      return fill(words.error, { what: mark.what })
    case 'request': {
      const values = { method: mark.method, path: mark.path, status: String(mark.status), s: seconds_said(mark.ms) }
      return mark.status === NO_ANSWER
        ? fill(words.no_answer, values)
        : request_failed(mark)
          ? fill(words.failed, values)
          : fill(words.slow, values)
    }
    case 'rage':
      return words.rage
    case 'dead':
      return mark.text === '' ? fill(words.dead, { tag: mark.tag }) : fill(words.dead_named, { text: mark.text })
    case 'load':
      return fill(words.load, { s: seconds_said(mark.ms) })
    case 'step':
      return fill(words.step, { step: step_said(mark.name, steps) })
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

const PLAIN: Readonly<Record<string, TStoryFilter>> = {
  problem: { _tag: 'Problem' },
  error: { _tag: 'Error' },
  failed: { _tag: 'Failed' },
  slow: { _tag: 'Slow' },
  rage: { _tag: 'Rage' },
  dead: { _tag: 'Dead' },
}

/** A filter from an address's word; none for one that is not. */
export const story_filter_of = (said: string | null | undefined): TStoryFilter | undefined => {
  if (said === null || said === undefined) return undefined
  const plain = PLAIN[said]
  if (plain !== undefined) return plain
  const step = /^(reached|left):([a-z][a-z0-9-]{0,39})$/.exec(said)
  if (step === null) return undefined
  return step[1] === 'reached' ? { _tag: 'Reached', step: step[2] ?? '' } : { _tag: 'LeftAt', step: step[2] ?? '' }
}

/** A filter as an address says it: what {@link story_filter_of} reads back. */
export const story_filter_said = (filter: TStoryFilter): string =>
  filter._tag === 'Reached' ? `reached:${filter.step}` : filter._tag === 'LeftAt' ? `left:${filter.step}` : filter._tag.toLowerCase()

/** A filter, in the console's words. */
export const story_filter_named = (
  filter: TStoryFilter,
  words: TStoryWords = STORY_WORDS_EN,
  steps: Readonly<Record<string, string>> = {},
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
export const story_matches = (summary: TStorySummary | undefined, filter: TStoryFilter): boolean => {
  if (summary === undefined) return false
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
      return summary.steps.at(-1) === filter.step
  }
}

/** How many problems a visit's summary counts: what a row shows beside the visit. */
export const problems_of = (summary: TStorySummary | undefined): number =>
  summary === undefined ? 0 : summary.errors + summary.failed + summary.slow + summary.rage + summary.dead

