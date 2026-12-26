/**
 * What a private page put on the page, kept back from every picture after it. A router says the next address while the page
 * before it still stands, and some of that page stays for good: a name in the header, a part the next page is drawn in. So
 * the address alone does not say what may be sent. What came while it was private is marked here, for as long as it stands:
 *
 * - an element goes as a part left out, its class and its size alone; a text as stars; an attribute that tells something, not;
 * - a text or an attribute changed once the page is another is that page's own, and goes as any other;
 * - what is put or changed in a marked element once the page is another opens it: that goes, and what stood beside it
 *   stays marked.
 *
 * Read from what a `MutationObserver` tells, by the address as it tells it. A page with no private one before it asks nothing.
 */
// effect-allow-file(no-loop, no-let, no-nullish-compare): runs on a visitor's page, per change of it, with no Effect (docs/effect-rules.md, hot paths)
// @effect-diagnostics preferEffectArray:off the same
import { attribute_kind } from './attributes'

export type TApart = {
  /** Is anything marked at all? Asked first, wherever the rest is. */
  readonly any: () => boolean
  /** Is this node marked, by itself? */
  readonly holds: (node: Node) => boolean
  /** Is this attribute of it kept back? */
  readonly keeps: (element: Element, name: string) => boolean
  /** Is it marked, or in what is, or is anything in it: may its words not be said? */
  readonly near: (element: Element) => boolean
  /** A batch of changes, heard on a private page or not: what was a part left out, and goes from now on, with what is in it. */
  readonly read: (records: ReadonlyArray<MutationRecord>, is_private: boolean) => ReadonlySet<Element>
}

/** How the page looks and what runs on it: never marked, nor the text in it. */
const SHEETS = new Set(['style', 'link', 'script', 'meta', 'noscript', 'base'])
/** The page itself, which every page stands in, and which a theme is said on. */
const ROOTS = new Set(['html', 'head', 'body'])
/** An SVG's own drawing: a code to scan is one. */
const DRAWN = new Set(['d', 'points'])

const NONE: ReadonlySet<Element> = new Set()
const is_element = (node: Node): node is Element => node.nodeType === 1
const is_one_of = (tags: ReadonlySet<string>, node: Node | null): boolean => node !== null && is_element(node) && tags.has(node.localName)

/** Does an attribute tell more than how its element looks? */
const tells = (element: Element, name: string): boolean => {
  const kind = attribute_kind(name)
  if (is_one_of(ROOTS, element) && (kind === 'style' || name.startsWith('data-'))) return false
  if (kind === 'style') return /url\(|["']/i.test(element.getAttribute(name) ?? '')
  return kind !== 'plain' || DRAWN.has(name)
}

export const start_apart = (): TApart => {
  let any = false
  const nodes = new WeakSet<Node>()
  const names = new WeakMap<Element, Set<string>>()

  const mark = (node: Node) => {
    if (!is_one_of(SHEETS, node) && !is_one_of(SHEETS, node.parentNode)) nodes.add(node)
  }
  const keep = (element: Element, name: string) => {
    if (is_one_of(SHEETS, element) || !tells(element, name)) return
    const kept = names.get(element)
    if (kept === undefined) names.set(element, new Set([name]))
    else kept.add(name)
  }
  /** Is it marked, or in what is? Not where it is in one of `own`, put there since. */
  const held = (node: Node | null, own?: ReadonlySet<Node>): boolean => {
    for (let at = node; at !== null; at = at.parentNode) {
      if (nodes.has(at)) return true
      if (own?.has(at) === true) return false
    }
    return false
  }

  /** Of a batch: the nodes that came with it, and each that stood on the page before it and was taken off, with what it was first taken out of. */
  const moves = (records: ReadonlyArray<MutationRecord>): { readonly came: ReadonlySet<Node>; readonly off: ReadonlyMap<Node, Node> } => {
    const came = new Set<Node>()
    const off = new Map<Node, Node>()
    for (const { target, removedNodes, addedNodes } of records) {
      for (const node of removedNodes) if (!came.has(node) && !off.has(node)) off.set(node, target)
      for (const node of addedNodes) if (!off.has(node)) came.add(node)
    }
    return { came, off }
  }
  /**
   * What was taken out of a marked part is marked itself, wherever it went. Until no more is: what one change took out may
   * have held what an earlier one did.
   */
  const taken_out = ({ came, off }: ReturnType<typeof moves>) => {
    for (let more = true; more; ) {
      more = false
      for (const [node, from] of off) {
        if (nodes.has(node) || !held(from, came)) continue
        mark(node)
        more ||= nodes.has(node)
      }
    }
  }

  /** Changes of a private page: what it put there, and what it changed. What was there before it, and was moved, is not its own. */
  const heard_private = (records: ReadonlyArray<MutationRecord>) => {
    any = true
    const moved = moves(records)
    for (const { type, target, addedNodes, attributeName } of records) {
      if (type === 'characterData') mark(target)
      else if (attributeName !== null && is_element(target)) keep(target, attributeName)
      for (const node of addedNodes) if (moved.came.has(node)) mark(node)
    }
    taken_out(moved)
  }

  /** What holds `node` is marked no more, up to the page itself; all that stood in it is, but what is `fresh`. */
  const open = (node: Node | null, fresh: ReadonlySet<Node>, opened: Set<Element>) => {
    const path: Array<Element> = []
    for (let at = node; at !== null && is_element(at); at = at.parentNode) path.push(at)
    // From the page down: in a marked part all is of the private page, until a part put there since, whose own is not.
    let theirs = false
    for (let at = path.length - 1; at >= 0; at -= 1) {
      const element = path[at]
      if (element === undefined) continue
      if (nodes.delete(element)) theirs = true
      else if (fresh.has(element)) theirs = false
      if (!theirs) continue
      opened.add(element)
      for (const name of element.getAttributeNames()) keep(element, name)
      for (const child of element.childNodes) if (child !== path[at - 1] && !fresh.has(child)) mark(child)
    }
  }

  /** Changes of a page that may be recorded, with some of a private one on it. */
  const heard_after = (records: ReadonlyArray<MutationRecord>): ReadonlySet<Element> => {
    taken_out(moves(records))
    const fresh = new Set<Node>()
    for (const { type, target, addedNodes } of records) {
      if (type === 'characterData') fresh.add(target)
      else for (const node of addedNodes) if (!nodes.has(node)) fresh.add(node)
    }
    const opened = new Set<Element>()
    for (const node of fresh) {
      nodes.delete(node)
      open(node.parentNode, fresh, opened)
    }
    for (const { target, attributeName } of records) {
      if (attributeName === null || !is_element(target)) continue
      if (tells(target, attributeName)) open(target, fresh, opened)
      const kept = names.get(target)
      kept?.delete(attributeName)
      if (kept?.size === 0) names.delete(target)
    }
    return opened
  }

  return {
    any: () => any,
    holds: (node) => any && nodes.has(node),
    keeps: (element, name) => any && names.get(element)?.has(name) === true,
    near: (element) => {
      if (!any) return false
      const inside = (node: Node): boolean => {
        if (nodes.has(node) || (is_element(node) && names.has(node))) return true
        for (let child = node.firstChild; child !== null; child = child.nextSibling) if (inside(child)) return true
        return false
      }
      return held(element) || inside(element)
    },
    read: (records, is_private) => {
      if (is_private) heard_private(records)
      else if (any) return heard_after(records)
      return NONE
    },
  }
}
