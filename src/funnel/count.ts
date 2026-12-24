/**
 * A funnel (v0.14.0): for steps in an order, how many visits got to each, and how many left there.
 * Over any visits at all, by their heads or a product's own rows of them (`TFunnelVisit`): a month's,
 * a phone's, those one advert brought.
 *
 * **What "in order" means.** The order is the funnel's, not the visit's. A visit is as far as the
 * furthest of the funnel's steps it reached, whatever came before it:
 *
 * - a step **repeated** says nothing more: it was reached, once;
 * - a step **skipped** stops nobody. A visit that paid without giving its phone number got to the end,
 *   and is counted at every step on the way, as `skipped` at the one it did not do;
 * - a step reached **out of turn** is reached. Coming back to an earlier one takes nothing away.
 *
 * So `left` is true of every visit in it: it got to that step, and to none after. The stricter rule (a
 * step counts only once every one before it has been done, in turn) would list a visit that paid among
 * those that left. And a head could not say it: it has the order steps were said in and the order
 * pages were opened in, never the two together.
 *
 * A head names a visit's first twelve steps and first twelve pages. A page opened later is not seen, so
 * where it matters say a step.
 *
 * Plain functions (R1), and no Schema: a Worker counts with them, and a console's page.
 *
 * @see ./steps.ts — how a step is written
 * @see ./serve.ts — a period's funnel, over the store's heads
 */
import * as Arr from 'effect/Array'
import * as Num from 'effect/Number'
import * as Option from 'effect/Option'
import * as Order from 'effect/Order'
import * as Record from 'effect/Record'

import type { Funnel, FunnelAnswer, FunnelDevice, FunnelRow, FunnelVisit, Funnels } from './shape'
import { is_page, page_is } from './steps'

export type TFunnelVisit = typeof FunnelVisit.Type
export type TFunnelDevice = typeof FunnelDevice.Type
export type TFunnelRow = typeof FunnelRow.Type
export type TFunnel = typeof Funnel.Type
export type TFunnels = typeof Funnels.Type
export type TFunnelAnswer = typeof FunnelAnswer.Type

/** What a visit says of its steps: none when it says nothing of them. */
const story_of = (visit: TFunnelVisit) => Option.fromNullishOr(visit.story)

/** Did the visit reach this step? */
const reached = (visit: TFunnelVisit, step: string): boolean =>
  is_page(step)
    ? Arr.some(visit.pages, (path) => page_is(step, path))
    : Option.exists(story_of(visit), ({ steps }) => steps.includes(step))

/**
 * How far along the funnel a visit got, as how many of its steps lie behind it: 0, none of them; the
 * number of steps, all the way. None for a visit that cannot say: it has no story, and the funnel asks
 * for a said step.
 */
export const how_far = (visit: TFunnelVisit, steps: ReadonlyArray<string>): Option.Option<number> =>
  Option.isNone(story_of(visit)) && !Arr.every(steps, is_page)
    ? Option.none()
    : Option.some(
        Arr.findLastIndex(steps, (step) => reached(visit, step)).pipe(Option.match({ onNone: () => 0, onSome: (at) => at + 1 })),
      )

/** Did the visit get exactly this far (`how_far`), and no further? Those that left at a step, by the funnel's own rule. */
export const left_at = (visit: TFunnelVisit, steps: ReadonlyArray<string>, far: number): boolean =>
  Option.contains(how_far(visit, steps), far)

/** When a visit reached a said step, in seconds since 1970: none for a page, nor from a recorder that kept no moments. */
const second_of = (visit: TFunnelVisit, step: string): Option.Option<number> =>
  Option.flatMap(story_of(visit), ({ steps, when = [] }) =>
    when.length === steps.length
      ? Option.map(
          Arr.findFirstIndex(steps, (one) => one === step),
          (at) => Num.sumAll(Arr.take(when, at + 1)),
        )
      : Option.none(),
  )

/** The middle one of some numbers, the lower of two: none of none. */
const median = (numbers: ReadonlyArray<number>): Option.Option<number> =>
  Arr.get(Arr.sort(numbers, Order.Number), Math.floor((numbers.length - 1) / 2))

