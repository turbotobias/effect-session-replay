/**
 * One heatmap out of many visits', and what a console says of it: how many visits it covers, the window most of them
 * had, how far down they got, and what was tapped most and in vain.
 *
 * A sum is the same whatever order its parts came in, and a sum of sums is the sum of all: a console asks for a
 * month a few dozen visits at a time (`./server.ts`) and draws each answer as it lands.
 *
 * Total and synchronous, over Effect's data modules, and no Schema: a console's page loads it.
 */
import * as Arr from 'effect/Array'
import * as Num from 'effect/Number'
import * as Option from 'effect/Option'
import * as Order from 'effect/Order'
import * as Record from 'effect/Record'

import type { THeat, THeatDevice, THeatPart, THeatReach, THeatSum, THeatTap } from './shape'

/** The kinds of device, in the order a console names them. */
export const HEAT_DEVICES = ['phone', 'tablet', 'desktop'] as const satisfies ReadonlyArray<THeatDevice>

/** A window this wide or wider is a tablet's; */
export const TABLET_PX = 600
/** and this wide, a desktop's. */
export const DESKTOP_PX = 1024

/** The kind of device a page lays itself out for in a window that wide: what it is, not what the browser calls itself. */
export const heat_device = (width: number): THeatDevice => (width < TABLET_PX ? 'phone' : width < DESKTOP_PX ? 'tablet' : 'desktop')

/** Nothing yet. */
export const SUM_NONE: THeatSum = { taps: [], reach: [] }
export const HEAT_NONE: THeat = { phone: SUM_NONE, tablet: SUM_NONE, desktop: SUM_NONE }

/** Every field of a tap in turn, so two sums of the same taps are the same list. */
const TAPS = /* @__PURE__ */ Order.combineAll<THeatTap>([
  Order.mapInput(Order.Number, (tap) => tap.top + tap.y),
  Order.mapInput(Order.Number, (tap) => tap.x),
  Order.mapInput(Order.Number, (tap) => tap.top),
  Order.mapInput(Order.Number, (tap) => tap.w),
  Order.mapInput(Order.Number, (tap) => tap.h),
  Order.mapInput(Order.Number, (tap) => tap.page ?? 0),
  Order.mapInput(Order.Number, (tap) => (tap.fixed === true ? 1 : 0)),
  Order.mapInput(Order.String, (tap) => tap.vain ?? ''),
  Order.mapInput(Order.String, (tap) => tap.name ?? ''),
])
const REACHES = /* @__PURE__ */ Order.combineAll<THeatReach>([
  Order.mapInput(Order.Number, (reach) => reach.y),
  Order.mapInput(Order.Number, (reach) => reach.w),
  Order.mapInput(Order.Number, (reach) => reach.h),
  Order.mapInput(Order.Number, (reach) => reach.page ?? 0),
])

/** Sums of one page on one kind of device, as one. */
export const sum_of = (sums: ReadonlyArray<THeatSum>): THeatSum => ({
  taps: Arr.sort(
    Arr.flatMap(sums, (sum) => sum.taps),
    TAPS,
  ),
  reach: Arr.sort(
    Arr.flatMap(sums, (sum) => sum.reach),
    REACHES,
  ),
})

/** Heatmaps of one page, as one. */
export const heat_sum = (heats: ReadonlyArray<THeat>): THeat => ({
  phone: sum_of(Arr.map(heats, (heat) => heat.phone)),
  tablet: sum_of(Arr.map(heats, (heat) => heat.tablet)),
  desktop: sum_of(Arr.map(heats, (heat) => heat.desktop)),
})

/** One page's heatmap out of a visit's parts (`./marks.ts`, `./log.ts`, `./dom.ts`): nothing, when the visit never opened it. */
export const heat_of = (parts: ReadonlyArray<THeatPart>, path: string): THeat => {
  const on = (device: THeatDevice) =>
    sum_of(Arr.map(Arr.filter(parts, (part) => part.path === path && part.device === device), (part) => part.sum))
  return { phone: on('phone'), tablet: on('tablet'), desktop: on('desktop') }
}

/* ── What a sum says ─────────────────────────────────────────────────────── */

/** The middle one of some numbers. */
const median = (values: ReadonlyArray<number>): Option.Option<number> =>
  Arr.get(Arr.sort(values, Order.Number), Math.floor((values.length - 1) / 2))

/** The window a sum is best drawn in: the width most visits had, and among those the usual height, and height of the page. */
// effect-allow(prefer-schema): what a console's page draws in, made here and never decoded; a type alone (no Schema in it)
export type THeatWindow = { readonly width: number; readonly height: number; readonly page: Option.Option<number> }

/** The window most of a sum's visits had, the widest of those as common; none for a sum of no visits. */
export const heat_window = (sum: THeatSum): Option.Option<THeatWindow> => {
  const widths = Arr.groupBy(sum.reach, (reach) => String(reach.w))
  const most = Arr.sort(
    Record.values(widths),
    Order.combine(
      Order.mapInput(Order.flip(Order.Number), (group: Arr.NonEmptyArray<THeatReach>) => group.length),
      Order.mapInput(Order.flip(Order.Number), (group: Arr.NonEmptyArray<THeatReach>) => group[0].w),
    ),
  )
  return Option.flatMap(Arr.head(most), (group) =>
    Option.map(median(Arr.map(group, (reach) => reach.h)), (height) => ({
      width: group[0].w,
      height,
      page: median(Arr.flatMap(group, (reach) => Option.toArray(Option.fromUndefinedOr(reach.page)))),
    })),
  )
}

