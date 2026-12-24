/**
 * The funnel's wire: what a console asks of a product's Worker, behind `ReplayWatcher`, the product's
 * own sign-in, as every other watch endpoint is:
 *
 * - `GET /replays/funnel?steps=price-tried,/races/*,booked&since=…&until=…`: a period's funnel, of all its
 *   visits and by what they were on;
 * - `GET /replays/funnel/visits?…&far=1&device=phone&cursor=…`: the very visits that got just so far, newest
 *   first, a page at a time. Asked with the `since` and `until` the funnel was answered with, it lists
 *   those it counted.
 *
 * Its own group beside `WatchApi`, so a product that mounts that one has nothing to change.
 *
 * With the Schemas it is made of, this is `effect-session-replay/funnel-api`: a client of the routes, and none of
 * the server. A page that only decodes the answers takes `effect-session-replay/funnel-answer` (`./shape.ts`), which
 * loads no `HttpApi`.
 */
import * as Schema from 'effect/Schema'
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'

import { ReplayUnavailable, ReplayWatcher } from '../api'
import { ReplayList } from '../domain/shape'
import { FunnelAnswer, FunnelDevice, FunnelPeriod, FunnelStepsSaid } from './shape'
import { FUNNEL_STEPS_MOST } from './steps'

export * from './shape'

const PERIOD = { steps: FunnelStepsSaid, ...FunnelPeriod.fields }

export class FunnelApi extends HttpApiGroup.make('funnel')
  .add(
    HttpApiEndpoint.get('count', '/replays/funnel', { query: PERIOD, success: FunnelAnswer, error: ReplayUnavailable }),
    HttpApiEndpoint.get('visits', '/replays/funnel/visits', {
      query: {
        ...PERIOD,
        /** How many of the steps lie behind them (`how_far`): 0, those that left before the first. */
        far: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: FUNNEL_STEPS_MOST })),
        device: Schema.optional(FunnelDevice),
        /** From the page before. */
        cursor: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
      },
      success: ReplayList,
      error: ReplayUnavailable,
    }),
  )
  .middleware(ReplayWatcher) {}

/** The funnel's wire, at the root: what the handlers are built from. */
export class ReplayFunnelApi extends HttpApi.make('replay-funnel').add(FunnelApi) {}

/** The funnel's wire as a product mounts it, under its console's base: a client's. */
export const funnel_api = <const W extends `/${string}`>(watch: W) => HttpApi.make('replay-funnel').add(FunnelApi.prefix(watch))
