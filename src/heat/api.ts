/**
 * The heatmap's wire, behind the product's `ReplayWatcher` as the rest of what its console reads:
 *
 * - `GET /heat?path=&since=&until=&cursor=` — a page's heatmap over a part of the period's visits, newest first, and
 *   where to go on from. A console asks until there is no more, or it has enough, and adds each answer to the last
 *   (`heat_sum`);
 * - `GET /heat/pages?since=&until=` — the pages opened in the period, the most visited first: what to choose from.
 *
 * An answer says how many visits it is of, and how many it could not read, so a console says so too.
 */
import * as Schema from 'effect/Schema'
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'

import { ReplayUnavailable, ReplayWatcher } from '../api'
import { Heat } from './shape'

/** A moment a `Date` can hold: a product's list may say it as one. */
const Moment = Schema.FiniteFromString.check(Schema.isBetween({ minimum: 0, maximum: 8_640_000_000_000_000 }))
const Period = { since: Moment, until: Moment }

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

export class HeatGroup extends HttpApiGroup.make('heat')
  .add(
    HttpApiEndpoint.get('sum', '/heat', {
      query: {
        path: Schema.String.check(Schema.isMaxLength(300)),
        ...Period,
        cursor: Schema.optional(Schema.String.check(Schema.isMaxLength(2_000))),
      },
      success: HeatAnswer,
      error: ReplayUnavailable,
    }),
    HttpApiEndpoint.get('pages', '/heat/pages', { query: Period, success: HeatPages, error: ReplayUnavailable }),
  )
  .middleware(ReplayWatcher) {}

/** The heatmap's wire, at the root: what the handlers are built from. */
export class HeatApi extends HttpApi.make('replay-heat').add(HeatGroup) {}

/** The heatmap's wire as a product mounts it, under its watch base: a client's. */
export const heat_api = <const W extends `/${string}`>(watch: W) => HttpApi.make('replay-heat').add(HeatGroup.prefix(watch))
