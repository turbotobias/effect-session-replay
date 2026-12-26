/**
 * The DOM player: a visit's events drawn into a frame of their own, as the visitor's page was at
 * each moment, with their pointer, their taps and their scrolls over it. It reads the DOM format's
 * wire (`../domain/dom.ts`): what the core's capture sends, and what rrweb's recorder sent before
 * v0.6.0.
 *
 * - **Nothing of the page runs.** The frame is sandboxed without scripts; no
 *   `<script>` is built (a `noscript` in its place), no `on…` handler set, no
 *   frame loaded, nothing focused.
 * - **The styles it had.** A stylesheet comes whole (`_cssText`), a `:hover`
 *   rule is copied for a class the pointer puts on what it is over
 *   (`HOVER_CLASS`), an open dialog is shown modal as it was, a popover shown.
 * - **What was drawn on a canvas** (`./film.ts`): its film's picture at that moment, where the visit has one;
 *   else its place, as large as it was.
 * - **Any moment.** Playing applies each event at its moment, `speed` times as
 *   fast, quiet stretches passed over when asked (`skip`); a jump back draws
 *   the picture before it again and applies what came after, at once; a live
 *   follow (`live`) draws each event as it comes, a fixed lag behind.
 * - **What fails is said.** A change that cannot be drawn never stops the rest: it is logged once,
 *   with its moment and its kind.
 *
 * Built in an Effect (`start_dom_player`, or `dom_player` from a console's own
 * code): its time is the `Clock`'s, and a playing player waits each frame on
 * `DomPlayerFrame`, so a test plays a visit on the `TestClock`. It never
 * reaches `effect/Schema` (`test/browser.test.ts`: a console's page would load
 * it, 13.8 kB more for the viewer, `scripts/cost.mjs --payload`), so the wire
 * is read by Predicate guards (`./wire.ts`), and its shapes are types.
 */
// effect-allow-file(no-loop, no-let, no-nullish-compare, no-try): the player's work per event and per frame (docs/effect-rules.md, "Hot paths"): plain loops, inside the Effect that builds it
// @effect-diagnostics preferEffectArray:off the same
import * as Clock from 'effect/Clock'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import type * as Fiber from 'effect/Fiber'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'

import { DOM_EVENT, DOM_INTERACTION, DOM_NODE, DOM_POINTER, DOM_SOURCE, type TDomEvent } from '../domain/dom'
import { start } from '../host'
import { head_of } from './line'
import { Line } from './line.written'
import { drawn_page } from './page'
import { fitted, page_corner, shell_draw, shell_of } from './shell'
import { field, is_node, list, number, one_of, type TWire } from './wire'

/** The pointer's trail: its colour, its width in px, how long a point of it stays (ms). */
// effect-allow(prefer-schema): the player never reaches effect/Schema at run time (test/browser.test.ts: 42 KB to every visitor); a type alone
export type TPlayerTail = { readonly color: string; readonly width: number; readonly duration: number }

/** What a player is built with. */
// effect-allow(prefer-schema): as TPlayerTail; and where it draws is an element, never data to decode
export type TPlayerOptions = {
  /** Where it draws: the wrapper (the frame, the pointer) is put in it. */
  readonly root: HTMLElement
  /** CSS put into every page it draws: the panels' look (`censor_rules`). */
  readonly rules?: ReadonlyArray<string>
  /** How many times as fast as it happened. 1 by default. */
  readonly speed?: number
  /** Pass over a quiet stretch (no pointer, key or scroll) longer than {@link QUIET_MS}. */
  readonly skip?: boolean
  /** The pointer's trail, or none (the default). */
  readonly tail?: TPlayerTail | false
  /** A visit on a phone drawn in a phone (`./shell.ts`, v0.8.3): on unless `false`. */
  readonly shell?: boolean
}

/** The visitor's window, as the frame is drawn at. */
// effect-allow(prefer-schema): as TPlayerTail
export type TPlayerSize = { readonly width: number; readonly height: number }

/** What a player tells: the window's size, each event as it is drawn, the end, a picture drawn. */
export type TPlayerHeard = {
  readonly resize: (size: TPlayerSize) => void
  readonly cast: (event: TDomEvent) => void
  readonly finish: () => void
  readonly drawn: () => void
}