/** What a sum holds, counted: its visits, its taps, and those in vain. */
export const heat_counts = (sum: THeatSum) => ({
  visits: sum.reach.length,
  taps: sum.taps.length,
  rage: Arr.countBy(sum.taps, (tap) => tap.vain === 'rage'),
  dead: Arr.countBy(sum.taps, (tap) => tap.vain === 'dead'),
})

/** A control tapped, by its words: how often, and how often in vain. */
// effect-allow(prefer-schema): as THeatWindow
export type THeatNamed = { readonly name: string; readonly taps: number; readonly vain: number }

/** The controls tapped, by their words, the most tapped first; or those tapped in vain, the most in vain first. */
export const heat_named = (sum: THeatSum, of: 'taps' | 'vain' = 'taps', most = 10): ReadonlyArray<THeatNamed> => {
  const groups = Arr.groupBy(
    Arr.filter(sum.taps, (tap) => (tap.name ?? '') !== ''),
    (tap) => tap.name ?? '',
  )
  const named = Arr.map(Record.toEntries(groups), ([name, taps]) => ({
    name,
    taps: taps.length,
    vain: Arr.countBy(taps, (tap) => tap.vain === 'rage' || tap.vain === 'dead'),
  }))
  return Arr.take(
    Arr.sort(
      Arr.filter(named, (one) => one[of] > 0),
      Order.combineAll<THeatNamed>([
        Order.mapInput(Order.flip(Order.Number), (one) => one[of]),
        Order.mapInput(Order.flip(Order.Number), (one) => one.taps),
        Order.mapInput(Order.String, (one) => one.name),
      ]),
    ),
    most,
  )
}

/* ── Where a tap goes on the page drawn ──────────────────────────────────── */

/** Widths this close lay a page out alike. */
export const SAME_PX = 8

/** The page as it is drawn: its window, and its height. */
// effect-allow(prefer-schema): as THeatWindow
export type THeatOn = { readonly width: number; readonly height: number; readonly page: number }

/** Did the page lay itself out the same in both windows? */
const alike = (w: number, on: THeatOn): boolean => Math.abs(w - on.width) <= SAME_PX

/**
 * A line of their page on the page drawn. In a window as wide, the same line: what a page gained or lost since is
 * below it more often than above. In another, its words wrap elsewhere, so as far down in proportion. Never past the end.
 */
export const heat_line = (y: number, from: { readonly w: number; readonly page?: number }, on: THeatOn): number => {
  const theirs = from.page ?? 0
  const line = alike(from.w, on) || theirs <= 0 ? y : (y / theirs) * on.page
  return Num.clamp(line, { minimum: 0, maximum: on.page })
}

/** Across: in proportion where a page fills a small window, as far from the middle where a wide one centres it. */
const across = (x: number, w: number, on: THeatOn): number => {
  const place = alike(w, on) || w <= 0 ? x : heat_device(on.width) === 'desktop' ? on.width / 2 + (x - w / 2) : (x / w) * on.width
  return Num.clamp(place, { minimum: 0, maximum: on.width })
}

/** Where a tap is drawn: on the page, or, `fixed`, in the window whatever is scrolled. */
// effect-allow(prefer-schema): as THeatWindow
export type THeatPlace = { readonly x: number; readonly y: number; readonly fixed: boolean }

/**
 * A tap's place on the page drawn: where in the window it was and how far the page was scrolled, together, so a tap
 * low on a page is low on it whatever the page's height. One on what stays in place keeps its place in the window: a
 * bar at the bottom is as far from the bottom of any.
 */
export const heat_place = (tap: THeatTap, on: THeatOn): THeatPlace => {
  const x = across(tap.x, tap.w, on)
  if (tap.fixed !== true) return { x, y: heat_line(tap.top + tap.y, tap, on), fixed: false }
  const y = tap.y > tap.h / 2 ? on.height - (tap.h - tap.y) : tap.y
  return { x, y: Num.clamp(y, { minimum: 0, maximum: on.height }), fixed: true }
}

/** How far down the page drawn each visit got, the least first: what the scroll map and its lines are drawn from. */
export const heat_depths = (sum: THeatSum, on: THeatOn): ReadonlyArray<number> =>
  Arr.sort(
    Arr.map(sum.reach, (reach) => heat_line(reach.y, reach, on)),
    Order.Number,
  )

/** The share of the visits that saw a line of the page: 1 for all, 0 for none (or no visits). */
export const heat_seen = (depths: ReadonlyArray<number>, y: number): number =>
  Option.getOrElse(Num.divide(Arr.countBy(depths, (depth) => depth >= y), depths.length), () => 0)

/** The lowest line that share of the visits saw: none when there were no visits. */
export const heat_fold = (depths: ReadonlyArray<number>, share: number): Option.Option<number> =>
  Arr.get(depths, depths.length - Math.max(1, Math.ceil(share * depths.length)))

/** What a scroll map names: the lines this share of the visits got to. */
export const HEAT_SHARES = [0.75, 0.5, 0.25] as const

/** How far down the page each of those lines is, 0 to 1: what a console says beside the map. */
export const heat_far = (sum: THeatSum): ReadonlyArray<{ readonly share: number; readonly down: number }> =>
  Arr.flatMap(Option.toArray(heat_window(sum)), (window) => {
    const page = Option.getOrElse(window.page, () => window.height)
    const depths = heat_depths(sum, { ...window, page })
    return Arr.flatMap(HEAT_SHARES, (share) =>
      heat_fold(depths, share).pipe(
        Option.map((y) => ({ share, down: y / page })),
        Option.toArray,
      ),
    )
  })

/** The kind of device most visits had: what a console shows first. */
export const heat_device_most = (heat: THeat): THeatDevice =>
  Arr.reduce(HEAT_DEVICES, 'phone', (most: THeatDevice, one) => (heat[one].reach.length > heat[most].reach.length ? one : most))
