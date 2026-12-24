/**
 * A heatmap's shapes: where people tapped on one page and how far down it they got, over many visits, phones,
 * tablets and desktops apart.
 *
 * A tap keeps the place it had in the window and how far the page was scrolled, never when it was, nor whose: a sum
 * holds no visit's name, and is sorted, so its order says nothing of who came first (`./sum.ts`). Nothing here is
 * recorded for the heatmap's sake but what `docs` say: it is read out of the visits already kept.
 *
 * Schemas for the server that answers and the client that decodes; a console's page reads their types alone
 * (`./index.ts` carries no Schema).
 */
import * as Schema from 'effect/Schema'

/** The windows a page lays itself out for, told by their width (`heat_device`), never mixed. */
export const HeatDevice = Schema.Literals(['phone', 'tablet', 'desktop'])
export type THeatDevice = typeof HeatDevice.Type

/** What a tap in vain was: one of a burst on one spot, or one nothing answered (`../story/mark.ts`). */
export const HeatVain = Schema.Literals(['rage', 'dead'])
export type THeatVain = typeof HeatVain.Type

const Px = Schema.Int
const Name = Schema.String.check(Schema.isMaxLength(60))

/** One tap, in CSS pixels. */
export const HeatTap = Schema.Struct({
  /** Across the page. */
  x: Px,
  /** Down the window, and how far down the page the window was: together, down the page. */
  y: Px,
  top: Px,
  /** Their window. */
  w: Px,
  h: Px,
  /** The page's height as they had it, when the visit says. */
  page: Schema.optionalKey(Px),
  /** On what stays in place as the page scrolls (a bar, a header), when the visit says. */
  fixed: Schema.optionalKey(Schema.Literal(true)),
  vain: Schema.optionalKey(HeatVain),
  /** A few words of the control tapped, as the recording has them: never of a field, nor of what is masked. */
  name: Schema.optionalKey(Name),
})
export type THeatTap = typeof HeatTap.Type

/** How far down the page one visit got: the lowest line its window showed, of a page that high. */
export const HeatReach = Schema.Struct({ y: Px, w: Px, h: Px, page: Schema.optionalKey(Px) })
export type THeatReach = typeof HeatReach.Type

/** One page on one kind of device: every tap, and one reach a visit, so as many visits as reaches. */
export const HeatSum = Schema.Struct({ taps: Schema.Array(HeatTap), reach: Schema.Array(HeatReach) })
export type THeatSum = typeof HeatSum.Type

/** A page's heatmap: each kind of device its own. */
export const Heat = Schema.Struct({ phone: HeatSum, tablet: HeatSum, desktop: HeatSum })
export type THeat = typeof Heat.Type

/** One visit's part of a page's heatmap on one kind of device. */
export const HeatPart = Schema.Struct({ path: Schema.String, device: HeatDevice, sum: HeatSum })
export type THeatPart = typeof HeatPart.Type

/* ── What a visit did, whatever its format ───────────────────────────────── */

const At = Schema.Finite
const Size = { w: Schema.optionalKey(Schema.Finite), h: Schema.optionalKey(Schema.Finite), page: Schema.optionalKey(Schema.Finite) }
const Spot = { x: Schema.Finite, y: Schema.Finite, name: Schema.optionalKey(Schema.String) }

/**
 * What a heatmap reads of a visit, each format's events said the same way (`./marks.ts`, `./log.ts`, `./dom.ts`):
 * a page opened, the window's size, the page scrolled, how much of it they had seen, a tap, and the story's
 * marks of a tap in vain.
 */
export const HeatDoing = Schema.Union([
  Schema.Struct({ k: Schema.Literal('page'), at: At, path: Schema.String, ...Size }),
  Schema.Struct({ k: Schema.Literal('view'), at: At, ...Size }),
  Schema.Struct({ k: Schema.Literal('scroll'), at: At, x: Schema.Finite, y: Schema.Finite, page: Size.page }),
  Schema.Struct({ k: Schema.Literal('depth'), at: At, path: Schema.String, pct: Schema.Finite }),
  Schema.Struct({
    k: Schema.Literal('tap'),
    at: At,
    ...Spot,
    page: Size.page,
    fixed: Schema.optionalKey(Schema.Boolean),
    /** What draws its own answer (a canvas): quick taps on it are no rage. */
    drawn: Schema.optionalKey(Schema.Boolean),
  }),
  Schema.Struct({ k: Schema.Literals(['rage', 'dead']), at: At, ...Spot }),
])
export type THeatDoing = typeof HeatDoing.Type
