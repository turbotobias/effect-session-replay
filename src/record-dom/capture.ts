/**
 * The core's own DOM capture (v0.6.0), in place of `@rrweb/record`: the page
 * as it was drawn, a picture first and then every change, on the DOM format's
 * wire (`../domain/dom.ts`), so the core's player draws what the visitor saw,
 * a bug that cannot be made again included.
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
 * What it never takes, as `@rrweb/record` was asked before it:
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
 * Plain functions over the browser's DOM, no Effect: the recorder
 * (`./index.ts`) owns its life, and a guest's page pays for every byte.
 */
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

/** A capture running: stop it, or add a custom event to it (the story's marks, the page alive). */
export type TCapture = {
  readonly stop: () => void
  readonly custom: (tag: string, payload: unknown) => void
}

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

/** An address made whole against `base`; one that is not an address of a page is left. */
const whole = (url: string, base: string): string => {
  const trimmed = url.trim()
  if (trimmed === '' || /^(?:data|blob|javascript|mailto|tel|sms|about):|^#/i.test(trimmed)) return url
  try {
    return new URL(trimmed, base).href
  } catch {
    return url
  }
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

/** A stylesheet's rules as the browser read them, an `@import` in place, or nothing when they cannot be read. */
export const sheet_text = (sheet: CSSStyleSheet, base: string): string | null => {
  try {
    const rules = sheet.cssRules
    let text = ''
    for (const rule of rules) {
      const imported = typeof CSSImportRule !== 'undefined' && rule instanceof CSSImportRule ? rule.styleSheet : null
      text += imported === null ? rule.cssText : (sheet_text(imported, imported.href ?? base) ?? rule.cssText)
    }
    return css_whole(text, sheet.href ?? base)
  } catch {
    return null
  }
}

/** Does it match a state this browser may not know (`:modal`, `:popover-open`)? Never a product's selector. */
const matches = (element: Element, selector: string): boolean => {
  try {
    return element.matches(selector)
  } catch {
    return false
  }
}

/** Start capturing this page: its picture now, its changes until `stop`. */
export const capture_dom = (options: TCaptureOptions): TCapture => {
  const { emit, now } = options
  const personal = [options.personal, '[contenteditable]:not([contenteditable="false"])'].filter((s) => s !== '').join(', ')
  const blocked = ['iframe', 'frame', 'object', 'embed', options.blocked].filter((s) => s !== '').join(', ')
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

  const incremental = (data: Record<string, unknown>, timestamp = now()) =>
    emit({ type: DOM_EVENT.IncrementalSnapshot, data, timestamp })

  /* ── A field's value, as it may be sent ───────────────────────────────── */

  type TField = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
  const is_field = (node: unknown): node is TField =>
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
      if (css !== null) {
        delete attributes['rel']
        delete attributes['href']
        attributes['_cssText'] = css
        link_css.set(element, css)
      }
    }
    if (element instanceof HTMLStyleElement && element.sheet !== null && element.childNodes.length <= 1) {
      const css = sheet_text(element.sheet, base())
      if (css !== null) {
        attributes['_cssText'] = css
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
    if (node.nodeType === Node.DOCUMENT_NODE) {
      const doc = node as Document
      const children = [...doc.childNodes].map(serialize).filter((one): one is TDomNode => one !== null)
      return {
        type: DOM_NODE.Document,
        id: id_for(doc),
        childNodes: children,
        ...(doc.compatMode === 'CSS1Compat' ? {} : { compatMode: doc.compatMode }),
      }
    }
    if (node.nodeType === Node.DOCUMENT_TYPE_NODE) {
      const type = node as DocumentType
      return { type: DOM_NODE.DocumentType, id: id_for(type), name: type.name, publicId: type.publicId, systemId: type.systemId }
    }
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
    const sheets = document.adoptedStyleSheets as ReadonlyArray<CSSStyleSheet> | undefined
    if (sheets === undefined || sheets.length === 0) return ''
    return sheets.map((sheet) => sheet_text(sheet, base()) ?? '').join('')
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
    const removes: Array<{ readonly parentId: number; readonly id: number }> = []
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
      .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : -1))
    const adds: Array<{ readonly parentId: number; readonly nextId: number | null; readonly node: TDomNode }> = []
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
    const ticked = field instanceof HTMLInputElement && TICKED.has(field.type)
    const text = ticked ? '' : field_value(field)
    const state = ticked ? String((field as HTMLInputElement).checked) : text
    if (last_input.get(field) === state) return
    last_input.set(field, state)
    incremental({ source: DOM_SOURCE.Input, id, text, isChecked: ticked ? (field as HTMLInputElement).checked : false })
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
  const hook = (proto: object, name: string) => {
    const own = Object.getOwnPropertyDescriptor(proto, name)
    // oxlint-disable-next-line typescript/unbound-method -- the page's own setter: called as `setter.call(this, …)`, and put back as it was
    const setter = own?.set
    if (own === undefined || setter === undefined) return
    Object.defineProperty(proto, name, {
      ...own,
      set(this: TField | HTMLOptionElement, value: unknown) {
        if (is_field(this) && holds_value(this)) held.add(this)
        setter.call(this, value)
        const field = this instanceof HTMLOptionElement ? this.parentElement?.closest('select') : this
        if (is_field(field)) queueMicrotask(() => input(field))
      },
    })
    hooked.push(() => Object.defineProperty(proto, name, own))
  }

  /* ── A stylesheet changed by script, or loaded late ────────────────────── */

  /** A method of the page's own, wrapped to say what it did after it did it. */
  const hook_method = (proto: object, name: string, after: (self: unknown, args: ReadonlyArray<unknown>, result: unknown) => void) => {
    const own = Object.getOwnPropertyDescriptor(proto, name)
    const original: unknown = own?.value
    if (own === undefined || typeof original !== 'function') return
    Object.defineProperty(proto, name, {
      ...own,
      value(this: unknown, ...args: Array<unknown>) {
        const result: unknown = original.apply(this, args)
        try {
          after(this, args, result)
        } catch {
          // Saying it failed: the page's own call went through.
        }
        return result
      },
    })
    hooked.push(() => Object.defineProperty(proto, name, own))
  }
  /** A rule's place: its index in its sheet, after the index of each rule that holds it. */
  const rule_path = (rule: CSSRule): Array<number> | null => {
    const path: Array<number> = []
    for (let at: CSSRule | null = rule; at !== null; at = at.parentRule) {
      const holder = at.parentRule as CSSGroupingRule | null
      const list = holder === null ? at.parentStyleSheet?.cssRules : holder.cssRules
      const index = list === undefined ? -1 : Array.prototype.indexOf.call(list, at)
      if (index < 0) return null
      path.unshift(index)
    }
    return path
  }
  /** A sheet's change, said for its `<style>` or `<link>` once what changed before it is said. */
  const sheet_changed = (sheet: CSSStyleSheet | null | undefined, source: number, data: Record<string, unknown>) => {
    const owner = sheet?.ownerNode
    const id = owner === null || owner === undefined ? undefined : ids.get(owner)
    if (owner === null || owner === undefined || id === undefined || unsent(owner)) return
    changed(observer.takeRecords())
    incremental({ source, id, ...data })
  }
  const rule_text = (sheet: CSSStyleSheet | null, rule: CSSRule | undefined): string | null =>
    rule === undefined ? null : css_whole(rule.cssText, sheet?.href ?? base())
  const hook_sheets = () => {
    hook_method(CSSStyleSheet.prototype, 'insertRule', (self, _args, at) => {
      const sheet = self as CSSStyleSheet
      const rule = rule_text(sheet, typeof at === 'number' ? sheet.cssRules[at] : undefined)
      if (rule !== null) sheet_changed(sheet, DOM_SOURCE.StyleSheetRule, { adds: [{ rule, index: at }] })
    })
    hook_method(CSSStyleSheet.prototype, 'deleteRule', (self, args) => {
      if (typeof args[0] === 'number') sheet_changed(self as CSSStyleSheet, DOM_SOURCE.StyleSheetRule, { removes: [{ index: args[0] }] })
    })
    if (typeof CSSGroupingRule === 'undefined') return
    hook_method(CSSGroupingRule.prototype, 'insertRule', (self, _args, at) => {
      const group = self as CSSGroupingRule
      const path = rule_path(group)
      const rule = rule_text(group.parentStyleSheet, typeof at === 'number' ? group.cssRules[at] : undefined)
      if (path !== null && rule !== null)
        sheet_changed(group.parentStyleSheet, DOM_SOURCE.StyleSheetRule, { adds: [{ rule, index: [...path, at] }] })
    })
    hook_method(CSSGroupingRule.prototype, 'deleteRule', (self, args) => {
      const group = self as CSSGroupingRule
      const path = rule_path(group)
      if (path !== null && typeof args[0] === 'number')
        sheet_changed(group.parentStyleSheet, DOM_SOURCE.StyleSheetRule, { removes: [{ index: [...path, args[0]] }] })
    })
    // A rule's own declarations; an element's (`element.style`) are its `style` attribute, said as one.
    const declared = (self: unknown, data: Record<string, unknown>) => {
      const rule = (self as CSSStyleDeclaration).parentRule
      const path = rule === null ? null : rule_path(rule)
      if (rule !== null && path !== null) sheet_changed(rule.parentStyleSheet, DOM_SOURCE.StyleDeclaration, { index: path, ...data })
    }
    hook_method(CSSStyleDeclaration.prototype, 'setProperty', (self, args) =>
      // oxlint-disable-next-line typescript/no-base-to-string -- setProperty's own conversion (WebIDL ToString): said as the browser read it
      declared(self, { set: { property: String(args[0]), value: args[1] === null ? null : String(args[1] ?? ''), priority: String(args[2] ?? '') } }),
    )
    hook_method(CSSStyleDeclaration.prototype, 'removeProperty', (self, args) => declared(self, { remove: { property: String(args[0]) } }))
  }

  const on_load = (event: Event) => {
    const link = event.target
    if (!(link instanceof HTMLLinkElement) || link.sheet === null || !LINK_KEPT.test(link.rel)) return
    const id = ids.get(link)
    const css = sheet_text(link.sheet, link.href)
    if (id === undefined || css === null || link_css.get(link) === css || unsent(link)) return
    link_css.set(link, css)
    changed(observer.takeRecords())
    incremental({ source: DOM_SOURCE.Mutation, removes: [], adds: [], texts: [], attributes: [{ id, attributes: { _cssText: css } }] })
  }

  /* ── The pointer, a press, a scroll, the window ────────────────────────── */

  type TPosition = { x: number; y: number; id: number; timeOffset: number }
  let moves: { source: number; positions: Array<TPosition>; at: Array<number> } | null = null
  let last_move = Number.NEGATIVE_INFINITY
  /** The latest position within a sample's time: kept when the time is up, so where the pointer came to rest is never lost. */
  let trailing: { source: number; position: TPosition } | null = null
  let trailing_timer: ReturnType<typeof setTimeout> | undefined
  const keep_move = (source: number, position: TPosition, at: number) => {
    last_move = at
    if (moves !== null && moves.source !== source) send_moves()
    moves ??= { source, positions: [], at: [] }
    moves.positions.push(position)
    moves.at.push(at)
  }
  const keep_trailing = () => {
    clearTimeout(trailing_timer)
    trailing_timer = undefined
    const was = trailing
    trailing = null
    if (was !== null) keep_move(was.source, was.position, now())
  }
  function send_moves(): void {
    if (trailing !== null) keep_trailing()
    const was = moves
    moves = null
    if (was === null || was.positions.length === 0) return
    const at = now()
    incremental(
      { source: was.source, positions: was.positions.map((position, i) => ({ ...position, timeOffset: (was.at[i] ?? at) - at })) },
      at,
    )
  }
  const moved = (source: number, x: number, y: number, target: EventTarget | null) => {
    const at = now()
    const position = { x, y, id: held_id(target), timeOffset: 0 }
    if (at - last_move >= MOVE_SAMPLE_MS) {
      clearTimeout(trailing_timer)
      trailing_timer = undefined
      trailing = null
      keep_move(source, position, at)
      return
    }
    trailing = { source, position }
    trailing_timer ??= setTimeout(keep_trailing, MOVE_SAMPLE_MS - (at - last_move))
  }
  const on_pointer_move = (event: PointerEvent) => {
    if (event.pointerType !== 'touch') moved(DOM_SOURCE.MouseMove, event.clientX, event.clientY, event.target)
  }
  const on_touch_move = (event: TouchEvent) => {
    const touch = event.touches[0]
    if (touch !== undefined) moved(DOM_SOURCE.TouchMove, touch.clientX, touch.clientY, event.target)
  }

  const pointer_of = (event: Event): number =>
    event instanceof PointerEvent
      ? event.pointerType === 'touch'
        ? DOM_POINTER.Touch
        : event.pointerType === 'pen'
          ? DOM_POINTER.Pen
          : DOM_POINTER.Mouse
      : DOM_POINTER.Mouse
  const pressed = (event: MouseEvent) => {
    const touch = event instanceof PointerEvent && event.pointerType === 'touch'
    const type =
      event.type === 'pointerdown'
        ? touch
          ? DOM_INTERACTION.TouchStart
          : DOM_INTERACTION.MouseDown
        : event.type === 'pointerup'
          ? touch
            ? DOM_INTERACTION.TouchEnd
            : DOM_INTERACTION.MouseUp
          : event.type === 'pointercancel'
            ? DOM_INTERACTION.TouchCancel
            : event.type === 'click'
              ? DOM_INTERACTION.Click
              : event.type === 'dblclick'
                ? DOM_INTERACTION.DblClick
                : DOM_INTERACTION.ContextMenu
    if (moves !== null) send_moves()
    incremental({
      source: DOM_SOURCE.MouseInteraction,
      type,
      id: held_id(event.target),
      x: event.clientX,
      y: event.clientY,
      pointerType: pointer_of(event),
    })
  }

  const scrolls = new Map<EventTarget, ReturnType<typeof setTimeout>>()
  const scrolled = (target: EventTarget) => {
    scrolls.delete(target)
    const element = target === document ? document.scrollingElement : target instanceof Element ? target : null
    const id = target === document ? ids.get(document) : ids.get(target as Node)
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
    scrolls.set(target, setTimeout(() => scrolled(target), SCROLL_MS))
  }

  let resize: ReturnType<typeof setTimeout> | undefined
  const on_resize = () => {
    clearTimeout(resize)
    resize = setTimeout(() => incremental({ source: DOM_SOURCE.ViewportResize, width: innerWidth, height: innerHeight }), RESIZE_MS)
  }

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
  const listen = { capture: true, passive: true } as const
  const pressing = ['pointerdown', 'pointerup', 'pointercancel', 'click', 'dblclick', 'contextmenu'] as const
  for (const type of pressing) document.addEventListener(type, pressed as EventListener, listen)
  document.addEventListener('pointermove', on_pointer_move, listen)
  document.addEventListener('touchmove', on_touch_move, listen)
  document.addEventListener('input', on_input, listen)
  document.addEventListener('change', on_input, listen)
  document.addEventListener('scroll', on_scroll, listen)
  document.addEventListener('toggle', on_toggle, listen)
  document.addEventListener('load', on_load, listen)
  addEventListener('resize', on_resize, listen)
  const move_timer = setInterval(send_moves, MOVE_SEND_MS)
  const adopted_timer = 'adoptedStyleSheets' in document ? setInterval(adopted_changed, ADOPTED_MS) : undefined
  let stopped = false

  return {
    stop: () => {
      if (stopped) return
      stopped = true
      changed(observer.takeRecords())
      observer.disconnect()
      send_moves()
      for (const undo of hooked) undo()
      for (const type of pressing) document.removeEventListener(type, pressed as EventListener, listen)
      document.removeEventListener('pointermove', on_pointer_move, listen)
      document.removeEventListener('touchmove', on_touch_move, listen)
      document.removeEventListener('input', on_input, listen)
      document.removeEventListener('change', on_input, listen)
      document.removeEventListener('scroll', on_scroll, listen)
      document.removeEventListener('toggle', on_toggle, listen)
      document.removeEventListener('load', on_load, listen)
      removeEventListener('resize', on_resize, listen)
      clearInterval(move_timer)
      clearInterval(adopted_timer)
      clearTimeout(resize)
      clearTimeout(trailing_timer)
      for (const timer of scrolls.values()) clearTimeout(timer)
      scrolls.clear()
    },
    custom: (tag, payload) => {
      if (!stopped) emit({ type: DOM_EVENT.Custom, data: { tag, payload }, timestamp: now() })
    },
  }
}
