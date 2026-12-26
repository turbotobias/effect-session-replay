/**
 * The page watched: its picture, then every change, told to `emit` on the DOM format's wire
 * (`../domain/dom.ts`, rrweb's). What is taken and what never is: `./capture.ts`, its Effect.
 *
 * Plain code over the browser's own DOM, no Effect and no library: it runs once per node and per
 * change on a visitor's own page, which pays for every byte and every millisecond. What it holds to
 * (measured by `scripts/stress.mjs` on a page of 6,000 nodes):
 *
 * - **It never makes the page lay itself out.** A scroll is read where the browser has just drawn it
 *   (its `scroll` event), and asked of a node only when that node is known to have scrolled: reading
 *   `scrollTop` of a node just added lays the page out in the middle of its own change.
 * - **What holds a node is asked once**: whether a parent is masked or left out, for all its children;
 *   under a node sent whole, by one `querySelectorAll` of the browser's own.
 * - **Nothing beats on a still page.** Styles a script adopts are read when a script reached for them.
 * - **A canvas is another file's** (`../canvas/take.ts`), fetched by a page that has one the product asked for.
 * - **A big page is sent in slices**: its first {@link FIRST_NODES} nodes at once, the rest a few
 *   milliseconds at a time, as additions of the same moment. The page is never held for all of it.
 */
// effect-allow-file(no-loop, no-let, no-nullish-compare, no-listener, no-try, no-in, no-promise): runs once per DOM node and per change of a visitor's page, and carries no Effect: 9 kB and 100 ms of a phone's start less (scripts/stress.mjs, scripts/cost.mjs; docs/effect-rules.md, hot paths)
// @effect-diagnostics preferEffectArray:off preferEffectRecord:off preferEffectString:off globalTimers:off the same: no Effect in a visitor's page
import { late } from '../browser/late'
import type { TTaking } from '../canvas/take'
import {
  DOM_EVENT,
  DOM_INTERACTION,
  DOM_NODE,
  DOM_POINTER,
  DOM_SOURCE,
  type TDomAttribute,
  type TDomEvent,
  type TDomNode,
} from '../domain/dom'
import { contacts_masked, stars } from '../domain/mask'
import { start } from '../host'
import { Parts } from './parts.written'
import { gathered, rested } from './rest'
import type { DomAdd, DomCustom, DomDeclaration, DomIncremental, DomMoves, DomPosition, DomRemove, DomSheetRule } from './shapes'
import { Styles, type Command as TStylesCommand } from './styles.written'

/** What a capture is given. */
export type TCaptureOptions = {
  /** Each event as it is made. */
  readonly emit: (event: TDomEvent) => void
  /** Elements whose every letter is masked (`ReplayMask.personal`); anything editable is added. */
  readonly personal: string
  /** Elements left out whole (`ReplayMask.blocked`); every frame is added. */
  readonly blocked: string
  /** Canvases whose drawing is recorded; none for an empty one. */
  readonly canvas?: string
  /** Has a person been seen on the page? Until one is, a canvas is recorded now and then. */
  readonly seen?: () => boolean
  /** The clock. */
  readonly now: () => number
  /** A change of the page that could not be read, with what was thrown: the page goes on, and so does the recording. */
  // effect-allow(no-unknown): whatever the browser threw, carried to the log and never read
  readonly missed?: (cause: unknown) => void
  /** A big page's rest, read in slices after its first picture, is all said now. */
  readonly whole?: () => void
}

/** What a custom event carries: a mark of the visit's story, or the page alive (`DomCustom`). */
export type TCustomPayload = (typeof DomCustom.Type)['payload']

/** `then`, after `ms`: on whose clock is the caller's, whose time is `now` (the browser's own, where it says none). */
export type TLater = ((ms: number, then: () => void) => void) & { readonly now?: (() => number) | undefined }

/** A page being watched. */
export type TWatch = {
  readonly stop: () => void
  /** A custom event among the page's own (the story's marks, the page alive). */
  readonly custom: (tag: string, payload: TCustomPayload) => void
  /** What is heard and not yet told, told now: before a chunk goes. With `all`, what waits of the picture too: the page is going. */
  readonly settle: (all: boolean) => void
}

/** A change after the picture (`DomIncremental`), and what a pointer's sample is of. */
type TIncremental = typeof DomIncremental.Type
type TMoveSource = (typeof DomMoves.Type)['source']
/** Where the pointer was, on which node. */
type TPlace = Omit<typeof DomPosition.Type, 'timeOffset'>

/** How often the pointer is sampled, and its samples sent. */
const MOVE_SAMPLE_MS = 50
const MOVE_SEND_MS = 500
/** A scroll: at most one each this often, the last kept. A resize: once the window has kept its size this long. */
const SCROLL_MS = 100
const RESIZE_MS = 200
/** How many nodes the first picture holds at most: about 4 ms of a fast Mac, 16 of a mid phone. */
const FIRST_NODES = 2_000
/** How long one slice of the rest may take: the least, and the most where the browser says it is idle for longer. How many nodes one part of it holds at most. */
const SLICE_MS = 4
const SLICE_MOST_MS = 12
const SLICE_NODES = 250

const HTML = 'http://www.w3.org/1999/xhtml'
const SVG = 'http://www.w3.org/2000/svg'

/** Tags never sent: they draw nothing, or run. */
const DROPPED = new Set(['script', 'noscript', 'base'])
/** A `<link>` sent only when it is a stylesheet. */
const LINK_KEPT = /(^|\s)stylesheet(\s|$)/i
/** A `<meta>` sent only when it shapes the page. */
const META_KEPT = new Set(['viewport', 'color-scheme', 'theme-color'])
/** Attributes whose value is an address, made whole so the visit's page needs none of the page's own. */
const ADDRESS = new Set(['src', 'href', 'action', 'poster', 'background', 'formaction', 'cite', 'data', 'xlink:href'])
/** Attributes that hold words a person may read: masked as the page's words are. */
const WORDY = new Set([
  'alt',
  'title',
  'placeholder',
  'label',
  'summary',
  'abbr',
  'content',
  'aria-label',
  'aria-description',
  'aria-valuetext',
  'aria-placeholder',
  'aria-roledescription',
])
/** Input types whose value is the page's own words (a button's), not what a reader typed. */
const PAGE_VALUE = new Set(['button', 'submit', 'reset', 'image'])
/** Input types whose state is ticked or not. */
const TICKED = new Set(['checkbox', 'radio'])

/** What is done with an attribute, by its name: asked once a name. */
type TKind = 'plain' | 'words' | 'address' | 'style' | 'srcset' | 'value' | 'selected' | 'dropped'
const kind_said = (name: string): TKind => {
  if (name.startsWith('on')) return 'dropped'
  if (name === 'srcset' || name === 'style' || name === 'value' || name === 'selected') return name
  if (ADDRESS.has(name)) return 'address'
  return WORDY.has(name) || name.startsWith('data-') || name.startsWith('aria-') ? 'words' : 'plain'
}
const kinds = new Map<string, TKind>()
const kind_of = (name: string): TKind => {
  const had = kinds.get(name)
  if (had !== undefined) return had
  const kind = kind_said(name)
  // A page that makes names up: the list starts again.
  if (kinds.size > 1_000) kinds.clear()
  kinds.set(name, kind)
  return kind
}

/* ── Addresses made whole ────────────────────────────────────────────────── */