/** A player, built on a visit's events. */
export type TDomPlayer = {
  readonly iframe: HTMLIFrameElement
  readonly wrapper: HTMLElement
  /** Hear what it tells; the answer stops hearing. */
  readonly on: <K extends keyof TPlayerHeard>(name: K, then: TPlayerHeard[K]) => () => void
  /** Play from `at` ms in, or from where it is. */
  readonly play: (at?: number) => void
  /** Stop at `at` ms in, drawn as it was then, or where it is. */
  readonly pause: (at?: number) => void
  /** One more event: a visit still going on. */
  readonly add: (event: TDomEvent) => void
  /** Follow as it comes: from the moment `from` (a timestamp), each event drawn as its moment passes. */
  readonly live: (from: number) => void
  /** How long the visit is, first event to last, in ms. */
  readonly total: () => number
  /** Where it is, in ms from the first event. */
  readonly time: () => number
  readonly playing: () => boolean
  readonly speed: (times: number) => void
  readonly skip: (on: boolean) => void
  /** The visitor's window, as drawn: 0 by 0 until an event has said it. */
  readonly size: () => TPlayerSize
  /**
   * The page as large as fits `box` (the room the product gives it, in its pixels), in its middle,
   * its phone's sides beside it (v0.8.3): the wrapper moved and scaled to it.
   */
  readonly fit: (box: TPlayerSize) => void
  readonly destroy: () => void
}

/** A quiet stretch longer than this is passed over, when `skip` is on… */
export const QUIET_MS = 5_000
/** …to this long before what comes next. */
const QUIET_LEAD_MS = 800

/** A speed to play at: as it happened, for what is none. */
const rate_of = (times: number): number => (times > 0 && times < Number.POSITIVE_INFINITY ? times : 1)

/* ── Frames ──────────────────────────────────────────────────────────────── */

/** The browser's next frame: what a playing player waits for before it draws again. */
const next_frame: Effect.Effect<void> = Effect.callback<void>((resume) => {
  const frame = requestAnimationFrame(() => resume(Effect.void))
  return Effect.sync(() => cancelAnimationFrame(frame))
})

/**
 * How a playing player waits for its next frame: the browser's (`requestAnimationFrame`) unless
 * an Effect provides another, as a test does on the `TestClock`.
 */
export const DomPlayerFrame = /* @__PURE__ */ Context.Reference<Effect.Effect<void>>('effect-session-replay/DomPlayerFrame', {
  defaultValue: () => next_frame,
})

/* ── The wire, read ──────────────────────────────────────────────────────── */

const is_source = /* @__PURE__ */ one_of(DOM_SOURCE)
/** A place in the visitor's window, in its own px. */
// effect-allow(prefer-schema): as TPlayerTail
type TSpot = { readonly x: number; readonly y: number }
/** Where an object of the wire says it is, or nowhere. */
const spot_in = (value: TWire): TSpot | null => {
  const x = number(field(value, 'x'))
  const y = number(field(value, 'y'))
  return x === undefined || y === undefined ? null : { x, y }
}
/** The changes a person makes: a pointer, a key, a scroll. */
const ACTIVE: ReadonlySet<TWire> = new Set([
  DOM_SOURCE.MouseMove,
  DOM_SOURCE.MouseInteraction,
  DOM_SOURCE.Scroll,
  DOM_SOURCE.ViewportResize,
  DOM_SOURCE.Input,
  DOM_SOURCE.TouchMove,
  DOM_SOURCE.MediaInteraction,
  DOM_SOURCE.Drag,
])
/** The changes that move a pointer, one position at a time. */
const MOVING: ReadonlySet<TWire> = new Set([DOM_SOURCE.MouseMove, DOM_SOURCE.TouchMove, DOM_SOURCE.Drag])
/** The changes that can put something else under a pointer that stays where it is. */
const SHIFTING: ReadonlySet<TWire> = new Set([
  DOM_SOURCE.Mutation,
  DOM_SOURCE.Scroll,
  DOM_SOURCE.ViewportResize,
  DOM_SOURCE.StyleSheetRule,
  DOM_SOURCE.StyleDeclaration,
  DOM_SOURCE.AdoptedStyleSheet,
])

