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
import { HeatAnswer, HeatPages } from './answer'

export * from './answer'

/** A moment a `Date` can hold: a product's list may say it as one. */
const Moment = Schema.FiniteFromString.check(Schema.isBetween({ minimum: 0, maximum: 8_640_000_000_000_000 }))
const Period = { since: Moment, until: Moment }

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
