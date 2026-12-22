/**
 * The DOM capture: the page as it was drawn, a picture first and then every
 * change, on the DOM format's wire (`../domain/dom.ts`, rrweb's), so the
 * player draws what the visitor saw.
 *
 * - **The picture** (a Meta event, then a full snapshot): every node the page
 *   draws with an id, every stylesheet's rules as the browser read them
 *   (`_cssText`, with their URLs whole), so the visit draws with the styles it
 *   had and not today's; where each part was scrolled; an open dialog, modal
 *   or not; a popover shown; the styles a script adopted (`document.
 *   adoptedStyleSheets`, kept as one `<style>` of the wire's own after `<body>`).
 * - **Every change after**: what was added, removed, written and set
 *   (`MutationObserver`), a field changed by a person or by a script (the
 *   fields' own setters, hooked while it records), the pointer (every 50 ms,
 *   sent each half second), a press, a tap and a click, a scroll, the window
 *   resized, a popover shown or hidden, a stylesheet's rules changed by
 *   script (`insertRule`, `deleteRule`, a rule's `setProperty`), a stylesheet
 *   loaded after it was added, the adopted styles changed.
 *
 * What it never takes:
 *
 * - **What a reader types**: every field's value is stars, a field a script
 *   filled too; a box ticked is said, nothing else of it. A button's own
 *   words are the page's.
 * - **A reader's details**: inside the product's `personal` elements, and in
 *   anything editable, every letter is a star, in the words and in every
 *   attribute that may hold them (`data-*`, `aria-*`, `alt`, `title`…);
 *   anywhere else every email and run of nine digits or more
 *   (`../domain/mask.ts`) in those; the address of a `mailto:`, `tel:` or
 *   `sms:` link whole; an option a page chose (`selected`) is not said, nor a
 *   field's value after its type made it a button.
 * - **What the product leaves out** (`blocked`, and every frame): its class
 *   and its size alone, nothing inside it, ever.
 * - **Scripts**: no `<script>`, no `on…` handler, no comment, no preload.
 *
 * A part that becomes left out later is sent again as its size, and nothing
 * in it after; a selector the browser cannot read stops the capture before it
 * starts, so nothing is ever sent unmasked. Not taken: a shadow root's inside
 * (no product draws with one).
 *
 * Entered through one `Effect.fnUntraced` ({@link capture}): what it hears
 * and waits for — the page's events, the pointer's samples, a scroll at rest,
 * the window's size — lives in its Scope, on Effect's clock, and goes as the
 * Scope closes. The work per node and per change is plain code over the browser's
 * own DOM: a guest's page pays for every byte, and every millisecond.
 */
// effect-allow-file(no-loop, no-let, no-nullish-compare): runs once per DOM node in every picture and every mutation; plain loops, counters and null checks over the browser's own nodes, inside one Effect.fnUntraced (docs/effect-rules.md, hot paths)
// @effect-diagnostics preferEffectArray:off preferEffectRecord:off preferEffectString:off the same work, per node, attribute and change
import * as Context from 'effect/Context'
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Scope from 'effect/Scope'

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
import { masked_text, stars } from '../domain/mask'
import type { DomAdd, DomCustom, DomDeclaration, DomIncremental, DomMoves, DomPosition, DomRemove, DomSheetRule } from './shapes'
import { from_page, hearing, rested, selectors, type TLater } from './tab'

/** What a capture is given. */
export type TCaptureOptions = {
  /** Each event as it is made. */
  readonly emit: (event: TDomEvent) => void
  /** Elements whose every letter is masked (`ReplayMask.personal`); anything editable is added. */
  readonly personal: string
  /** Elements left out whole (`ReplayMask.blocked`); every frame is added. */
  readonly blocked: string
  /** The clock. */
  readonly now: () => number
}

/** What a custom event carries: a mark of the visit's story, or the page alive (`DomCustom`). */
export type TCustomPayload = (typeof DomCustom.Type)['payload']

/** A capture running: stop it, or add a custom event to it (the story's marks, the page alive). */
export type TCapture = {
  readonly stop: () => void
  readonly custom: (tag: string, payload: TCustomPayload) => void
}

/**
 * The page could not be captured, and nothing of it was: a selector of the product's that the browser
 * cannot read, most likely.
 */
// @effect-diagnostics-next-line preferSchemaTaggedError:off Schema is 14.9 kB gzipped of a guest's page; this chunk carries none (test/browser.test.ts)
export class ErrorReplayCapture extends Data.TaggedError('ErrorReplayCapture')<{
  readonly personal: string
  readonly blocked: string
  // effect-allow(no-unknown): whatever the browser threw, carried to the log and never read
  readonly cause: unknown
}> {}

