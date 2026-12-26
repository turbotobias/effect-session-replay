/**
 * A funnel, as Schemas: what is counted, what a console asks of it (`./wire.ts`) and what it is
 * answered. The counting reads these as types alone (`./count.ts`), so a console's page carries no
 * Schema.
 *
 * Total and synchronous, so plain values and Schemas (R1).
 */
import * as Schema from 'effect/Schema'
import * as SchemaTransformation from 'effect/SchemaTransformation'

import { Replay } from '../domain/shape'
import { FUNNEL_STEP, FUNNEL_STEPS_MOST, funnel_steps_in, funnel_steps_said } from './steps'

const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
const Moment = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))

/** A step of a funnel, as it is written: a said step's name (`booked`), or a page's path (`/races/*`). */
export const FunnelStep = Schema.String.check(Schema.isPattern(FUNNEL_STEP))

/** A funnel's steps, in its order: each once, one at least. */
export const FunnelSteps = Schema.Array(FunnelStep).check(Schema.isMinLength(1), Schema.isMaxLength(FUNNEL_STEPS_MOST))

/** The same as an address says them: `price-tried,/races/*,booked`. */
export const FunnelStepsSaid = Schema.String.pipe(
  Schema.decodeTo(FunnelSteps, SchemaTransformation.transform({ decode: funnel_steps_in, encode: funnel_steps_said })),
)

/** Which visits: those that began from `since` (every one there is, by default) until `until` (now). */
export const FunnelPeriod = Schema.Struct({ since: Schema.optional(Moment), until: Schema.optional(Moment) })

/**
 * As much of a visit as a funnel reads: the pages it opened, and what its story says of its steps.
 * A head is one (`ReplayHead`), and so is a product's own row that keeps the same two.
 */
export const FunnelVisit = Schema.Struct({
  pages: Schema.Array(Schema.String),
  story: Schema.Struct({
    steps: Schema.Array(Schema.String),
    when: Schema.Int.pipe(Schema.Array, Schema.optionalKey),
  }).pipe(Schema.NullishOr, Schema.optionalKey),
})

/** What a visit was on. */
export const FunnelDevice = Replay.fields.device

/**
 * One step of a funnel, counted:
 *
 * - `reached`: the visits that got this far: to this step, or to one after it;
 * - `skipped`: those of them that never did this one;
 * - `left`: those of them that got no further. None, at the last;
 * - `wait`: how long it took from the step before, in the middle one (the median) of the `visits`
 *   that say both moments. Not there when none does: a page has no moment, nor a visit from before v0.14.0.
 */
export const FunnelRow = Schema.Struct({
  step: FunnelStep,
  reached: Count,
  skipped: Count,
  left: Count,
  wait: Schema.optionalKey(Schema.Struct({ seconds: Count, visits: Count })),
})

/**
 * A funnel over some visits. `visits` is every one of them that could be counted, `before` those that
 * reached none of its steps, so `visits` = `before` + every row's `left` + the last row's `reached`.
 * `unsaid` are left out of all of it: visits that say nothing of their steps (recorded before v0.4.0,
 * or with the story turned off), which a funnel with a said step cannot place.
 */
export const Funnel = Schema.Struct({
  visits: Count,
  unsaid: Count,
  before: Count,
  rows: Schema.Array(FunnelRow),
})

/** The same visits' funnel, all of them and by what they were on. */
export const Funnels = Schema.Struct({
  all: Funnel,
  devices: Schema.Struct({ phone: Funnel, tablet: Funnel, desktop: Funnel }),
})

/**
 * A period's funnels: of the visits that began from `since` until `until` (not itself), robots' left
 * out and counted. Not `whole` when there were more visits than one request reads: then it is the
 * newest of them, and `since` is where it got to.
 */
export const FunnelAnswer = Schema.Struct({
  since: Moment,
  until: Moment,
  whole: Schema.Boolean,
  robots: Count,
  /** Our own visits, left out too: the owner's, an agent's, a test's (v0.15.0). */
  ours: Schema.optionalKey(Count),
  ...Funnels.fields,
})