/** One thing to draw at one moment: an event, or one of a pointer's positions. */
// effect-allow(prefer-schema): as TPlayerTail; one for every event and every place of a pointer
type TAction = {
  readonly at: number
  readonly event: TDomEvent
  /** What an incremental change is of; nothing for any other event. */
  readonly source: TWire
  /** Which of its event's it is: the first is the one `cast` tells. */
  readonly nth: number
}
const actions_of = (event: TDomEvent): ReadonlyArray<TAction> => {
  const source = event.type === DOM_EVENT.IncrementalSnapshot ? field(event.data, 'source') : undefined
  if (!MOVING.has(source)) return [{ at: event.timestamp, event, source, nth: 0 }]
  return list(event.data, 'positions').map((position, nth) => ({
    at: event.timestamp + (number(position['timeOffset']) ?? 0),
    event,
    source,
    nth,
  }))
}
/** Is this what a person did, or a page drawn? What `skip` stops at. */
const active = ({ event, source }: TAction): boolean =>
  event.type === DOM_EVENT.Meta || event.type === DOM_EVENT.FullSnapshot || ACTIVE.has(source)
/** A whole page, or nothing for any other event. */
const picture_in = ({ event }: TAction) => {
  if (event.type !== DOM_EVENT.FullSnapshot) return undefined
  const node = field(event.data, 'node')
  return is_node(node) && node.type === DOM_NODE.Document ? node : undefined
}
/** The window's size an event says, if it says one. */
const size_in = ({ event, source }: TAction): TPlayerSize | null => {
  if (event.type !== DOM_EVENT.Meta && source !== DOM_SOURCE.ViewportResize) return null
  const width = number(field(event.data, 'width'))
  const height = number(field(event.data, 'height'))
  return width === undefined || height === undefined || width <= 0 || height <= 0 ? null : { width, height }
}
/** What an action says of the pointer: where, a finger's or a mouse's, just landed or not, over which node, and whether it hovers there. */
const pointer_in = ({ event, source, nth }: TAction) => {
  if (source === DOM_SOURCE.MouseInteraction) {
    const spot = spot_in(event.data)
    const kind = field(event.data, 'type')
    const touch =
      field(event.data, 'pointerType') === DOM_POINTER.Touch || kind === DOM_INTERACTION.TouchStart || kind === DOM_INTERACTION.TouchEnd
    // A phone keeps what was tapped hovered until the next tap; a mouse's follows it.
    return spot === null
      ? null
      : {
          ...spot,
          touch,
          lands: kind === DOM_INTERACTION.TouchStart,
          id: number(field(event.data, 'id')),
          hovers: !touch || kind === DOM_INTERACTION.TouchStart,
          click: kind === DOM_INTERACTION.Click,
        }
  }
  if (!MOVING.has(source)) return null
  const position = list(event.data, 'positions')[nth]
  const spot = spot_in(position)
  const touch = source === DOM_SOURCE.TouchMove
  return spot === null ? null : { ...spot, touch, lands: false, id: number(field(position, 'id')), hovers: !touch, click: false }
}
type TPointer = NonNullable<ReturnType<typeof pointer_in>>

/* ── The player ──────────────────────────────────────────────────────────── */

