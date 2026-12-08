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
 * Plain functions over the DOM, no Effect and no Schema: a console that only
 * draws carries none.
 */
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
export type TPlayerTail = { readonly color: string; readonly width: number; readonly duration: number }

/** What a player is built with. */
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

/** Is this event what a person did (a pointer, a key, a scroll), or a page drawn? What `skip` keeps. */
const ACTIVE = new Set<unknown>([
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

/** A field of an object, whatever it is. */
const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined
const list = (value: unknown, key: string): ReadonlyArray<Record<string, unknown>> => {
  const said = field(value, key)
  return Array.isArray(said) ? said.filter((one): one is Record<string, unknown> => typeof one === 'object' && one !== null) : []
}
/** A recorded string, or empty: what the recorder said as text (record-dom/capture.ts) is a string or nothing. */
// effect-allow(no-unknown): a recorded field, read as `number` reads one; this file carries no Schema (its header)
const text_of = (value: unknown): string => (typeof value === 'string' ? value : '')
const number = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)
const is_node = (value: unknown): value is TDomNode =>
  typeof number(field(value, 'type')) === 'number' && typeof number(field(value, 'id')) === 'number'

/** One thing to draw at one moment: an event, or one of a pointer's positions. */
type TAction = { readonly at: number; readonly event: TDomEvent; readonly position: number }

const actions_of = (event: TDomEvent): ReadonlyArray<TAction> => {
  const source = data_field(event, 'source')
  const moving =
    event.type === DOM_EVENT.IncrementalSnapshot &&
    (source === DOM_SOURCE.MouseMove || source === DOM_SOURCE.TouchMove || source === DOM_SOURCE.Drag)
  if (!moving) return [{ at: event.timestamp, event, position: -1 }]
  return list(event.data, 'positions').map((position, at) => ({
    at: event.timestamp + (number(position['timeOffset']) ?? 0),
    event,
    position: at,
  }))
}

/** Build a player on these events, drawing into `options.root`. */
export const dom_player = (events: ReadonlyArray<TDomEvent>, options: TPlayerOptions): TDomPlayer => {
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
  const tail = options.tail === undefined || options.tail === false ? null : options.tail
  const trail = tail === null ? null : host.createElement('canvas')
  if (trail !== null) {
    trail.className = 'replayer-mouse-tail'
    Object.assign(trail.style, { position: 'absolute', left: '0', top: '0', pointerEvents: 'none', zIndex: '1' })
  }
  // appendChild, not append: a product built with Workers' types sees HTMLRewriter's Element.append.
  wrapper.appendChild(shell.root)
  wrapper.appendChild(iframe)
  if (trail !== null) wrapper.appendChild(trail)
  wrapper.appendChild(mouse)
  options.root.appendChild(wrapper)
  // The pointer is placed in the wrapper: positioned, unless the product's own styles place it already.
  if (host.defaultView?.getComputedStyle(wrapper).position === 'static') wrapper.style.position = 'relative'

  const heard: { [K in keyof TPlayerHeard]: Set<TPlayerHeard[K]> } = {
    resize: new Set(),
    cast: new Set(),
    finish: new Set(),
    drawn: new Set(),
  }

  /* ── The line ──────────────────────────────────────────────────────────── */

  let actions: Array<TAction> = []
  let first = Number.POSITIVE_INFINITY
  let last = Number.NEGATIVE_INFINITY
  /** The next action not yet drawn. */
  let applied = 0
  /** A whole picture is drawn. */
  let pictured = false
  let base = 0
  let origin = 0
  let is_playing = false
  let is_live = false
  let rate = options.speed ?? 1
  let skipping = options.skip ?? false
  let frame = 0
  let size: TPlayerSize = { width: 0, height: 0 }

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
    first = Math.min(first, event.timestamp)
    last = Math.max(last, event.timestamp)
    for (const action of actions_of(event)) {
      const at = insert(action)
      // Older than what is drawn: drawn now, in its place.
      if (at < applied) {
        apply(action, true)
        applied += 1
      }
    }
  }

  const clock = (): number => (is_playing ? base + (performance.now() - origin) * (is_live ? 1 : rate) : base)

  /* ── The page ──────────────────────────────────────────────────────────── */

  let nodes = new Map<number, Node>()
  let ids = new WeakMap<Node, number>()
  /** What can be done only once a built node is in the page: a scroll, a dialog shown. */
  let unsettled: Array<() => void> = []
  /** Sheets whose `:hover` rules are copied for the hover class. */
  let hover_done = new WeakSet<object>()
  /** The hover copies themselves: no rule of the page's, so a recorded index passes them by. */
  let copies = new WeakSet<CSSRule>()
  let hovered: Array<Element> = []
  /** Constructed sheets an rrweb recording adopted, by its ids. */
  let sheets = new Map<number, CSSStyleSheet>()

  const doc = (): Document | null => iframe.contentDocument
  const remember = (id: number, node: Node) => {
    nodes.set(id, node)
    ids.set(node, id)
  }
  const forget = (node: Node) => {
    const id = ids.get(node)
    if (id !== undefined && nodes.get(id) === node) nodes.delete(id)
    for (const child of node.childNodes) forget(child)
  }
  const settle = () => {
    const now = unsettled
    unsettled = []
    for (const then of now) {
      try {
        then()
      } catch {
        // A scroll, a dialog or a rule this browser refuses: the page draws without it.
      }
    }
  }

  /** A sheet, or a rule that holds rules (`@media`): where a rule is put. */
  type TRuleHost = { readonly cssRules: CSSRuleList; insertRule(rule: string, at: number): number; deleteRule(at: number): void }
  /** The rule at `at` copied for the hover class right after it, when it is a `:hover` rule. */
  const copy_hover = (host: TRuleHost, at: number) => {
    const rule = host.cssRules[at]
    const selector = field(rule, 'selectorText')
    if (typeof selector !== 'string' || !selector.includes(':hover')) return
    const style = field(rule, 'style')
    const text = typeof field(style, 'cssText') === 'string' ? String(field(style, 'cssText')) : ''
    try {
      const made = host.insertRule(`${selector.replaceAll(':hover', `.${HOVER_CLASS}`)}{${text}}`, at + 1)
      const copy = host.cssRules[made]
      if (copy !== undefined) copies.add(copy)
    } catch {
      // A selector this browser cannot write back: no hover for it.
    }
  }
  /** `:hover` rules copied for the hover class, so the pointer can put a page in that state. */
  const hoverize = (sheet: CSSStyleSheet | null | undefined) => {
    if (sheet === null || sheet === undefined || hover_done.has(sheet)) return
    hover_done.add(sheet)
    const walk = (host: TRuleHost) => {
      for (let at = host.cssRules.length - 1; at >= 0; at -= 1) {
        const rule = host.cssRules[at]
        if (rule === undefined || copies.has(rule)) continue
        if (typeof field(rule, 'selectorText') === 'string') copy_hover(host, at)
        else if (field(rule, 'cssRules') !== undefined && typeof field(rule, 'insertRule') === 'function')
          walk(rule as unknown as TRuleHost)
      }
    }
    try {
      walk(sheet)
    } catch {
      // A sheet that cannot be read: no hover for it.
    }
  }
  /** Where the page's rule at `recorded` is here, past the hover copies the player put in. */
  const here = (rules: CSSRuleList, recorded: number): number => {
    let seen = 0
    for (let at = 0; at < rules.length; at += 1) {
      const rule = rules[at]
      if (rule !== undefined && copies.has(rule)) continue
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
    unsettled.push(() => hoverize((element as HTMLStyleElement).sheet))
  }

  const dialog = (element: Element, mode: TDomAttribute) => {
    const shown = element as HTMLDialogElement
    if (element.localName !== 'dialog' || typeof shown.showModal !== 'function') return
    if (mode === 'modal') {
      if (shown.open && element.matches(':modal')) return
      if (shown.open) element.removeAttribute('open')
      shown.showModal()
    } else if (mode === 'non-modal') {
      if (!shown.open) element.setAttribute('open', '')
    } else if (shown.open) shown.close()
  }
  const popover = (element: Element, open: boolean) => {
    const shown = element as HTMLElement & { showPopover?: () => void; hidePopover?: () => void }
    if (typeof shown.showPopover !== 'function') return
    const is_open = element.matches(':popover-open')
    if (open && !is_open) shown.showPopover()
    else if (!open && is_open) shown.hidePopover?.()
  }

  /** Put one attribute on a built element, as the page had it; the wire's own (`rr_…`) by what each says. */
  const set_attribute = (element: Element, name: string, value: TDomAttribute) => {
    const tag = element.localName
    if (name === '_cssText') {
      if (typeof value !== 'string') return
      // A `<link>` whose rules came after it loaded: drawn from them, as a `<style>` in its place.
      if (tag === 'link' && element.parentNode !== null) {
        const style = element.ownerDocument.createElement('style')
        const media = element.getAttribute('media')
        if (media !== null) style.setAttribute('media', media)
        element.parentNode.replaceChild(style, element)
        const id = ids.get(element)
        forget(element)
        if (id !== undefined) remember(id, style)
        style_text(style, value)
        return
      }
      style_text(element, value)
      return
    }
    if (name === 'rr_width' || name === 'rr_height') {
      if (typeof value === 'string') (element as HTMLElement).style?.setProperty(name.slice(3), value)
      return
    }
    if (name === 'rr_scrollLeft' || name === 'rr_scrollTop') {
      const to = number(value)
      if (to !== undefined)
        unsettled.push(() => {
          if (name === 'rr_scrollLeft') element.scrollLeft = to
          else element.scrollTop = to
        })
      return
    }
    if (name === 'rr_open_mode') {
      unsettled.push(() => dialog(element, value))
      return
    }
    if (name === 'rr_popover_open') {
      unsettled.push(() => popover(element, value !== null && value !== false))
      return
    }
    if (name.startsWith('rr_') || name.startsWith('on') || name === 'autofocus' || name === 'srcdoc') return
    // A modal dialog leaves the top layer only by `close()`: its attribute gone, it would stay modal.
    if (tag === 'dialog' && name === 'open' && (value === null || value === false)) {
      const shown = element as HTMLDialogElement
      if (shown.open && typeof shown.close === 'function') shown.close()
      else element.removeAttribute('open')
      return
    }
    if ((tag === 'iframe' || tag === 'frame' || tag === 'object' || tag === 'embed') && (name === 'src' || name === 'data')) return
    if (tag === 'meta' && name === 'content' && String(element.getAttribute('http-equiv')).toLowerCase() === 'content-security-policy')
      return
    try {
      if (value === null || value === false) element.removeAttribute(name)
      else if (name === 'xlink:href') element.setAttributeNS(XLINK, name, value === true ? '' : String(value))
      else element.setAttribute(name, value === true ? '' : String(value))
      // Hovered still: a class the page set must not take the pointer's away.
      if (name === 'class' && hovered.includes(element)) element.classList.add(HOVER_CLASS)
    } catch {
      // A name the DOM refuses (`@click`): left off.
    }
  }

  /** A node of the wire, built in the drawn page; nothing for one that is never drawn. */
  const build = (node: TDomNode, page: Document): Node | null => {
    let built: Node | null = null
    switch (node.type) {
      case DOM_NODE.DocumentType:
        built = page.implementation.createDocumentType(node.name || 'html', node.publicId, node.systemId)
        break
      case DOM_NODE.Text:
        built = page.createTextNode(node.textContent)
        break
      case DOM_NODE.CDATA:
        built = page.createTextNode('')
        break
      case DOM_NODE.Comment:
        built = page.createComment(node.textContent)
        break
      case DOM_NODE.Element: {
        const attributes = node.attributes
        let tag = node.tagName
        if (tag === 'link' && typeof attributes['_cssText'] === 'string') tag = 'style'
        if (tag === 'script') tag = 'noscript'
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
        const css = attributes['_cssText']
        if (typeof css === 'string') style_text(element, css)
        else if (tag === 'style') unsettled.push(() => hoverize((element as HTMLStyleElement).sheet))
        const value = attributes['value']
        if (typeof value === 'string' && (tag === 'input' || tag === 'textarea' || tag === 'select'))
          (element as HTMLInputElement).value = value
        if (tag === 'input' && attributes['checked'] !== undefined && attributes['checked'] !== false && attributes['checked'] !== null)
          (element as HTMLInputElement).checked = true
        return element
      }
      default:
        return null
    }
    remember(node.id, built)
    return built
  }

  const resize = (width: number, height: number) => {
    if (width <= 0 || height <= 0) return
    size = { width, height }
    iframe.setAttribute('width', String(width))
    iframe.setAttribute('height', String(height))
    wrapper.style.width = `${width}px`
    wrapper.style.height = `${height}px`
    shell_draw(shell, shelled ? size : NO_SHELL)
    if (trail !== null) {
      trail.width = width
      trail.height = height
    }
    for (const then of heard.resize) then(size)
  }

  /** The whole page again, from a picture. */
  const picture = (root: TDomNode, offset: unknown) => {
    const page = doc()
    if (page === null || root.type !== DOM_NODE.Document) return
    nodes = new Map()
    ids = new WeakMap()
    unsettled = []
    hover_done = new WeakSet()
    copies = new WeakSet()
    hovered = []
    hover_stale = mouse_at !== null
    sheets = new Map()
    page.open()
    page.write(root.compatMode === 'BackCompat' ? '<html></html>' : '<!DOCTYPE html><html></html>')
    page.close()
    while (page.firstChild !== null) page.removeChild(page.firstChild)
    remember(root.id, page)
    for (const child of root.childNodes) {
      const made = build(child, page)
      if (made === null) continue
      try {
        page.appendChild(made)
      } catch {
        // A second root element in a picture: the first is the page.
      }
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
    pictured = true
    for (const then of heard.drawn) then()
  }

  /* ── One change ────────────────────────────────────────────────────────── */

  const mutate = (data: unknown) => {
    const page = doc()
    if (page === null) return
    for (const remove of list(data, 'removes')) {
      const node = nodes.get(number(remove['id']) ?? -1)
      if (node === undefined) continue
      node.parentNode?.removeChild(node)
      forget(node)
    }
    let waiting = list(data, 'adds')
    let moved = true
    const put = (add: Record<string, unknown>, anywhere: boolean): boolean => {
      const parent = nodes.get(number(add['parentId']) ?? -1)
      const node = add['node']
      if (parent === undefined || !is_node(node)) return anywhere
      let next: Node | null = null
      const next_id = number(add['nextId'])
      const previous_id = number(add['previousId'])
      if (next_id !== undefined) {
        next = nodes.get(next_id) ?? null
        if (next === null && !anywhere) return false
      } else if (previous_id !== undefined) {
        const previous = nodes.get(previous_id)
        if (previous === undefined && !anywhere) return false
        next = previous?.nextSibling ?? null
      }
      const had = nodes.get(node.id)
      if (had !== undefined) {
        had.parentNode?.removeChild(had)
        forget(had)
      }
      const made = build(node, page)
      if (made === null) return true
      try {
        parent.insertBefore(made, next !== null && next.parentNode === parent ? next : null)
      } catch {
        forget(made)
      }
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
      const node = nodes.get(number(change['id']) ?? -1)
      if (node === undefined) continue
      node.textContent = typeof change['value'] === 'string' ? change['value'] : ''
      const parent = node.parentNode
      if (parent !== null && (parent as Element).localName === 'style')
        unsettled.push(() => hoverize((parent as HTMLStyleElement).sheet))
    }
    for (const change of list(data, 'attributes')) {
      const element = nodes.get(number(change['id']) ?? -1)
      const attributes = change['attributes']
      if (element?.nodeType !== Node.ELEMENT_NODE || typeof attributes !== 'object' || attributes === null) continue
      for (const [name, value] of Object.entries(attributes as Record<string, TDomAttribute>))
        set_attribute(element as Element, name, value)
    }
    settle()
  }

  /** A stylesheet's rules changed by script, as rrweb recorded it: a `<style>`'s, or a sheet it adopted. */
  const sheet_of = (data: unknown): CSSStyleSheet | null => {
    const style_id = number(field(data, 'styleId'))
    if (style_id !== undefined) return sheets.get(style_id) ?? null
    const node = nodes.get(number(field(data, 'id')) ?? -1)
    return (node as HTMLStyleElement | undefined)?.sheet ?? null
  }
  const rule_at = (sheet: CSSStyleSheet, index: unknown): CSSRule | null => {
    const path = Array.isArray(index) ? index : [index]
    let rules: CSSRuleList | undefined = sheet.cssRules
    let rule: CSSRule | null = null
    for (const at of path) {
      rule = typeof at === 'number' && rules !== undefined ? (rules[here(rules, at)] ?? null) : null
      rules = field(rule, 'cssRules') as CSSRuleList | undefined
    }
    return rule
  }
  /** Where an index puts a rule: the sheet, or the rule that holds it (`[2, 0]`: the first rule in the third). */
  const host_at = (sheet: CSSStyleSheet, index: unknown): { readonly host: TRuleHost; readonly at: number | undefined } | null => {
    if (!Array.isArray(index)) return { host: sheet, at: number(index) }
    const at = number(index.at(-1))
    const host = index.length <= 1 ? sheet : rule_at(sheet, index.slice(0, -1))
    return host !== null && typeof field(host, 'insertRule') === 'function' ? { host: host as unknown as TRuleHost, at } : null
  }
  const sheet_rules = (sheet: CSSStyleSheet, data: unknown) => {
    for (const add of list(data, 'adds')) {
      const place = host_at(sheet, add['index'])
      if (place === null) continue
      try {
        const rules = place.host.cssRules
        const at = place.host.insertRule(String(add['rule']), place.at === undefined ? rules.length : here(rules, place.at))
        if (hover_done.has(sheet)) copy_hover(place.host, at)
      } catch {
        // A rule this browser cannot read: the page draws without it.
      }
    }
    for (const remove of list(data, 'removes')) {
      const place = host_at(sheet, remove['index'])
      if (place === null || place.at === undefined) continue
      const rules = place.host.cssRules
      const at = here(rules, place.at)
      if (at >= rules.length) continue
      place.host.deleteRule(at)
      // Its hover copy, right after it, goes with it.
      const after = rules[at]
      if (after !== undefined && copies.has(after)) place.host.deleteRule(at)
    }
    const replaced = field(data, 'replaceSync') ?? field(data, 'replace')
    if (typeof replaced === 'string') sheet.replaceSync(replaced)
  }
  const adopt = (data: unknown) => {
    const page = doc()
    const made = iframe.contentWindow as (Window & { CSSStyleSheet?: typeof CSSStyleSheet }) | null
    if (page === null || made?.CSSStyleSheet === undefined) return
    for (const style of list(data, 'styles')) {
      const id = number(style['styleId'])
      if (id === undefined) continue
      const sheet = new made.CSSStyleSheet()
      for (const rule of list(style, 'rules')) {
        try {
          sheet.insertRule(String(rule['rule']), number(rule['index']) ?? sheet.cssRules.length)
        } catch {
          // As above.
        }
      }
      sheets.set(id, sheet)
    }
    const target = nodes.get(number(field(data, 'id')) ?? -1)
    const wanted = field(data, 'styleIds')
    if (target === page && Array.isArray(wanted))
      page.adoptedStyleSheets = wanted.flatMap((id) => {
        const sheet = typeof id === 'number' ? sheets.get(id) : undefined
        return sheet === undefined ? [] : [sheet]
      })
  }

  /* ── The pointer ───────────────────────────────────────────────────────── */

  let points: Array<{ x: number; y: number; at: number }> = []
  /** Where a mouse is, so what it is over is found as the browser finds it: under it, after a move, a scroll or a change. */
  let mouse_at: { x: number; y: number } | null = null
  let hover_stale = false
  const hover = (target: Node | null) => {
    const chain: Array<Element> = []
    for (let at: Node | null = target; at !== null; at = at.parentNode) if (at.nodeType === Node.ELEMENT_NODE) chain.push(at as Element)
    if (chain.length === hovered.length && chain.every((element, at) => hovered[at] === element)) return
    for (const element of hovered) element.classList.remove(HOVER_CLASS)
    for (const element of chain) element.classList.add(HOVER_CLASS)
    hovered = chain
  }
  /** What the mouse is over now, found once what is drawn has settled. */
  const rehover = () => {
    if (!hover_stale) return
    hover_stale = false
    const page = doc()
    if (page === null || mouse_at === null) return
    hover(page.elementFromPoint(mouse_at.x, mouse_at.y))
  }
  const point = (x: number, y: number, touch: boolean, sync: boolean) => {
    mouse.style.display = 'block'
    mouse.style.transform = `translate(${x}px, ${y}px)`
    mouse.style.width = mouse.style.height = touch ? '28px' : '16px'
    mouse.style.margin = touch ? '-14px 0 0 -14px' : '-8px 0 0 -8px'
    mouse.style.background = touch ? 'rgba(49,49,49,.35)' : 'rgba(49,49,49,.85)'
    if (!sync && trail !== null) points.push({ x, y, at: performance.now() })
  }
  const draw_trail = () => {
    if (trail === null || tail === null) return
    const now = performance.now()
    points = points.filter((one) => now - one.at < tail.duration)
    const pen = trail.getContext('2d')
    if (pen === null) return
    pen.clearRect(0, 0, trail.width, trail.height)
    pen.lineCap = 'round'
    pen.lineWidth = tail.width
    pen.strokeStyle = tail.color
    for (let at = 1; at < points.length; at += 1) {
      const from = points[at - 1]
      const to = points[at]
      if (from === undefined || to === undefined) continue
      pen.globalAlpha = Math.max(0, 1 - (now - to.at) / tail.duration)
      pen.beginPath()
      pen.moveTo(from.x, from.y)
      pen.lineTo(to.x, to.y)
      pen.stroke()
    }
    pen.globalAlpha = 1
  }

  /* ── One action ────────────────────────────────────────────────────────── */

  function apply(action: TAction, sync: boolean): void {
    const { event, position } = action
    try {
      if (event.type === DOM_EVENT.Meta) resize(number(data_field(event, 'width')) ?? 0, number(data_field(event, 'height')) ?? 0)
      else if (event.type === DOM_EVENT.FullSnapshot) {
        const root = data_field(event, 'node')
        if (is_node(root)) picture(root, data_field(event, 'initialOffset'))
      } else if (event.type === DOM_EVENT.IncrementalSnapshot && pictured) {
        const data = event.data
        const source = field(data, 'source')
        if (source === DOM_SOURCE.Mutation) {
          mutate(data)
          hover_stale = mouse_at !== null
        }
        else if (source === DOM_SOURCE.MouseMove || source === DOM_SOURCE.TouchMove || source === DOM_SOURCE.Drag) {
          const at = list(data, 'positions')[position]
          const x = number(at?.['x'])
          const y = number(at?.['y'])
          if (x !== undefined && y !== undefined) {
            point(x, y, source === DOM_SOURCE.TouchMove, sync)
            if (source !== DOM_SOURCE.TouchMove) {
              mouse_at = { x, y }
              hover_stale = true
            }
          }
        } else if (source === DOM_SOURCE.MouseInteraction) {
          const x = number(field(data, 'x'))
          const y = number(field(data, 'y'))
          const kind = field(data, 'type')
          const touch = field(data, 'pointerType') === DOM_POINTER.Touch || kind === DOM_INTERACTION.TouchStart || kind === DOM_INTERACTION.TouchEnd
          if (x !== undefined && y !== undefined) {
            point(x, y, touch, sync)
            // A phone keeps what was tapped hovered until the next tap; a mouse's follows it.
            if (touch && kind === DOM_INTERACTION.TouchStart) {
              mouse_at = null
              hover(doc()?.elementFromPoint(x, y) ?? null)
            } else if (!touch) {
              mouse_at = { x, y }
              hover_stale = true
            }
          }
          if (!sync && kind === DOM_INTERACTION.Click && typeof mouse.animate === 'function')
            mouse.animate([{ scale: '1' }, { scale: '0.6' }, { scale: '1' }], { duration: 300 })
        } else if (source === DOM_SOURCE.Scroll) {
          const node = nodes.get(number(field(data, 'id')) ?? -1)
          const x = number(field(data, 'x')) ?? 0
          const y = number(field(data, 'y')) ?? 0
          if (node !== undefined && node === doc()) iframe.contentWindow?.scrollTo(x, y)
          else if (node !== undefined && node.nodeType === Node.ELEMENT_NODE) {
            ;(node as Element).scrollLeft = x
            ;(node as Element).scrollTop = y
          }
          hover_stale = mouse_at !== null
        } else if (source === DOM_SOURCE.ViewportResize)
          resize(number(field(data, 'width')) ?? 0, number(field(data, 'height')) ?? 0)
        else if (source === DOM_SOURCE.Input) {
          const node = nodes.get(number(field(data, 'id')) ?? -1) as HTMLInputElement | undefined
          if (node !== undefined && 'value' in node) {
            const ticked = field(data, 'isChecked')
            if ((node.type === 'checkbox' || node.type === 'radio') && typeof ticked === 'boolean') node.checked = ticked
            else if (typeof field(data, 'text') === 'string') node.value = String(field(data, 'text'))
          }
        } else if (source === DOM_SOURCE.StyleSheetRule) {
          const sheet = sheet_of(data)
          if (sheet !== null) sheet_rules(sheet, data)
        } else if (source === DOM_SOURCE.AdoptedStyleSheet) adopt(data)
        else if (source === DOM_SOURCE.StyleDeclaration) {
          const sheet = sheet_of(data)
          const rule = sheet === null ? null : rule_at(sheet, field(data, 'index'))
          const style = field(rule, 'style') as CSSStyleDeclaration | undefined
          const set = field(data, 'set')
          const removed = field(data, 'remove')
          if (style !== undefined && text_of(field(set, 'property')) !== '')
            style.setProperty(text_of(field(set, 'property')), text_of(field(set, 'value')), text_of(field(set, 'priority')))
          if (style !== undefined && text_of(field(removed, 'property')) !== '') style.removeProperty(text_of(field(removed, 'property')))
        }
      }
    } catch {
      // One change that cannot be drawn never stops the rest: the drawn check says if the page went white.
    }
    if (position <= 0) for (const then of heard.cast) then(event)
  }

  /* ── Time ──────────────────────────────────────────────────────────────── */

  /** Drawn as it was at the moment `to`: forward from what is drawn, or again from the picture before it. */
  const seek = (to: number) => {
    const drawn_to = applied > 0 ? (actions[applied - 1]?.at ?? Number.NEGATIVE_INFINITY) : Number.NEGATIVE_INFINITY
    if (!pictured || to < drawn_to) {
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
      applied = before !== undefined && before.event.type === DOM_EVENT.Meta ? start - 1 : start
      to = Math.max(to, actions[start]?.at ?? to)
      points = []
      mouse_at = null
    }
    while (applied < actions.length && (actions[applied]?.at ?? Number.POSITIVE_INFINITY) <= to) {
      const action = actions[applied]
      applied += 1
      if (action !== undefined) apply(action, true)
    }
    rehover()
  }

  const tick = () => {
    frame = 0
    if (!is_playing) return
    let now = clock()
    if (skipping && !is_live) {
      let next: TAction | undefined
      for (let at = applied; at < actions.length; at += 1) {
        const action = actions[at]
        if (action !== undefined && active(action.event)) {
          next = action
          break
        }
      }
      const target = next?.at ?? last
      if (target - now > QUIET_MS) {
        base = target - QUIET_LEAD_MS
        origin = performance.now()
        now = base
      }
    }
    while (applied < actions.length && (actions[applied]?.at ?? Number.POSITIVE_INFINITY) <= now) {
      const action = actions[applied]
      applied += 1
      if (action !== undefined) apply(action, false)
    }
    rehover()
    draw_trail()
    if (!is_live && applied >= actions.length && now >= last) {
      is_playing = false
      base = last
      for (const then of heard.finish) then()
      return
    }
    frame = requestAnimationFrame(tick)
  }
  const run = () => {
    if (frame === 0) frame = requestAnimationFrame(tick)
  }
  const halt = () => {
    if (frame !== 0) cancelAnimationFrame(frame)
    frame = 0
  }

  for (const event of events) take(event)

  return {
    iframe,
    wrapper,
    on: (name, then) => {
      const set = heard[name] as Set<typeof then>
      set.add(then)
      return () => void set.delete(then)
    },
    play: (at) => {
      halt()
      is_live = false
      const to = at === undefined ? (pictured ? clock() : first) : first + at
      seek(to)
      base = Math.max(to, applied > 0 ? (actions[applied - 1]?.at ?? to) : to)
      origin = performance.now()
      is_playing = true
      run()
    },
    pause: (at) => {
      const to = at === undefined ? clock() : first + at
      halt()
      is_playing = false
      is_live = false
      seek(to)
      base = to
      draw_trail()
    },
    add: (event) => {
      take(event)
      if (is_playing) run()
    },
    live: (from) => {
      halt()
      is_live = true
      is_playing = true
      base = from
      origin = performance.now()
      run()
    },
    total: () => (Number.isFinite(first) && Number.isFinite(last) ? last - first : 0),
    time: () => (Number.isFinite(first) ? Math.max(0, Math.min(clock(), last) - first) : 0),
    playing: () => is_playing,
    speed: (times) => {
      base = clock()
      origin = performance.now()
      rate = times > 0 ? times : 1
    },
    skip: (on) => {
      skipping = on
    },
    size: () => size,
    fit: (box) => {
      const { scale, left, top } = fitted(size, box, shelled)
      wrapper.style.transformOrigin = 'top left'
      wrapper.style.transform = `translate(${left}px, ${top}px) scale(${scale})`
    },
    destroy: () => {
      halt()
      is_playing = false
      for (const set of Object.values(heard)) set.clear()
      wrapper.remove()
      actions = []
    },
  }
}
