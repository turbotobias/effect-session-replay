/**
 * The page a player draws, kept twice: as plain objects, on which a visit's changes are made and taken
 * back, and as the frame's own nodes, which are written once for all of them ({@link TDrawnPage.flush}).
 *
 * A jump of ten minutes is thousands of changes, and the page needs only what they come to: a list
 * drawn again a hundred times is drawn once, a text written each second is written once, and what came
 * and went is never drawn. Each change leaves behind how to take it back, so a jump backwards costs
 * what lies between, as one forwards does; only another page is drawn afresh.
 *
 * The frame is laid out by nothing here but the last thing a flush does: where each part is scrolled.
 */
// effect-allow-file(no-loop, no-let, no-nullish-compare, no-try, no-in, prefer-schema): the player's work per node it draws and per change of a visit (docs/effect-rules.md, "Hot paths"): plain loops, called from the Effect that builds the player
// @effect-diagnostics preferEffectArray:off preferEffectRecord:off preferEffectString:off the same
import * as Predicate from 'effect/Predicate'

import { film_on, frame_in, type TFilm } from '../canvas/screen'
import { DOM_NODE, HOVER_CLASS, type TDomEvent, type TDomNode } from '../domain/dom'
import { empty_picture, showing, type TShowing } from './film'
import { field, is_fields, is_node, list, number, text_of, type TFields, type TWire } from './wire'

const SVG = 'http://www.w3.org/2000/svg'
const XLINK = 'http://www.w3.org/1999/xlink'

/** SVG's tags that are not lower case, which rrweb wrote so: their own case, for a page to draw them (those a browser still draws). */
const SVG_NAMES =
  'animateMotion animateTransform clipPath feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix ' +
  'feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur ' +
  'feImage feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence ' +
  'foreignObject linearGradient radialGradient textPath'
const SVG_TAGS: ReadonlyMap<string, string> = /* @__PURE__ */ new Map(
  /* @__PURE__ */ SVG_NAMES.split(' ').map((tag) => [tag.toLowerCase(), tag] as const),
)

/* ── The page as plain objects ───────────────────────────────────────────── */

type TAttributes = { readonly [name: string]: TWire }
/** A style changed by its properties alone, as rrweb wrote it, over the `style` attribute: each its value and priority, both empty for one gone. */
type TStyles = { readonly [property: string]: readonly [value: string, priority: string] }

/** One change of a sheet's rules, as the wire says it. */
type TRuleChange = TFields
/** One of them made in the frame, how it is taken back, and from where changes were left out for it (`over`): without it, those are made. */
type TRuleDone = { readonly change: TRuleChange; readonly back: () => void; readonly over: number }

/** A sheet's rules since its text was last written: a list of its own for each writing, so another list is another text. */
type TRules = Array<TRuleChange>

/** What the frame shows of an element now, so only what differs is written. */
type TShown = {
  attributes: TAttributes
  styles: TStyles | null
  value: string | undefined
  checked: boolean | undefined
  x: number
  y: number
  rules: TRules | null
  done: Array<TRuleDone>
  /** Of a canvas: what draws its film, and the picture it has now, as CSS. */
  showing: TShowing | null
  picture: string | null
}

/** A node of the page. It never has another parent: one that moves comes again, as a node of its own. */
type TNode = {
  readonly id: number
  readonly kind: TDomNode['type']
  readonly tag: string
  readonly svg: boolean
  /** A document's type, or its mode (`compatMode`). */
  readonly wire: TDomNode
  /** The node its id named before it. */
  readonly before: TNode | undefined
  /** What brought it, for what is said of one the frame refuses. */
  readonly from: TDomEvent
  readonly parent: TNode | null
  /** Is it among its parent's children? */
  linked: boolean
  first: TNode | null
  last: TNode | null
  next: TNode | null
  prev: TNode | null
  attributes: TAttributes
  styles: TStyles | null
  text: string
  value: string | undefined
  checked: boolean | undefined
  x: number
  y: number
  /** The rules of a `<style>` changed by script; none for any other. */
  rules: TRules | null
  /** What was drawn on a canvas, up to now. */
  film: TFilm | null
  /** The event that brought its last frame, for what is said of one that cannot be read. */
  filmed: TDomEvent
  /** Its node in the frame, and what that shows, once it is drawn. */
  dom: Node | null
  shown: TShown | null
  /** The frame refused it. */
  refused: boolean
  /** When a dialog or a popover was last opened or closed: which came before which. */
  opened: number
}

/** A sheet a script made and a page adopted, as rrweb recorded it, by its own id. */
type TSheet = {
  readonly first: ReadonlyArray<TFields>
  text: string | null
  rules: TRules
  sheet: CSSStyleSheet | null
  shown: TRules | null
  done: Array<TRuleDone>
}

const is_canvas = (node: TNode): boolean => node.tag === 'canvas' && !node.svg

const NO_ATTRIBUTES: TAttributes = {}
const nothing = () => {}

/* ── The frame's own nodes ───────────────────────────────────────────────── */

// The frame is a realm of its own: `instanceof` this window's classes never holds for its nodes,
// so a node is told by what it is and what it has, as the DOM says it.

/** A sheet, or a rule that holds rules (`@media`): where a rule is put. */
type TRuleHost = Pick<CSSStyleSheet, 'cssRules' | 'insertRule' | 'deleteRule'>

export const is_element = (node: Node): node is Element => node.nodeType === 1
/** A node with a stylesheet of its own: a `<style>`, a `<link>`. */
const has_sheet = (node: Node): node is Node & LinkStyle => Predicate.hasProperty(node, 'sheet')
/** An element with a style of its own: an HTML or SVG element. */
const has_style = (element: Element): element is Element & ElementCSSInlineStyle => Predicate.hasProperty(element, 'style')
const is_dialog = (element: Element): element is HTMLDialogElement => Predicate.hasProperty(element, 'showModal')
const has_popover = (element: Element): element is HTMLElement => Predicate.hasProperty(element, 'showPopover')
/** A rule with rules in it (`@media`, `@supports`, `@keyframes`). */
const has_rules = (rule: CSSRule): rule is CSSRule & Pick<CSSGroupingRule, 'cssRules'> => Predicate.hasProperty(rule, 'cssRules')
/** A rule a rule can be put in, as in a sheet. */
const is_rule_host = (rule: CSSRule): rule is CSSRule & TRuleHost => Predicate.hasProperty(rule, 'insertRule')
/** A rule with a declaration of its own (`style`). */
const has_declaration = (rule: CSSRule): rule is CSSRule & Pick<CSSStyleRule, 'style'> => Predicate.hasProperty(rule, 'style')

