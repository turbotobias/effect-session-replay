/**
 * The signs in a visit that say how it went, from what its head already holds (`TWent`): each defined in one line
 * beside `SIGNALS` (`./shape.ts`). Total and synchronous, so plain functions (R1).
 */
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Record from 'effect/Record'

import type { TReplayHead, TReplayWhere } from '../domain/shape'
import type { TMarksAddress } from '../marks/visit'
import type { TStorySummary } from '../story/mark'
import { problems_of } from '../story/model'
import { SIGNALS, type TSignal, type TVisit, type TWent } from './shape'

/** A visit this long or longer stayed. */
export const STAYED_MS = 10_000

/** This many pages, or this far down one (in %), is deep. */
export const DEEP_PAGES = 3
export const DEEP_DOWN = 90

/** The signs a visit shows, in `SIGNALS`' order. `goals`: the steps the product calls its goal, any of them. */
export const signals_of = (went: TWent, goals: ReadonlyArray<string> = []): ReadonlyArray<TSignal> => {
  const steps = went.story?.steps ?? []
  const stayed = went.ms >= STAYED_MS || went.opened > 1 || steps.length > 0
  const vain = Option.exists(Option.fromUndefinedOr(went.story), ({ rage, dead }) => rage + dead > 0)
  const shows: { readonly [S in TSignal]: boolean } = {
    stayed,
    left: !stayed,
    // A page that fits its window is read to its end as it opens: only somebody who stayed read it.
    deep: stayed && (went.opened >= DEEP_PAGES || (went.depth ?? 0) >= DEEP_DOWN),
    problem: problems_of(went.story) > 0,
    vain,
    step: steps.length > 0,
    goal: Arr.some(goals, (goal) => Arr.contains(steps, goal)),
  }
  return Arr.filter(SIGNALS, (signal) => shows[signal])
}

/* ── A visit, from each format ───────────────────────────────────────────── */

/** What of a value's keys is there: a head's `exactOptionalPropertyTypes` kept. */
const some = <K extends string, A>(key: K, value: A | null | undefined): { readonly [P in K]?: A } =>
  Option.match(Option.fromNullishOr(value), { onNone: () => ({}), onSome: (one) => Record.singleton(key, one) })

/** A visit recorded as Effect UI's log or as the DOM, from its head. */
export const visit_of_head = (head: TReplayHead & Pick<TReplayWhere, 'bot' | 'who'>): TVisit => ({
  referrer: head.referrer,
  ms: Math.max(0, head.last - head.started),
  opened: head.opened,
  ...some('utm', head.utm),
  ...some('ad', head.ad),
  ...some('story', head.story),
  ...some('bot', head.bot),
  ...some('who', head.who),
})

/**
 * A visit recorded as marks, from what a product's row keeps of its chunks: how long it ran, the host it came from
 * (`ref`), what the page told of itself (`e`) and what they did (`s`). `app`: the app whose browser opened it, when the
 * product knows.
 */
export const visit_of_marks = (kept: {
  readonly ms: number
  readonly pages: number
  readonly ref?: TMarksAddress['ref'] | null
  readonly client?: Pick<NonNullable<TMarksAddress['e']>, 'utm' | 'ad'> | null
  readonly summary?: { readonly depth?: number | null | undefined; readonly story?: TStorySummary | null | undefined } | null
  readonly app?: string | null
}): TVisit => ({
  ms: kept.ms,
  opened: kept.pages,
  ...some('referrer', kept.ref),
  ...some('utm', kept.client?.utm),
  ...some('ad', kept.client?.ad),
  ...some('app', kept.app),
  ...some('depth', kept.summary?.depth),
  ...some('story', kept.summary?.story),
})
