/**
 * What the heatmap's routes answer (`./api.ts`), as Schemas and nothing else: `effect-session-replay/heat-answer`, what
 * a console written with Effect decodes by. The routes themselves are apart, since naming them loads all of `HttpApi`
 * and every other answer of the core's into the page (Pace's first load, 2026-12-24: 5 kB on every page of its site).
 */
import * as Schema from 'effect/Schema'

import { Heat } from './shape'

/** One answer: a part of the period's visits, summed. */
export const HeatAnswer = Schema.Struct({
  heat: Heat,
  /** The visits it is of: those read that opened the page. */
  visits: Schema.Int,
  /** Visits that opened it and could not be read: nothing left of them, or too large to. */
  unread: Schema.Int,
  /** Where the next answer goes on from; none, when this was the last. */
  cursor: Schema.NullOr(Schema.String),
})
export type THeatAnswer = typeof HeatAnswer.Type

/** A page, and how many of the period's visits opened it. */
export const HeatPage = Schema.Struct({ path: Schema.String, visits: Schema.Int })
export type THeatPage = typeof HeatPage.Type

export const HeatPages = Schema.Struct({
  pages: Schema.Array(HeatPage),
  /** The visits they were counted over. */
  visits: Schema.Int,
  /** Every visit of the period was counted: more than the most one answer reads, and it was not. */
  whole: Schema.Boolean,
})
export type THeatPages = typeof HeatPages.Type
