/**
 * The core's own DOM player (v0.6.0), in place of rrweb's `Replayer`: a
 * visit's events drawn into a frame of their own, as the visitor's page was
 * at each moment, with their pointer, their taps and their scrolls over it.
 * It reads the DOM format's wire (`../domain/dom.ts`), what the core's capture
 * sends and what rrweb's recorder sent before v0.6.0 alike.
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
 *
 * What a product's console used of rrweb's player, by its own names: `play`,
 * `pause`, `add` (`addEvent`), `live` (`startLive`), `total`
 * (`getMetaData().totalTime`), `time` (`getCurrentTime`), `speed` and `skip`
 * (`setConfig`), `on('resize' | 'cast' | 'finish' | 'drawn')` (rrweb's
 * `event-cast` and `fullsnapshot-rebuilded`), `iframe`, `wrapper`, `destroy`.
 *
 * Built in an Effect (`start_dom_player`, or `dom_player` from a console's own
 * code): its time is the `Clock`'s, and a playing player waits each frame on
 * `DomPlayerFrame`, so a test plays a visit on the `TestClock`. No Schema runs:
 * the console bundles this, and Schema would add 13.8 kB to it
 * (`scripts/cost.mjs --payload`). The shapes are Schemas all the same, for
 * their types and a product's own decoding, left out of a bundle that never
 * runs them (`@__PURE__`); the wire is read by Predicate guards, where it is
 * drawn.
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
import * as Schema from 'effect/Schema'

import {
  DOM_EVENT,
  DOM_INTERACTION,
  DOM_NODE,
  DOM_POINTER,
  DOM_SOURCE,
  HOVER_CLASS,
  data_field,
  type TDomAttribute,
  type TDomEvent,
  type TDomNode,
} from '../domain/dom'
import { NO_SHELL, fitted, shell_draw, shell_of } from './shell'

/** The pointer's trail: its colour, its width in px, how long a point of it stays (ms). */
export const PlayerTail = /* @__PURE__ */ Schema.Struct({ color: Schema.String, width: Schema.Number, duration: Schema.Number })
export type TPlayerTail = typeof PlayerTail.Type

/** The visitor's window, as the frame is drawn at. */
export const PlayerSize = /* @__PURE__ */ Schema.Struct({ width: Schema.Number, height: Schema.Number })
export type TPlayerSize = typeof PlayerSize.Type

/** What a player is built with, beside where it draws: settings a product may keep. */
export const PlayerSettings = /* @__PURE__ */ Schema.Struct({
  /** CSS put into every page it draws: the panels' look (`censor_rules`). */
  rules: /* @__PURE__ */ Schema.optionalKey(/* @__PURE__ */ Schema.Array(Schema.String)),
  /** How many times as fast as it happened. 1 by default. */
  speed: /* @__PURE__ */ Schema.optionalKey(Schema.Number),
  /** Pass over a quiet stretch (no pointer, key or scroll) longer than {@link QUIET_MS}. */
  skip: /* @__PURE__ */ Schema.optionalKey(Schema.Boolean),
  /** The pointer's trail, or none (the default). */
  tail: /* @__PURE__ */ Schema.optionalKey(/* @__PURE__ */ Schema.Union([PlayerTail, /* @__PURE__ */ Schema.Literal(false)])),
  /** A visit on a phone drawn in a phone (`./shell.ts`, v0.8.3): on unless `false`. */
  shell: /* @__PURE__ */ Schema.optionalKey(Schema.Boolean),
})

/** What a player is built with: where it draws, and its settings. */
export type TPlayerOptions = typeof PlayerSettings.Type & {
  /** Where it draws: the wrapper (the frame, the pointer) is put in it. */
  readonly root: HTMLElement
}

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
  /** The visitor's window, as drawn. */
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