/** Build a player on these events, drawing into `options.root`, on this clock and these frames. */
const player_of = (
  events: ReadonlyArray<TDomEvent>,
  options: TPlayerOptions,
  clock: Clock.Clock,
  frame: Effect.Effect<void>,
  fork: (effect: Effect.Effect<void>) => Fiber.Fiber<void>,
): TDomPlayer => {
  const host = options.root.ownerDocument
  const wrapper = host.createElement('div')
  wrapper.className = 'replayer-wrapper'
  const iframe = host.createElement('iframe')
  iframe.setAttribute('sandbox', 'allow-same-origin')
  iframe.setAttribute('scrolling', 'no')
  iframe.setAttribute('tabindex', '-1')
  // Placed, so the phone drawn behind it (positioned too, and before it) stays behind.
  iframe.style.cssText = 'position:relative;display:block;border:0;background:#fff;pointer-events:none'
  // Built either way, and drawn only for a phone's window when it is asked for.
  const shelled = options.shell !== false
  const shell = shell_of(host)
  const mouse = host.createElement('div')
  mouse.className = 'replayer-mouse'
  mouse.style.cssText =
    'position:absolute;left:0;top:0;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;background:rgba(49,49,49,.85);' +
    'box-shadow:0 0 0 2px #fff,0 1px 5px rgba(0,0,0,.35);pointer-events:none;z-index:2;display:none'
  /** The pointer's trail, when it is asked for: its look, and the canvas it is drawn on. */
  const trail = Option.fromUndefinedOr(options.tail).pipe(
    Option.filter((tail) => tail !== false),
    Option.map((look) => ({ look, canvas: host.createElement('canvas'), shown: false })),
  )
  if (Option.isSome(trail)) {
    trail.value.canvas.className = 'replayer-mouse-tail'
    trail.value.canvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:1'
  }
  // appendChild, not append: a product built with Workers' types sees HTMLRewriter's Element.append.
  wrapper.appendChild(shell.root)
  wrapper.appendChild(iframe)
  if (Option.isSome(trail)) wrapper.appendChild(trail.value.canvas)
  wrapper.appendChild(mouse)
  options.root.appendChild(wrapper)
  // The pointer is placed in the wrapper: positioned, unless the product's own styles place it already.
  if (host.defaultView?.getComputedStyle(wrapper).position === 'static') wrapper.style.position = 'relative'

  const heard: { readonly [K in keyof TPlayerHeard]: Set<TPlayerHeard[K]> } = {
    resize: new Set(),
    cast: new Set(),
    finish: new Set(),
    drawn: new Set(),
  }

  /** Now, in ms, on the clock the player was built on: only ever subtracted from another now. */
  const now = (): number => Number(clock.monotonicTimeNanosUnsafe()) / 1_000_000

  /* ── The line ──────────────────────────────────────────────────────────── */

  /** Everything to draw, in the order of its moments. */
  const actions = new Array<TAction>()
  /** What there is of the visit, and what of it is drawn. */
  const line = {
    /** The visit's first moment and its last, once it has an event. */
    first: Number.POSITIVE_INFINITY,
    last: Number.NEGATIVE_INFINITY,
    /** The next action not yet made on the page. */
    applied: 0,
    /** Where the picture the page was drawn from is on the line; before any, -1. */
    picture: -1,
    /** How many changes the page had before each action since that picture: how far back to take it for that one. */
    marks: new Array<number>(),
    /** The visitor's window, once an event has said it, and as it is drawn. */
    size: { width: 0, height: 0 },
    sized: { width: 0, height: 0 },
  }
  /** Are quiet stretches passed over, when it plays? */
  let skipping = options.skip ?? false

  const span = () => (line.first > line.last ? { first: 0, last: 0 } : { first: line.first, last: line.last })

  /** What could not be drawn, logged with why, when in the visit, and the event's kind on the wire. */
  const undrawn = (what: 'an event' | 'a frame', why: TWire, event: TDomEvent | undefined) =>
    Effect.logError(`player-dom: ${what} could not be drawn`, why).pipe(
      Effect.annotateLogs({
        'replay.at': event === undefined ? undefined : event.timestamp - span().first,
        'replay.type': event?.type,
        'replay.source': field(event?.data, 'source'),
      }),
    )
  /** The events that failed: each logged once, however often a jump draws it again. */
  const failed = new WeakSet<TDomEvent>()
  const failing = (why: TWire, event: TDomEvent | undefined) => {
    if (event === undefined || failed.has(event)) return
    failed.add(event)
    fork(undrawn('an event', why, event))
  }
  /** One piece of the work an event asks for: what fails never stops the rest. */
  const trying = (event: TDomEvent | undefined, then: () => void) => {
    try {
      then()
    } catch (why) {
      failing(why, event)
    }
  }

  const page = drawn_page({ iframe, rules: options.rules ?? [], refused: failing })

  /* ── What is told ──────────────────────────────────────────────────────── */

  /** What listeners have not heard yet: events, and which of them drew a picture or set the window's size; and the one being told. */
  const news: { events: Array<TDomEvent>; picture?: TDomEvent | undefined; size?: TDomEvent | undefined; telling?: TDomEvent | undefined } = {
    events: [],
  }
  const news_of = ({ event, nth }: TAction) => {
    if (nth === 0 && heard.cast.size > 0) news.events.push(event)
  }
  const tell_picture = (event: TDomEvent) => {
    news.picture = undefined
    trying(event, () => {
      for (const then of heard.drawn) then()
    })
  }
  /** Told once the page is drawn: the size, then each event in turn, a picture's before its own. */
  const tell = () => {
    const { size } = news
    news.size = undefined
    if (size !== undefined)
      trying(size, () => {
        for (const then of heard.resize) then(line.size)
      })
    const { events: told } = news
    news.events = []
    let at = 0
    try {
      for (; at < told.length; ) {
        const event = told[at]
        at += 1
        if (event === undefined) continue
        news.telling = event
        if (event === news.picture) tell_picture(event)
        for (const then of heard.cast) then(event)
      }
    } finally {
      // One that throws keeps none of the rest from being told, by the next frame or jump.
      if (at < told.length) news.events = [...told.slice(at), ...news.events]
    }
    news.telling = undefined
    if (news.picture !== undefined) tell_picture(news.picture)
  }

  /* ── The pointer ───────────────────────────────────────────────────────── */

  const pointer: {
    /** Where the trail's points were, and when; where a finger landed, a new line begins. */
    points: Array<TSpot & { readonly at: number; readonly lands: boolean }>
    /** Where it is, and as it is drawn. */
    at: TPointer | null
    drawn: TPointer | null
    /** What it was last over; a finger's stays so wherever it goes. */
    over: TPointer | null
    /** It may be over something else since: found as the browser finds it, under it. */
    stale: boolean
    /** A click to show. */
    clicked: boolean
  } = { points: [], at: null, drawn: null, over: null, stale: false, clicked: false }
  /** An action seen by the pointer: it moved, or what is under it did. */
  const point = (action: TAction) => {
    if (SHIFTING.has(action.source) || action.event.type === DOM_EVENT.FullSnapshot) {
      pointer.stale = true
      return
    }
    const said = pointer_in(action)
    if (said === null) return
    pointer.at = said
    pointer.clicked ||= said.click
    if (!said.hovers) return
    pointer.over = said
    pointer.stale = false
  }
  /** Where the pointer is after a jump: the last that was said of it before, however long before. */
  const point_again = () => {
    pointer.points = []
    pointer.at = pointer.over = null
    pointer.stale = pointer.clicked = false
    let shifted = false
    for (let at = line.applied - 1; at >= 0 && pointer.over === null; at -= 1) {
      const action = actions[at]
      if (action === undefined) continue
      if (SHIFTING.has(action.source) || action.event.type === DOM_EVENT.FullSnapshot) shifted = true
      const said = pointer_in(action)
      if (said === null) continue
      pointer.at ??= said
      if (said.hovers) pointer.over = said
    }
    pointer.stale = shifted
  }
  /** What it is over, hovered: the node it was recorded over, or for a mouse the one now under it. */
  const hover = () => {
    const { over, stale } = pointer
    if (over === null) return page.hover(undefined)
    if ((stale || over.id === undefined) && !over.touch) {
      pointer.stale = false
      return page.hover_at(iframe.contentDocument?.elementFromPoint(over.x, over.y) ?? null)
    }
    page.hover(over.id)
  }
  const draw_pointer = () => {
    const { at: said, drawn } = pointer
    if (said === drawn) return
    pointer.drawn = said
    const { style } = mouse
    if (said === null) {
      style.display = 'none'
      return
    }
    style.transform = `translate(${said.x}px, ${said.y}px)`
    if (drawn?.touch === said.touch) return
    const half = said.touch ? 14 : 8
    style.display = 'block'
    style.width = style.height = `${half * 2}px`
    style.margin = `${-half}px 0 0 ${-half}px`
    style.background = `rgba(49,49,49,${said.touch ? 0.35 : 0.85})`
  }
  const draw_trail = () => {
    if (Option.isNone(trail)) return
    const { look, canvas } = trail.value
    const { points } = pointer
    if (points.length === 0 && !trail.value.shown) return
    const at_now = now()
    const kept = points.findIndex(({ at }) => at_now - at < look.duration)
    points.splice(0, kept === -1 ? points.length : kept)
    trail.value.shown = points.length > 0
    const pen = canvas.getContext('2d')
    if (pen === null) return
    pen.clearRect(0, 0, canvas.width, canvas.height)
    pen.lineCap = 'round'
    pen.lineWidth = look.width
    pen.strokeStyle = look.color
    for (let at = 1; at < points.length; at += 1) {
      const from = points[at - 1]
      const to = points[at]
      if (from === undefined || to === undefined || to.lands) continue
      pen.globalAlpha = Math.max(0, 1 - (at_now - to.at) / look.duration)
      pen.beginPath()
      pen.moveTo(from.x, from.y)
      pen.lineTo(to.x, to.y)
      pen.stroke()
    }
    pen.globalAlpha = 1
  }

  /* ── The window ────────────────────────────────────────────────────────── */

  const sized_by = (action: TAction) => {
    const size = size_in(action)
    if (size === null) return
    const was = line.size
    line.size = size
    news.size = action.event
    page.undoing(() => {
      line.size = was
      news.size = action.event
    })
  }
  const draw_size = () => {
    const { size, sized } = line
    if (size === sized) return
    line.sized = size
    if (size.width === sized.width && size.height === sized.height) return
    iframe.setAttribute('width', String(size.width))
    iframe.setAttribute('height', String(size.height))
    wrapper.style.width = `${size.width}px`
    wrapper.style.height = `${size.height}px`
    shell_draw(shell, shelled ? Option.some(size) : Option.none())
    iframe.style.borderRadius = shelled ? `${page_corner(size)}px` : '0'
    if (Option.isSome(trail)) {
      trail.value.canvas.width = size.width
      trail.value.canvas.height = size.height
    }
  }

  /* ── One action, made on the page ──────────────────────────────────────── */

  /** An incremental change, by what it is of; one this core has no name for is not drawn. */
  const change = ({ event, source }: TAction): void => {
    if (!is_source(source)) return
    switch (source) {
      case DOM_SOURCE.Mutation:
        return page.mutate(event.data, event)
      case DOM_SOURCE.Scroll:
        return page.scroll(event.data)
      case DOM_SOURCE.Input:
        return page.input(event.data)
      case DOM_SOURCE.StyleSheetRule:
      case DOM_SOURCE.StyleDeclaration:
        return page.rules(event.data)
      case DOM_SOURCE.AdoptedStyleSheet:
        return page.adopt(event.data)
      case DOM_SOURCE.Canvas:
        return page.film(event.data, event)
      // The pointer's (`point`), the window's (`sized_by`); a film or a sound played or stopped: its picture is not drawn.
      case DOM_SOURCE.MouseMove:
      case DOM_SOURCE.TouchMove:
      case DOM_SOURCE.Drag:
      case DOM_SOURCE.MouseInteraction:
      case DOM_SOURCE.ViewportResize:
      case DOM_SOURCE.MediaInteraction:
        return
    }
  }
  /** The action at `at`, the next one: a whole picture, or a change once there is one to change. */
  const make = (at: number, action: TAction) => {
    const root = picture_in(action)
    if (root !== undefined) {
      page.picture(root, field(action.event.data, 'initialOffset'), action.event)
      line.picture = at
      line.marks = []
      news.picture = action.event
    } else {
      if (line.picture >= 0) line.marks.push(page.changes())
      sized_by(action)
      if (line.picture >= 0 && action.source !== undefined) change(action)
    }
    line.applied = at + 1
  }
  /** Each action up to `end` made, the page not yet drawn. */
  const make_to = (end: number) => {
    for (let at = line.applied; at < end; at += 1) {
      const action = actions[at]
      if (action === undefined) continue
      line.applied = at + 1
      trying(action.event, () => make(at, action))
    }
  }
  /** Back to the page before the action at `at`, one since its picture. */
  const take_back = (at: number) => {
    const mark = line.marks[at - line.picture - 1]
    if (mark === undefined) return
    page.back(mark)
    line.marks.length = at - line.picture - 1
    line.applied = at
  }

  /** How many actions have come by this moment. */
  const by = (moment: number): number => {
    let low = 0
    let high = actions.length
    while (low < high) {
      const mid = (low + high) >> 1
      if ((actions[mid]?.at ?? 0) <= moment) low = mid + 1
      else high = mid
    }
    return low
  }
  /** The last picture before `end`, and not before `from`; none, -1. */
  const picture_before = (end: number, from: number): number => {
    for (let at = end - 1; at >= from; at -= 1) {
      const action = actions[at]
      if (action !== undefined && picture_in(action) !== undefined) return at
    }
    return -1
  }
  /** On to the action `end`, whatever is drawn: from the last picture before it, for what came before it is painted over. */
  const from_picture = (picture: number, end: number) => {
    for (let at = picture - 1; at >= 0; at -= 1) {
      const said = actions[at]
      if (said === undefined || size_in(said) === null) continue
      sized_by(said)
      break
    }
    line.applied = picture
    make_to(end)
  }
  const forward = (end: number) => {
    const picture = picture_before(end, line.applied)
    if (picture >= 0) from_picture(picture, end)
    else make_to(end)
  }

  /** The page, the window and the pointer, as they are now. */
  const draw = (event: TDomEvent | undefined) => {
    draw_size()
    trying(event, () => void page.flush())
  }

  /* ── Events taken in ───────────────────────────────────────────────────── */

  const take = (event: TDomEvent) => {
    line.first = Math.min(line.first, event.timestamp)
    line.last = Math.max(line.last, event.timestamp)
    for (const action of actions_of(event)) {
      const newest = actions.at(-1)
      if (newest === undefined || newest.at <= action.at) {
        actions.push(action)
        continue
      }
      const at = by(action.at)
      actions.splice(at, 0, action)
      if (at < line.applied) late(at, action)
    }
  }
  /** One older than what is drawn: made in its place, what came after it made again. */
  const late = (at: number, action: TAction) => {
    const end = line.applied + 1
    news_of(action)
    if (at <= line.picture) {
      // A picture drawn since holds what it did.
      line.picture += 1
      line.applied = end
    } else {
      take_back(at)
      make_to(end)
      point_again()
      draw(action.event)
      hover()
      draw_pointer()
    }
    tell()
  }

  /* ── Time ──────────────────────────────────────────────────────────────── */

  /** Drawn as it was at the moment `target`: from what is drawn, either way, or from the last picture by then. */
  const seek = (target: number) => {
    if (doing.state._tag === 'Gone') return
    let end = by(target)
    let picture = picture_before(end, 0)
    if (picture < 0) {
      // Before any picture: the first there is, once it has come.
      picture = actions.findIndex((action) => picture_in(action) !== undefined)
      if (picture < 0) return
      end = Math.max(end, by(actions[picture]?.at ?? target))
      picture = picture_before(end, 0)
    }
    // What is told: all that came between, or on the way back all since that picture, its Meta with it.
    const on = line.picture >= 0 && end >= line.applied
    const from = on ? line.applied : actions[picture - 1]?.event.type === DOM_EVENT.Meta ? picture - 1 : picture
    if (picture !== line.picture) from_picture(picture, end)
    else if (end >= line.applied) make_to(end)
    else take_back(end)
    if (heard.cast.size > 0) for (const action of actions.slice(from, end)) news_of(action)
    point_again()
    draw(actions[end - 1]?.event)
    hover()
    page.rest()
    draw_pointer()
    tell()
  }

  /** The moment of the next thing a person did, or else the visit's `last`. */
  const next_active = (last: number): number => {
    for (let at = line.applied; at < actions.length; at += 1) {
      const action = actions[at]
      if (action !== undefined && active(action)) return action.at
    }
    return last
  }
  /** One frame: what its moment has come to drawn, and the end told once there is no more. */
  const tick = () => {
    // Asked of the page as the last frame left it, laid out already.
    if (pointer.stale) hover()
    let at = playhead()
    const { last } = span()
    if (skipping && doing.state._tag === 'Playing') {
      const target = next_active(last)
      if (target - at > QUIET_MS) {
        at = target - QUIET_LEAD_MS
        doing.send({ _tag: 'Pass', at })
      }
    }
    const { state } = doing
    const from = line.applied
    const end = by(at)
    if (end > from) {
      forward(end)
      const at_now = now()
      const { over } = pointer
      for (const action of actions.slice(from, end)) {
        news_of(action)
        const was = pointer.at
        point(action)
        if (Option.isSome(trail) && pointer.at !== null && pointer.at !== was) {
          pointer.points.push({ x: pointer.at.x, y: pointer.at.y, at: at_now, lands: pointer.at.lands })
        }
      }
      draw(actions[end - 1]?.event)
      if (pointer.over !== over && !pointer.stale) hover()
      draw_pointer()
      if (pointer.clicked && Predicate.hasProperty(mouse, 'animate')) mouse.animate({ scale: ['1', '0.6', '1'] }, 300)
      pointer.clicked = false
      tell()
      // Who heard it has stopped it, moved it or let it go: the rest of this frame is no longer its own.
      if (doing.state !== state) return
    }
    draw_trail()
    if (state._tag === 'Playing' && line.applied >= actions.length && at >= last) doing.send({ _tag: 'End', at: last })
  }
  /** Frame after frame, until it is told to stop; one that fails is said, and `broke`. */
  const frames = (broke: () => void): Effect.Effect<void> => {
    const failed = (why: TWire) => {
      fork(undrawn('a frame', why, news.telling ?? actions[line.applied - 1]?.event))
      broke()
    }
    // Said here: a frame whose listener stopped it, and threw, is interrupted before anything after it.
    const drawn = Effect.sync(() => {
      try {
        tick()
      } catch (why) {
        failed(why)
      }
    })
    return Effect.andThen(frame, drawn).pipe(
      Effect.forever({ disableYield: true }),
      Effect.catchDefect((why) => Effect.sync(() => failed(why))),
    )
  }
  /** What it does, and from when. */
  const doing = start(Line, {
    start: { _tag: 'Still', at: 0, rate: rate_of(options.speed ?? 1) },
    now,
    tell: () => {
      for (const then of heard.finish) then()
    },
    work: {
      frames: (_, answer) => {
        const playing = fork(frames(() => answer({ _tag: 'Broke' })))
        return () => playing.interruptUnsafe()
      },
    },
  })
  const playhead = (): number => head_of(doing.state, now())

  for (const event of events) take(event)

  return {
    iframe,
    wrapper,
    on: (name, then) => {
      const set = heard[name]
      set.add(then)
      return () => void set.delete(then)
    },
    play: (at) => {
      const to = at === undefined ? (line.picture >= 0 ? playhead() : span().first) : span().first + at
      seek(to)
      doing.send({ _tag: 'Play', at: Math.max(to, actions[line.applied - 1]?.at ?? to) })
    },
    pause: (at) => {
      const to = at === undefined ? playhead() : span().first + at
      doing.send({ _tag: 'Stop', at: to })
      seek(to)
      draw_trail()
    },
    add: (event) => {
      if (doing.state._tag === 'Gone') return
      take(event)
      const { state } = doing
      if (state._tag === 'Stuck') doing.send({ _tag: 'Came' })
      // It came late for the moment this stands at: drawn there.
      else if (state._tag === 'Still' && by(state.at) > line.applied) seek(state.at)
    },
    live: (from) => {
      // What is drawn is of a later moment: back to this one.
      if (by(from) < line.applied) seek(from)
      doing.send({ _tag: 'Follow', from })
    },
    total: () => span().last - span().first,
    time: () => Math.max(0, Math.min(playhead(), span().last) - span().first),
    playing: () => doing.state._tag !== 'Still' && doing.state._tag !== 'Gone',
    speed: (times) => void doing.send({ _tag: 'Pace', rate: rate_of(times) }),
    skip: (on) => {
      skipping = on
    },
    size: () => line.size,
    fit: (box) => {
      const { scale, left, top } = fitted(line.size, box, shelled)
      wrapper.style.transformOrigin = 'top left'
      wrapper.style.transform = `translate(${left}px, ${top}px) scale(${scale})`
    },
    destroy: () => {
      doing.send({ _tag: 'Destroy' })
      for (const set of [heard.resize, heard.cast, heard.finish, heard.drawn]) set.clear()
      page.close()
      wrapper.remove()
      actions.splice(0)
    },
  }
}

