/**
 * The page under a heatmap: its height, and its controls by their words, so a tap is drawn on the button it was on
 * though the page has since moved it (`heat_snapped`).
 *
 * Read only, out of a frame where nothing runs.
 */
import * as Arr from 'effect/Array'
import * as Num from 'effect/Number'
import * as Option from 'effect/Option'
import * as Order from 'effect/Order'
import * as Record from 'effect/Record'

import { spaced_text } from '../story/gather'
import { words_kept } from '../story/mark'
import type { THeatTap } from './shape'
import { heat_place, type THeatOn, type THeatPlace, type THeatWindow } from './sum'

/** What a tap names, as the recorders have it (`../record-marks/engine.ts`, `./dom.ts`). */
const CONTROLS = 'a, button, [role="button"], label, summary'
/** What lends a control no words. */
const UNSAID = 'input, textarea, select, option, script, style, noscript'
/** As many characters of its words as a tap keeps. */
const WORDS = 60

/** Where a control is: on the page, or in the window when it stays there as the page scrolls. */
// effect-allow(prefer-schema): read off a page and drawn from at once, never kept nor decoded
export type THeatControl = {
  readonly name: string
  readonly fixed: boolean
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/** The controls of a page, by their words. */
export const heat_controls = (doc: Document): ReadonlyMap<string, ReadonlyArray<THeatControl>> => {
  const win = Option.fromNullishOr(doc.defaultView)
  if (Option.isNone(win)) return new Map()
  const { scrollX, scrollY, innerHeight } = win.value
  /** Asked once an element: a page's controls share most of what holds them. */
  const asked = new Map<Element, boolean>()
  const stays = (element: Element): boolean => {
    const known = Option.fromUndefinedOr(asked.get(element))
    if (Option.isSome(known)) return known.value
    const { position } = win.value.getComputedStyle(element)
    const box = element.getBoundingClientRect()
    // One that sticks to the window's edge from the start is a header or a bar; one lower down scrolls there first.
    const sticks = position === 'sticky' && scrollY === 0 && (box.top <= 1 || Math.abs(box.bottom - innerHeight) <= 1)
    const said = position === 'fixed' || sticks || Option.exists(Option.fromNullishOr(element.parentElement), stays)
    asked.set(element, said)
    return said
  }
  const found = Arr.flatMap(Arr.fromIterable(doc.querySelectorAll(CONTROLS)), (element): ReadonlyArray<THeatControl> => {
    const name = words_kept(element.getAttribute('aria-label') || spaced_text(element, UNSAID), WORDS)
    const box = element.getBoundingClientRect()
    if (name === '' || box.width <= 0 || box.height <= 0) return []
    const fixed = stays(element)
    const [left, top] = fixed ? [box.left, box.top] : [box.left + scrollX, box.top + scrollY]
    return [{ name, fixed, left, top, width: box.width, height: box.height }]
  })
  return new Map(Record.toEntries(Arr.groupBy(found, (control) => control.name)))
}

/** A place along a control's side: its own, or the middle, for one the control has moved from under. */
const along = (at: number, from: number, long: number): number => (Num.between(at, { minimum: from, maximum: from + long }) ? at : from + long / 2)
/** How far a place is from that side. */
const past = (at: number, from: number, long: number): number => at - Num.clamp(at, { minimum: from, maximum: from + long })

/**
 * A tap's place on the page drawn (`heat_place`), moved onto the nearest control of the same words when the page has
 * one: a page is changed between a visit and today, and a tap on "Buy" is on "Buy" wherever that went.
 */
export const heat_snapped = (tap: THeatTap, on: THeatOn, controls: ReadonlyMap<string, ReadonlyArray<THeatControl>>): THeatPlace => {
  const own = heat_place(tap, on)
  const { fixed: _, ...scrolled } = tap
  const candidates = Arr.map(controls.get(tap.name ?? '') ?? [], (control) => {
    const from = control.fixed ? heat_place({ ...scrolled, fixed: true }, on) : heat_place(scrolled, on)
    const { left, top, width, height } = control
    return {
      to: { x: along(from.x, left, width), y: along(from.y, top, height), fixed: control.fixed },
      far: Math.hypot(past(from.x, left, width), past(from.y, top, height)),
    }
  })
  return Arr.isReadonlyArrayNonEmpty(candidates)
    ? Arr.min(candidates, Order.mapInput(Order.Number, (one: (typeof candidates)[number]) => one.far)).to
    : own
}

/** An address of this document's own site: a visit says what pages it opened, and a visitor's word is not taken for where. */
const own_address = (address: string, doc: Document): Option.Option<string> =>
  Option.liftThrowable(() => new URL(address, doc.baseURI))().pipe(
    Option.filter((url) => url.origin === new URL(doc.baseURI).origin),
    Option.map((url) => url.href),
  )

/**
 * Today's page as what is under a heatmap: a frame where nothing of it runs, so it is no visit and records none.
 * It must be of the console's own origin, or it cannot be scrolled with the map: of another, there is none, and the
 * map is drawn on an empty sheet.
 */
export const heat_page =
  (address: string) =>
  (box: HTMLElement, window: THeatWindow): HTMLIFrameElement | undefined =>
    own_address(address, box.ownerDocument).pipe(
      Option.map((own) => {
        const frame = box.ownerDocument.createElement('iframe')
        frame.setAttribute('sandbox', 'allow-same-origin')
        frame.setAttribute('tabindex', '-1')
        frame.setAttribute('aria-hidden', 'true')
        frame.setAttribute('scrolling', 'no')
        frame.setAttribute('width', String(window.width))
        frame.setAttribute('height', String(window.height))
        frame.style.cssText = 'display:block;border:0;background:#fff'
        frame.setAttribute('src', own)
        box.appendChild(frame)
        return frame
      }),
      Option.getOrUndefined,
    )