/** One piece of drawing, which a browser may refuse: refused, the page draws without it. Did it draw? */
const attempt = (then: () => void): boolean => {
  try {
    then()
    return true
  } catch {
    return false
  }
}

/** What a field holds. A browser refuses one for a field of files: drawn empty. */
const give_value = (to: Record<'value', TWire>, value: string) =>
  attempt(() => {
    to.value = value
  })

/**
 * Rules as the frame has them: `:hover` is the class the player puts on what the pointer is over
 * ({@link HOVER_CLASS}), for no pointer of a console's ever hovers in the frame. As specific as it was,
 * and rule for rule, so a recorded index is the frame's own. Left alone: a name that only holds the
 * word (`.hover\:red`), and `@media (hover:hover)`.
 */
const HOVER = /\\:|\(\s*(?:any-)?hover\s*:\s*hover|:hover(?![\w-])/g
export const hoverable = (css: string): string =>
  css.includes(':hover') ? css.replace(HOVER, (found) => (found === ':hover' ? `.${HOVER_CLASS}` : found)) : css

/** What an attribute's name says is done with it: asked once a name. */
type TName = 'plain' | 'own' | 'never'
const names = new Map<string, TName>()
const name_of = (name: string): TName => {
  const had = names.get(name)
  if (had !== undefined) return had
  const said: TName =
    name.startsWith('on') || name === 'autofocus' || name === 'srcdoc'
      ? 'never'
      : name.startsWith('rr_') || !/^[a-z_][\w.-]*$/i.test(name) || /^(?:class|open|popover|src|data|http-equiv|style)$/.test(name)
        ? 'own'
        : 'plain'
  // A page that makes names up: the list starts again.
  if (names.size > 1_000) names.clear()
  names.set(name, said)
  return said
}

/** Is a part scrolled elsewhere than it was? A browser rounds what it is told, by less than one. */
const far = (at: number, to: number): boolean => Math.abs(at - to) >= 1

/** An attribute's text; a value that is none (`null`, `false`) is an attribute gone. */
const said_as = (value: TWire): string | null =>
  Predicate.isString(value) ? value : value === true ? '' : Predicate.isNumber(value) ? String(value) : null

/** How a dialog or a popover stands open: over everything else (`modal`, `popover`), or in its place. */
type TOpen = 'modal' | 'popover' | 'in place'
const open_as = ({ attributes, tag }: TNode): TOpen | null => {
  if (said_as(attributes['rr_popover_open']) !== null) return 'popover'
  if (tag !== 'dialog' || said_as(attributes['open']) === null) return null
  return attributes['rr_open_mode'] === 'modal' ? 'modal' : 'in place'
}
const open_over = (dom: Node, how: TOpen) => {
  if (!is_element(dom)) return
  if (how === 'popover') {
    if (has_popover(dom)) dom.showPopover()
  } else if (is_dialog(dom)) {
    // `showModal` refuses one that is open already, in its place.
    if (dom.open) dom.removeAttribute('open')
    dom.showModal()
  }
}
/** Does the browser hold it open now, over everything else? */
const stands_over = (dom: Node, how: TOpen): boolean => is_element(dom) && dom.matches(how === 'popover' ? ':popover-open' : ':modal')
const close_over = (dom: Node, how: TOpen) => {
  if (!is_element(dom)) return
  if (how === 'popover') {
    if (has_popover(dom) && dom.matches(':popover-open')) dom.hidePopover()
  } else if (is_dialog(dom) && dom.open) dom.close()
}

/* ── A sheet's rules ─────────────────────────────────────────────────────── */

const rule_at = (sheet: CSSStyleSheet, index: TWire): CSSRule | null => {
  let rules: CSSRuleList | undefined = sheet.cssRules
  let rule: CSSRule | null = null
  for (const at of Array.isArray(index) ? index : [index]) {
    rule = Predicate.isNumber(at) && rules !== undefined ? (rules[at] ?? null) : null
    rules = rule !== null && has_rules(rule) ? rule.cssRules : undefined
  }
  return rule
}
/** Where an index puts a rule: the sheet, or the rule that holds it (`[2, 0]`: the first rule in the third). */
const host_at = (sheet: CSSStyleSheet, index: TWire): { readonly host: TRuleHost; readonly at: number | undefined } | undefined => {
  if (!Array.isArray(index)) return { host: sheet, at: number(index) }
  const at = number(index.at(-1))
  if (index.length <= 1) return { host: sheet, at }
  const rule = rule_at(sheet, index.slice(0, -1))
  return rule !== null && is_rule_host(rule) ? { host: rule, at } : undefined
}
/** The declaration a change sets or takes away, if it is of one. */
const property_of = (change: TRuleChange): string | undefined => {
  const property = field(field(change, 'set'), 'property') ?? field(field(change, 'remove'), 'property')
  return Predicate.isString(property) ? property : undefined
}
const style_at = (sheet: CSSStyleSheet, index: TWire): CSSStyleDeclaration | null => {
  const rule = rule_at(sheet, index)
  return rule !== null && has_declaration(rule) ? rule.style : null
}
/** One change of its rules made; the answer takes it back, each rule found again by its place: one put back since is another object. */
const rules_changed = (sheet: CSSStyleSheet, change: TRuleChange): (() => void) => {
  const back: Array<() => void> = []
  const placed = (index: TWire, at: number, then: (host: TRuleHost, at: number) => void) => {
    const place = host_at(sheet, index)
    if (place !== undefined) then(place.host, at)
  }
  for (const { index, rule } of list(change, 'adds')) {
    const place = host_at(sheet, index)
    if (place === undefined) continue
    const { host } = place
    const at = Math.min(place.at ?? host.cssRules.length, host.cssRules.length)
    // A rule this browser cannot read: one that says nothing in its place, so the next one's index is still right.
    if (attempt(() => void host.insertRule(hoverable(String(rule)), at)) || attempt(() => void host.insertRule('rp-none{}', at)))
      back.push(() => placed(index, at, (now) => now.deleteRule(at)))
  }
  for (const { index } of list(change, 'removes')) {
    const place = host_at(sheet, index)
    const at = place?.at
    const gone = at === undefined ? undefined : place?.host.cssRules[at]
    if (place === undefined || at === undefined || gone === undefined) continue
    const text = gone.cssText
    place.host.deleteRule(at)
    back.push(() => placed(index, at, (now) => now.insertRule(text, at)))
  }
  const property = property_of(change)
  if (property !== undefined) {
    const { index, set } = change
    const style = style_at(sheet, index)
    if (style !== null) {
      // All of them, taken back: one put back alone would come after the others, and a later one wins.
      const { cssText } = style
      if (is_fields(set)) style.setProperty(property, text_of(set['value']), text_of(set['priority']))
      else style.removeProperty(property)
      back.push(() => {
        const now = style_at(sheet, index)
        if (now !== null) now.cssText = cssText
      })
    }
  }
  return () => {
    for (const then of back.toReversed()) then()
  }
}
/** A sheet's rules brought to `rules` from what was `done` of them: only what lies between, either way. */
const rules_drawn = (sheet: CSSStyleSheet, rules: TRules, done: Array<TRuleDone>) => {
  let keep = Math.min(done.length, rules.length)
  while (keep > 0 && done[keep - 1]?.change !== rules[keep - 1]) keep -= 1
  while (done.length > keep) {
    const last = done.pop()
    if (last === undefined) break
    attempt(last.back)
    keep = Math.min(keep, last.over)
  }
  if (keep === rules.length) return
  // A declaration set again and again (a script's animation): made the first time, which gives it its place
  // among the others, and the last, which gives its value.
  const needless = new Set<TRuleChange>()
  const firsts = new Map<TRuleChange, number>()
  const runs = new Map<string, { readonly last: TRuleChange; first: number }>()
  for (let at = rules.length - 1; at >= keep; at -= 1) {
    const change = rules[at]
    if (change === undefined) continue
    const property = property_of(change)
    const of = `${String(change['index'])} ${property}`
    const run = runs.get(of)
    if (property === undefined) runs.clear()
    else if (!is_fields(change['set'])) runs.delete(of)
    else if (run === undefined) runs.set(of, { last: change, first: -1 })
    else {
      const middle = run.first < 0 ? undefined : rules[run.first]
      if (middle !== undefined) {
        needless.add(middle)
        firsts.set(run.last, run.first)
      }
      run.first = at
    }
  }
  for (let at = keep; at < rules.length; at += 1) {
    const change = rules[at]
    if (change === undefined) continue
    let back = nothing
    if (!needless.has(change)) attempt(() => void (back = rules_changed(sheet, change)))
    done.push({ change, back, over: firsts.get(change) ?? Number.POSITIVE_INFINITY })
  }
}

/* ── The page ────────────────────────────────────────────────────────────── */

/** What a page is drawn with. */
export type TPageOptions = {
  readonly iframe: HTMLIFrameElement
  /** CSS put into every page: the panels' look. */
  readonly rules: ReadonlyArray<string>
  /** A node the frame refused, with why and what brought it. */
  readonly refused: (why: TWire, from: TDomEvent) => void
}

/** A page: its changes made and taken back, and drawn. */
export type TDrawnPage = {
  /** Another page, from its picture: what was before it cannot be gone back to. */
  readonly picture: (root: Extract<TDomNode, { readonly type: typeof DOM_NODE.Document }>, offset: TWire, from: TDomEvent) => void
  readonly mutate: (data: TWire, from: TDomEvent) => void
  readonly scroll: (data: TWire) => void
  readonly input: (data: TWire) => void
  readonly rules: (data: TWire) => void
  readonly adopt: (data: TWire) => void
  /** A frame of what was drawn on a canvas. */
  readonly film: (data: TWire, from: TDomEvent) => void
  /** What is taken back with the changes round it, for one that is not the page's own. */
  readonly undoing: (back: () => void) => void
  /** How many changes there are to take back; and those past `to` taken back. */
  readonly changes: () => number
  readonly back: (to: number) => void
  /** The frame written: what it came to. Was anything? */
  readonly flush: () => boolean
  /**
   * After a jump, what drawing it once left between: each transition it began, at its end, for the visitor's
   * had ended long before (a page drawn afresh begins none); and a part hidden and shown again, scrolled as it was.
   */
  readonly rest: () => void
  /** The pointer over the drawn node of this id, or over nothing: it, and all it is in. */
  readonly hover: (id: number | undefined) => void
  readonly hover_at: (target: Node | null) => void
  /** No more is drawn: what the page holds of the browser's is let go. */
  readonly close: () => void
}

export const drawn_page = ({ iframe, rules: own_rules, refused }: TPageOptions): TDrawnPage => {
  let root: TNode | null = null
  /** The last node to have each id: one since taken away too, until another has it. */
  let nodes = new Map<number, TNode>()
  let sheets = new Map<number, TSheet>()
  let adopted: ReadonlyArray<number> = []

  /** How each change is taken back, in order. */
  let log: Array<() => void> = []
  /** What a flush looks at: nodes put in or taken out, and those whose own state changed. */
  const moved = new Set<TNode>()
  const changed = new Set<TNode>()
  let readopt = false
  let root_shown: TNode | null = null
  let page_shown: Document | null = null
  /** Did the last flush change a page already drawn? */
  let redrawn = false
  let own_style: Element | null = null
  /** The dialogs and popovers there have been since the picture, whether one opened or closed, how many times, and those last asked to be open over the page, in order, each with whether the browser then held it open. */
  let tops = new Set<TNode>()
  let reopen = false
  let openings = 0
  let over: ReadonlyArray<{ readonly dom: Node; readonly how: TOpen; readonly stood: boolean }> = []
  let hovered: ReadonlyArray<Element> = []

  /* ── Changes, on plain objects ─────────────────────────────────────────── */

  /** Is it on the page: it, and all that holds it? */
  const stands = (node: TNode): boolean => {
    let at: TNode | null = node
    while (at !== null && at.linked) at = at.parent
    return at === root
  }
  const node_in = (change: TWire, key: string): TNode | undefined => {
    const id = number(field(change, key))
    const node = id === undefined ? undefined : nodes.get(id)
    return node !== undefined && stands(node) ? node : undefined
  }
  /** Its rules start again: its text was written. */
  const rewritten = (node: TNode) => {
    const was = node.rules
    if (was === null) return
    node.rules = []
    changed.add(node)
    log.push(() => {
      node.rules = was
      changed.add(node)
    })
  }

  const link = (node: TNode, parent: TNode, next: TNode | null) => {
    const prev = next === null ? parent.last : next.prev
    node.prev = prev
    node.next = next
    if (prev === null) parent.first = node
    else prev.next = node
    if (next === null) parent.last = node
    else next.prev = node
    node.linked = true
    moved.add(node)
  }
  const unlink = (node: TNode, parent: TNode) => {
    if (node.prev === null) parent.first = node.next
    else node.prev.next = node.next
    if (node.next === null) parent.last = node.prev
    else node.next.prev = node.prev
    node.linked = false
    moved.add(node)
  }
  const take_away = (node: TNode) => {
    const { parent, next } = node
    if (parent === null) return
    unlink(node, parent)
    log.push(() => link(node, parent, next))
    rewritten(parent)
  }

  const blank = (
    wire: TDomNode,
    parent: TNode | null,
    from: TDomEvent,
    tag: string,
    attributes: TAttributes,
    text: string,
    before: TNode | undefined,
  ): TNode => ({
    id: wire.id,
    kind: wire.type,
    tag,
    svg: wire.type === DOM_NODE.Element && wire.isSVG === true,
    wire,
    before,
    from,
    parent,
    linked: false,
    first: null,
    last: null,
    next: null,
    prev: null,
    attributes,
    styles: null,
    text,
    value: undefined,
    checked: undefined,
    x: 0,
    y: 0,
    rules: null,
    film: null,
    filmed: from,
    dom: null,
    shown: null,
    refused: false,
    opened: 0,
  })
  /** At its parent's end, with nothing to take back: a node just made. */
  const append = (node: TNode, parent: TNode) => {
    node.prev = parent.last
    if (parent.last === null) parent.first = node
    else parent.last.next = node
    parent.last = node
    node.linked = true
  }

  /** A `<style>`'s text from its `_cssText`, across its text nodes as rrweb split it. */
  const css_texts = (node: TNode, css: string): ReadonlyArray<readonly [TNode, string]> => {
    const parts = css.split('/* rr_split */')
    const texts: Array<TNode> = []
    for (let child = node.first; child !== null; child = child.next) if (child.kind === DOM_NODE.Text) texts.push(child)
    return texts.map((text, at) => [text, at === texts.length - 1 ? parts.slice(at).join('') : (parts[at] ?? '')] as const)
  }
  /** A text of its own in a `<style>` that came with none. */
  const css_child = (node: TNode, css: string): TNode =>
    blank({ type: DOM_NODE.Text, id: -1, textContent: '' }, node, node.from, '', NO_ATTRIBUTES, css.replaceAll('/* rr_split */', ''), undefined)

  /** A node of the wire and all it holds; nothing for a page in a page, or what is no node this player knows. */
  const grown = (wire: TWire, parent: TNode, from: TDomEvent): TNode | null => {
    if (!is_node(wire) || wire.type === DOM_NODE.Document) return null
    const before = nodes.get(wire.id)
    if (wire.type !== DOM_NODE.Element) {
      const words = wire.type === DOM_NODE.Text || wire.type === DOM_NODE.Comment ? wire.textContent : ''
      const node = blank(wire, parent, from, '', NO_ATTRIBUTES, words, before)
      nodes.set(node.id, node)
      return node
    }
    const { attributes, tagName } = wire
    const css = attributes['_cssText']
    const tag = tagName === 'script' ? 'noscript' : tagName === 'link' && Predicate.isString(css) ? 'style' : tagName
    const node = blank(wire, parent, from, tag, attributes, '', before)
    nodes.set(node.id, node)
    for (const child of wire.childNodes) {
      const made = grown(child, node, from)
      if (made !== null) append(made, node)
    }
    if (tag === 'style') {
      node.rules = []
      if (Predicate.isString(css)) {
        const texts = css_texts(node, css)
        for (const [text, words] of texts) text.text = words
        if (texts.length === 0) append(css_child(node, css), node)
      }
    } else if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      const { checked, value } = attributes
      if (Predicate.isString(value)) node.value = value
      if (tag === 'input' && checked !== undefined && checked !== false && checked !== null) node.checked = true
    }
    if (attributes['rr_open_mode'] !== undefined || attributes['rr_popover_open'] !== undefined) {
      tops.add(node)
      openings += 1
      node.opened = openings
    }
    const x = number(attributes['rr_scrollLeft'])
    const y = number(attributes['rr_scrollTop'])
    if (x !== undefined) node.x = x
    if (y !== undefined) node.y = y
    return node
  }
  /** What had its id, and the ids of all it holds, before it came: they have them again. */
  const ungrown = (node: TNode) => {
    for (let child = node.last; child !== null; child = child.prev) ungrown(child)
    if (nodes.get(node.id) !== node) return
    if (node.before === undefined) nodes.delete(node.id)
    else nodes.set(node.id, node.before)
  }
  const put_in = (node: TNode, parent: TNode, next: TNode | null) => {
    link(node, parent, next)
    log.push(() => {
      unlink(node, parent)
      ungrown(node)
    })
    rewritten(parent)
  }

  const set_text = (node: TNode, text: string) => {
    const was = node.text
    if (node.parent !== null) rewritten(node.parent)
    node.text = text
    changed.add(node)
    log.push(() => {
      node.text = was
      changed.add(node)
    })
  }
  /** A sheet's rules, come after its element: a `<link>`'s once it loaded, a `<style>`'s read again. */
  const set_css = (node: TNode, css: string, from: TDomEvent) => {
    if (node.tag === 'link' && node.parent !== null) {
      // Drawn from them, as a `<style>` in its place.
      const { parent, next } = node
      const media = node.attributes['media']
      take_away(node)
      const attributes = { _cssText: css, ...(Predicate.isString(media) ? { media } : {}) }
      const style = grown({ type: DOM_NODE.Element, id: node.id, tagName: 'style', attributes, childNodes: [] }, parent, from)
      if (style !== null) put_in(style, parent, next)
      return
    }
    if (node.tag !== 'style') return
    const texts = css_texts(node, css)
    for (const [text, words] of texts) set_text(text, words)
    if (texts.length === 0) put_in(css_child(node, css), node, null)
  }
  const set_attributes = (node: TNode, said: TFields, from: TDomEvent) => {
    let attributes: { [name: string]: TWire } | null = null
    let { styles } = node
    for (const name in said) {
      const value = said[name]
      if (name === '_cssText') {
        if (Predicate.isString(value)) set_css(node, value, from)
      } else if (name === 'rr_scrollLeft' || name === 'rr_scrollTop') {
        const to = number(value)
        if (to !== undefined) set_scroll(node, name === 'rr_scrollLeft' ? to : node.x, name === 'rr_scrollLeft' ? node.y : to)
      } else if (is_fields(value)) {
        if (name !== 'style') continue
        const over: { [property: string]: readonly [string, string] } = { ...styles }
        for (const property in value) {
          const [to, priority] = Array.isArray(value[property]) ? value[property] : [value[property]]
          over[property] = [text_of(to), text_of(priority)]
        }
        styles = over
      } else {
        attributes ??= { ...node.attributes }
        attributes[name] = value
        if (name === 'style') styles = null
      }
    }
    if (attributes === null && styles === node.styles) return
    const { attributes: was, styles: was_styles, opened } = node
    node.attributes = attributes ?? was
    node.styles = styles
    if (said['rr_open_mode'] !== undefined || said['rr_popover_open'] !== undefined) {
      tops.add(node)
      openings += 1
      node.opened = openings
      reopen = true
    }
    changed.add(node)
    log.push(() => {
      node.attributes = was
      node.styles = was_styles
      reopen ||= node.opened !== opened
      node.opened = opened
      changed.add(node)
    })
  }
  const set_scroll = (node: TNode, x: number, y: number) => {
    const { x: was_x, y: was_y } = node
    node.x = x
    node.y = y
    changed.add(node)
    log.push(() => {
      node.x = was_x
      node.y = was_y
      changed.add(node)
    })
  }

  const mutate = (data: TWire, from: TDomEvent) => {
    for (const remove of list(data, 'removes')) {
      const node = node_in(remove, 'id')
      if (node !== undefined) take_away(node)
    }
    const put = (add: TFields, anywhere: boolean): boolean => {
      const parent = node_in(add, 'parentId')
      const wire = add['node']
      if (parent === undefined || !is_node(wire)) return anywhere
      let next: TNode | null = null
      if (number(add['nextId']) !== undefined) {
        const found = node_in(add, 'nextId')
        if (found === undefined && !anywhere) return false
        next = found ?? null
      } else if (number(add['previousId']) !== undefined) {
        const found = node_in(add, 'previousId')
        if (found === undefined && !anywhere) return false
        next = found?.next ?? null
      }
      const had = nodes.get(wire.id)
      if (had !== undefined && stands(had)) {
        if (next === had) next = had.next
        take_away(had)
      }
      const node = grown(wire, parent, from)
      if (node !== null) put_in(node, parent, next !== null && next.linked && next.parent === parent ? next : null)
      return true
    }
    // Each one once its parent and its neighbour are there; what never finds them, at its parent's end. The
    // core says the last of a run first, rrweb the first: read the other way each time, either takes two.
    let waiting = list(data, 'adds')
    for (let before = Number.POSITIVE_INFINITY; waiting.length > 0 && waiting.length < before; ) {
      before = waiting.length
      waiting = waiting.filter((add) => !put(add, false)).reverse()
    }
    for (const add of waiting) put(add, true)
    for (const change of list(data, 'texts')) {
      const node = node_in(change, 'id')
      if (node !== undefined && node.kind !== DOM_NODE.Element && node.kind !== DOM_NODE.Document) set_text(node, text_of(change['value']))
    }
    for (const change of list(data, 'attributes')) {
      const node = node_in(change, 'id')
      const attributes = change['attributes']
      if (node?.kind === DOM_NODE.Element && is_fields(attributes)) set_attributes(node, attributes, from)
    }
  }

  const scroll = (data: TWire) => {
    const node = node_in(data, 'id')
    if (node !== undefined) set_scroll(node, number(field(data, 'x')) ?? 0, number(field(data, 'y')) ?? 0)
  }
  const input = (data: TWire) => {
    const node = node_in(data, 'id')
    if (node === undefined || node.kind !== DOM_NODE.Element) return
    const ticked = field(data, 'isChecked')
    const text = field(data, 'text')
    const type = node.attributes['type']
    const { checked, value } = node
    if (node.tag === 'input' && (type === 'checkbox' || type === 'radio')) {
      if (Predicate.isBoolean(ticked)) node.checked = ticked
    } else if (Predicate.isString(text)) node.value = text
    changed.add(node)
    log.push(() => {
      node.checked = checked
      node.value = value
      changed.add(node)
    })
  }

  /** A stylesheet's rules changed by script: a `<style>`'s, or a sheet the page adopted (`styleId`, rrweb's). */
  const rules = (data: TWire) => {
    if (!is_fields(data)) return
    const style_id = number(data['styleId'])
    if (style_id === undefined) {
      const node = node_in(data, 'id')
      const own = node?.rules ?? null
      if (node === undefined || own === null) return
      own.push(data)
      changed.add(node)
      log.push(() => {
        own.pop()
        changed.add(node)
      })
      return
    }
    const sheet = sheets.get(style_id)
    if (sheet === undefined) return
    const { text, rules: was } = sheet
    const replaced = data['replaceSync'] ?? data['replace']
    if (Predicate.isString(replaced)) {
      sheet.text = replaced
      sheet.rules = []
    } else was.push(data)
    readopt = true
    log.push(() => {
      if (Predicate.isString(replaced)) {
        sheet.text = text
        sheet.rules = was
      } else was.pop()
      readopt = true
    })
  }
  const adopt = (data: TWire) => {
    readopt = true
    for (const style of list(data, 'styles')) {
      const id = number(style['styleId'])
      if (id === undefined) continue
      const was = sheets.get(id)
      sheets.set(id, { first: list(style, 'rules'), text: null, rules: [], sheet: null, shown: null, done: [] })
      log.push(() => {
        if (was === undefined) sheets.delete(id)
        else sheets.set(id, was)
        readopt = true
      })
    }
    const wanted = field(data, 'styleIds')
    if (node_in(data, 'id') !== root || !Array.isArray(wanted)) return
    const was = adopted
    adopted = wanted.filter(Predicate.isNumber)
    log.push(() => {
      adopted = was
      readopt = true
    })
  }

  /** The canvases whose film the browser could not read: said once each. */
  const unread = new WeakSet<TNode>()
  const film: TDrawnPage['film'] = (data, from) => {
    const node = node_in(data, 'id')
    const said = frame_in(data)
    if (node === undefined || said === undefined || !is_canvas(node)) return
    const { film: was } = node
    node.film = film_on(was, said)
    node.filmed = from
    changed.add(node)
    log.push(() => {
      node.film = was
      changed.add(node)
    })
  }

  const picture: TDrawnPage['picture'] = (wire, offset, from) => {
    nodes = new Map()
    sheets = new Map()
    adopted = []
    tops = new Set()
    log = []
    moved.clear()
    changed.clear()
    scrollers.clear()
    unscrolled.clear()
    readopt = false
    const page = blank(wire, null, from, '', NO_ATTRIBUTES, '', undefined)
    nodes.set(page.id, page)
    for (const child of wire.childNodes) {
      const node = grown(child, page, from)
      if (node !== null) append(node, page)
    }
    for (const node of tops) node.opened = 0
    page.x = number(field(offset, 'left')) ?? 0
    page.y = number(field(offset, 'top')) ?? 0
    root = page
  }

  /* ── The frame, written ────────────────────────────────────────────────── */

  /** Parts that have scrolled since the picture; and those of them the browser has not scrolled so far. */
  const scrollers = new Set<TNode>()
  const unscrolled = new Set<TNode>()
  /** What can be done only once a node is in the frame: its rules, then, last, its scroll. */
  let late_rules: Array<TNode> = []
  let late_scrolls: Array<TNode> = []

  /** One attribute put on a drawn element, as the page had it; the wire's own (`rr_…`) by what each says. */
  const write_attribute = (element: Element, tag: string, name: string, value: TWire) => {
    const kind = name_of(name)
    if (kind === 'never') return
    const text = said_as(value)
    if (kind === 'plain') {
      // A `<style>` that was a `<link>`; a field's own text, which is its value.
      if ((tag === 'style' && (name === 'rel' || name === 'href')) || (tag === 'textarea' && name === 'value')) return
      if (name === '_cssText') return
      if (text === null) element.removeAttribute(name)
      else element.setAttribute(name, text)
      return
    }
    switch (name) {
      case 'rr_open_mode':
      case 'rr_popover_open':
        reopen = true
        return
      case 'popover':
        // Another kind of popover: the browser closes it.
        reopen = true
        break
      case 'open':
        // A dialog is open as the page opened it (`write_open`), and a modal one leaves by `close()`: its attribute gone, it would stay modal.
        if (tag !== 'dialog') break
        reopen = true
        return
      case 'src':
      case 'data':
        if (tag === 'iframe' || tag === 'frame' || tag === 'object' || tag === 'embed') return
        break
      case 'http-equiv':
        // The page's own policy would block the styles the player puts in: never one, whichever attribute came first.
        if (tag === 'meta' && text !== null && /^content-security-policy$/i.test(text)) return
        break
      default:
        if (name.startsWith('rr_')) return
    }
    // A name the DOM refuses (`@click`): left off.
    attempt(() => {
      if (text === null) element.removeAttribute(name)
      else if (name === 'xlink:href') element.setAttributeNS(XLINK, name, text)
      else element.setAttribute(name, text)
      // Hovered still: a class the page set must not take the pointer's away.
      if (name === 'class' && hovered.includes(element)) element.classList.add(HOVER_CLASS)
    })
  }
  /** A part left out: the size it had, its own edges in it, whatever it holds; one that had none was not to be seen. */
  const write_size = (element: Element, { rr_width: width, rr_height: height }: TAttributes) => {
    if ((width === undefined && height === undefined) || !has_style(element)) return
    const { style } = element
    style.boxSizing = 'border-box'
    if (Predicate.isString(width)) style.width = width
    if (Predicate.isString(height)) style.height = height
    style.display = width === '0px' && height === '0px' ? 'none' : ''
  }
  const write_styles = (element: Element, styles: TStyles) => {
    if (!has_style(element)) return
    for (const property in styles) {
      const [value, priority] = styles[property] ?? ['', '']
      element.style.setProperty(property, value, priority)
    }
  }
  /** What was drawn on a canvas by now: its film's last picture, in its place, or an empty one as large as it was. */
  const write_canvas = (element: Element, node: TNode, shown: TShown) => {
    if (!has_style(element)) return
    const { film: wanted } = node
    const content = (said: string) => element.style.setProperty('content', said, 'important')
    if (wanted === null) {
      shown.showing?.close()
      shown.showing = shown.picture = null
      return content(empty_picture(element.getAttribute('width'), element.getAttribute('height')))
    }
    // Its own style may just have been written again, without it.
    content(shown.picture ?? empty_picture(element.getAttribute('width'), element.getAttribute('height')))
    shown.showing ??= showing(
      element.ownerDocument,
      (said) => {
        shown.picture = said
        content(said)
      },
      (why) => {
        if (unread.has(node)) return
        unread.add(node)
        refused(why, node.filmed)
      },
    )
    shown.showing.show(wanted)
  }
  /** What a field holds now. One whose value was never said is made again when it is gone back to (`redraw`). */
  const write_field = (element: Element, node: TNode, shown: TShown) => {
    if (node.value !== shown.value && node.value !== undefined && Predicate.hasProperty(element, 'value')) give_value(element, node.value)
    if (node.checked !== shown.checked && Predicate.hasProperty(element, 'checked')) element.checked = node.checked === true
    shown.value = node.value
    shown.checked = node.checked
  }

  const text_drawn = (node: TNode): string => (node.parent?.rules === null || node.parent === null ? node.text : hoverable(node.text))

  /** A node and all it holds, made in the frame; none for one it refuses, said once. */
  const make = (node: TNode, page: Document): Node | null => {
    if (node.refused) return null
    let dom: Node
    try {
      dom = made(node, page)
    } catch (why) {
      node.refused = true
      refused(why, node.from)
      return null
    }
    node.dom = dom
    return dom
  }
  const made = (node: TNode, page: Document): Node => {
    const { wire } = node
    switch (wire.type) {
      case DOM_NODE.DocumentType:
        return page.implementation.createDocumentType(wire.name || 'html', wire.publicId, wire.systemId)
      case DOM_NODE.Comment:
        return page.createComment(node.text)
      case DOM_NODE.Document:
        return page
      case DOM_NODE.Text:
      case DOM_NODE.CDATA:
        return page.createTextNode(text_drawn(node))
      case DOM_NODE.Element: {
        const { attributes, tag } = node
        const element = node.svg ? page.createElementNS(SVG, SVG_TAGS.get(tag) ?? tag) : page.createElement(tag)
        for (const name in attributes) write_attribute(element, tag, name, attributes[name])
        if (node.styles !== null) write_styles(element, node.styles)
        write_size(element, attributes)
        for (let child = node.first; child !== null; child = child.next) {
          const inside = make(child, page)
          if (inside !== null) element.appendChild(inside)
        }
        const shown: TShown = {
          attributes,
          styles: node.styles,
          value: undefined,
          checked: undefined,
          x: 0,
          y: 0,
          rules: node.rules,
          done: [],
          showing: null,
          picture: null,
        }
        node.shown = shown
        write_field(element, node, shown)
        if (is_canvas(node)) write_canvas(element, node, shown)
        if (node.rules !== null && node.rules.length > 0) late_rules.push(node)
        if (node.x !== 0 || node.y !== 0) late_scrolls.push(node)
        return element
      }
    }
  }
  /** Out of the frame, and nothing of it kept. */
  const unmake = (node: TNode) => {
    node.shown?.showing?.close()
    node.dom = null
    node.shown = null
    for (let child = node.first; child !== null; child = child.next) unmake(child)
  }

  /** A drawn node brought to what it is now. */
  const redraw = (node: TNode, dom: Node, page: Document) => {
    if (node === root) return void late_scrolls.push(node)
    const { shown } = node
    if (shown === null || !is_element(dom)) {
      // A `<style>`'s is written with its rules, below.
      if (node.parent?.rules === null && dom.nodeValue !== node.text) dom.nodeValue = node.text
      return
    }
    const { attributes, styles, tag } = node
    const { parentNode } = dom
    if (node.value === undefined && shown.value !== undefined && parentNode !== null) {
      // Back before a value was said: as it was made, its own first value again.
      parentNode.removeChild(dom)
      unmake(node)
      draw_run(node, parentNode, page)
      return
    }
    if (attributes !== shown.attributes) {
      const was = shown.attributes
      for (const name in attributes) if (attributes[name] !== was[name]) write_attribute(dom, tag, name, attributes[name])
      for (const name in was) if (!(name in attributes)) write_attribute(dom, tag, name, null)
      write_size(dom, attributes)
    }
    if (styles !== shown.styles) {
      // From the attribute again: what one of them was before is not known.
      write_attribute(dom, tag, 'style', attributes['style'] ?? null)
      if (styles !== null) write_styles(dom, styles)
    }
    shown.attributes = attributes
    shown.styles = styles
    write_field(dom, node, shown)
    if (is_canvas(node)) write_canvas(dom, node, shown)
    if (node.rules !== null) late_rules.push(node)
    if (node.x !== shown.x || node.y !== shown.y) late_scrolls.push(node)
  }

  const write_rules = (node: TNode) => {
    const { dom, rules: wanted, shown } = node
    if (dom === null || wanted === null || shown === null) return
    if (shown.rules !== wanted) {
      // Its text written again, even as it was: the browser reads it afresh, without what a script changed.
      for (let child = node.first; child !== null; child = child.next)
        if (child.dom !== null && child.kind !== DOM_NODE.Element) child.dom.nodeValue = hoverable(child.text)
      shown.rules = wanted
      shown.done = []
    }
    const sheet = has_sheet(dom) ? dom.sheet : null
    if (sheet !== null) rules_drawn(sheet, wanted, shown.done)
  }
  /** Where a part is scrolled. One the browser did not scroll so far (it is hidden, its pictures have not loaded) is tried again. */
  const write_scroll = (node: TNode) => {
    const { dom, shown, x, y } = node
    const { contentWindow } = iframe
    unscrolled.delete(node)
    if (dom === null) return
    scrollers.add(node)
    if (node === root) {
      if (contentWindow === null) return
      contentWindow.scrollTo(x, y)
      if (far(contentWindow.scrollX, x) || far(contentWindow.scrollY, y)) unscrolled.add(node)
    } else if (is_element(dom)) {
      dom.scrollLeft = x
      dom.scrollTop = y
      if (far(dom.scrollLeft, x) || far(dom.scrollTop, y)) unscrolled.add(node)
      if (shown === null) return
      shown.x = x
      shown.y = y
    }
  }
  /**
   * The dialogs and popovers over the page, in the order they were opened, which is the order they are
   * drawn in. Opening one closes others by itself, and closing it opens none of them again: so what is
   * open is told by the whole order. Where that is as it was, nothing is done; else all again, from the
   * first that differs or that the browser no longer holds open.
   */
  const write_open = () => {
    const wanted = [...tops].flatMap((node) => {
      const how = open_as(node)
      return node.dom === null || how === null || how === 'in place' ? [] : [{ opened: node.opened, dom: node.dom, how }]
    })
    // A picture says only which are open: a popover stays open over a dialog, never under one.
    wanted.sort((a, b) => a.opened - b.opened || Number(a.how === 'popover') - Number(b.how === 'popover'))
    const alike = (at: number) => over[at]?.dom === wanted[at]?.dom && over[at]?.how === wanted[at]?.how
    const as_it_was = over.length === wanted.length && over.every(({ dom, how, stood }, at) => alike(at) && stands_over(dom, how) === stood)
    if (!as_it_was) {
      let same = 0
      for (const { dom, how } of over) {
        if (!alike(same) || !stands_over(dom, how)) break
        same += 1
      }
      for (const { dom, how } of over.slice(same).reverse()) attempt(() => close_over(dom, how))
      for (const { dom, how } of wanted.slice(same)) attempt(() => open_over(dom, how))
      over = wanted.map(({ dom, how }) => ({ dom, how, stood: stands_over(dom, how) }))
    }
    for (const node of tops) {
      const { dom } = node
      if (dom === null || !is_element(dom) || !is_dialog(dom)) continue
      const how = open_as(node)
      if (how === 'in place' && !dom.open) dom.setAttribute('open', '')
      else if (how === null && dom.open) dom.close()
    }
  }
  const write_adopted = (page: Document) => {
    // The frame's own constructor: a sheet is adopted only by the document it was made for.
    const Sheet = page.defaultView?.CSSStyleSheet
    if (Sheet === undefined) return
    page.adoptedStyleSheets = adopted.flatMap((id) => {
      const one = sheets.get(id)
      if (one === undefined) return []
      const sheet = (one.sheet ??= new Sheet())
      if (one.shown !== one.rules) {
        const { first, text } = one
        attempt(() => sheet.replaceSync(text === null ? '' : hoverable(text)))
        one.done = []
        one.shown = one.rules
        if (text === null)
          for (const rule of first)
            attempt(() => void sheet.insertRule(hoverable(String(rule['rule'])), number(rule['index']) ?? sheet.cssRules.length))
      }
      rules_drawn(sheet, one.rules, one.done)
      return [sheet]
    })
  }

  /** The whole page, in a document of its own. */
  const draw_all = (page: Document, top: TNode) => {
    const mode = top.wire.type === DOM_NODE.Document ? top.wire.compatMode : undefined
    hovered = []
    if (root_shown !== null) unmake(root_shown)
    if (page !== page_shown) for (const one of sheets.values()) one.sheet = one.shown = null
    over = []
    page.open()
    page.write(mode === 'BackCompat' ? '<html></html>' : '<!DOCTYPE html><html></html>')
    page.close()
    while (page.firstChild !== null) page.removeChild(page.firstChild)
    top.dom = page
    root_shown = top
    page_shown = page
    for (let child = top.first; child !== null; child = child.next) {
      const dom = make(child, page)
      // A second root element in a picture: the first is the page.
      if (dom !== null) attempt(() => page.appendChild(dom))
    }
    own_style = page.createElement('style')
    own_style.setAttribute('data-rp-player', '')
    // A frame runs no script, so a `<noscript>` (kept by recordings before v0.6.0) would draw: hidden, as the
    // page hid it. Where a part is scrolled is the visit's to say: at once, and never the browser's guess at what was read.
    own_style.textContent = ['noscript{display:none!important}', '*{overflow-anchor:none;scroll-behavior:auto!important}', ...own_rules].join('\n')
    if (top.x !== 0 || top.y !== 0) late_scrolls.push(top)
  }
  /** The run of nodes `node` stands in that are not drawn yet, each put before the next one that is. */
  const draw_run = (node: TNode, parent: Node, page: Document) => {
    let last = node
    while (last.next !== null && last.next.dom?.parentNode !== parent) last = last.next
    let before = last.next?.dom ?? null
    for (let at: TNode | null = last; at !== null && at.dom?.parentNode !== parent; at = at.prev) {
      if (at.dom !== null) continue
      const dom = make(at, page)
      const here = before
      // Where the frame refuses it, the page draws without it.
      if (dom !== null && attempt(() => parent.insertBefore(dom, here))) before = dom
    }
  }

  const flush = (): boolean => {
    const page = iframe.contentDocument
    const top = root
    redrawn = false
    if (page === null || top === null) return false
    // Its wrapper moved elsewhere in a console's page: the browser gave the frame a new document.
    const afresh = top !== root_shown || page !== page_shown
    if (!afresh && moved.size === 0 && changed.size === 0 && !readopt) return false
    redrawn = !afresh
    if (afresh) {
      draw_all(page, top)
      readopt = readopt || adopted.length > 0
    } else {
      // One taken away may be what had closed another.
      reopen ||= moved.size > 0 && tops.size > 0
      for (const node of moved) {
        if (node.dom === null || node.linked) continue
        node.dom.parentNode?.removeChild(node.dom)
        unmake(node)
      }
      for (const node of moved) {
        const into = node.parent?.dom ?? null
        if (node.linked && node.dom === null && !node.refused && into !== null) draw_run(node, into, page)
      }
      for (const node of changed) if (node.dom !== null) redraw(node, node.dom, page)
    }
    moved.clear()
    changed.clear()
    if (own_style !== null && page.documentElement !== null && own_style.parentNode !== page.documentElement)
      page.documentElement.appendChild(own_style)
    const [of_rules, of_scrolls] = [late_rules, late_scrolls]
    late_rules = []
    late_scrolls = []
    // A rule, a dialog or a scroll this browser refuses: the page draws without it.
    for (const node of of_rules) attempt(() => write_rules(node))
    if (readopt) attempt(() => write_adopted(page))
    readopt = false
    if (reopen) attempt(write_open)
    reopen = false
    for (const node of new Set([...unscrolled, ...of_scrolls])) attempt(() => write_scroll(node))
    return true
  }

  const rest = () => {
    const page = iframe.contentDocument
    if (page === null || !redrawn || !Predicate.hasProperty(page, 'getAnimations')) return
    for (const moving of page.getAnimations()) if (Predicate.hasProperty(moving, 'transitionProperty')) attempt(() => moving.finish())
    for (const node of scrollers) if (node !== root && node.dom !== null && is_element(node.dom) && (far(node.dom.scrollLeft, node.x) || far(node.dom.scrollTop, node.y))) write_scroll(node)
  }

  /* ── What the pointer is over ──────────────────────────────────────────── */

  const hover_at = (target: Node | null) => {
    const chain: Array<Element> = []
    for (let at = target; at !== null; at = at.parentNode) if (is_element(at)) chain.push(at)
    const was = hovered
    hovered = chain
    if (chain.length === was.length && chain.every((element, at) => was[at] === element)) return
    for (const element of was) if (!chain.includes(element)) element.classList.remove(HOVER_CLASS)
    for (const element of chain) if (!was.includes(element)) element.classList.add(HOVER_CLASS)
  }

  return {
    picture,
    mutate,
    scroll,
    input,
    rules,
    adopt,
    film,
    undoing: (back) => void log.push(back),
    changes: () => log.length,
    back: (to) => {
      while (log.length > to) log.pop()?.()
    },
    flush,
    rest,
    hover: (id) => {
      const node = id === undefined ? undefined : nodes.get(id)
      hover_at(node !== undefined && stands(node) ? node.dom : null)
    },
    hover_at,
    close: () => {
      if (root_shown !== null) unmake(root_shown)
      root_shown = null
    },
  }
}