/** A player built in this Effect: on its `Clock`, waiting on its `DomPlayerFrame`, its frames run in it. */
const built = Effect.fnUntraced(function* (events: ReadonlyArray<TDomEvent>, options: TPlayerOptions) {
  const clock = yield* Clock.Clock
  const frame = yield* DomPlayerFrame
  const context = yield* Effect.context<never>()
  // A console's play, from its own code, starts the frames: in the context the player was built in.
  // effect-allow(no-run): the edge: a console's play button calls in from outside Effect, run in the player's own services
  const fork = Effect.runForkWith(context)
  return player_of(events, options, clock, frame, (effect) => fork(effect))
})

/**
 * A player on these events, drawing into `options.root`, in a scope: destroyed (its wrapper gone,
 * nothing more drawn) when the scope closes.
 */
export const start_dom_player = /* @__PURE__ */ Effect.fn('replay.dom.play')(function* (
  events: ReadonlyArray<TDomEvent>,
  options: TPlayerOptions,
) {
  yield* Effect.annotateCurrentSpan({ 'replay.events': events.length })
  return yield* Effect.acquireRelease(built(events, options), (player) => Effect.sync(player.destroy))
})

/** Build a player on these events, drawing into `options.root`. Its `destroy` ends it. */
export const dom_player = (events: ReadonlyArray<TDomEvent>, options: TPlayerOptions): TDomPlayer =>
  // effect-allow(no-run): the edge — a product's console builds its player from its own code, as `viewer()` does
  Effect.runSync(built(events, options))
