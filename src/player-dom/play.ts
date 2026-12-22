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
// effect-allow-file(no-loop, no-let, no-nullish-compare): the player's work per node it draws, per rule of a sheet and per frame (docs/effect-rules.md, "Hot paths"): plain loops, inside the Effect that builds it
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import type * as Fiber from 'effect/Fiber'
import { constVoid } from 'effect/Function'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Result from 'effect/Result'
import * as Str from 'effect/String'

import {
  DOM_EVENT,
  DOM_INTERACTION,
  DOM_NODE,
  DOM_POINTER,
  DOM_SOURCE,
  HOVER_CLASS,
  type TDomEvent,
  type TDomNode,
} from '../domain/dom'
import { fitted, shell_draw, shell_of } from './shell'
import { is_fields, objects_of, type TFields, type TWire } from './wire'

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

const SVG = 'http://www.w3.org/2000/svg'
const XLINK = 'http://www.w3.org/1999/xlink'

/** rrweb wrote SVG's tags in lower case: their own case, for a page to draw them (those a browser still draws). */
const SVG_TAGS: ReadonlyMap<string, string> = /* @__PURE__ */ new Map(
  /* @__PURE__ */ Arr.map(
    [
      'animateMotion',
      'animateTransform',
      'clipPath',
      'feBlend',
      'feColorMatrix',
      'feComponentTransfer',
      'feComposite',
      'feConvolveMatrix',
      'feDiffuseLighting',
      'feDisplacementMap',
      'feDistantLight',
      'feDropShadow',
      'feFlood',
      'feFuncA',
      'feFuncB',
      'feFuncG',
      'feFuncR',
      'feGaussianBlur',
      'feImage',
      'feMerge',
      'feMergeNode',
      'feMorphology',
      'feOffset',
      'fePointLight',
      'feSpecularLighting',
      'feSpotLight',
      'feTile',
      'feTurbulence',
      'foreignObject',
      'linearGradient',
      'radialGradient',
      'textPath',
    ],
    (tag) => [Str.toLowerCase(tag), tag] as const,
  ),
)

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