/** A change after the picture (`DomIncremental`), and what a pointer's sample is of. */
type TIncremental = typeof DomIncremental.Type
type TMoveSource = (typeof DomMoves.Type)['source']
/** Where the pointer was, on which node. */
type TPlace = Omit<typeof DomPosition.Type, 'timeOffset'>

/** How often the pointer is sampled, and its samples sent. */
const MOVE_SAMPLE_MS = 50
const MOVE_SEND_MS = 500
/** A scroll, a resize: at most one each this often, the last kept. */
const SCROLL_MS = 100
const RESIZE_MS = 200
/** How often the adopted styles are read for a change: a script sets them without a mutation. */
const ADOPTED_MS = 100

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

/** An address against its base, or nothing when the browser cannot read it as one. */
const url_whole = Option.liftThrowable((url: string, base: string) => new URL(url, base).href)

/** An address made whole against `base`; one that is not an address of a page is left. */
const whole = (url: string, base: string): string => {
  const trimmed = url.trim()
  if (trimmed === '' || /^(?:data|blob|javascript|mailto|tel|sms|about):|^#/i.test(trimmed)) return url
  return Option.getOrElse(url_whole(trimmed, base), () => url)
}

/** Every `url(…)` in a stylesheet's text, whole against its own address. */
export const css_whole = (css: string, base: string): string =>
  css.replace(/url\(\s*(['"]?)([^'")]*?)\1\s*\)/gi, (all, quote: string, url: string) =>
    /^(?:data:|#)/i.test(url) ? all : `url(${quote}${whole(url, base)}${quote})`,
  )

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

/** A stylesheet's rules as the browser read them, an `@import` in place: it throws where it cannot read them. */
const read_sheet = (sheet: CSSStyleSheet, base: string): string => {
  const rules = sheet.cssRules
  const imports = Predicate.hasProperty(globalThis, 'CSSImportRule')
  let text = ''
  for (const rule of rules) {
    const imported = imports && rule instanceof CSSImportRule ? rule.styleSheet : null
    text +=
      imported === null
        ? rule.cssText
        : Option.getOrElse(sheet_text(imported, imported.href ?? base), () => rule.cssText)
  }
  return css_whole(text, sheet.href ?? base)
}

/** A stylesheet's rules as the browser read them, an `@import` in place, or nothing when they cannot be read. */
export const sheet_text: (sheet: CSSStyleSheet, base: string) => Option.Option<string> =
  Option.liftThrowable(read_sheet)

/** Does it match a state this browser may not know (`:modal`, `:popover-open`)? Never a product's selector. */
const try_matches = Option.liftThrowable((element: Element, selector: string) => element.matches(selector))
const matches = (element: Element, selector: string): boolean =>
  Option.getOrElse(try_matches(element, selector), () => false)

/**
 * A document, a doctype, by the kind of node the DOM says it is: its `nodeType`, which holds in every
 * window, where a class (`instanceof Document`) is the class of one window alone.
 */
const is_document = (node: Node): node is Document => node.nodeType === Node.DOCUMENT_NODE
const is_doctype = (node: Node): node is DocumentType => node.nodeType === Node.DOCUMENT_TYPE_NODE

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

/**
 * The page watched: its picture now, and its changes as the DOM tells them (a
 * `MutationObserver`, the fields' and stylesheets' own methods) until `stop`;
 * what its events say, and its beats, for {@link capture} to hear and keep.
 */
const watch = (options: TCaptureOptions, later: TLater) => {
  const { emit, now } = options
  const personal = selectors([options.personal, '[contenteditable]:not([contenteditable="false"])'])
  const blocked = selectors(['iframe, frame, object, embed', options.blocked])
  // A selector the browser cannot read throws here, and nothing is captured: never a page sent unmasked.
  for (const selector of [personal, blocked]) document.createDocumentFragment().querySelector(selector)
  const mask = masked_text(personal)
  const is_blocked = (element: Element): boolean => element.matches(blocked)

  /** Each node sent, by its id; a node never sent has none. */
  const ids = new WeakMap<Node, number>()
  /** The parts left out: sent as a size, never what is in them. */
  const panels = new WeakSet<Node>()
  /** The rules each `<link>` was sent with: one that loads after it was sent says its rules then. */
  const link_css = new WeakMap<Node, string>()
  let next_id = 1
  const id_for = (node: Node): number => {
    const had = ids.get(node)
    if (had !== undefined) return had
    const id = next_id
    next_id += 1
    ids.set(node, id)
    return id
  }
  /** The id of the node, or of the nearest one sent that holds it: where a tap inside a left-out part fell. */
  const held_id = (target: EventTarget | null): number => {
    for (let node = target instanceof Node ? target : null; node !== null; node = node.parentNode) {
      const id = ids.get(node)
      if (id !== undefined) return id
    }
    return -1
  }
  const base = () => document.baseURI

  const incremental = (data: TIncremental, timestamp = now()) =>
    emit({ type: DOM_EVENT.IncrementalSnapshot, data, timestamp })

  /* ── A field's value, as it may be sent ───────────────────────────────── */

  type TField = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
  const is_field = <A>(node: A): node is A & TField =>
    node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement
  /** Fields that held a reader's value: a type changed to a button later copies it into `value`. */
  const held = new WeakSet<Node>()
  const holds_value = (field: TField): boolean => !(field instanceof HTMLInputElement && PAGE_VALUE.has(field.type))
  const field_value = (field: TField): string =>
    holds_value(field) || held.has(field) ? stars(field.value) : mask(field.value, field)

  /* ── An attribute, as it may be sent ──────────────────────────────────── */

  const attribute = (element: Element, name: string, value: string): TDomAttribute | undefined => {
    if (name.startsWith('on')) return undefined
    if (name === 'srcset') return srcset_whole(value, base())
    if (name === 'style') return css_whole(value, base())
    if (ADDRESS.has(name)) {
      // A contact's address, however it is written (`mailto:jane%40…`): the scheme alone is said.
      const contact = /^(\s*(?:mailto|tel|sms|callto):)([\s\S]*)$/i.exec(value)
      return contact === null ? whole(value, base()) : `${contact[1]}${stars(contact[2] ?? '')}`
    }
    if (name === 'value' && is_field(element)) return field_value(element)
    // The option the page chose for a reader (a form filled before): not said, as a field's value is not.
    if (name === 'selected' && element instanceof HTMLOptionElement) return undefined
    // Words a person may read, or a state that may hold them: every letter in a personal part, a contact anywhere.
    if (WORDY.has(name) || name === 'value' || name === 'content' || name.startsWith('data-') || name.startsWith('aria-'))
      return mask(value, element)
    return value
  }

  /* ── The picture ───────────────────────────────────────────────────────── */

  /** Is this a node the wire never carries? */
  const dropped = (node: Node): boolean => {
    if (node.nodeType === Node.COMMENT_NODE || node.nodeType === Node.PROCESSING_INSTRUCTION_NODE) return true
    if (node.nodeType === Node.TEXT_NODE)
      return node.parentNode instanceof HTMLHeadElement && (node.textContent ?? '').trim() === ''
    if (!(node instanceof Element)) return false
    const tag = node.localName
    if (DROPPED.has(tag)) return true
    if (tag === 'link') return !LINK_KEPT.test(node.getAttribute('rel') ?? '')
    if (tag === 'meta') return node.hasAttribute('charset') ? false : !META_KEPT.has(node.getAttribute('name') ?? '')
    return false
  }

  /** A left-out part: its class and its size alone. */
  const panel = (element: Element): TDomNode => {
    panels.add(element)
    const box = element.getBoundingClientRect()
    const cls = element.getAttribute('class')
    return {
      type: DOM_NODE.Element,
      id: id_for(element),
      tagName: element.localName,
      attributes: {
        ...(cls === null ? {} : { class: cls }),
        rr_width: `${box.width}px`,
        rr_height: `${box.height}px`,
      },
      childNodes: [],
    }
  }

  const element_node = (element: Element): TDomNode => {
    if (is_blocked(element)) return panel(element)
    const tag = element.localName
    const svg = element.namespaceURI === SVG
    const attributes: Record<string, TDomAttribute> = {}
    for (const { name, value } of element.attributes) {
      const sent = attribute(element, name, value)
      if (sent !== undefined) attributes[name] = sent
    }
    let styled = false
    if (element instanceof HTMLLinkElement && element.sheet !== null) {
      const css = sheet_text(element.sheet, element.href)
      if (Option.isSome(css)) {
        delete attributes['rel']
        delete attributes['href']
        attributes['_cssText'] = css.value
        link_css.set(element, css.value)
      }
    }
    if (element instanceof HTMLStyleElement && element.sheet !== null && element.childNodes.length <= 1) {
      const css = sheet_text(element.sheet, base())
      if (Option.isSome(css)) {
        attributes['_cssText'] = css.value
        styled = true
      }
    }
    if (is_field(element)) {
      if (holds_value(element)) held.add(element)
      attributes['value'] = field_value(element)
      if (element instanceof HTMLInputElement && TICKED.has(element.type)) {
        if (element.checked) attributes['checked'] = ''
        else delete attributes['checked']
      }
    }
    if (element.scrollLeft !== 0) attributes['rr_scrollLeft'] = element.scrollLeft
    if (element.scrollTop !== 0) attributes['rr_scrollTop'] = element.scrollTop
    if (element instanceof HTMLDialogElement && element.open)
      attributes['rr_open_mode'] = matches(element, ':modal') ? 'modal' : 'non-modal'
    if (element.hasAttribute('popover') && matches(element, ':popover-open')) attributes['rr_popover_open'] = ''
    const children: Array<TDomNode> = []
    if (!(element instanceof HTMLTextAreaElement)) {
      for (const child of element.childNodes) {
        const sent = serialize(child)
        if (sent === null) continue
        // A style's rules came whole in `_cssText`: its text goes empty, kept so a later change to it lands.
        children.push(styled && sent.type === DOM_NODE.Text ? { ...sent, textContent: '' } : sent)
      }
    }
    if (element === document.documentElement) children.push(adopted_node())
    return {
      type: DOM_NODE.Element,
      id: id_for(element),
      tagName: tag,
      attributes,
      childNodes: children,
      ...(svg ? { isSVG: true as const } : {}),
    }
  }

  /** Any node as the wire carries it, or nothing when it is never sent. */
  function serialize(node: Node): TDomNode | null {
    if (dropped(node)) return null
    if (is_document(node)) {
      const children = [...node.childNodes].map(serialize).filter((one) => one !== null)
      return {
        type: DOM_NODE.Document,
        id: id_for(node),
        childNodes: children,
        ...(node.compatMode === 'CSS1Compat' ? {} : { compatMode: node.compatMode }),
      }
    }
    if (is_doctype(node))
      return { type: DOM_NODE.DocumentType, id: id_for(node), name: node.name, publicId: node.publicId, systemId: node.systemId }
    if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE) {
      const parent = node.parentElement
      if (parent instanceof HTMLStyleElement)
        return { type: DOM_NODE.Text, id: id_for(node), textContent: css_whole(node.textContent ?? '', base()), isStyle: true }
      return { type: DOM_NODE.Text, id: id_for(node), textContent: mask(node.textContent ?? '', parent) }
    }
    if (node instanceof Element) return element_node(node)
    return null
  }

  /* ── The styles a script adopted ───────────────────────────────────────── */

  /** The `<style>` of the wire's own the adopted styles are drawn with, and its text. */
  const adopted = { element: document.createElement('style'), text: document.createTextNode(''), css: '' }
  const adopted_css = (): string => {
    // Read ten times a second, and most pages adopt none; a browser that cannot has no list.
    const sheets = Predicate.hasProperty(document, 'adoptedStyleSheets') ? document.adoptedStyleSheets : []
    if (sheets.length === 0) return ''
    return sheets.map((sheet) => Option.getOrElse(sheet_text(sheet, base()), () => '')).join('')
  }
  function adopted_node(): TDomNode {
    adopted.css = adopted_css()
    return {
      type: DOM_NODE.Element,
      id: id_for(adopted.element),
      tagName: 'style',
      attributes: { 'data-rp-adopted': '' },
      childNodes: [{ type: DOM_NODE.Text, id: id_for(adopted.text), textContent: adopted.css, isStyle: true }],
    }
  }
  const adopted_changed = () => {
    const css = adopted_css()
    if (css === adopted.css) return
    adopted.css = css
    const id = ids.get(adopted.text)
    if (id !== undefined)
      incremental({ source: DOM_SOURCE.Mutation, texts: [{ id, value: css }], attributes: [], removes: [], adds: [] })
  }

  const picture = () => {
    emit({ type: DOM_EVENT.Meta, data: { href: location.href, width: innerWidth, height: innerHeight }, timestamp: now() })
    emit({
      type: DOM_EVENT.FullSnapshot,
      data: { node: serialize(document), initialOffset: { left: scrollX, top: scrollY } },
      timestamp: now(),
    })
  }

  /* ── Every change ──────────────────────────────────────────────────────── */

  /** Is the node inside a part left out (sent as one, or one now), or inside a field's own text? */
  const unsent = (node: Node): boolean => {
    for (let at = node.parentNode; at !== null; at = at.parentNode)
      if (panels.has(at) || at instanceof HTMLTextAreaElement) return true
    const holder = node.parentElement
    return holder !== null && holder.closest(blocked) !== null
  }

  const changed = (records: ReadonlyArray<MutationRecord>) => {
    const added = new Set<Node>()
    const removes: Array<typeof DomRemove.Type> = []
    const texts = new Set<Node>()
    const set = new Map<Element, Set<string>>()
    for (const record of records) {
      if (record.type === 'childList') {
        const parent = ids.get(record.target)
        for (const node of record.removedNodes) {
          added.delete(node)
          const id = ids.get(node)
          if (id !== undefined && parent !== undefined && !panels.has(record.target)) removes.push({ parentId: parent, id })
        }
        for (const node of record.addedNodes) added.add(node)
      } else if (record.type === 'characterData') texts.add(record.target)
      else if (record.type === 'attributes' && record.target instanceof Element && record.attributeName !== null) {
        const names = set.get(record.target) ?? new Set<string>()
        names.add(record.attributeName)
        set.set(record.target, names)
        // A link never sent that is now a stylesheet (a preload turned into one): sent as added.
        if (record.target instanceof HTMLLinkElement && !ids.has(record.target) && !dropped(record.target)) added.add(record.target)
      }
    }
    // A part that is left out now and was not, or the other way: sent again whole as what it is now.
    for (const element of set.keys()) {
      const id = ids.get(element)
      const parent_id = element.parentNode === null ? undefined : ids.get(element.parentNode)
      if (id === undefined || parent_id === undefined || !element.isConnected || unsent(element)) continue
      if (is_blocked(element) === panels.has(element)) continue
      removes.push({ parentId: parent_id, id })
      panels.delete(element)
      ids.delete(element)
      added.add(element)
    }
    /** Is any of its holders being added whole? */
    const in_added = (node: Node): boolean => {
      for (let at = node.parentNode; at !== null; at = at.parentNode) if (added.has(at)) return true
      return false
    }
    // The topmost of what was added, last on the page first: each one's next sibling is then sent
    // before it, so a player can always put it in place.
    const tops = [...added]
      .filter((node) => node.isConnected && !in_added(node) && !unsent(node) && node.parentNode !== null)
      .sort((a, b) => ((a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) === 0 ? -1 : 1))
    const adds: Array<typeof DomAdd.Type> = []
    for (const node of tops) {
      const parent = node.parentNode
      const parent_id = parent === null ? undefined : ids.get(parent)
      if (parent === null || parent_id === undefined || panels.has(parent)) continue
      const sent = serialize(node)
      if (sent === null) continue
      let next: Node | null = node.nextSibling
      while (next !== null && ids.get(next) === undefined) next = next.nextSibling
      // The adopted styles' own `<style>` stays last on the page: what follows it is put before it.
      if (next === null && parent === document.documentElement) next = adopted.element
      adds.push({ parentId: parent_id, nextId: next === null ? null : (ids.get(next) ?? null), node: sent })
    }
    const text_changes = [...texts].flatMap((node) => {
      const id = ids.get(node)
      if (id === undefined || !node.isConnected || in_added(node) || added.has(node) || unsent(node)) return []
      const parent = node.parentElement
      const value =
        parent instanceof HTMLStyleElement ? css_whole(node.textContent ?? '', base()) : mask(node.textContent ?? '', parent)
      return [{ id, value }]
    })
    const attribute_changes = [...set].flatMap(([element, names]) => {
      const id = ids.get(element)
      if (id === undefined || !element.isConnected || in_added(element) || added.has(element) || unsent(element)) return []
      const attributes: Record<string, TDomAttribute> = {}
      for (const name of names) {
        // A left-out part: only its class, so a player keeps it drawn as one.
        if (panels.has(element) && name !== 'class') continue
        const value = element.getAttribute(name)
        if (value === null) {
          if (attribute(element, name, '') !== undefined) attributes[name] = null
          continue
        }
        const sent = attribute(element, name, value)
        if (sent !== undefined) attributes[name] = sent
      }
      if (element instanceof HTMLDialogElement && names.has('open'))
        attributes['rr_open_mode'] = element.open ? (matches(element, ':modal') ? 'modal' : 'non-modal') : null
      return Object.keys(attributes).length === 0 ? [] : [{ id, attributes }]
    })
    if (removes.length + adds.length + text_changes.length + attribute_changes.length === 0) return
    incremental({ source: DOM_SOURCE.Mutation, removes, adds, texts: text_changes, attributes: attribute_changes })
  }

  /* ── A field, a person's or a script's ─────────────────────────────────── */

  const last_input = new WeakMap<Node, string>()
  const input = (field: TField) => {
    if (holds_value(field)) held.add(field)
    const id = ids.get(field)
    if (id === undefined || unsent(field)) return
    // A box ticked or not: whether it is, and nothing else of it.
    const box = field instanceof HTMLInputElement && TICKED.has(field.type) ? field : null
    const text = box === null ? field_value(field) : ''
    const state = box === null ? text : String(box.checked)
    if (last_input.get(field) === state) return
    last_input.set(field, state)
    incremental({ source: DOM_SOURCE.Input, id, text, isChecked: box === null ? false : box.checked })
    // A radio ticked unticks the rest of its group, which says nothing of it.
    if (field instanceof HTMLInputElement && field.type === 'radio' && field.checked && field.name !== '') {
      const scope = field.form ?? document
      for (const other of scope.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${CSS.escape(field.name)}"]`))
        if (other !== field) input(other)
    }
  }
  const on_input = (event: Event) => {
    if (is_field(event.target)) input(event.target)
  }

  /** The fields' own setters, so a value a script sets is sent as a typed one is. */
  const hooked: Array<() => void> = []
  const hook = <T extends TField | HTMLOptionElement, K extends keyof T & string>(proto: T, name: K) => {
    const own = Object.getOwnPropertyDescriptor(proto, name)
    // oxlint-disable-next-line typescript/unbound-method -- the page's own setter: called as `setter.call(this, …)`, and put back as it was
    const setter = own?.set
    if (own === undefined || setter === undefined) return
    Object.defineProperty(proto, name, {
      ...own,
      set(this: T, value: T[K]) {
        if (is_field(this) && holds_value(this)) held.add(this)
        setter.call(this, value)
        const field = this instanceof HTMLOptionElement ? this.parentElement?.closest('select') : this
        if (is_field(field)) queueMicrotask(() => input(field))
      },
    })
    hooked.push(() => Object.defineProperty(proto, name, own))
  }

  /* ── A stylesheet changed by script, or loaded late ────────────────────── */

  /**
   * A method of the page's own, wrapped to `say` what it did once it did it, and put back as it was on
   * stop. A throw in `say` is the recorder's: the page's call went through.
   */
  const hook_method = <T extends object, K extends keyof T & string>(proto: T, name: K, wrapped: (own: T[K]) => T[K]) => {
    const own = Object.getOwnPropertyDescriptor(proto, name)
    if (own === undefined || !Predicate.isFunction(own.value)) return
    Object.defineProperty(proto, name, { ...own, value: wrapped(proto[name]) })
    hooked.push(() => Object.defineProperty(proto, name, own))
  }
  const saying = <T, A extends Array<string | number | null | undefined>, R>(
    own: (this: T, ...args: A) => R,
    say: (self: T, args: A, result: R) => void,
  ) => {
    const quietly = Option.liftThrowable(say)
    return function (this: T, ...args: A): R {
      const result = own.apply(this, args)
      quietly(this, args, result)
      return result
    }
  }
  /** A rule's place: its index in its sheet, after the index of each rule that holds it. */
  const rule_path = (rule: CSSRule): Array<number> | null => {
    const path: Array<number> = []
    for (let at: CSSRule | null = rule; at !== null; at = at.parentRule) {
      const holder = at.parentRule
      // A rule that holds rules (`@media`, `@supports`, `@layer`…) lists them; any other holds none.
      const list =
        holder === null
          ? at.parentStyleSheet?.cssRules
          : Predicate.hasProperty(holder, 'cssRules')
            ? holder.cssRules
            : undefined
      const index = list === undefined ? -1 : Array.prototype.indexOf.call(list, at)
      if (index < 0) return null
      path.unshift(index)
    }
    return path
  }
  /** The id of a sheet's own `<style>` or `<link>`, what changed before now said first; none for one not sent. */
  const sheet_id = (sheet: CSSStyleSheet | null): number | undefined => {
    const owner = sheet?.ownerNode ?? null
    const id = owner === null ? undefined : ids.get(owner)
    if (owner === null || id === undefined || unsent(owner)) return undefined
    changed(observer.takeRecords())
    return id
  }
  const rules_changed = (sheet: CSSStyleSheet | null, change: Pick<typeof DomSheetRule.Type, 'adds' | 'removes'>) => {
    const id = sheet_id(sheet)
    if (id !== undefined) incremental({ source: DOM_SOURCE.StyleSheetRule, id, ...change })
  }
  /** A rule's own declarations; an element's (`element.style`) are its `style` attribute, said as one. */
  const declared = ({ parentRule: rule }: CSSStyleDeclaration, change: Pick<typeof DomDeclaration.Type, 'set' | 'remove'>) => {
    const index = rule === null ? null : rule_path(rule)
    if (rule === null || index === null) return
    const id = sheet_id(rule.parentStyleSheet)
    if (id !== undefined) incremental({ source: DOM_SOURCE.StyleDeclaration, id, index, ...change })
  }
  const rule_text = (sheet: CSSStyleSheet | null, rule: CSSRule | undefined): string | null =>
    rule === undefined ? null : css_whole(rule.cssText, sheet?.href ?? base())
  const hook_sheets = () => {
    hook_method(CSSStyleSheet.prototype, 'insertRule', (insert) =>
      saying(insert, (sheet: CSSStyleSheet, _args, index) => {
        const rule = rule_text(sheet, sheet.cssRules[index])
        if (rule !== null) rules_changed(sheet, { adds: [{ rule, index }] })
      }),
    )
    hook_method(CSSStyleSheet.prototype, 'deleteRule', (remove) =>
      saying(remove, (sheet: CSSStyleSheet, [index]) => {
        if (Predicate.isNumber(index)) rules_changed(sheet, { removes: [{ index }] })
      }),
    )
    if (!Predicate.hasProperty(globalThis, 'CSSGroupingRule')) return
    hook_method(CSSGroupingRule.prototype, 'insertRule', (insert) =>
      saying(insert, (group: CSSGroupingRule, _args, at) => {
        const path = rule_path(group)
        const rule = rule_text(group.parentStyleSheet, group.cssRules[at])
        if (path !== null && rule !== null) rules_changed(group.parentStyleSheet, { adds: [{ rule, index: [...path, at] }] })
      }),
    )
    hook_method(CSSGroupingRule.prototype, 'deleteRule', (remove) =>
      saying(remove, (group: CSSGroupingRule, [index]) => {
        const path = rule_path(group)
        if (path !== null && Predicate.isNumber(index)) rules_changed(group.parentStyleSheet, { removes: [{ index: [...path, index] }] })
      }),
    )
    hook_method(CSSStyleDeclaration.prototype, 'setProperty', (set) =>
      saying(set, (declaration: CSSStyleDeclaration, [property, value, priority]) =>
        // As the browser read them (WebIDL's ToString): what a page passes may be anything.
        declared(declaration, {
          set: {
            property: String(property),
            value: value === null ? null : String(value ?? ''),
            priority: String(priority ?? ''),
          },
        }),
      ),
    )
    hook_method(CSSStyleDeclaration.prototype, 'removeProperty', (remove) =>
      saying(remove, (declaration: CSSStyleDeclaration, [property]) =>
        declared(declaration, { remove: { property: String(property) } }),
      ),
    )
  }

  const on_load = (event: Event) => {
    const link = event.target
    if (!(link instanceof HTMLLinkElement) || link.sheet === null || !LINK_KEPT.test(link.rel)) return
    const id = ids.get(link)
    const read = sheet_text(link.sheet, link.href)
    if (id === undefined || Option.isNone(read) || link_css.get(link) === read.value || unsent(link)) return
    const css = read.value
    link_css.set(link, css)
    changed(observer.takeRecords())
    incremental({ source: DOM_SOURCE.Mutation, removes: [], adds: [], texts: [], attributes: [{ id, attributes: { _cssText: css } }] })
  }

  /* ── The pointer, a press, a scroll, the window ────────────────────────── */

  /** The pointer's samples not yet sent: of one source, each with its moment. */
  let moves: { readonly source: TMoveSource; readonly samples: Array<TPlace & { readonly at: number }> } | null = null
  let last_move = Number.NEGATIVE_INFINITY
  /**
   * The latest place within a sample's time: kept, as of the moment that time was up, by the next
   * move or the next send, so where the pointer came to rest is never lost. No wait of its own:
   * a fibre for each move is script the tab pays for (scripts/bench.mjs).
   */
  let trailing: { readonly source: TMoveSource; readonly place: TPlace } | null = null
  /** The samples' send, half a second after the first of them, waits. */
  let send_waits = false
  const keep_move = (source: TMoveSource, place: TPlace, at: number) => {
    last_move = at
    if (moves !== null && moves.source !== source) send_moves()
    moves ??= { source, samples: [] }
    moves.samples.push({ ...place, at })
  }
  const keep_trailing = (by: number) => {
    const was = trailing
    trailing = null
    if (was !== null) keep_move(was.source, was.place, Math.min(by, last_move + MOVE_SAMPLE_MS))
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
  const moved = (source: TMoveSource, x: number, y: number, target: EventTarget | null) => {
    const at = now()
    const place = { x, y, id: held_id(target) }
    if (at - last_move >= MOVE_SAMPLE_MS) keep_trailing(at)
    if (at - last_move >= MOVE_SAMPLE_MS) keep_move(source, place, at)
    else trailing = { source, place }
    if (send_waits) return
    send_waits = true
    later(MOVE_SEND_MS, () => {
      send_waits = false
      send_moves()
    })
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
    incremental({
      source: DOM_SOURCE.MouseInteraction,
      type: event instanceof PointerEvent && event.pointerType === 'touch' ? touch : type,
      id: held_id(event.target),
      x: event.clientX,
      y: event.clientY,
      pointerType: pointer_of(event),
    })
  }

  /** Each part waiting to say where it came to rest. */
  const scrolls = new Set<EventTarget>()
  const scrolled = (target: EventTarget) => {
    scrolls.delete(target)
    const element = target === document ? document.scrollingElement : target instanceof Element ? target : null
    const id = target === document ? ids.get(document) : element === null ? undefined : ids.get(element)
    if (element === null || id === undefined || unsent(element)) return
    incremental({
      source: DOM_SOURCE.Scroll,
      id,
      x: target === document ? scrollX : element.scrollLeft,
      y: target === document ? scrollY : element.scrollTop,
    })
  }
  const on_scroll = (event: Event) => {
    const target = event.target
    if (target === null || scrolls.has(target)) return
    scrolls.add(target)
    later(SCROLL_MS, () => scrolled(target))
  }

  const on_resize = rested(later, RESIZE_MS, () =>
    incremental({ source: DOM_SOURCE.ViewportResize, width: innerWidth, height: innerHeight }),
  )

  /** A popover shown or hidden: no attribute says so, its `toggle` does. */
  const on_toggle = (event: Event) => {
    const element = event.target
    if (!(element instanceof HTMLElement) || !element.hasAttribute('popover')) return
    const id = ids.get(element)
    if (id === undefined || unsent(element)) return
    const open = matches(element, ':popover-open')
    incremental({
      source: DOM_SOURCE.Mutation,
      removes: [],
      adds: [],
      texts: [],
      attributes: [{ id, attributes: { rr_popover_open: open ? '' : null } }],
    })
  }

  /* ── Start, stop ───────────────────────────────────────────────────────── */

  picture()
  const observer = new MutationObserver(changed)
  observer.observe(document, { childList: true, subtree: true, attributes: true, characterData: true })
  hook(HTMLInputElement.prototype, 'value')
  hook(HTMLInputElement.prototype, 'checked')
  hook(HTMLTextAreaElement.prototype, 'value')
  hook(HTMLSelectElement.prototype, 'value')
  hook(HTMLSelectElement.prototype, 'selectedIndex')
  hook(HTMLOptionElement.prototype, 'selected')
  hook_sheets()
  // A script sets the adopted styles without a mutation: they are read.
  const adopted_timer = Predicate.hasProperty(document, 'adoptedStyleSheets')
    ? // @effect-diagnostics-next-line globalTimers:off ten beats a second for as long as the page lives: a fibre's are 12 ms more script in the bench's visit, a fifth of it (scripts/bench.mjs)
      setInterval(adopted_changed, ADOPTED_MS)
    : undefined
  let stopped = false

  return {
    /** What the page's events go to, as {@link capture} hears them. */
    heard: { send_moves, pressed, on_pointer_move, on_touch_move, on_input, on_scroll, on_toggle, on_load, on_resize },
    stop: () => {
      if (stopped) return
      stopped = true
      changed(observer.takeRecords())
      observer.disconnect()
      clearInterval(adopted_timer)
      send_moves()
      for (const undo of hooked) undo()
    },
    custom: (tag: string, payload: TCustomPayload) => {
      if (!stopped) emit({ type: DOM_EVENT.Custom, data: { tag, payload }, timestamp: now() })
    },
  }
}

/**
 * Capture this page for as long as the Scope lives: its picture now, its
 * changes after, and its events heard — the pointer, a press, a tap, a field,
 * a scroll, the window — each listener, wait and beat in the Scope. A selector
 * the browser cannot read fails it before it takes anything: never a page sent
 * unmasked.
 */
export const capture = Effect.fnUntraced(function* (options: TCaptureOptions) {
  const { later } = yield* from_page()
  const watched = yield* Effect.acquireRelease(
    Effect.try({
      try: () => watch(options, later),
      catch: (cause) => new ErrorReplayCapture({ personal: options.personal, blocked: options.blocked, cause }),
    }),
    (page) => Effect.sync(page.stop),
  )
  const { heard } = watched
  yield* hearing((listen) => {
    // Where the pointer was, before the recorder's own listeners send a page going away its last chunk.
    listen(window, 'pagehide', heard.send_moves, { capture: true })
    listen(document, 'visibilitychange', heard.send_moves, { capture: true })
    const at_once = { capture: true, passive: true } as const
    for (const [name, type, touch] of PRESSES) listen(document, name, (event) => heard.pressed(event, type, touch), at_once)
    listen(document, 'pointermove', heard.on_pointer_move, at_once)
    listen(document, 'touchmove', heard.on_touch_move, at_once)
    listen(document, ['input', 'change'], heard.on_input, at_once)
    listen(document, 'scroll', heard.on_scroll, at_once)
    listen(document, 'toggle', heard.on_toggle, at_once)
    listen(document, 'load', heard.on_load, at_once)
    listen(window, 'resize', heard.on_resize, at_once)
  })
  return { custom: watched.custom }
})

/**
 * The capture as a plain call, for what holds no Effect of its own (a test):
 * on the default clock, in a Scope of its own, which `stop` closes. Throws,
 * capturing nothing, on a selector the browser cannot read.
 */
export const capture_dom = (options: TCaptureOptions): TCapture => {
  const scope = Scope.makeUnsafe()
  // effect-allow(no-run): the edge — capture_dom is how code holding no Effect (test/dom.test.ts) starts and stops a capture, its one runner
  const run = Effect.runSyncWith(Context.empty())
  const { custom } = run(capture(options).pipe(Scope.provide(scope)))
  return { stop: () => run(Scope.close(scope, Exit.void)), custom }
}