/** An address made whole against `base`; one that is not an address of a page is left. */
const whole = (url: string, base: string): string => {
  const trimmed = url.trim()
  if (trimmed === '' || /^(?:data|blob|javascript|mailto|tel|sms|about):|^#/i.test(trimmed)) return url
  try {
    return new URL(url, base).href
  } catch {
    return url
  }
}

/** Every `url(…)` in a stylesheet's text, whole against its own address. */
export const css_whole = (css: string, base: string): string =>
  // Most text holds none: asked before the pattern is tried.
  /url\(/i.test(css)
    ? css.replace(/url\(\s*(['"]?)([^'")]*?)\1\s*\)/gi, (all, quote: string, url: string) =>
        /^(?:data:|#)/i.test(url) ? all : `url(${quote}${whole(url, base)}${quote})`,
      )
    : css

/** Each candidate of a `srcset`, whole. */
const srcset_whole = (srcset: string, base: string): string =>
  srcset.includes('data:')
    ? srcset
    : srcset
        .split(',')
        .map((part) => {
          const [url = '', ...rest] = part.trim().split(/\s+/)
          return [whole(url, base), ...rest].join(' ')
        })
        .join(', ')

/* ── What a node is ──────────────────────────────────────────────────────── */

/**
 * By the kind of node the DOM says it is: its `nodeType`, which holds in every window, where a class
 * (`instanceof Element`) is the class of one window alone, and costs more to ask.
 */
const is_element = (node: Node): node is Element => node.nodeType === 1
const is_document = (node: Node): node is Document => node.nodeType === 9
const is_doctype = (node: Node): node is DocumentType => node.nodeType === 10

/** `& Element`: in a program with Cloudflare's types, whose `Element` is another too, a `<select>` alone is none (tsconfig.product.json). */
type TField = (HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) & Element
const is_input = (element: Element): element is HTMLInputElement => element.localName === 'input' && element.namespaceURI === HTML
const is_field = (element: Element): element is TField => {
  const tag = element.localName
  return (tag === 'input' || tag === 'textarea' || tag === 'select') && element.namespaceURI === HTML
}
const is_style = (node: Node | null): node is HTMLStyleElement => node instanceof HTMLStyleElement
const is_link = (node: Node): node is HTMLLinkElement => node instanceof HTMLLinkElement

/** Does it match a state this browser may not know (`:modal`, `:popover-open`)? Never a product's selector. */
const matches = (element: Element, state: string): boolean => {
  try {
    return element.matches(state)
  } catch {
    return false
  }
}

/** Selectors as one, the empty ones left out: a browser refuses `''`, and `a, `. */
const any_of = (...each: ReadonlyArray<string>): string => each.filter((one) => one !== '').join(', ')

/** What is heard of a press, and what the wire calls it: a mouse's or a pen's, and a finger's. */
const PRESSES = [
  ['pointerdown', DOM_INTERACTION.MouseDown, DOM_INTERACTION.TouchStart],
  ['pointerup', DOM_INTERACTION.MouseUp, DOM_INTERACTION.TouchEnd],
  ['pointercancel', DOM_INTERACTION.TouchCancel, DOM_INTERACTION.TouchCancel],
  ['click', DOM_INTERACTION.Click, DOM_INTERACTION.Click],
  ['dblclick', DOM_INTERACTION.DblClick, DOM_INTERACTION.DblClick],
  ['contextmenu', DOM_INTERACTION.ContextMenu, DOM_INTERACTION.ContextMenu],
] as const
type TPress = (typeof PRESSES)[number][1 | 2]

/** A getter of the browser's own, and the prototype it stands on. */
const accessor = (from: object, name: string) => {
  for (let proto: object | null = from; proto !== null; proto = Object.getPrototypeOf(proto)) {
    const own = Object.getOwnPropertyDescriptor(proto, name)
    if (own !== undefined) return { proto, own }
  }
  return undefined
}

const NO_ELEMENTS: ReadonlySet<Node> = new Set()

/**
 * The page watched: its picture now, and its changes as the DOM tells them (a `MutationObserver`, the
 * fields' and stylesheets' own methods, the page's events) until `stop`. Throws, having taken nothing
 * and changed nothing, on a selector the browser cannot read: never a page sent unmasked.
 */
export const watch = (options: TCaptureOptions, later: TLater): TWatch => {
  const { now } = options
  const personal = any_of(options.personal, '[contenteditable]:not([contenteditable="false"])')
  const blocked = any_of('iframe, frame, object, embed', options.blocked)
  // What nothing inside is ever sent of: a part left out, and a field's own text.
  const hidden = any_of(blocked, 'textarea')
  const filmed = options.canvas ?? ''
  for (const selector of [personal, blocked, filmed === '' ? 'canvas' : filmed]) document.createDocumentFragment().querySelector(selector)

  let stopped = false
  /** What puts each hook and listener back. */
  const undo: Array<() => void> = []

  /**
   * The recorder's own work, inside a call of the page's or after a wait: none once it is stopped, whatever still comes;
   * and a throw of it is said, and never reaches the page.
   */
  const quietly = (work: () => void) => {
    try {
      if (!stopped) work()
    } catch (cause) {
      options.missed?.(cause)
    }
  }
  const wait: TLater = Object.assign((ms: number, then: () => void) => later(ms, () => quietly(then)), { now: later.now })

  /* ── What is sent, in order ────────────────────────────────────────────── */

  /** Rules put into one sheet one after another (CSS-in-JS), told as one change once the script is done. */
  let rules_open: { readonly id: number; readonly at: number; readonly adds: Array<NonNullable<(typeof DomSheetRule.Type)['adds']>[number]> } | null = null
  const rules_said = () => {
    const was = rules_open
    rules_open = null
    if (was !== null) options.emit({ type: DOM_EVENT.IncrementalSnapshot, data: { source: DOM_SOURCE.StyleSheetRule, id: was.id, adds: was.adds }, timestamp: was.at })
  }
  const emit = (event: TDomEvent) => {
    if (rules_open !== null) rules_said()
    options.emit(event)
  }
  const incremental = (data: TIncremental, timestamp = now()) => emit({ type: DOM_EVENT.IncrementalSnapshot, data, timestamp })
  const attributes_said = (id: number, attributes: Record<string, TDomAttribute>) =>
    incremental({ source: DOM_SOURCE.Mutation, removes: [], adds: [], texts: [], attributes: [{ id, attributes }] })

  /** Each node sent, by its id; a node never sent has none. */
  const ids = new WeakMap<Node, number>()
  let next_id = 1
  const id_for = (node: Node): number => {
    const had = ids.get(node)
    if (had !== undefined) return had
    const id = next_id
    next_id += 1
    ids.set(node, id)
    return id
  }
  /** The parts left out: sent as a size, never what is in them; and whether there has been one. */
  const panels = new WeakSet<Node>()
  let any_panel = false
  /** The rules each `<link>` was sent with: one that loads after it was sent says its rules then. */
  const link_css = new WeakMap<Node, string>()
  /** The parts that have scrolled: the only ones asked where they are. */
  const scrolled_ever = new WeakSet<Node>()
  /** Each part that scrolls, where it last was, until it is told: read as the browser says so, when it has just drawn it there. */
  const scrolls = new Map<EventTarget, { x: number; y: number }>()

  /** The id of the node, or of the nearest one sent that holds it: where a tap inside a left-out part fell. */
  const held_id = (target: EventTarget | null): number => {
    for (let node = target instanceof Node ? target : null; node !== null; node = node.parentNode) {
      const id = ids.get(node)
      if (id !== undefined) return id
    }
    return -1
  }

  /* ── What holds a node ─────────────────────────────────────────────────── */

  /** Is anything inside `parent` never sent: a part left out, sent as one or one now, or a field's own text? */
  const hides = (parent: Node | null): boolean => {
    if (parent === null || !is_element(parent)) return false
    if (parent.closest(hidden) !== null) return true
    if (any_panel) for (let at: Node | null = parent; at !== null; at = at.parentNode) if (panels.has(at)) return true
    return false
  }
  const unsent = (node: Node): boolean => hides(node.parentNode)
  /** Is every letter inside `parent` a star? */
  const masks = (parent: Node | null): boolean => parent !== null && is_element(parent) && parent.closest(personal) !== null
  /** Asked once a parent, while one batch of changes is read. */
  const asked_once = (ask: (parent: Node | null) => boolean) => {
    const said = new Map<Node | null, boolean>()
    return (parent: Node | null): boolean => {
      const had = said.get(parent)
      if (had !== undefined) return had
      const answer = ask(parent)
      said.set(parent, answer)
      return answer
    }
  }
  const masked = (text: string, own: boolean): string => (own ? stars(text) : contacts_masked(text))

  /* ── A stylesheet's rules, as the browser read them ─────────────────────── */

  const own_rules = accessor(CSSStyleSheet.prototype, 'cssRules')
  /** A sheet's rules by the browser's own getter: the page's reading them is heard (`reached`), the recorder's is not. */
  const rules_of = (sheet: CSSStyleSheet): CSSRuleList => (own_rules?.own.get === undefined ? sheet.cssRules : own_rules.own.get.call(sheet))
  const read_sheet = (sheet: CSSStyleSheet, base: string): string => {
    const rules = rules_of(sheet)
    let text = ''
    for (let at = 0; at < rules.length; at += 1) {
      const rule = rules[at]
      if (rule === undefined) continue
      const imported = 'styleSheet' in rule && rule instanceof CSSImportRule ? rule.styleSheet : null
      text += imported === null ? rule.cssText : (sheet_text(imported, imported.href ?? base) ?? rule.cssText)
    }
    return css_whole(text, sheet.href ?? base)
  }
  /** Its rules as text, an `@import` in place, or nothing when they cannot be read. */
  const sheet_text = (sheet: CSSStyleSheet, base: string): string | null => {
    try {
      return read_sheet(sheet, base)
    } catch {
      return null
    }
  }

  /* ── A field's value, as it may be sent ───────────────────────────────── */

  /** What was last sent of each field, with its node or since: said again only once it is another. */
  const last_input = new WeakMap<Node, string>()
  /** Fields that held a reader's value: a type changed to a button later copies it into `value`. */
  const held = new WeakSet<Node>()
  const holds_value = (field: TField): boolean => !(is_input(field) && PAGE_VALUE.has(field.type))
  const field_value = (field: TField, own: boolean): string =>
    holds_value(field) || held.has(field) ? stars(field.value) : masked(field.value, own)

  /* ── An attribute, as it may be sent ──────────────────────────────────── */

  const attribute = (element: Element, name: string, value: string, own: boolean): string | undefined => {
    switch (kind_of(name)) {
      case 'plain':
        return value
      // Words a person may read, or a state that may hold them: every letter in a personal part, a contact anywhere.
      case 'words':
        return masked(value, own)
      case 'style':
        return css_whole(value, document.baseURI)
      case 'address': {
        // A contact's address, however it is written (`mailto:jane%40…`): the scheme alone is said.
        const contact = /^(\s*(?:mailto|tel|sms|callto):)([\s\S]*)$/i.exec(value)
        return contact === null ? whole(value, document.baseURI) : `${contact[1]}${stars(contact[2] ?? '')}`
      }
      case 'srcset':
        return srcset_whole(value, document.baseURI)
      case 'value':
        return is_field(element) ? field_value(element, own) : masked(value, own)
      // The option the page chose for a reader (a form filled before): not said, as a field's value is not.
      case 'selected':
        return element instanceof HTMLOptionElement ? undefined : value
      case 'dropped':
        return undefined
    }
  }

  /* ── The picture ───────────────────────────────────────────────────────── */

  /** Is this an element the wire never carries? */
  const dropped = (element: Element, tag: string): boolean => {
    if (tag === 'link') return !LINK_KEPT.test(element.getAttribute('rel') ?? '')
    if (tag === 'meta') return !element.hasAttribute('charset') && !META_KEPT.has(element.getAttribute('name') ?? '')
    return DROPPED.has(tag)
  }

  /** Under the node being sent whole: the parts left out, and those that are a reader's own. */
  let left_out = NO_ELEMENTS
  let own_parts = NO_ELEMENTS
  /** These nodes stood on the page before the recorder came: each is asked once whether it is scrolled, while the browser has it laid out. */
  let first_seen = false
  /** How many more nodes this picture may hold, and what waits for a slice of its own. */
  let room = Number.POSITIVE_INFINITY
  const waiting: Array<Element> = []
  /** What stood on the page before the recorder came, `most` nodes of it. */
  const seen_first = <A>(most: number, read: () => A): A => {
    room = most
    first_seen = true
    try {
      return read()
    } finally {
      room = Number.POSITIVE_INFINITY
      first_seen = false
    }
  }

  /** The size each left-out part was last sent with. */
  const sizes = new WeakMap<Element, string>()
  const size_said = (element: Element): Record<'rr_width' | 'rr_height', string> => {
    const { width, height } = element.getBoundingClientRect()
    sizes.set(element, `${width} ${height}`)
    return { rr_width: `${width}px`, rr_height: `${height}px` }
  }
  /** Those whose size changed since, told together: a chat opened, a frame whose page came. */
  const resized = new Set<Element>()
  const sizes_told = () => {
    const each = [...resized]
    // First: whatever comes of one, the next change of size is waited for anew.
    resized.clear()
    for (const element of each)
      quietly(() => {
        const id = ids.get(element)
        if (id === undefined || !element.isConnected || !panels.has(element)) return
        const was = sizes.get(element)
        const size = size_said(element)
        if (sizes.get(element) !== was) attributes_said(id, size)
      })
  }
  const panel_sizes =
    'ResizeObserver' in globalThis
      ? new ResizeObserver((entries) => {
          if (resized.size === 0) wait(SCROLL_MS, sizes_told)
          for (const { target } of entries) {
            if (target.isConnected) resized.add(target)
            else panel_sizes?.unobserve(target)
          }
        })
      : undefined
  /** A left-out part: its class and its size alone. */
  const panel = (element: Element): TDomNode => {
    panels.add(element)
    any_panel = true
    panel_sizes?.observe(element)
    const cls = element.getAttribute('class')
    const attributes: Record<string, TDomAttribute> = { ...(cls === null ? {} : { class: cls }), ...size_said(element) }
    return { type: DOM_NODE.Element, id: id_for(element), tagName: element.localName, attributes, childNodes: [] }
  }

  const element_node = (element: Element, tag: string, inside_own: boolean): TDomNode => {
    if (left_out.size > 0 && left_out.has(element)) return panel(element)
    // Left out when it was last sent, and shown to the recorder since, off the page: a part like any other.
    if (any_panel && panels.delete(element)) panel_sizes?.unobserve(element)
    const own = inside_own || (own_parts.size > 0 && own_parts.has(element))
    room -= 1
    const attributes: Record<string, TDomAttribute> = {}
    let popover = false
    // By name, not `element.attributes`: that makes a node of each attribute, which the page then keeps.
    for (const name of element.getAttributeNames()) {
      const sent = attribute(element, name, element.getAttribute(name) ?? '', own)
      if (sent !== undefined) attributes[name] = sent
      if (name === 'popover') popover = true
    }
    let styled = false
    switch (tag) {
      case 'link': {
        const css = is_link(element) && element.sheet !== null ? sheet_text(element.sheet, element.href) : null
        if (css !== null) {
          delete attributes['rel']
          delete attributes['href']
          attributes['_cssText'] = css
          link_css.set(element, css)
        }
        break
      }
      case 'style': {
        const css = is_style(element) && element.sheet !== null && element.childNodes.length <= 1 ? sheet_text(element.sheet, document.baseURI) : null
        if (css !== null) {
          attributes['_cssText'] = css
          styled = true
        }
        break
      }
      case 'input':
      case 'textarea':
      case 'select':
        if (!is_field(element)) break
        if (holds_value(element)) held.add(element)
        attributes['value'] = field_value(element, own)
        last_input.set(element, String(attributes['value']))
        if (is_input(element) && TICKED.has(element.type)) {
          if (element.checked) attributes['checked'] = ''
          else delete attributes['checked']
          last_input.set(element, String(element.checked))
        }
        break
      case 'canvas':
        if (element instanceof HTMLCanvasElement) canvases(element)
        break
      case 'dialog':
        if (element instanceof HTMLDialogElement && element.open) attributes['rr_open_mode'] = matches(element, ':modal') ? 'modal' : 'non-modal'
        break
    }
    if (popover && matches(element, ':popover-open')) attributes['rr_popover_open'] = ''
    if (first_seen || scrolled_ever.has(element)) {
      const { scrollLeft, scrollTop } = element
      if (first_seen && (scrollLeft !== 0 || scrollTop !== 0)) scrolled_ever.add(element)
      // Said here: where it was before it was moved, heard and not yet told, is no longer so.
      scrolls.delete(element)
      if (scrollLeft !== 0) attributes['rr_scrollLeft'] = scrollLeft
      if (scrollTop !== 0) attributes['rr_scrollTop'] = scrollTop
    }
    const childNodes: Array<TDomNode> = []
    // A field's own text is its value, which was sent as one.
    if (tag !== 'textarea' || element.namespaceURI !== HTML)
      for (let child = element.firstChild; child !== null; child = child.nextSibling) {
        if (room <= 0 && is_element(child)) {
          waiting.push(child)
          continue
        }
        const sent = child_node(child, tag, styled, own)
        if (sent !== null) childNodes.push(sent)
      }
    if (element === document.documentElement) childNodes.push(adopted_node())
    const id = id_for(element)
    return element.namespaceURI === SVG
      ? { type: DOM_NODE.Element, id, tagName: tag, attributes, childNodes, isSVG: true }
      : { type: DOM_NODE.Element, id, tagName: tag, attributes, childNodes }
  }

  /** What stands in an element `tag` (a style whose rules were sent whole, if `styled`; a reader's own, if `own`), or nothing when it is never sent. */
  function child_node(node: Node, tag: string, styled: boolean, own: boolean): TDomNode | null {
    switch (node.nodeType) {
      case 1: {
        if (!is_element(node)) return null
        const name = node.localName
        return dropped(node, name) ? null : element_node(node, name, own)
      }
      case 3:
      case 4: {
        const text = node.nodeValue ?? ''
        if (tag === 'head' && text.trim() === '') return null
        room -= 1
        if (tag === 'style' && is_style(node.parentNode))
          // A style's rules came whole in `_cssText`: its text goes empty, kept so a later change to it lands.
          return { type: DOM_NODE.Text, id: id_for(node), textContent: styled ? '' : css_whole(text, document.baseURI), isStyle: true }
        return { type: DOM_NODE.Text, id: id_for(node), textContent: masked(text, own) }
      }
      case 10:
        return is_doctype(node)
          ? { type: DOM_NODE.DocumentType, id: id_for(node), name: node.name, publicId: node.publicId, systemId: node.systemId }
          : null
      default:
        return null
    }
  }

  /** The elements under `root`, and itself, that `selector` picks. */
  const picked = (root: Document | Element, selector: string): ReadonlySet<Node> => {
    const found = root.querySelectorAll(selector)
    const itself = !is_document(root) && root.matches(selector)
    if (found.length === 0 && !itself) return NO_ELEMENTS
    const set = new Set<Node>(found)
    if (itself) set.add(root)
    return set
  }
  /** What is left out and what is a reader's own under `root`, found by the browser in one pass each. */
  const marked_under = (root: Document | Element, own: boolean) => {
    left_out = picked(root, blocked)
    own_parts = own ? NO_ELEMENTS : picked(root, personal)
  }

  /** A node put on the page, and all it holds, as the wire carries it; nothing for one never sent. */
  const sent_whole = (node: Node, parent: Node, own: boolean): TDomNode | null => {
    if (is_element(node)) marked_under(node, own)
    return child_node(node, is_element(parent) ? parent.localName : '', false, own)
  }

  /** The whole page. */
  const document_node = (): TDomNode => {
    marked_under(document, false)
    const childNodes: Array<TDomNode> = []
    for (let child = document.firstChild; child !== null; child = child.nextSibling) {
      const sent = child_node(child, '', false, false)
      if (sent !== null) childNodes.push(sent)
    }
    const node = { type: DOM_NODE.Document, id: id_for(document), childNodes }
    return document.compatMode === 'CSS1Compat' ? node : { ...node, compatMode: document.compatMode }
  }

  /** Where `node` is put: before the next node the player has, or at its parent's end. */
  const add_of = (node: Node, parent: Node, parentId: number, sent: TDomNode, not_yet: ReadonlySet<Node>): typeof DomAdd.Type => {
    let next: Node | null = node.nextSibling
    while (next !== null && (ids.get(next) === undefined || not_yet.has(next))) next = next.nextSibling
    // The adopted styles' own `<style>` stays last on the page: what follows it is put before it.
    if (next === null && parent === document.documentElement) next = adopted.element
    return { parentId, nextId: next === null ? null : (ids.get(next) ?? null), node: sent }
  }

  /** `then`, told how long it may take: when the browser is idle, or, in one that never says (Safari), a little later. Gives what calls it off. */
  const idle = (then: (ms: number) => void): (() => void) => {
    if ('requestIdleCallback' in globalThis) {
      const asked = requestIdleCallback(
        (idle_now) => {
          const free = idle_now.timeRemaining()
          then(free < SLICE_MS ? SLICE_MS : free > SLICE_MOST_MS ? SLICE_MOST_MS : free)
        },
        { timeout: 500 },
      )
      return () => cancelIdleCallback(asked)
    }
    const waits = setTimeout(() => then(SLICE_MS), 8)
    return () => clearTimeout(waits)
  }
  /** Of what waits: as much as one slice may take, or all of it. */
  const slice = (ms: number) => {
    const most = ms === Number.POSITIVE_INFINITY ? ms : SLICE_NODES
    const till = performance.now() + ms
    const adds: Array<typeof DomAdd.Type> = []
    let at = 0
    for (; at < waiting.length && (at === 0 || performance.now() < till); at += 1) {
      const node = waiting[at]
      const parent = node?.parentNode ?? null
      const parent_id = parent === null ? undefined : ids.get(parent)
      // Gone since, or sent since with what it was moved into.
      if (node === undefined || parent === null || parent_id === undefined || !node.isConnected || ids.get(node) !== undefined || hides(parent)) continue
      try {
        const sent = seen_first(most, () => sent_whole(node, parent, masks(parent)))
        if (sent !== null) adds.push(add_of(node, parent, parent_id, sent, NO_ELEMENTS))
      } catch (cause) {
        // One that cannot be read is passed over, as if it were never sent: the rest of the page is.
        forget(node)
        options.missed?.(cause)
      }
    }
    waiting.splice(0, at)
    const { state } = parts
    const as_of = state._tag === 'Same' ? state.at : now()
    if (adds.length > 0) incremental({ source: DOM_SOURCE.Mutation, removes: [], adds, texts: [], attributes: [] }, as_of)
  }
  /** What waits of the picture, sent slice by slice for as long as any does. */
  const parts = start(Parts, {
    start: { _tag: 'Whole' },
    work: {
      slices: (_slices, answer) => {
        const next = () =>
          idle((ms) =>
            quietly(() => {
              slice(ms)
              if (waiting.length > 0) {
                call_off = next()
                return
              }
              answer({ _tag: 'Said' })
              options.whole?.()
            }),
          )
        let call_off = next()
        return () => call_off()
      },
    },
  })

  /** How high the page is, as a heatmap needs it (`../heat`): where a tap was, of how much. */
  const page_height = () => document.documentElement.scrollHeight
  const picture = () => {
    const at = now()
    emit({ type: DOM_EVENT.Meta, data: { href: location.href, width: innerWidth, height: innerHeight, page: page_height() }, timestamp: at })
    const initialOffset = { left: scrollX, top: scrollY }
    const node = seen_first(FIRST_NODES, document_node)
    const taken = now()
    emit({ type: DOM_EVENT.FullSnapshot, data: { node, initialOffset }, timestamp: taken })
    if (waiting.length > 0) parts.send({ _tag: 'Cut', at: taken })
  }

  /* ── The styles a script adopted ───────────────────────────────────────── */

  const own_adopted = accessor(Document.prototype, 'adoptedStyleSheets')
  const adopted_now = (): ReadonlyArray<CSSStyleSheet> =>
    own_adopted?.own.get === undefined ? [] : own_adopted.own.get.call(document)
  /** The `<style>` of the wire's own the adopted styles are drawn with, its text, and the sheets it was made of. */
  const adopted = {
    element: document.createElement('style'),
    text: document.createTextNode(''),
    css: '',
    sheets: new Array<CSSStyleSheet>(),
    /** Those whose rules a script reached for, and may hold still. */
    reached: new WeakSet<CSSStyleSheet>(),
  }
  const adopted_css = (sheets: ReadonlyArray<CSSStyleSheet>): string => {
    adopted.sheets = [...sheets]
    return sheets.map((sheet) => sheet_text(sheet, document.baseURI) ?? '').join('')
  }
  function adopted_node(): TDomNode {
    adopted.css = adopted_css(adopted_now())
    return {
      type: DOM_NODE.Element,
      id: id_for(adopted.element),
      tagName: 'style',
      attributes: { 'data-rp-adopted': '' },
      childNodes: [{ type: DOM_NODE.Text, id: id_for(adopted.text), textContent: adopted.css, isStyle: true }],
    }
  }
  const some_reached = (): boolean => adopted.sheets.some((sheet) => adopted.reached.has(sheet))
  /** Read again, where they may be others than before, and said if they are. */
  const adopted_read = (command: TStylesCommand) => {
    const sheets = adopted_now()
    const same = sheets.length === adopted.sheets.length && adopted.sheets.every((sheet, at) => sheet === sheets[at])
    if (same && (command._tag === 'Compare' || !(command.changed || some_reached()))) return
    const css = adopted_css(sheets)
    if (css === adopted.css) return
    adopted.css = css
    const id = ids.get(adopted.text)
    if (id !== undefined) incremental({ source: DOM_SOURCE.Mutation, texts: [{ id, value: css }], attributes: [], removes: [], adds: [] })
  }
  const styles = start(Styles, {
    start: { _tag: 'Read' },
    now: later.now ?? Date.now,
    later: wait,
    tell: adopted_read,
    work: { script: (_script, answer) => queueMicrotask(() => quietly(() => answer({ _tag: 'Done' }))) },
  })
  /** A script reached for the page's adopted styles, or for a sheet's rules. A thousand times in a row, some do: past the first, this is a look at the state. */
  const adopted_reached = () => {
    const { _tag } = styles.state
    if (_tag === 'Read' || _tag === 'Waiting') styles.send({ _tag: 'Reached' })
  }
  const adopted_touched = () => void styles.send({ _tag: 'Touched' })
  /** The page changed: a script that holds the list, or a sheet's rules, may have changed them too, and says so to nobody. */
  const adopted_again = () => {
    if (styles.state._tag !== 'Read') return
    const sheets = adopted_now()
    if (sheets.length === 0 && adopted.sheets.length === 0) return
    if (sheets.length !== adopted.sheets.length || sheets.at(-1) !== adopted.sheets.at(-1)) styles.send({ _tag: 'Reached' })
    else if (some_reached()) styles.send({ _tag: 'Changed' })
  }

  /* ── Every change ──────────────────────────────────────────────────────── */

  /** Nothing under it has an id any more: sent again, or never. */
  const forget = (node: Node) => {
    ids.delete(node)
    for (let child = node.firstChild; child !== null; child = child.nextSibling) forget(child)
  }

  const changed = (records: ReadonlyArray<MutationRecord>) => {
    const added = new Set<Node>()
    const removes: Array<typeof DomRemove.Type> = []
    /** Said gone already: a node moved twice in one change goes once. */
    const gone = new Set<number>()
    const texts = new Set<Node>()
    const set = new Map<Element, Array<string>>()
    const remove = (parentId: number, id: number) => {
      if (gone.has(id)) return
      gone.add(id)
      removes.push({ parentId, id })
    }
    for (const record of records) {
      const { target, type } = record
      if (type === 'childList') {
        const { removedNodes, addedNodes } = record
        if (removedNodes.length > 0) {
          const parent = any_panel && panels.has(target) ? undefined : ids.get(target)
          for (let at = 0; at < removedNodes.length; at += 1) {
            const node = removedNodes[at]
            if (node === undefined) continue
            added.delete(node)
            const id = parent === undefined ? undefined : ids.get(node)
            if (id !== undefined && parent !== undefined) remove(parent, id)
          }
        }
        for (let at = 0; at < addedNodes.length; at += 1) {
          const node = addedNodes[at]
          if (node !== undefined) added.add(node)
        }
      } else if (type === 'characterData') texts.add(target)
      else if (is_element(target) && record.attributeName !== null) {
        const names = set.get(target)
        if (names === undefined) set.set(target, [record.attributeName])
        else if (!names.includes(record.attributeName)) names.push(record.attributeName)
        // A link never sent that is now a stylesheet (a preload turned into one): sent as added.
        if (target.localName === 'link' && !ids.has(target) && !dropped(target, 'link')) added.add(target)
      }
    }
    const hides_in = asked_once(hides)
    const masks_in = asked_once(masks)
    // A part that is left out now and was not, or the other way: sent again whole as what it is now.
    for (const element of set.keys()) {
      if (element.matches(blocked) === (any_panel && panels.has(element))) continue
      const parent = element.parentNode
      const id = ids.get(element)
      const parent_id = parent === null ? undefined : ids.get(parent)
      if (id === undefined || parent_id === undefined || !element.isConnected || hides_in(parent)) continue
      remove(parent_id, id)
      panels.delete(element)
      forget(element)
      added.add(element)
    }
    /** Is what stands in `parent` being added whole, with it or with what holds it? */
    const adds_in = asked_once((parent) => {
      for (let at = parent; at !== null; at = at.parentNode) if (added.has(at)) return true
      return false
    })
    /** Is a change to this node said by itself: on the page, sent before, not in a part left out? */
    const said_alone = (node: Node): boolean =>
      node.isConnected && !hides_in(node.parentNode) && (added.size === 0 || !(added.has(node) || adds_in(node.parentNode)))

    const adds: Array<typeof DomAdd.Type> = []
    if (added.size > 0) {
      // The topmost of what was added.
      const tops = new Set<Node>()
      for (const node of added) if (node.isConnected && !adds_in(node.parentNode) && !hides_in(node.parentNode)) tops.add(node)
      const put = (node: Node) => {
        const parent = node.parentNode
        const parent_id = parent === null ? undefined : ids.get(parent)
        if (parent === null || parent_id === undefined) return
        const sent = sent_whole(node, parent, masks_in(parent))
        if (sent !== null) adds.push(add_of(node, parent, parent_id, sent, tops))
      }
      // Of nodes side by side the last first: each one's next sibling is then sent before it, so a player
      // can always put it in place. Along the siblings, which is quicker than asking the page for an order.
      for (const top of tops) {
        let last = top
        for (let next = top.nextSibling; next !== null && tops.has(next); next = next.nextSibling) last = next
        for (let at: Node | null = last; at !== null && tops.delete(at); at = at.previousSibling) put(at)
      }
    }
    const text_changes: Array<{ readonly id: number; readonly value: string }> = []
    for (const node of texts) {
      const id = ids.get(node)
      if (id === undefined || !said_alone(node)) continue
      const text = node.nodeValue ?? ''
      const parent = node.parentNode
      text_changes.push({ id, value: is_style(parent) ? css_whole(text, document.baseURI) : masked(text, masks_in(parent)) })
    }
    const attribute_changes: Array<{ readonly id: number; readonly attributes: Record<string, TDomAttribute> }> = []
    for (const [element, names] of set) {
      const id = ids.get(element)
      if (id === undefined || !said_alone(element)) continue
      const is_panel = any_panel && panels.has(element)
      const own = masks_in(element.parentNode) || element.matches(personal)
      const attributes: Record<string, TDomAttribute> = {}
      let any = false
      for (const name of names) {
        // A left-out part: only its class, so a player keeps it drawn as one.
        if (is_panel && name !== 'class') continue
        const value = element.getAttribute(name)
        const sent = attribute(element, name, value ?? '', own)
        if (sent === undefined) continue
        attributes[name] = value === null ? null : sent
        any = true
      }
      if (element instanceof HTMLDialogElement && names.includes('open')) {
        attributes['rr_open_mode'] = element.open ? (matches(element, ':modal') ? 'modal' : 'non-modal') : null
        any = true
      }
      if (any) attribute_changes.push({ id, attributes })
    }
    adopted_again()
    if (removes.length + adds.length + text_changes.length + attribute_changes.length === 0) return
    // What waits of the picture is of a page that has changed: from now on, of the moment it is sent.
    parts.send({ _tag: 'Changed' })
    incremental({ source: DOM_SOURCE.Mutation, removes, adds, texts: text_changes, attributes: attribute_changes })
  }
  const observer = new MutationObserver((records) => quietly(() => changed(records)))
  /** What changed before now, told first. */
  const caught_up = () => {
    const records = observer.takeRecords()
    if (records.length > 0) changed(records)
  }

  /* ── A field, a person's or a script's ─────────────────────────────────── */

  const input = (field: TField) => {
    if (holds_value(field)) held.add(field)
    const id = ids.get(field)
    if (id === undefined || unsent(field)) return
    // A box ticked or not: whether it is, and nothing else of it.
    const box = is_input(field) && TICKED.has(field.type) ? field : null
    const text = box === null ? field_value(field, masks(field)) : ''
    const state = box === null ? text : String(box.checked)
    if (last_input.get(field) === state) return
    last_input.set(field, state)
    incremental({ source: DOM_SOURCE.Input, id, text, isChecked: box === null ? false : box.checked })
    // A radio ticked unticks the rest of its group, which says nothing of it.
    if (box !== null && box.type === 'radio' && box.checked && box.name !== '')
      for (const other of (box.form ?? document).querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${CSS.escape(box.name)}"]`))
        if (other !== box) input(other)
  }
  const on_input = ({ target }: Event) => {
    if (target instanceof Element && is_field(target)) input(target)
  }

  /** The fields' own setters, so a value a script sets is sent as a typed one is. */
  const hook = <T extends Node, K extends keyof T & string>(proto: T, name: K) => {
    const own = Object.getOwnPropertyDescriptor(proto, name)
    // oxlint-disable-next-line typescript/unbound-method -- the page's own setter: called as `setter.call(this, …)`, and put back as it was
    const setter = own?.set
    if (own === undefined || setter === undefined) return
    Object.defineProperty(proto, name, {
      ...own,
      set(this: T, value: T[K]) {
        const element = is_element(this) ? this : null
        if (element !== null && is_field(element) && holds_value(element)) held.add(element)
        setter.call(this, value)
        const field = element instanceof HTMLOptionElement ? element.closest<Element>('select') : element
        if (field !== null && is_field(field)) queueMicrotask(() => quietly(() => input(field)))
      },
    })
    undo.push(() => Object.defineProperty(proto, name, own))
  }

  /* ── A stylesheet changed by script, or loaded late ────────────────────── */

  /** A method of the page's own, wrapped to `say` what it did once it did it, and put back as it was on stop. */
  const hook_method = <T extends object, K extends keyof T & string>(proto: T, name: K, wrapped: (own: T[K]) => T[K]) => {
    const own = Object.getOwnPropertyDescriptor(proto, name)
    if (own === undefined || !(own.value instanceof Function)) return
    Object.defineProperty(proto, name, { ...own, value: wrapped(proto[name]) })
    undo.push(() => Object.defineProperty(proto, name, own))
  }
  const saying = <T, A extends Array<string | number | null | undefined>, R>(
    own: (this: T, ...args: A) => R,
    say: (self: T, args: A, result: R) => void,
    before?: (self: T) => void,
  ) =>
    function (this: T, ...args: A): R {
      if (before !== undefined) quietly(() => before(this))
      const result = own.apply(this, args)
      quietly(() => say(this, args, result))
      return result
    }
  /** A getter of the page's own, wrapped the same: `say` runs as the page asks. */
  const hook_getter = <T extends object>(name: string, found: ReturnType<typeof accessor>, say: (self: T) => void) => {
    if (found === undefined) return
    const { proto, own } = found
    // oxlint-disable-next-line typescript/unbound-method -- the page's own getter and setter: called as `.call(this, …)`, and put back as they were
    const { get, set } = own
    if (get === undefined) return
    const hooked: PropertyDescriptor & ThisType<T> = {
      ...own,
      get() {
        say(this)
        return get.call(this)
      },
    }
    if (set !== undefined)
      hooked.set = function (this: T, value) {
        say(this)
        set.call(this, value)
      }
    Object.defineProperty(proto, name, hooked)
    undo.push(() => Object.defineProperty(proto, name, own))
  }
  /** A rule's place: its index in its sheet, after the index of each rule that holds it. */
  const rule_path = (rule: CSSRule): Array<number> | null => {
    const path: Array<number> = []
    for (let at: CSSRule | null = rule; at !== null; at = at.parentRule) {
      const holder: CSSRule | null = at.parentRule
      const sheet = at.parentStyleSheet
      // A rule that holds rules (`@media`, `@supports`, `@layer`…) lists them; any other holds none.
      const list = holder !== null ? Reflect.get(holder, 'cssRules') : sheet === null ? undefined : rules_of(sheet)
      const index = list === undefined ? -1 : Array.prototype.indexOf.call(list, at)
      if (index < 0) return null
      path.unshift(index)
    }
    return path
  }
  /** The id of a sheet's own `<style>` or `<link>`, what changed before now said first; none for one not sent. */
  const sheet_id = (sheet: CSSStyleSheet | null): number | undefined => {
    const owner = sheet?.ownerNode ?? null
    // A sheet of no element: one a script made, and may have adopted.
    if (owner === null) {
      adopted_touched()
      return undefined
    }
    if (ids.get(owner) === undefined || unsent(owner)) return undefined
    caught_up()
    return ids.get(owner)
  }
  /**
   * Before a script changes a sheet's rules: what changed on the page until now said first. A `<style>`
   * just moved is sent whole, its rules read as they are then: read after, the new one would be in them,
   * and said again by itself.
   */
  const before_rules = (sheet: CSSStyleSheet | null) => {
    const owner = sheet?.ownerNode ?? null
    if (owner !== null && ids.has(owner)) caught_up()
  }
  const rule_added = (sheet: CSSStyleSheet, rule: string, index: number | ReadonlyArray<number>) => {
    const id = sheet_id(sheet)
    if (id === undefined) return
    if (rules_open?.id !== id) {
      rules_said()
      rules_open = { id, at: now(), adds: [] }
      queueMicrotask(rules_said)
    }
    rules_open?.adds.push({ rule, index })
  }
  const rule_removed = (sheet: CSSStyleSheet | null, index: number | ReadonlyArray<number>) => {
    const id = sheet_id(sheet)
    if (id !== undefined) incremental({ source: DOM_SOURCE.StyleSheetRule, id, removes: [{ index }] })
  }
  /** A rule's own declarations; an element's (`element.style`) are its `style` attribute, said as one. */
  const declared = ({ parentRule: rule }: CSSStyleDeclaration, change: Pick<typeof DomDeclaration.Type, 'set' | 'remove'>) => {
    const index = rule === null ? null : rule_path(rule)
    if (rule === null || index === null) return
    const id = sheet_id(rule.parentStyleSheet)
    if (id !== undefined) incremental({ source: DOM_SOURCE.StyleDeclaration, id, index, ...change })
  }
  const rule_text = (sheet: CSSStyleSheet, rule: CSSRule): string => css_whole(rule.cssText, sheet.href ?? document.baseURI)
  const before_group = ({ parentStyleSheet }: CSSGroupingRule) => before_rules(parentStyleSheet)
  const before_declared = ({ parentRule }: CSSStyleDeclaration) => {
    if (parentRule !== null) before_rules(parentRule.parentStyleSheet)
  }
  const hook_sheets = () => {
    const sheet = CSSStyleSheet.prototype
    hook_method(sheet, 'insertRule', (insert) =>
      saying(insert, (into: CSSStyleSheet, _args, index) => {
        const rule = rules_of(into)[index]
        if (rule !== undefined) rule_added(into, rule_text(into, rule), index)
      }, before_rules),
    )
    hook_method(sheet, 'deleteRule', (remove) =>
      saying(remove, (from: CSSStyleSheet, [index]) => {
        if (index !== null && index !== undefined) rule_removed(from, index)
      }, before_rules),
    )
    hook_method(sheet, 'replaceSync', (replace) => saying(replace, adopted_touched))
    hook_method(sheet, 'replace', (replace) => saying(replace, (_sheet, _args, done) => void done.then(adopted_touched, () => {})))
    hook_getter<CSSStyleSheet>('cssRules', own_rules, (reached) => {
      if (reached.ownerNode !== null) return
      adopted.reached.add(reached)
      adopted_reached()
    })
    hook_getter('adoptedStyleSheets', own_adopted, adopted_reached)
    if (!('CSSGroupingRule' in globalThis)) return
    hook_method(CSSGroupingRule.prototype, 'insertRule', (insert) =>
      saying(insert, (group: CSSGroupingRule, _args, at) => {
        const path = rule_path(group)
        const into = group.parentStyleSheet
        const rule = group.cssRules[at]
        if (path !== null && into !== null && rule !== undefined) rule_added(into, rule_text(into, rule), [...path, at])
      }, before_group),
    )
    hook_method(CSSGroupingRule.prototype, 'deleteRule', (remove) =>
      saying(remove, (group: CSSGroupingRule, [index]) => {
        const path = rule_path(group)
        if (path !== null && index !== null && index !== undefined) rule_removed(group.parentStyleSheet, [...path, index])
      }, before_group),
    )
    hook_method(CSSStyleDeclaration.prototype, 'setProperty', (set) =>
      saying(set, (declaration: CSSStyleDeclaration, [property, value, priority]) =>
        // As the browser read them (WebIDL's ToString): what a page passes may be anything.
        declared(declaration, {
          set: { property: String(property), value: value === null ? null : String(value ?? ''), priority: String(priority ?? '') },
        }),
        before_declared,
      ),
    )
    hook_method(CSSStyleDeclaration.prototype, 'removeProperty', (remove) =>
      saying(remove, (declaration: CSSStyleDeclaration, [property]) => declared(declaration, { remove: { property: String(property) } }), before_declared),
    )
  }

  const on_load = ({ target }: Event) => {
    if (!(target instanceof HTMLLinkElement) || target.sheet === null || !LINK_KEPT.test(target.rel)) return
    const id = ids.get(target)
    const css = sheet_text(target.sheet, target.href)
    if (id === undefined || css === null || link_css.get(target) === css || unsent(target)) return
    link_css.set(target, css)
    caught_up()
    attributes_said(id, { _cssText: css })
  }

  /* ── The pointer, a press, a scroll, the window ────────────────────────── */

  /** The pointer's samples not yet sent: of one source, each with its moment. */
  let moves: { readonly source: TMoveSource; readonly samples: Array<TPlace & { readonly at: number }> } | null = null
  let last_move = Number.NEGATIVE_INFINITY
  /**
   * The latest place within a sample's time: kept, as of the moment that time was up, by the next
   * move or the next send, so where the pointer came to rest is never lost. Written in place: a mouse
   * says where it is a hundred times a second, and one in six is kept.
   */
  const trail: { on: boolean; source: TMoveSource; x: number; y: number; target: EventTarget | null } = { on: false, source: DOM_SOURCE.MouseMove, x: 0, y: 0, target: null }
  const keep_move = (source: TMoveSource, x: number, y: number, target: EventTarget | null, at: number) => {
    last_move = at
    if (moves !== null && moves.source !== source) send_moves()
    moves ??= { source, samples: [] }
    moves.samples.push({ x, y, id: held_id(target), at })
  }
  const keep_trailing = (by: number) => {
    if (!trail.on) return
    trail.on = false
    const { source, x, y, target } = trail
    trail.target = null
    keep_move(source, x, y, target, Math.min(by, last_move + MOVE_SAMPLE_MS))
  }
  function send_moves(): void {
    const at = now()
    keep_trailing(at)
    const was = moves
    moves = null
    if (was === null) return
    const positions = was.samples.map((sample) => ({ x: sample.x, y: sample.y, id: sample.id, timeOffset: sample.at - at }))
    incremental({ source: was.source, positions }, at)
  }
  /** The samples go together, half a second after the first of them. */
  const send_soon = gathered(wait, MOVE_SEND_MS, send_moves)
  const moved = (source: TMoveSource, x: number, y: number, target: EventTarget | null) => {
    const at = now()
    if (at - last_move >= MOVE_SAMPLE_MS) keep_trailing(at)
    if (at - last_move >= MOVE_SAMPLE_MS) keep_move(source, x, y, target, at)
    else {
      trail.on = true
      trail.source = source
      trail.x = x
      trail.y = y
      trail.target = target
    }
    send_soon()
  }
  const on_pointer_move = (event: PointerEvent) => {
    if (event.pointerType !== 'touch') moved(DOM_SOURCE.MouseMove, event.clientX, event.clientY, event.target)
  }
  const on_touch_move = (event: TouchEvent) => {
    const touch = event.touches[0]
    if (touch !== undefined) moved(DOM_SOURCE.TouchMove, touch.clientX, touch.clientY, event.target)
  }

  const pointer_of = (event: Event) =>
    event instanceof PointerEvent
      ? event.pointerType === 'touch'
        ? DOM_POINTER.Touch
        : event.pointerType === 'pen'
          ? DOM_POINTER.Pen
          : DOM_POINTER.Mouse
      : DOM_POINTER.Mouse
  const pressed = (event: MouseEvent, type: TPress, touch: TPress) => {
    send_moves()
    const pointerType = pointer_of(event)
    incremental({
      source: DOM_SOURCE.MouseInteraction,
      type: pointerType === DOM_POINTER.Touch ? touch : type,
      id: held_id(event.target),
      x: event.clientX,
      y: event.clientY,
      pointerType,
    })
  }

  const scrolled = (target: EventTarget) => {
    const at = scrolls.get(target)
    scrolls.delete(target)
    if (at === undefined || !(target instanceof Node)) return
    const id = ids.get(target)
    if (id === undefined || unsent(target)) return
    incremental({ source: DOM_SOURCE.Scroll, id, x: at.x, y: at.y, ...(target === document ? { page: page_height() } : {}) })
  }
  const on_scroll = ({ target }: Pick<Event, 'target'>) => {
    if (!(target instanceof Node)) return
    const whole_page = target === document
    if (!whole_page && !is_element(target)) return
    const x = whole_page || !is_element(target) ? scrollX : target.scrollLeft
    const y = whole_page || !is_element(target) ? scrollY : target.scrollTop
    const waits = scrolls.get(target)
    if (waits !== undefined) {
      waits.x = x
      waits.y = y
      return
    }
    scrolled_ever.add(target)
    scrolls.set(target, { x, y })
    wait(SCROLL_MS, () => scrolled(target))
  }

  /** The window, once it rests at a size. */
  const on_resize = rested(wait, RESIZE_MS, () => incremental({ source: DOM_SOURCE.ViewportResize, width: innerWidth, height: innerHeight }))

  /** A popover shown or hidden: no attribute says so, its `toggle` does. */
  const on_toggle = ({ target }: Event) => {
    if (!(target instanceof HTMLElement) || !target.hasAttribute('popover')) return
    const id = ids.get(target)
    if (id === undefined || unsent(target)) return
    const open = matches(target, ':popover-open')
    attributes_said(id, { rr_popover_open: open ? '' : null })
    // Shown again where it had been scrolled to, which no event says.
    if (open && scrolled_ever.has(target)) on_scroll({ target })
  }

  /* ── What is drawn on a canvas ─────────────────────────────────────────── */

  /** What the recording calls a canvas: nothing for one not asked for, or in a part left out or a reader's own. */
  const canvas_id = (canvas: HTMLCanvasElement): number | undefined => {
    if (!canvas.isConnected || !canvas.matches(filmed) || hides(canvas) || masks(canvas)) return undefined
    // Put on the page just now, and not yet told.
    if (!ids.has(canvas)) caught_up()
    return ids.get(canvas)
  }
  /** Told of each canvas found; it looks for those already there itself, as it starts. */
  let found: TTaking['found'] = () => {}
  const film = late<typeof import('../canvas/take')>(
    (come) => void import('../canvas/take').then(come).catch((cause) => options.missed?.(cause)),
    ({ take_canvases }) => {
      const taking = take_canvases({
        select: filmed,
        name: canvas_id,
        say: (id, frame) => incremental({ source: DOM_SOURCE.Canvas, id, ...frame }),
        seen: options.seen ?? (() => true),
        later,
        missed: (cause) => options.missed?.(cause),
      })
      found = taking.found
      return taking.stop
    },
  )
  undo.push(film.stop)
  /** There is a canvas on the page: what records them comes, once, if the product asked for any. */
  function canvases(canvas: HTMLCanvasElement): void {
    if (filmed === '') return
    film.ask()
    found(canvas)
  }

  /* ── Start, stop ───────────────────────────────────────────────────────── */

  function listen<K extends keyof WindowEventMap>(target: Window, type: K, heard: (event: WindowEventMap[K]) => void): void
  function listen<K extends keyof DocumentEventMap>(target: Document, type: K, heard: (event: DocumentEventMap[K]) => void): void
  function listen(target: EventTarget, type: string, heard: (event: Event) => void): void {
    const at_once = { capture: true, passive: true }
    target.addEventListener(type, heard, at_once)
    undo.push(() => target.removeEventListener(type, heard, at_once))
  }

  /** Everything put on the page, taken off. */
  const off = () => {
    stopped = true
    observer.disconnect()
    panel_sizes?.disconnect()
    for (const put_back of undo) put_back()
    parts.send({ _tag: 'Said' })
    waiting.length = 0
  }
  let watching = false
  try {
    picture()
    observer.observe(document, { childList: true, subtree: true, attributes: true, characterData: true })
    hook(HTMLInputElement.prototype, 'value')
    hook(HTMLInputElement.prototype, 'checked')
    hook(HTMLTextAreaElement.prototype, 'value')
    hook(HTMLSelectElement.prototype, 'value')
    hook(HTMLSelectElement.prototype, 'selectedIndex')
    hook(HTMLOptionElement.prototype, 'selected')
    hook_sheets()
    for (const [name, type, touch] of PRESSES) listen(document, name, (event) => pressed(event, type, touch))
    listen(document, 'pointermove', on_pointer_move)
    listen(document, 'touchmove', on_touch_move)
    listen(document, 'input', on_input)
    listen(document, 'change', on_input)
    listen(document, 'scroll', on_scroll)
    listen(document, 'toggle', on_toggle)
    listen(document, 'load', on_load)
    listen(window, 'resize', on_resize)
    watching = true
  } finally {
    // A page that lets none of its own methods be wrapped, say: it keeps none that were.
    if (!watching) off()
  }

  const settle = (all: boolean) => {
    quietly(caught_up)
    if (all)
      quietly(() => {
        if (waiting.length > 0) slice(Number.POSITIVE_INFINITY)
        parts.send({ _tag: 'Said' })
        styles.send({ _tag: 'Leave' })
      })
    quietly(() => {
      send_moves()
      rules_said()
    })
  }
  return {
    settle,
    stop: () => {
      if (stopped) return
      settle(true)
      off()
    },
    custom: (tag, payload) => {
      if (!stopped) emit({ type: DOM_EVENT.Custom, data: { tag, payload }, timestamp: now() })
    },
  }
}