/** A field of an object, whatever it is. */
const field = (value: TWire, key: string): TWire => (is_fields(value) ? value[key] : undefined)
/** The objects in a list field, or none. */
const list = (value: TWire, key: string): ReadonlyArray<TFields> => objects_of(field(value, key))
/** A recorded string, or empty: what the recorder said as text (record-dom/capture.ts) is a string or nothing. */
const text_of = (value: TWire): string => (Predicate.isString(value) ? value : '')
/** A recorded number, never `NaN` nor an infinity, or nothing. */
const number = (value: TWire): number | undefined => (Predicate.isNumber(value) && Number.isFinite(value) ? value : undefined)
/** Is this one of a fixed set of the wire's numbers (`DOM_SOURCE`)? */
const one_of = <T extends number>(set: Readonly<Record<string, T>>) => {
  const all = new Set<TWire>()
  for (const name in set) all.add(set[name])
  return (value: TWire): value is T => all.has(value)
}
const is_kind = /* @__PURE__ */ one_of(DOM_EVENT)
const is_source = /* @__PURE__ */ one_of(DOM_SOURCE)
const is_node_kind = /* @__PURE__ */ one_of(DOM_NODE)
/** A node of the wire this player can build: its id, and a kind it knows. */
const is_node = (value: TWire): value is TDomNode => number(field(value, 'id')) !== undefined && is_node_kind(field(value, 'type'))
/** A place in the visitor's window, in its own px. */
// effect-allow(prefer-schema): as TPlayerTail
type TSpot = { readonly x: number; readonly y: number }
/** Where an object of the wire says it is, or nowhere. */
const spot_in = (value: TWire): Option.Option<TSpot> => {
  const x = number(field(value, 'x'))
  const y = number(field(value, 'y'))
  return x === undefined || y === undefined ? Option.none() : Option.some({ x, y })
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
/** Is this event what a person did, or a page drawn? What `skip` stops at. */
const active = ({ data, type }: TDomEvent): boolean =>
  type === DOM_EVENT.Meta ||
  type === DOM_EVENT.FullSnapshot ||
  (type === DOM_EVENT.IncrementalSnapshot && ACTIVE.has(field(data, 'source')))

/** Does this event move a pointer, one position at a time? */
const moving = ({ data, type }: TDomEvent): boolean => {
  const source = field(data, 'source')
  return (
    type === DOM_EVENT.IncrementalSnapshot &&
    (source === DOM_SOURCE.MouseMove || source === DOM_SOURCE.TouchMove || source === DOM_SOURCE.Drag)
  )
}

/**
 * The things to draw of one event, each at its moment: the event, or each of a pointer's positions,
 * its `spot` read once, here. The `first` of an event's is the one `cast` tells.
 */
const actions_of = (event: TDomEvent) =>
  moving(event)
    ? Arr.map(list(event.data, 'positions'), (position, nth) => ({
        at: event.timestamp + (number(position['timeOffset']) ?? 0),
        event,
        first: nth === 0,
        spot: spot_in(position),
      }))
    : [{ at: event.timestamp, event, first: true, spot: Option.none<TSpot>() }]
/** One thing to draw at one moment. */
type TAction = ReturnType<typeof actions_of>[number]

/* ── The drawn page, across frames ───────────────────────────────────────── */

// The frame is a realm of its own: `instanceof` this window's classes never holds for its nodes,
// so a node is told by what it is and what it has, as the DOM says it.

/** A sheet, or a rule that holds rules (`@media`): where a rule is put. */
type TRuleHost = Pick<CSSStyleSheet, 'cssRules' | 'insertRule' | 'deleteRule'>

const is_element = (node: Node): node is Element => node.nodeType === Node.ELEMENT_NODE
/** A node with a stylesheet of its own: a `<style>`, a `<link>`. */
const has_sheet = (node: Node): node is Node & LinkStyle => Predicate.hasProperty(node, 'sheet')
/** An element with a style of its own: an HTML or SVG element. */
const has_style = (element: Element): element is Element & ElementCSSInlineStyle => Predicate.hasProperty(element, 'style')
const is_dialog = (element: Element): element is HTMLDialogElement => Predicate.hasProperty(element, 'showModal')
const has_popover = (element: Element): element is HTMLElement => Predicate.hasProperty(element, 'showPopover')
/** A rule with a selector: a style rule. */
const is_style_rule = (rule: CSSRule): rule is CSSStyleRule => Predicate.hasProperty(rule, 'selectorText')
/** A rule with rules in it (`@media`, `@supports`, `@keyframes`). */
const has_rules = (rule: CSSRule): rule is CSSRule & Pick<CSSGroupingRule, 'cssRules'> =>
  Predicate.hasProperty(rule, 'cssRules')
/** A rule a rule can be put in, as in a sheet. */
const is_rule_host = (rule: CSSRule): rule is CSSRule & TRuleHost => Predicate.hasProperty(rule, 'insertRule')
/** A rule with a declaration of its own (`style`). */
const has_declaration = (rule: CSSRule): rule is CSSRule & Pick<CSSStyleRule, 'style'> =>
  Predicate.hasProperty(rule, 'style')

/** One piece of drawing, which a browser may refuse: refused, the page draws without it. Did it draw? */
const attempt = (then: () => void): boolean => Result.isSuccess(Result.try(then))

/** What a field holds. A browser refuses one for a field of files: drawn empty. */
const give_value = (field: Record<'value', TWire>, value: string) =>
  attempt(() => {
    field.value = value
  })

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
    Option.map((look) => ({ look, canvas: host.createElement('canvas') })),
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

  const actions = new Array<TAction>()
  /** Where the player is on the line, and how it moves along it. */
  const line = {
    /** The visit's first moment and its last, once it has an event. */
    span: Option.none<{ readonly first: number; readonly last: number }>(),
    /** The next action not yet drawn. */
    applied: 0,
    /** A whole picture is drawn. */
    pictured: false,
    base: 0,
    origin: 0,
    playing: false,
    live: false,
    rate: options.speed ?? 1,
    skipping: options.skip ?? false,
    /** The visitor's window, once an event has said it. */
    size: Option.none<TPlayerSize>(),
    /** The frames being played, and which run of them is the one that counts. */
    loop: Option.none<Fiber.Fiber<void>>(),
    run: 0,
  }

  const insert = (action: TAction): number => {
    let low = 0
    let high = actions.length
    while (low < high) {
      const mid = (low + high) >> 1
      if ((actions[mid]?.at ?? 0) <= action.at) low = mid + 1
      else high = mid
    }
    actions.splice(low, 0, action)
    return low
  }
  const take = (event: TDomEvent) => {
    const at = event.timestamp
    const { first, last } = Option.getOrElse(line.span, () => ({ first: at, last: at }))
    line.span = Option.some({ first: Math.min(first, at), last: Math.max(last, at) })
    for (const action of actions_of(event)) {
      const spot = insert(action)
      if (spot >= line.applied) continue
      line.applied += 1
      // Older than what is drawn: drawn now, in its place, unless a picture drawn since holds what it did.
      if (painted_over(spot)) told_of(action)
      else apply(action, true)
    }
  }
  /** Has a whole picture been drawn after the action at `spot`? */
  const painted_over = (spot: number): boolean => {
    for (let at = spot + 1; at < line.applied; at += 1) if (actions[at]?.event.type === DOM_EVENT.FullSnapshot) return true
    return false
  }

  /** The visit's first moment and its last; of one with no event yet, no time at all, before any. */
  const span = () => Option.getOrElse(line.span, () => ({ first: 0, last: 0 }))
  const playhead = (): number => (line.playing ? line.base + (now() - line.origin) * (line.live ? 1 : line.rate) : line.base)

  /* ── The page ──────────────────────────────────────────────────────────── */

  /** What is drawn of the page now: drawn again from each picture. */
  const fresh = () => ({
    nodes: new Map<number, Node>(),
    ids: new WeakMap<Node, number>(),
    /** What can be done only once a built node is in the page: a scroll, a dialog shown. */
    unsettled: new Array<() => void>(),
    /** Sheets whose `:hover` rules are copied for the hover class. */
    hover_done: new WeakSet<CSSStyleSheet>(),
    /** The hover copies themselves: no rule of the page's, so a recorded index passes them by. */
    copies: new WeakSet<CSSRule>(),
    hovered: new Array<Element>(),
    /** Constructed sheets an rrweb recording adopted, by its ids. */
    sheets: new Map<number, CSSStyleSheet>(),
  })
  let drawn = fresh()

  /** The drawn node whose id a field of a change holds. */
  const node_in = (change: TWire, key: string): Node | undefined => {
    const id = number(field(change, key))
    return id === undefined ? undefined : drawn.nodes.get(id)
  }
  const remember = (id: number, node: Node) => {
    drawn.nodes.set(id, node)
    drawn.ids.set(node, id)
  }
  const forget = (node: Node) => {
    const id = drawn.ids.get(node)
    if (id !== undefined && drawn.nodes.get(id) === node) drawn.nodes.delete(id)
    for (const child of node.childNodes) forget(child)
  }
  const settle = () => {
    const now = drawn.unsettled
    drawn.unsettled = []
    // A scroll, a dialog or a rule this browser refuses: the page draws without it.
    for (const then of now) attempt(then)
  }

  /** The rule at `at` copied for the hover class right after it, when it is a `:hover` rule. */
  const copy_hover = (host: TRuleHost, at: number) => {
    const rule = host.cssRules[at]
    if (rule === undefined || !is_style_rule(rule) || !rule.selectorText.includes(':hover')) return
    const selector = rule.selectorText.replaceAll(':hover', `.${HOVER_CLASS}`)
    // A selector this browser cannot write back: no hover for it.
    attempt(() => {
      const copy = host.cssRules[host.insertRule(`${selector}{${rule.style.cssText}}`, at + 1)]
      if (copy !== undefined) drawn.copies.add(copy)
    })
  }
  const walk = (host: TRuleHost): void => {
    for (let at = host.cssRules.length - 1; at >= 0; at -= 1) {
      const rule = host.cssRules[at]
      if (rule === undefined || drawn.copies.has(rule)) continue
      if (is_style_rule(rule)) copy_hover(host, at)
      else if (is_rule_host(rule)) walk(rule)
    }
  }
  /** `:hover` rules copied for the hover class, so the pointer can put a page in that state. */
  const hoverize = (sheet: CSSStyleSheet | null) => {
    if (sheet === null || drawn.hover_done.has(sheet)) return
    drawn.hover_done.add(sheet)
    // A sheet that cannot be read: no hover for it.
    attempt(() => walk(sheet))
  }
  const sheet_of = (node: Node): CSSStyleSheet | null => (has_sheet(node) ? node.sheet : null)
  /** Where the page's rule at `recorded` is here, past the hover copies the player put in. */
  const here = (rules: CSSRuleList, recorded: number): number => {
    let seen = 0
    for (let at = 0; at < rules.length; at += 1) {
      const rule = rules[at]
      if (rule !== undefined && drawn.copies.has(rule)) continue
      if (seen === recorded) return at
      seen += 1
    }
    return rules.length
  }

  /** A `<style>`'s text from its `_cssText`, across its text nodes as rrweb split it. */
  const style_text = (element: Element, css: string) => {
    const parts = Str.split(css, '/* rr_split */')
    const texts = Arr.filter(element.childNodes, (child) => child.nodeType === Node.TEXT_NODE)
    if (texts.length === 0) element.appendChild(element.ownerDocument.createTextNode(Arr.join(parts, '')))
    for (const [at, text] of texts.entries()) text.textContent = at === texts.length - 1 ? Arr.join(parts.slice(at), '') : (parts[at] ?? '')
    drawn.unsettled.push(() => hoverize(sheet_of(element)))
  }

  const dialog = (element: Element, mode: TWire) => {
    if (!is_dialog(element)) return
    if (mode === 'modal') {
      if (element.open && element.matches(':modal')) return
      if (element.open) element.removeAttribute('open')
      element.showModal()
    } else if (mode === 'non-modal') {
      if (!element.open) element.setAttribute('open', '')
    } else if (element.open) element.close()
  }
  const popover = (element: Element, open: boolean) => {
    if (!has_popover(element)) return
    const is_open = element.matches(':popover-open')
    if (open && !is_open) element.showPopover()
    else if (!open && is_open) element.hidePopover()
  }

  /** Put one attribute on a built element, as the page had it; the wire's own (`rr_…`) by what each says. */
  const set_attribute = (element: Element, name: string, value: TWire) => {
    const tag = element.localName
    if (name === '_cssText') {
      if (!Predicate.isString(value)) return
      // A `<link>` whose rules came after it loaded: drawn from them, as a `<style>` in its place.
      if (tag === 'link' && element.parentNode !== null) {
        const style = element.ownerDocument.createElement('style')
        const media = element.getAttribute('media')
        if (media !== null) style.setAttribute('media', media)
        element.parentNode.replaceChild(style, element)
        const id = drawn.ids.get(element)
        forget(element)
        if (id !== undefined) remember(id, style)
        style_text(style, value)
        return
      }
      style_text(element, value)
      return
    }
    // rrweb wrote a style's change as its properties alone: each its value, with its priority a pair, or `false` for one gone.
    if (is_fields(value)) {
      if (name === 'style' && has_style(element))
        for (const property in value) {
          const said = value[property]
          const [to, priority] = Arr.isArray(said) ? said : [said]
          element.style.setProperty(property, text_of(to), text_of(priority))
        }
      return
    }
    // The attribute's text; a value that is none (`null`, `false`) is an attribute gone.
    const text = value === true ? '' : Predicate.isNumber(value) ? String(value) : value
    if (name === 'rr_width' || name === 'rr_height') {
      if (Predicate.isString(value) && has_style(element)) element.style.setProperty(name.slice(3), value)
      return
    }
    if (name === 'rr_scrollLeft' || name === 'rr_scrollTop') {
      const to = number(value)
      if (to !== undefined)
        drawn.unsettled.push(() => {
          if (name === 'rr_scrollLeft') element.scrollLeft = to
          else element.scrollTop = to
        })
      return
    }
    if (name === 'rr_open_mode') {
      drawn.unsettled.push(() => dialog(element, value))
      return
    }
    if (name === 'rr_popover_open') {
      drawn.unsettled.push(() => popover(element, Predicate.isString(text)))
      return
    }
    if (name.startsWith('rr_') || name.startsWith('on') || name === 'autofocus' || name === 'srcdoc') return
    // A modal dialog leaves the top layer only by `close()`: its attribute gone, it would stay modal.
    if (name === 'open' && !Predicate.isString(text) && is_dialog(element) && element.open) return element.close()
    if ((tag === 'iframe' || tag === 'frame' || tag === 'object' || tag === 'embed') && (name === 'src' || name === 'data')) return
    // The page's own policy would block the styles the player puts in: never one, whichever attribute came first.
    if (tag === 'meta' && name === 'http-equiv' && Predicate.isString(text) && /^content-security-policy$/i.test(text)) return
    // A name the DOM refuses (`@click`): left off.
    attempt(() => {
      if (!Predicate.isString(text)) element.removeAttribute(name)
      else if (name === 'xlink:href') element.setAttributeNS(XLINK, name, text)
      else element.setAttribute(name, text)
      // Hovered still: a class the page set must not take the pointer's away.
      if (name === 'class' && drawn.hovered.includes(element)) element.classList.add(HOVER_CLASS)
    })
  }

  /** A node of the wire and all it holds, built in the drawn page; nothing for a page in a page, which is never drawn. */
  const made_of = (node: TDomNode, page: Document): Node | null => {
    switch (node.type) {
      case DOM_NODE.Document:
        return null
      case DOM_NODE.DocumentType:
        return page.implementation.createDocumentType(node.name || 'html', node.publicId, node.systemId)
      case DOM_NODE.Text:
        return page.createTextNode(node.textContent)
      case DOM_NODE.CDATA:
        return page.createTextNode('')
      case DOM_NODE.Comment:
        return page.createComment(node.textContent)
      case DOM_NODE.Element: {
        const attributes = node.attributes
        const css = attributes['_cssText']
        const tag = node.tagName === 'script' ? 'noscript' : node.tagName === 'link' && Predicate.isString(css) ? 'style' : node.tagName
        const element =
          node.isSVG === true ? page.createElementNS(SVG, SVG_TAGS.get(tag) ?? tag) : page.createElement(tag)
        for (const name in attributes) {
          if (name === '_cssText') continue
          if (tag === 'textarea' && name === 'value') continue
          if (tag === 'style' && (name === 'rel' || name === 'href')) continue
          set_attribute(element, name, attributes[name])
        }
        for (const child of node.childNodes) {
          const made = build(child, page)
          if (made !== null) element.appendChild(made)
        }
        if (Predicate.isString(css)) style_text(element, css)
        else if (tag === 'style') drawn.unsettled.push(() => hoverize(sheet_of(element)))
        const { checked, value } = attributes
        if (Predicate.isString(value) && (tag === 'input' || tag === 'textarea' || tag === 'select') && Predicate.hasProperty(element, 'value'))
          give_value(element, value)
        if (tag === 'input' && checked !== undefined && checked !== false && checked !== null && Predicate.hasProperty(element, 'checked'))
          element.checked = true
        return element
      }
    }
  }
  /** As `made_of`, and remembered by its id; nothing for what is no node this player knows. */
  const build = (node: TWire, page: Document): Node | null => {
    if (!is_node(node)) return null
    const made = made_of(node, page)
    if (made !== null) remember(node.id, made)
    return made
  }

  /** The window's size, as an event says it. */
  const resize = (data: TWire) => {
    const width = number(field(data, 'width'))
    const height = number(field(data, 'height'))
    if (width === undefined || height === undefined || width <= 0 || height <= 0) return
    const size = { width, height }
    line.size = Option.some(size)
    iframe.setAttribute('width', String(width))
    iframe.setAttribute('height', String(height))
    wrapper.style.width = `${width}px`
    wrapper.style.height = `${height}px`
    shell_draw(shell, shelled ? line.size : Option.none())
    if (Option.isSome(trail)) {
      trail.value.canvas.width = width
      trail.value.canvas.height = height
    }
    for (const then of heard.resize) then(size)
  }

  /** The whole page again, from a picture. */
  const picture = (root: Extract<TDomNode, { readonly type: typeof DOM_NODE.Document }>, offset: TWire) => {
    const page = iframe.contentDocument
    if (page === null) return
    drawn = fresh()
    pointer.stale = Option.isSome(pointer.at)
    page.open()
    page.write(root.compatMode === 'BackCompat' ? '<html></html>' : '<!DOCTYPE html><html></html>')
    page.close()
    while (page.firstChild !== null) page.removeChild(page.firstChild)
    remember(root.id, page)
    for (const child of root.childNodes) {
      const made = build(child, page)
      // A second root element in a picture: the first is the page.
      if (made !== null) attempt(() => page.appendChild(made))
    }
    // A frame runs no script, so a `<noscript>` (kept by recordings before v0.6.0) would draw: hidden, as the page hid it.
    if (page.documentElement !== null) {
      const own = page.createElement('style')
      own.setAttribute('data-rp-player', '')
      own.textContent = Arr.join(['noscript{display:none!important}', ...(options.rules ?? [])], '\n')
      page.documentElement.appendChild(own)
    }
    settle()
    const left = number(field(offset, 'left')) ?? 0
    const top = number(field(offset, 'top')) ?? 0
    if (left !== 0 || top !== 0) iframe.contentWindow?.scrollTo(left, top)
    line.pictured = true
    for (const then of heard.drawn) then()
  }

  /* ── One change ────────────────────────────────────────────────────────── */

  const mutate = (data: TWire) => {
    const page = iframe.contentDocument
    if (page === null) return
    for (const remove of list(data, 'removes')) {
      const node = node_in(remove, 'id')
      if (node === undefined) continue
      node.parentNode?.removeChild(node)
      forget(node)
    }
    let waiting = list(data, 'adds')
    const put = (add: TFields, anywhere: boolean): boolean => {
      const parent = node_in(add, 'parentId')
      const node = add['node']
      if (parent === undefined || !is_node(node)) return anywhere
      let next: Node | null = null
      const next_id = number(add['nextId'])
      const previous_id = number(add['previousId'])
      if (next_id !== undefined) {
        next = drawn.nodes.get(next_id) ?? null
        if (next === null && !anywhere) return false
      } else if (previous_id !== undefined) {
        const previous = drawn.nodes.get(previous_id)
        if (previous === undefined && !anywhere) return false
        next = previous?.nextSibling ?? null
      }
      const had = drawn.nodes.get(node.id)
      if (had !== undefined) {
        had.parentNode?.removeChild(had)
        forget(had)
      }
      const made = build(node, page)
      if (made === null) return true
      const before = next !== null && next.parentNode === parent ? next : null
      // A node the page refuses where it goes: forgotten.
      if (!attempt(() => parent.insertBefore(made, before))) forget(made)
      return true
    }
    // Each one once its parent and its neighbour are drawn; what never finds them, at its parent's end.
    for (let before = Number.POSITIVE_INFINITY; waiting.length < before; ) {
      before = waiting.length
      waiting = Arr.filter(waiting, (add) => !put(add, false))
    }
    for (const add of waiting) put(add, true)
    for (const change of list(data, 'texts')) {
      const node = node_in(change, 'id')
      if (node === undefined) continue
      node.textContent = text_of(change['value'])
      const parent = node.parentNode
      if (parent !== null && is_element(parent) && parent.localName === 'style') drawn.unsettled.push(() => hoverize(sheet_of(parent)))
    }
    for (const change of list(data, 'attributes')) {
      const element = node_in(change, 'id')
      const attributes = change['attributes']
      if (element === undefined || !is_element(element) || !is_fields(attributes)) continue
      for (const name in attributes) set_attribute(element, name, attributes[name])
    }
    settle()
  }

  /** A stylesheet's rules changed by script, as rrweb recorded it: a `<style>`'s, or a sheet it adopted. */
  const sheet_from = (data: TWire): CSSStyleSheet | null => {
    const style_id = number(field(data, 'styleId'))
    if (style_id !== undefined) return drawn.sheets.get(style_id) ?? null
    const node = node_in(data, 'id')
    return node === undefined ? null : sheet_of(node)
  }
  const rule_at = (sheet: CSSStyleSheet, index: TWire): CSSRule | null => {
    let rules: CSSRuleList | undefined = sheet.cssRules
    let rule: CSSRule | null = null
    for (const at of Arr.isArray(index) ? index : [index]) {
      rule = Predicate.isNumber(at) && rules !== undefined ? (rules[here(rules, at)] ?? null) : null
      rules = rule !== null && has_rules(rule) ? rule.cssRules : undefined
    }
    return rule
  }
  /** Where an index puts a rule: the sheet, or the rule that holds it (`[2, 0]`: the first rule in the third). */
  const host_at = (sheet: CSSStyleSheet, index: TWire): { readonly host: TRuleHost; readonly at: number | undefined } | undefined => {
    if (!Arr.isArray(index)) return { host: sheet, at: number(index) }
    const at = number(index.at(-1))
    if (index.length <= 1) return { host: sheet, at }
    const rule = rule_at(sheet, index.slice(0, -1))
    return rule !== null && is_rule_host(rule) ? { host: rule, at } : undefined
  }
  const sheet_rules = (sheet: CSSStyleSheet, data: TWire) => {
    for (const add of list(data, 'adds')) {
      const place = host_at(sheet, add['index'])
      if (place === undefined) continue
      const { host, at } = place
      // A rule this browser cannot read: the page draws without it.
      attempt(() => {
        const rules = host.cssRules
        const made = host.insertRule(String(add['rule']), at === undefined ? rules.length : here(rules, at))
        if (drawn.hover_done.has(sheet)) copy_hover(host, made)
      })
    }
    for (const remove of list(data, 'removes')) {
      const place = host_at(sheet, remove['index'])
      if (place?.at === undefined) continue
      const { host } = place
      const rules = host.cssRules
      const at = here(rules, place.at)
      if (at >= rules.length) continue
      host.deleteRule(at)
      // Its hover copy, right after it, goes with it.
      const after = rules[at]
      if (after !== undefined && drawn.copies.has(after)) host.deleteRule(at)
    }
    const replaced = field(data, 'replaceSync') ?? field(data, 'replace')
    if (Predicate.isString(replaced)) sheet.replaceSync(replaced)
  }
  const adopt = (data: TWire) => {
    const page = iframe.contentDocument
    // The frame's own constructor: a sheet is adopted only by the document it was made for.
    const Sheet = page?.defaultView?.CSSStyleSheet
    if (page === null || Sheet === undefined) return
    for (const style of list(data, 'styles')) {
      const id = number(style['styleId'])
      if (id === undefined) continue
      const sheet = new Sheet()
      // As above.
      for (const rule of list(style, 'rules'))
        attempt(() => void sheet.insertRule(String(rule['rule']), number(rule['index']) ?? sheet.cssRules.length))
      drawn.sheets.set(id, sheet)
    }
    const wanted = field(data, 'styleIds')
    if (node_in(data, 'id') === page && Arr.isArray(wanted))
      page.adoptedStyleSheets = Arr.flatMap(wanted, (id) => {
        const sheet = Predicate.isNumber(id) ? drawn.sheets.get(id) : undefined
        return sheet === undefined ? [] : [sheet]
      })
  }

  /* ── The pointer ───────────────────────────────────────────────────────── */

  const pointer = {
    /** Where the trail's points were, and when. */
    points: new Array<TSpot & { readonly at: number }>(),
    /** Where a mouse is, so what it is over is found as the browser finds it: under it, after a move, a scroll or a change. */
    at: Option.none<TSpot>(),
    /** What it is over may have changed since it was found. */
    stale: false,
  }
  const hover = (target: Node | null) => {
    const chain = new Array<Element>()
    for (let at: Node | null = target; at !== null; at = at.parentNode) if (is_element(at)) chain.push(at)
    if (chain.length === drawn.hovered.length && !Arr.some(chain, (element, at) => drawn.hovered[at] !== element)) return
    for (const element of drawn.hovered) element.classList.remove(HOVER_CLASS)
    for (const element of chain) element.classList.add(HOVER_CLASS)
    drawn.hovered = chain
  }
  const under = ({ x, y }: TSpot): Element | null => iframe.contentDocument?.elementFromPoint(x, y) ?? null
  /** What the mouse is over now, found once what is drawn has settled. */
  const rehover = () => {
    if (!pointer.stale) return
    pointer.stale = false
    if (Option.isSome(pointer.at)) hover(under(pointer.at.value))
  }
  const point = ({ x, y }: TSpot, touch: boolean, sync: boolean) => {
    mouse.style.display = 'block'
    mouse.style.transform = `translate(${x}px, ${y}px)`
    const half = touch ? 14 : 8
    mouse.style.width = mouse.style.height = `${half * 2}px`
    mouse.style.margin = `${-half}px 0 0 ${-half}px`
    mouse.style.background = `rgba(49,49,49,${touch ? 0.35 : 0.85})`
    if (!sync && Option.isSome(trail)) pointer.points.push({ x, y, at: now() })
  }
  const draw_trail = () => {
    if (Option.isNone(trail)) return
    const { look, canvas } = trail.value
    const at_now = now()
    for (let oldest = pointer.points[0]; oldest !== undefined && at_now - oldest.at >= look.duration; oldest = pointer.points[0])
      pointer.points.shift()
    const pen = canvas.getContext('2d')
    if (pen === null) return
    pen.clearRect(0, 0, canvas.width, canvas.height)
    pen.lineCap = 'round'
    pen.lineWidth = look.width
    pen.strokeStyle = look.color
    for (let at = 1; at < pointer.points.length; at += 1) {
      const from = pointer.points[at - 1]
      const to = pointer.points[at]
      if (from === undefined || to === undefined) continue
      pen.globalAlpha = Math.max(0, 1 - (at_now - to.at) / look.duration)
      pen.beginPath()
      pen.moveTo(from.x, from.y)
      pen.lineTo(to.x, to.y)
      pen.stroke()
    }
    pen.globalAlpha = 1
  }

  /* ── One action ────────────────────────────────────────────────────────── */

  /** An incremental change, by what it is of; one this core has no name for is not drawn. */
  const change = (data: TWire, spot: TAction['spot'], sync: boolean): void => {
    const source = field(data, 'source')
    if (!is_source(source)) return
    switch (source) {
      case DOM_SOURCE.Mutation:
        mutate(data)
        pointer.stale = Option.isSome(pointer.at)
        return
      case DOM_SOURCE.MouseMove:
      case DOM_SOURCE.TouchMove:
      case DOM_SOURCE.Drag:
        if (Option.isNone(spot)) return
        point(spot.value, source === DOM_SOURCE.TouchMove, sync)
        if (source !== DOM_SOURCE.TouchMove) {
          pointer.at = spot
          pointer.stale = true
        }
        return
      case DOM_SOURCE.MouseInteraction: {
        const pressed = spot_in(data)
        const kind = field(data, 'type')
        const touch =
          field(data, 'pointerType') === DOM_POINTER.Touch || kind === DOM_INTERACTION.TouchStart || kind === DOM_INTERACTION.TouchEnd
        if (Option.isSome(pressed)) {
          point(pressed.value, touch, sync)
          // A phone keeps what was tapped hovered until the next tap; a mouse's follows it.
          if (touch && kind === DOM_INTERACTION.TouchStart) {
            pointer.at = Option.none()
            hover(under(pressed.value))
          } else if (!touch) {
            pointer.at = pressed
            pointer.stale = true
          }
        }
        if (!sync && kind === DOM_INTERACTION.Click && Predicate.hasProperty(mouse, 'animate'))
          mouse.animate({ scale: ['1', '0.6', '1'] }, 300)
        return
      }
      case DOM_SOURCE.Scroll: {
        const node = node_in(data, 'id')
        const x = number(field(data, 'x')) ?? 0
        const y = number(field(data, 'y')) ?? 0
        if (node !== undefined && node === iframe.contentDocument) iframe.contentWindow?.scrollTo(x, y)
        else if (node !== undefined && is_element(node)) {
          node.scrollLeft = x
          node.scrollTop = y
        }
        pointer.stale = Option.isSome(pointer.at)
        return
      }
      case DOM_SOURCE.ViewportResize:
        resize(data)
        return
      case DOM_SOURCE.Input: {
        const node = node_in(data, 'id')
        if (node === undefined || !Predicate.hasProperty(node, 'value')) return
        const ticked = field(data, 'isChecked')
        const text = field(data, 'text')
        const tickable = Predicate.hasProperty(node, 'type') && (node.type === 'checkbox' || node.type === 'radio')
        if (tickable && Predicate.isBoolean(ticked)) {
          if (Predicate.hasProperty(node, 'checked')) node.checked = ticked
        } else if (Predicate.isString(text)) give_value(node, text)
        return
      }
      case DOM_SOURCE.StyleSheetRule: {
        const sheet = sheet_from(data)
        if (sheet !== null) sheet_rules(sheet, data)
        return
      }
      case DOM_SOURCE.AdoptedStyleSheet:
        adopt(data)
        return
      case DOM_SOURCE.StyleDeclaration: {
        const sheet = sheet_from(data)
        const rule = sheet === null ? null : rule_at(sheet, field(data, 'index'))
        if (rule === null || !has_declaration(rule)) return
        const set = field(data, 'set')
        const removed = field(data, 'remove')
        const setting = field(set, 'property')
        const removing = field(removed, 'property')
        if (Predicate.isString(setting)) rule.style.setProperty(setting, text_of(field(set, 'value')), text_of(field(set, 'priority')))
        if (Predicate.isString(removing)) rule.style.removeProperty(removing)
        return
      }
      // A film or a sound played or stopped: its picture is not drawn.
      case DOM_SOURCE.MediaInteraction:
        return
    }
  }

  /** What could not be drawn, logged with why, when in the visit, and the event's kind on the wire. */
  const undrawn = (what: 'an event' | 'a frame', why: TWire, action: TAction | undefined) =>
    Effect.logError(`player-dom: ${what} could not be drawn`, why).pipe(
      Effect.annotateLogs({
        'replay.at': action === undefined ? undefined : action.at - span().first,
        'replay.type': action?.event.type,
        'replay.source': field(action?.event.data, 'source'),
      }),
    )
  /** The events that failed: each logged once, however often a jump draws it again. */
  const failed = new WeakSet<TDomEvent>()
  /** One action drawn: a window's size, a whole picture, or a change once a picture is drawn. */
  const draw = (action: TAction, sync: boolean): void => {
    const { data, type } = action.event
    if (!is_kind(type)) return
    switch (type) {
      case DOM_EVENT.Meta:
        return resize(data)
      case DOM_EVENT.FullSnapshot: {
        const root = field(data, 'node')
        if (is_node(root) && root.type === DOM_NODE.Document) picture(root, field(data, 'initialOffset'))
        return
      }
      case DOM_EVENT.IncrementalSnapshot:
        if (line.pictured) change(data, action.spot, sync)
        return
      // A page's loading, a mark of the visit's story, a plugin's own: nothing to draw.
      case DOM_EVENT.DomContentLoaded:
      case DOM_EVENT.Load:
      case DOM_EVENT.Custom:
      case DOM_EVENT.Plugin:
        return
    }
  }

  function apply(action: TAction, sync: boolean): void {
    const { event } = action
    // One change that cannot be drawn never stops the rest.
    const done = Result.try(() => draw(action, sync))
    if (Result.isFailure(done) && !failed.has(event)) {
      failed.add(event)
      fork(undrawn('an event', done.failure, action))
    }
    told_of(action)
  }
  /** Whoever listens for events is told of this one, once. */
  function told_of({ event, first }: TAction): void {
    if (first) for (const then of heard.cast) then(event)
  }
  /** Each action whose moment has come, drawn. */
  const advance = (to: number, sync: boolean) => {
    for (let next = actions[line.applied]; next !== undefined && next.at <= to; next = actions[line.applied]) {
      line.applied += 1
      apply(next, sync)
    }
  }

  /* ── Time ──────────────────────────────────────────────────────────────── */

  /** The picture a moment is drawn from: the last one by then, or else the first there is. */
  const picture_by = (moment: number): number | undefined => {
    let found: number | undefined
    for (let at = 0; at < actions.length; at += 1) {
      const action = actions[at]
      if (action?.event.type !== DOM_EVENT.FullSnapshot) continue
      if (found !== undefined && action.at > moment) break
      found = at
    }
    return found
  }
  /** Drawn as it was at the moment `target`: forward from what is drawn, or again from the picture before it. */
  const seek = (target: number) => {
    let to = target
    const drawn_to = actions[line.applied - 1]?.at
    if (!line.pictured || (drawn_to !== undefined && to < drawn_to)) {
      const start = picture_by(to)
      if (start === undefined) return
      // From its Meta, which says the window's size.
      line.applied = actions[start - 1]?.event.type === DOM_EVENT.Meta ? start - 1 : start
      to = Math.max(to, actions[start]?.at ?? to)
      pointer.points = []
      pointer.at = Option.none()
    }
    advance(to, true)
    rehover()
  }

  /** The moment of the next thing a person did, or else the visit's `last`. */
  const next_active = (last: number): number => {
    for (let at = line.applied; at < actions.length; at += 1) {
      const action = actions[at]
      if (action !== undefined && active(action.event)) return action.at
    }
    return last
  }
  /** One frame: what its moment has come to drawn, and the end told once there is no more. */
  const tick = () => {
    if (!line.playing) return
    let at = playhead()
    const { last } = span()
    if (line.skipping && !line.live) {
      const target = next_active(last)
      if (target - at > QUIET_MS) {
        line.base = target - QUIET_LEAD_MS
        line.origin = now()
        at = line.base
      }
    }
    advance(at, false)
    rehover()
    draw_trail()
    if (!line.live && line.applied >= actions.length && at >= last) {
      line.playing = false
      line.base = last
      for (const then of heard.finish) then()
    }
  }
  /** Frame after frame while this run is the one playing; a frame that fails ends it, said. */
  const frames = (run: number): Effect.Effect<void> =>
    Effect.whileLoop({
      while: () => line.playing && line.run === run,
      body: () => Effect.andThen(frame, Effect.sync(tick)),
      step: constVoid,
    }).pipe(Effect.catchDefect((why) => undrawn('a frame', why, actions[line.applied - 1])))
  const run = () => {
    if (Option.isSome(line.loop) && line.loop.value.pollUnsafe() === undefined) return
    line.run += 1
    line.loop = Option.some(fork(frames(line.run)))
  }
  const halt = () => {
    line.run += 1
    if (Option.isSome(line.loop)) line.loop.value.interruptUnsafe()
    line.loop = Option.none()
  }

  const size = (): TPlayerSize => Option.getOrElse(line.size, () => ({ width: 0, height: 0 }))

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
      halt()
      line.live = false
      const to = at === undefined ? (line.pictured ? playhead() : span().first) : span().first + at
      seek(to)
      line.base = Math.max(to, actions[line.applied - 1]?.at ?? to)
      line.origin = now()
      line.playing = true
      run()
    },
    pause: (at) => {
      const to = at === undefined ? playhead() : span().first + at
      halt()
      line.playing = false
      line.live = false
      seek(to)
      line.base = to
      draw_trail()
    },
    add: (event) => {
      take(event)
      if (line.playing) run()
    },
    live: (from) => {
      halt()
      line.live = true
      line.playing = true
      line.base = from
      line.origin = now()
      run()
    },
    total: () => span().last - span().first,
    time: () => Math.max(0, Math.min(playhead(), span().last) - span().first),
    playing: () => line.playing,
    speed: (times) => {
      line.base = playhead()
      line.origin = now()
      line.rate = times > 0 ? times : 1
    },
    skip: (on) => {
      line.skipping = on
    },
    size,
    fit: (box) => {
      const { scale, left, top } = fitted(size(), box, shelled)
      wrapper.style.transformOrigin = 'top left'
      wrapper.style.transform = `translate(${left}px, ${top}px) scale(${scale})`
    },
    destroy: () => {
      halt()
      line.playing = false
      for (const set of [heard.resize, heard.cast, heard.finish, heard.drawn]) set.clear()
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