/** rrweb wrote SVG's tags in lower case: their own case, for a page to draw them. */
const SVG_TAGS: Readonly<Record<string, string>> = Object.fromEntries(
  [
    'altGlyph',
    'altGlyphDef',
    'altGlyphItem',
    'animateColor',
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
    'glyphRef',
    'linearGradient',
    'radialGradient',
    'textPath',
  ].map((tag) => [tag.toLowerCase(), tag]),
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

/** A value of the wire before it is read: rrweb's events say nothing of their data's shape. */
// effect-allow(no-unknown): the input every reader below decodes, by Predicate guards; Schema would add 13.8 kB to the viewer (scripts/cost.mjs --payload)
type TWire = unknown
/** An object of the wire (an array is one too), its fields not yet read. */
type TFields = { readonly [key: string]: TWire }

/** Is this an object of the wire, whose fields can be read? */
const is_fields = (value: TWire): value is TFields => Predicate.isObjectOrArray(value)
/** A field of an object, whatever it is. */
const field = (value: TWire, key: string): TWire => (is_fields(value) ? value[key] : undefined)
/** The objects in a list field, or none. */
const list = (value: TWire, key: string): ReadonlyArray<TFields> => {
  const said = field(value, key)
  return Arr.isArray(said) ? said.filter(is_fields) : []
}
/** A recorded string, or empty: what the recorder said as text (record-dom/capture.ts) is a string or nothing. */
const text_of = (value: TWire): string => (Predicate.isString(value) ? value : '')
/** A recorded number, never `NaN` nor an infinity, or nothing. */
const number = (value: TWire): number | undefined => (Predicate.isNumber(value) && Number.isFinite(value) ? value : undefined)
/** A node of the wire: its kind and its id are numbers, as every serialised node's are (`TDomNode`). */
const is_node = (value: TWire): value is TDomNode =>
  number(field(value, 'type')) !== undefined && number(field(value, 'id')) !== undefined
/**
 * An attribute's value as a node carries it: anything else the wire holds, as the DOM would write
 * it (`String`), which is what an attribute set to it says.
 */
const attribute_of = (value: TWire): TDomAttribute =>
  value === null || Predicate.isString(value) || Predicate.isNumber(value) || Predicate.isBoolean(value)
    ? value
    : // oxlint-disable-next-line typescript/no-base-to-string -- the DOM's own writing of anything else, as `setAttribute` does
      String(value)

/** Is this event what a person did (a pointer, a key, a scroll), or a page drawn? What `skip` keeps. */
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
const active = (event: TDomEvent): boolean =>
  event.type === DOM_EVENT.Meta ||
  event.type === DOM_EVENT.FullSnapshot ||
  (event.type === DOM_EVENT.IncrementalSnapshot && ACTIVE.has(data_field(event, 'source')))

/** Does this event move a pointer, one position at a time? */
const moving = (event: TDomEvent, source: TWire): boolean =>
  event.type === DOM_EVENT.IncrementalSnapshot &&
  (source === DOM_SOURCE.MouseMove || source === DOM_SOURCE.TouchMove || source === DOM_SOURCE.Drag)

/**
 * The things to draw of one event, each at its moment: the event, or each of a pointer's
 * positions (`position` its place in the event's, `x` and `y` read once, here).
 */
const actions_of = (event: TDomEvent) => {
  if (!moving(event, data_field(event, 'source')))
    return [{ at: event.timestamp, event, position: -1, x: undefined, y: undefined }]
  return list(event.data, 'positions').map((position, at) => ({
    at: event.timestamp + (number(position['timeOffset']) ?? 0),
    event,
    position: at,
    x: number(position['x']),
    y: number(position['y']),
  }))
}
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
const has_style = (element: Element): element is Element & ElementCSSInlineStyle =>
  Predicate.hasProperty(element, 'style') && Predicate.isObject(element.style)
const is_dialog = (element: Element): element is HTMLDialogElement =>
  element.localName === 'dialog' && Predicate.hasProperty(element, 'showModal') && Predicate.isFunction(element.showModal)
const can_close = (element: Element): element is HTMLDialogElement =>
  Predicate.hasProperty(element, 'close') && Predicate.isFunction(element.close)
const has_popover = (element: Element): element is HTMLElement =>
  Predicate.hasProperty(element, 'showPopover') && Predicate.isFunction(element.showPopover)
/** A rule with a selector: a style rule. */
const is_style_rule = (rule: CSSRule): rule is CSSStyleRule =>
  Predicate.hasProperty(rule, 'selectorText') && Predicate.isString(rule.selectorText)
/** A rule with rules in it (`@media`, `@supports`, `@keyframes`). */
const has_rules = (rule: CSSRule): rule is CSSRule & Pick<CSSGroupingRule, 'cssRules'> =>
  Predicate.hasProperty(rule, 'cssRules') && rule.cssRules !== undefined
/** A rule a rule can be put in, as in a sheet. */
const is_rule_host = (rule: CSSRule): rule is CSSRule & TRuleHost =>
  Predicate.hasProperty(rule, 'insertRule') && Predicate.isFunction(rule.insertRule)
/** A rule with a declaration of its own (`style`). */
const has_declaration = (rule: CSSRule): rule is CSSRule & Pick<CSSStyleRule, 'style'> =>
  Predicate.hasProperty(rule, 'style') && rule.style !== undefined

/** One piece of drawing, which a browser may refuse: refused, the page draws without it. */
const attempt = Option.liftThrowable((then: () => void): void => then())

/** Where a moving point of the pointer's trail was, and when. */
const TrailPoint = /* @__PURE__ */ Schema.Struct({ x: Schema.Number, y: Schema.Number, at: Schema.Number })
/** Where a mouse is on the page. */
const PagePoint = /* @__PURE__ */ Schema.Struct({ x: Schema.Number, y: Schema.Number })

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
  Object.assign(iframe.style, { border: '0', display: 'block', pointerEvents: 'none', background: '#fff', position: 'relative' })
  // Built either way, and drawn only for a phone's window when it is asked for.
  const shelled = options.shell !== false
  const shell = shell_of(host)
  const mouse = host.createElement('div')
  mouse.className = 'replayer-mouse'
  Object.assign(mouse.style, {
    position: 'absolute',
    left: '0',
    top: '0',
    width: '16px',
    height: '16px',
    margin: '-8px 0 0 -8px',
    borderRadius: '50%',
    background: 'rgba(49,49,49,.85)',
    boxShadow: '0 0 0 2px #fff, 0 1px 5px rgba(0,0,0,.35)',
    pointerEvents: 'none',
    zIndex: '2',
    display: 'none',
  })
  /** The pointer's trail, when it is asked for: its look, and the canvas it is drawn on. */
  const trail = Option.map(
    options.tail === undefined || options.tail === false ? Option.none<TPlayerTail>() : Option.some(options.tail),
    (look) => ({ look, canvas: host.createElement('canvas') }),
  )
  if (Option.isSome(trail)) {
    trail.value.canvas.className = 'replayer-mouse-tail'
    Object.assign(trail.value.canvas.style, { position: 'absolute', left: '0', top: '0', pointerEvents: 'none', zIndex: '1' })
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
    first: Number.POSITIVE_INFINITY,
    last: Number.NEGATIVE_INFINITY,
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
    size: NO_SHELL,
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
    line.first = Math.min(line.first, event.timestamp)
    line.last = Math.max(line.last, event.timestamp)
    for (const action of actions_of(event)) {
      const at = insert(action)
      // Older than what is drawn: drawn now, in its place.
      if (at < line.applied) {
        apply(action, true)
        line.applied += 1
      }
    }
  }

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

  const doc = (): Option.Option<Document> => Option.fromNullishOr(iframe.contentDocument)
  const remember = (id: number, node: Node) => {
    drawn.nodes.set(id, node)
    drawn.ids.set(node, id)
  }
  const remembered = <N extends Node>(id: number, node: N): N => {
    remember(id, node)
    return node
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
      else if (has_rules(rule) && is_rule_host(rule)) walk(rule)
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
    const parts = css.split('/* rr_split */')
    const texts = [...element.childNodes].filter((child) => child.nodeType === Node.TEXT_NODE)
    if (texts.length === 0) element.appendChild(element.ownerDocument.createTextNode(parts.join('')))
    else
      texts.forEach((text, at) => {
        text.textContent = at === texts.length - 1 ? parts.slice(at).join('') : (parts[at] ?? '')
      })
    drawn.unsettled.push(() => hoverize(sheet_of(element)))
  }

  const dialog = (element: Element, mode: TDomAttribute) => {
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
  const set_attribute = (element: Element, name: string, value: TDomAttribute) => {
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
      drawn.unsettled.push(() => popover(element, value !== null && value !== false))
      return
    }
    if (name.startsWith('rr_') || name.startsWith('on') || name === 'autofocus' || name === 'srcdoc') return
    // A modal dialog leaves the top layer only by `close()`: its attribute gone, it would stay modal.
    if (tag === 'dialog' && name === 'open' && (value === null || value === false)) {
      if (can_close(element) && element.open) element.close()
      else element.removeAttribute('open')
      return
    }
    if ((tag === 'iframe' || tag === 'frame' || tag === 'object' || tag === 'embed') && (name === 'src' || name === 'data')) return
    if (tag === 'meta' && name === 'content' && String(element.getAttribute('http-equiv')).toLowerCase() === 'content-security-policy')
      return
    // A name the DOM refuses (`@click`): left off.
    attempt(() => {
      if (value === null || value === false) element.removeAttribute(name)
      else if (name === 'xlink:href') element.setAttributeNS(XLINK, name, value === true ? '' : String(value))
      else element.setAttribute(name, value === true ? '' : String(value))
      // Hovered still: a class the page set must not take the pointer's away.
      if (name === 'class' && drawn.hovered.includes(element)) element.classList.add(HOVER_CLASS)
    })
  }

  /** A node of the wire, built in the drawn page; nothing for one that is never drawn. */
  const build = (node: TDomNode, page: Document): Node | null => {
    switch (node.type) {
      case DOM_NODE.DocumentType:
        return remembered(node.id, page.implementation.createDocumentType(node.name || 'html', node.publicId, node.systemId))
      case DOM_NODE.Text:
        return remembered(node.id, page.createTextNode(node.textContent))
      case DOM_NODE.CDATA:
        return remembered(node.id, page.createTextNode(''))
      case DOM_NODE.Comment:
        return remembered(node.id, page.createComment(node.textContent))
      case DOM_NODE.Element: {
        const attributes = node.attributes
        const css = attributes['_cssText']
        const tag = node.tagName === 'script' ? 'noscript' : node.tagName === 'link' && Predicate.isString(css) ? 'style' : node.tagName
        const element =
          node.isSVG === true ? page.createElementNS(SVG, SVG_TAGS[tag] ?? tag) : page.createElement(tag)
        remember(node.id, element)
        for (const [name, value] of Object.entries(attributes)) {
          if (name === '_cssText') continue
          if (tag === 'textarea' && name === 'value') continue
          if (tag === 'style' && (name === 'rel' || name === 'href')) continue
          set_attribute(element, name, value)
        }
        for (const child of node.childNodes) {
          const made = build(child, page)
          if (made !== null) element.appendChild(made)
        }
        if (Predicate.isString(css)) style_text(element, css)
        else if (tag === 'style') drawn.unsettled.push(() => hoverize(sheet_of(element)))
        const value = attributes['value']
        if (Predicate.isString(value) && (tag === 'input' || tag === 'textarea' || tag === 'select') && Predicate.hasProperty(element, 'value'))
          element.value = value
        const checked = attributes['checked']
        if (tag === 'input' && checked !== undefined && checked !== false && checked !== null && Predicate.hasProperty(element, 'checked'))
          element.checked = true
        return element
      }
      default:
        return null
    }
  }

  const resize = (width: number, height: number) => {
    if (width <= 0 || height <= 0) return
    line.size = { width, height }
    iframe.setAttribute('width', String(width))
    iframe.setAttribute('height', String(height))
    wrapper.style.width = `${width}px`
    wrapper.style.height = `${height}px`
    shell_draw(shell, shelled ? line.size : NO_SHELL)
    if (Option.isSome(trail)) {
      trail.value.canvas.width = width
      trail.value.canvas.height = height
    }
    for (const then of heard.resize) then(line.size)
  }

  /** The whole page again, from a picture. */
  const picture = (root: TDomNode, offset: TWire) => {
    const found = doc()
    if (Option.isNone(found) || root.type !== DOM_NODE.Document) return
    const page = found.value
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
    const rules = ['noscript{display:none!important}', ...(options.rules ?? [])]
    if (page.documentElement !== null) {
      const own = page.createElement('style')
      own.setAttribute('data-rp-player', '')
      own.textContent = rules.join('\n')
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
    const found = doc()
    if (Option.isNone(found)) return
    const page = found.value
    for (const remove of list(data, 'removes')) {
      const node = drawn.nodes.get(number(remove['id']) ?? -1)
      if (node === undefined) continue
      node.parentNode?.removeChild(node)
      forget(node)
    }
    let waiting = list(data, 'adds')
    let moved = true
    const put = (add: TFields, anywhere: boolean): boolean => {
      const parent = drawn.nodes.get(number(add['parentId']) ?? -1)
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
      if (Option.isNone(attempt(() => parent.insertBefore(made, before)))) forget(made)
      return true
    }
    // Each one once its parent and its neighbour are drawn; what never finds them, at its parent's end.
    while (waiting.length > 0 && moved) {
      const before = waiting.length
      waiting = waiting.filter((add) => !put(add, false))
      moved = waiting.length < before
    }
    for (const add of waiting) put(add, true)
    for (const change of list(data, 'texts')) {
      const node = drawn.nodes.get(number(change['id']) ?? -1)
      if (node === undefined) continue
      node.textContent = text_of(change['value'])
      const parent = node.parentNode
      if (parent !== null && is_element(parent) && parent.localName === 'style') drawn.unsettled.push(() => hoverize(sheet_of(parent)))
    }
    for (const change of list(data, 'attributes')) {
      const element = drawn.nodes.get(number(change['id']) ?? -1)
      const attributes = change['attributes']
      if (element === undefined || !is_element(element) || !is_fields(attributes)) continue
      for (const [name, value] of Object.entries(attributes)) set_attribute(element, name, attribute_of(value))
    }
    settle()
  }

  /** A stylesheet's rules changed by script, as rrweb recorded it: a `<style>`'s, or a sheet it adopted. */
  const sheet_from = (data: TWire): CSSStyleSheet | null => {
    const style_id = number(field(data, 'styleId'))
    if (style_id !== undefined) return drawn.sheets.get(style_id) ?? null
    const node = drawn.nodes.get(number(field(data, 'id')) ?? -1)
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
  const host_at = (sheet: CSSStyleSheet, index: TWire): Option.Option<{ readonly host: TRuleHost; readonly at: number | undefined }> => {
    if (!Arr.isArray(index)) return Option.some({ host: sheet, at: number(index) })
    const at = number(index.at(-1))
    if (index.length <= 1) return Option.some({ host: sheet, at })
    const rule = rule_at(sheet, index.slice(0, -1))
    return rule !== null && is_rule_host(rule) ? Option.some({ host: rule, at }) : Option.none()
  }
  const sheet_rules = (sheet: CSSStyleSheet, data: TWire) => {
    for (const add of list(data, 'adds')) {
      const place = host_at(sheet, add['index'])
      if (Option.isNone(place)) continue
      const { host, at } = place.value
      // A rule this browser cannot read: the page draws without it.
      attempt(() => {
        const rules = host.cssRules
        const made = host.insertRule(String(add['rule']), at === undefined ? rules.length : here(rules, at))
        if (drawn.hover_done.has(sheet)) copy_hover(host, made)
      })
    }
    for (const remove of list(data, 'removes')) {
      const place = host_at(sheet, remove['index'])
      if (Option.isNone(place) || place.value.at === undefined) continue
      const { host } = place.value
      const rules = host.cssRules
      const at = here(rules, place.value.at)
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
    const found = doc()
    // The frame's own constructor: a sheet is adopted only by the document it was made for.
    const made = Option.flatMap(found, (page) => Option.fromNullishOr(page.defaultView?.CSSStyleSheet))
    if (Option.isNone(found) || Option.isNone(made)) return
    const page = found.value
    for (const style of list(data, 'styles')) {
      const id = number(style['styleId'])
      if (id === undefined) continue
      const sheet = new made.value()
      // As above.
      for (const rule of list(style, 'rules'))
        attempt(() => void sheet.insertRule(String(rule['rule']), number(rule['index']) ?? sheet.cssRules.length))
      drawn.sheets.set(id, sheet)
    }
    const target = drawn.nodes.get(number(field(data, 'id')) ?? -1)
    const wanted = field(data, 'styleIds')
    if (target === page && Arr.isArray(wanted))
      page.adoptedStyleSheets = wanted.flatMap((id) => {
        const sheet = Predicate.isNumber(id) ? drawn.sheets.get(id) : undefined
        return sheet === undefined ? [] : [sheet]
      })
  }

  /* ── The pointer ───────────────────────────────────────────────────────── */

  const pointer = {
    points: new Array<typeof TrailPoint.Type>(),
    /** Where a mouse is, so what it is over is found as the browser finds it: under it, after a move, a scroll or a change. */
    at: Option.none<typeof PagePoint.Type>(),
    /** What it is over may have changed since it was found. */
    stale: false,
  }
  const hover = (target: Node | null) => {
    const chain = new Array<Element>()
    for (let at: Node | null = target; at !== null; at = at.parentNode) if (is_element(at)) chain.push(at)
    if (chain.length === drawn.hovered.length && chain.every((element, at) => drawn.hovered[at] === element)) return
    for (const element of drawn.hovered) element.classList.remove(HOVER_CLASS)
    for (const element of chain) element.classList.add(HOVER_CLASS)
    drawn.hovered = chain
  }
  /** What the mouse is over now, found once what is drawn has settled. */
  const rehover = () => {
    if (!pointer.stale) return
    pointer.stale = false
    const page = doc()
    if (Option.isNone(page) || Option.isNone(pointer.at)) return
    hover(page.value.elementFromPoint(pointer.at.value.x, pointer.at.value.y))
  }
  const point = (x: number, y: number, touch: boolean, sync: boolean) => {
    mouse.style.display = 'block'
    mouse.style.transform = `translate(${x}px, ${y}px)`
    mouse.style.width = mouse.style.height = touch ? '28px' : '16px'
    mouse.style.margin = touch ? '-14px 0 0 -14px' : '-8px 0 0 -8px'
    mouse.style.background = touch ? 'rgba(49,49,49,.35)' : 'rgba(49,49,49,.85)'
    if (!sync && Option.isSome(trail)) pointer.points.push({ x, y, at: now() })
  }
  const draw_trail = () => {
    if (Option.isNone(trail)) return
    const { look, canvas } = trail.value
    const at_now = now()
    pointer.points = pointer.points.filter((one) => at_now - one.at < look.duration)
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

  /** An incremental change, by what it is of. */
  const change = (action: TAction, data: TWire, sync: boolean) => {
    const source = field(data, 'source')
    switch (source) {
      case DOM_SOURCE.Mutation:
        mutate(data)
        pointer.stale = Option.isSome(pointer.at)
        return
      case DOM_SOURCE.MouseMove:
      case DOM_SOURCE.TouchMove:
      case DOM_SOURCE.Drag: {
        const { x, y } = action
        if (x === undefined || y === undefined) return
        point(x, y, source === DOM_SOURCE.TouchMove, sync)
        if (source !== DOM_SOURCE.TouchMove) {
          pointer.at = Option.some({ x, y })
          pointer.stale = true
        }
        return
      }
      case DOM_SOURCE.MouseInteraction: {
        const x = number(field(data, 'x'))
        const y = number(field(data, 'y'))
        const kind = field(data, 'type')
        const touch =
          field(data, 'pointerType') === DOM_POINTER.Touch || kind === DOM_INTERACTION.TouchStart || kind === DOM_INTERACTION.TouchEnd
        if (x !== undefined && y !== undefined) {
          point(x, y, touch, sync)
          // A phone keeps what was tapped hovered until the next tap; a mouse's follows it.
          if (touch && kind === DOM_INTERACTION.TouchStart) {
            pointer.at = Option.none()
            hover(iframe.contentDocument?.elementFromPoint(x, y) ?? null)
          } else if (!touch) {
            pointer.at = Option.some({ x, y })
            pointer.stale = true
          }
        }
        if (!sync && kind === DOM_INTERACTION.Click && Predicate.hasProperty(mouse, 'animate'))
          mouse.animate([{ scale: '1' }, { scale: '0.6' }, { scale: '1' }], { duration: 300 })
        return
      }
      case DOM_SOURCE.Scroll: {
        const node = drawn.nodes.get(number(field(data, 'id')) ?? -1)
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
        resize(number(field(data, 'width')) ?? 0, number(field(data, 'height')) ?? 0)
        return
      case DOM_SOURCE.Input: {
        const node = drawn.nodes.get(number(field(data, 'id')) ?? -1)
        if (node === undefined || !Predicate.hasProperty(node, 'value')) return
        const ticked = field(data, 'isChecked')
        const text = field(data, 'text')
        const tickable = Predicate.hasProperty(node, 'type') && (node.type === 'checkbox' || node.type === 'radio')
        if (tickable && Predicate.isBoolean(ticked)) {
          if (Predicate.hasProperty(node, 'checked')) node.checked = ticked
        } else if (Predicate.isString(text)) node.value = text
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
        if (text_of(field(set, 'property')) !== '')
          rule.style.setProperty(text_of(field(set, 'property')), text_of(field(set, 'value')), text_of(field(set, 'priority')))
        if (text_of(field(removed, 'property')) !== '') rule.style.removeProperty(text_of(field(removed, 'property')))
        return
      }
    }
  }

  /** One action drawn: a window's size, a whole picture, or a change once a picture is drawn. */
  const draw = (action: TAction, sync: boolean) => {
    const { event } = action
    if (event.type === DOM_EVENT.Meta) resize(number(data_field(event, 'width')) ?? 0, number(data_field(event, 'height')) ?? 0)
    else if (event.type === DOM_EVENT.FullSnapshot) {
      const root = data_field(event, 'node')
      if (is_node(root)) picture(root, data_field(event, 'initialOffset'))
    } else if (event.type === DOM_EVENT.IncrementalSnapshot && line.pictured) change(action, event.data, sync)
  }

  function apply(action: TAction, sync: boolean): void {
    // One change that cannot be drawn never stops the rest: the drawn check says if the page went white.
    attempt(() => draw(action, sync))
    if (action.position <= 0) for (const then of heard.cast) then(action.event)
  }

  /* ── Time ──────────────────────────────────────────────────────────────── */

  /** Drawn as it was at the moment `target`: forward from what is drawn, or again from the picture before it. */
  const seek = (target: number) => {
    let to = target
    const drawn_to = line.applied > 0 ? (actions[line.applied - 1]?.at ?? Number.NEGATIVE_INFINITY) : Number.NEGATIVE_INFINITY
    if (!line.pictured || to < drawn_to) {
      let start = -1
      let earliest = -1
      for (let at = 0; at < actions.length; at += 1) {
        const action = actions[at]
        if (action?.event.type !== DOM_EVENT.FullSnapshot) continue
        if (earliest === -1) earliest = at
        if (action.at <= to) start = at
        else break
      }
      if (start === -1) start = earliest
      if (start === -1) return
      // From its Meta, which says the window's size.
      const before = actions[start - 1]
      line.applied = before !== undefined && before.event.type === DOM_EVENT.Meta ? start - 1 : start
      to = Math.max(to, actions[start]?.at ?? to)
      pointer.points = []
      pointer.at = Option.none()
    }
    while (line.applied < actions.length && (actions[line.applied]?.at ?? Number.POSITIVE_INFINITY) <= to) {
      const action = actions[line.applied]
      line.applied += 1
      if (action !== undefined) apply(action, true)
    }
    rehover()
  }

  /** One frame: what its moment has come to drawn, and the end told once there is no more. */
  const tick = () => {
    if (!line.playing) return
    let at = playhead()
    if (line.skipping && !line.live) {
      let next: TAction | undefined
      for (let index = line.applied; index < actions.length; index += 1) {
        const action = actions[index]
        if (action !== undefined && active(action.event)) {
          next = action
          break
        }
      }
      const target = next?.at ?? line.last
      if (target - at > QUIET_MS) {
        line.base = target - QUIET_LEAD_MS
        line.origin = now()
        at = line.base
      }
    }
    while (line.applied < actions.length && (actions[line.applied]?.at ?? Number.POSITIVE_INFINITY) <= at) {
      const action = actions[line.applied]
      line.applied += 1
      if (action !== undefined) apply(action, false)
    }
    rehover()
    draw_trail()
    if (!line.live && line.applied >= actions.length && at >= line.last) {
      line.playing = false
      line.base = line.last
      for (const then of heard.finish) then()
    }
  }
  /** Frame after frame while this run is the one playing; a frame that fails ends it, said. */
  const frames = (run: number): Effect.Effect<void> =>
    Effect.whileLoop({
      while: () => line.playing && line.run === run,
      body: () => Effect.andThen(frame, Effect.sync(tick)),
      step: constVoid,
    }).pipe(Effect.catchDefect((defect) => Effect.logError('player-dom: a frame could not be drawn', defect)))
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
      const to = at === undefined ? (line.pictured ? playhead() : line.first) : line.first + at
      seek(to)
      line.base = Math.max(to, line.applied > 0 ? (actions[line.applied - 1]?.at ?? to) : to)
      line.origin = now()
      line.playing = true
      run()
    },
    pause: (at) => {
      const to = at === undefined ? playhead() : line.first + at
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
    total: () => (Number.isFinite(line.first) && Number.isFinite(line.last) ? line.last - line.first : 0),
    time: () => (Number.isFinite(line.first) ? Math.max(0, Math.min(playhead(), line.last) - line.first) : 0),
    playing: () => line.playing,
    speed: (times) => {
      line.base = playhead()
      line.origin = now()
      line.rate = times > 0 ? times : 1
    },
    skip: (on) => {
      line.skipping = on
    },
    size: () => line.size,
    fit: (box) => {
      const { scale, left, top } = fitted(line.size, box, shelled)
      wrapper.style.transformOrigin = 'top left'
      wrapper.style.transform = `translate(${left}px, ${top}px) scale(${scale})`
    },
    destroy: () => {
      halt()
      line.playing = false
      for (const set of Object.values(heard)) set.clear()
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
  const fork = Effect.runForkWith(context)
  return player_of(events, options, clock, frame, (effect) => fork(effect))
})

/**
 * A player on these events, drawing into `options.root`, in a scope: destroyed (its wrapper gone,
 * nothing more drawn) when the scope closes.
 */
export const start_dom_player = Effect.fn('player-dom.start_dom_player')(function* (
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