/** How long visits took from one step to the next, of those that say both moments and took them in turn. */
const wait_of = (visits: ReadonlyArray<TFunnelVisit>, from: string, to: string): Pick<TFunnelRow, 'wait'> => {
  const waits = Arr.getSomes(
    Arr.map(visits, (visit) =>
      Option.zipWith(second_of(visit, from), second_of(visit, to), (before, after) => after - before).pipe(
        Option.filter((seconds) => seconds >= 0),
      ),
    ),
  )
  return Option.match(median(waits), { onNone: () => ({}), onSome: (seconds) => ({ wait: { seconds, visits: waits.length } }) })
}

/** The funnel of some visits: for each of `steps`, how many got there and how many got no further. */
export const funnel_of = (visits: ReadonlyArray<TFunnelVisit>, steps: ReadonlyArray<string>): TFunnel => {
  const placed = Arr.getSomes(Arr.map(visits, (visit) => Option.map(how_far(visit, steps), (far) => ({ visit, far }))))
  const all = Arr.map(placed, ({ visit }) => visit)
  /** The visits that got at least this far. */
  const beyond = (far: number) => Arr.countBy(placed, (one) => one.far >= far)
  return {
    visits: placed.length,
    unsaid: visits.length - placed.length,
    before: placed.length - beyond(1),
    rows: Arr.map(steps, (step, at) => ({
      step,
      reached: beyond(at + 1),
      skipped: Arr.countBy(placed, ({ visit, far }) => far > at + 1 && !reached(visit, step)),
      left: at === steps.length - 1 ? 0 : beyond(at + 1) - beyond(at + 2),
      ...Option.match(Arr.get(steps, at - 1), { onNone: () => ({}), onSome: (before) => wait_of(all, before, step) }),
    })),
  }
}

/** The devices a visit may be on, in the order a console shows them. */
export const FUNNEL_DEVICES = ['phone', 'tablet', 'desktop'] as const satisfies ReadonlyArray<TFunnelDevice>

/** The funnel of some visits, all of them and by what each was on. */
export const funnels_of = (
  visits: ReadonlyArray<TFunnelVisit & { readonly device: TFunnelDevice }>,
  steps: ReadonlyArray<string>,
): TFunnels => ({
  all: funnel_of(visits, steps),
  devices: Record.map({ phone: 0, tablet: 0, desktop: 0 }, (_, device) =>
    funnel_of(
      Arr.filter(visits, (visit) => visit.device === device),
      steps,
    ),
  ),
})

/**
 * The steps some visits said, most reached first: what a funnel is offered when nobody has named one.
 * Visits drop off, so the step more of them reached comes before.
 */
export const steps_seen = (visits: ReadonlyArray<TFunnelVisit>): ReadonlyArray<string> => {
  const said = Arr.flatMap(visits, (visit) =>
    Option.match(story_of(visit), { onNone: () => [], onSome: ({ steps }) => steps }),
  )
  return Arr.map(
    Arr.sort(
      Record.toEntries(Record.map(Arr.groupBy(said, (step) => step), (ones) => ones.length)),
      Order.mapInput(Order.flip(Order.Number), ([, count]: readonly [string, number]) => count),
    ),
    ([step]) => step,
  )
}

/** A part of a whole, 0 to 1: none of nothing. */
export const share_of = (part: number, whole: number): Option.Option<number> => Num.divide(part, whole)

/**
 * A part of a whole in percent, whole ones: `38%`. Some is never said as `0%`, nor all but some as
 * `100%`: `<1%`, `>99%`. Nothing, of nothing. Never without the counts beside it: 50% of two visits is one.
 */
export const share_said = (part: number, whole: number): string =>
  Option.match(share_of(part, whole), {
    onNone: () => '',
    onSome: (share) => {
      const percent = Math.round(share * 100)
      if (percent === 0 && part > 0) return '<1%'
      return percent === 100 && part < whole ? '>99%' : `${percent}%`
    },
  })
