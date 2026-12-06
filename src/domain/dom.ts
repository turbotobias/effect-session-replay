/**
 * A replay in the DOM format (v0.2.0; the head's `format` is `rrweb`, its first
 * name): each chunk is a JSON array of events, with what the product masks and
 * cuts already done in the tab (`../record-dom`). Until v0.6.0 rrweb's recorder
 * made them and rrweb's player drew them; from v0.6.0 the core's own do
 * (`../record-dom/capture.ts`, `../player-dom/play.ts`), on the same wire, so a
 * visit recorded either way plays in the core's player.
 *
 * The wire's numbers are rrweb 2's, written out here and fixed: a chunk kept
 * before v0.6.0 is read by them.
 *
 * Total and synchronous, so plain values (R1).
 */

/** One of rrweb's events, as the core reads it: its kind, its moment, its data. */
export type TDomEvent = {
  readonly type: number
  readonly timestamp: number
  readonly data?: unknown
  readonly delay?: number
}

/** rrweb's kinds of event (`EventType`). */
export const DOM_EVENT = {
  DomContentLoaded: 0,
  Load: 1,
  FullSnapshot: 2,
  IncrementalSnapshot: 3,
  Meta: 4,
  Custom: 5,
  Plugin: 6,
} as const

/** What an incremental snapshot is of (`IncrementalSource`). */
export const DOM_SOURCE = {
  Mutation: 0,
  MouseMove: 1,
  MouseInteraction: 2,
  Scroll: 3,
  ViewportResize: 4,
  Input: 5,
  TouchMove: 6,
  MediaInteraction: 7,
  StyleSheetRule: 8,
  Drag: 12,
  StyleDeclaration: 13,
  AdoptedStyleSheet: 15,
} as const

/** A mouse interaction's kind (`MouseInteractions`). */
export const DOM_INTERACTION = {
  MouseUp: 0,
  MouseDown: 1,
  Click: 2,
  ContextMenu: 3,
  DblClick: 4,
  Focus: 5,
  Blur: 6,
  TouchStart: 7,
  TouchEnd: 9,
  TouchCancel: 10,
} as const

/** A mouse interaction's kind (`MouseInteractions`): a click, a tap. */
export const DOM_CLICK = DOM_INTERACTION.Click

/** What pressed (`PointerTypes`). */
export const DOM_POINTER = { Mouse: 0, Pen: 1, Touch: 2 } as const

/** A serialised node's kind (`NodeType`). */
export const DOM_NODE = {
  Document: 0,
  DocumentType: 1,
  Element: 2,
  Text: 3,
  CDATA: 4,
  Comment: 5,
} as const

/** An attribute's value as a serialised node carries it: rrweb wrote some as numbers or `true`. */
export type TDomAttribute = string | number | boolean | null

/**
 * A node as a full snapshot or an addition carries it (rrweb-snapshot's `serializedNodeWithId`).
 * An element may carry the wire's own attributes beside its page's:
 *
 * - `_cssText` — a stylesheet's rules as the browser read them, its URLs whole: a `<link>`'s
 *   in place of its address, a `<style>`'s in place of its text, so a visit draws with the
 *   styles it had, not today's;
 * - `rr_width`, `rr_height` — a part left out: its size alone (`is_left_out`);
 * - `rr_scrollLeft`, `rr_scrollTop` — where it was scrolled to;
 * - `rr_open_mode` — an open `<dialog>`: `modal` or `non-modal`;
 * - `rr_popover_open` (v0.6.0) — a popover shown.
 */
export type TDomNode =
  | { readonly type: 0; readonly id: number; readonly childNodes: ReadonlyArray<TDomNode>; readonly compatMode?: string }
  | { readonly type: 1; readonly id: number; readonly name: string; readonly publicId: string; readonly systemId: string }
  | {
      readonly type: 2
      readonly id: number
      readonly tagName: string
      readonly attributes: Readonly<Record<string, TDomAttribute>>
      readonly childNodes: ReadonlyArray<TDomNode>
      readonly isSVG?: true
      readonly needBlock?: boolean
    }
  | { readonly type: 3; readonly id: number; readonly textContent: string; readonly isStyle?: true }
  | { readonly type: 4 | 5; readonly id: number; readonly textContent: string }

/** Where a still page was scrolled to as its picture was taken. */
export type TDomOffset = { readonly left: number; readonly top: number }

/** The one pseudo-class a drawn page cannot have by itself: a rule for `:hover` is copied for this class (v0.6.0). */
export const HOVER_CLASS = 'rp-hover'

/**
 * The custom event the recorder adds while a still page is in view, so a
 * reader who is only reading shows as still there.
 */
export const ALIVE_TAG = 'alive'

/** The custom event a mark of the visit's story is kept as (v0.4.0): `{ tag: 'story', payload: TStoryMark }`. */
export const STORY_TAG = 'story'

/** A field of an event's data, whatever the data is. */
export const data_field = (event: TDomEvent, key: string): unknown =>
  typeof event.data === 'object' && event.data !== null ? Reflect.get(event.data, key) : undefined

/** Is this something rrweb's events are made of: an object with a kind and a moment? */
export const is_dom_event = (value: unknown): value is TDomEvent =>
  typeof value === 'object' &&
  value !== null &&
  typeof Reflect.get(value, 'type') === 'number' &&
  typeof Reflect.get(value, 'timestamp') === 'number' &&
  Number.isFinite(Reflect.get(value, 'timestamp'))

/** What a DOM player draws in words: the panel where a part was left out. */
export type TDomWords = {
  readonly hidden: string
}

/** The core's English. */
export const DOM_WORDS_EN: TDomWords = { hidden: 'Hidden for privacy' }

/* ── Inside a left-out part ──────────────────────────────────────────────── */

/** An object's own field, whatever the object is. */
const field_of = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined

/** The objects in a list field, or none. */
const list_of = (value: unknown, key: string): ReadonlyArray<object> => {
  const list = field_of(value, key)
  return Array.isArray(list) ? list.filter((one): one is object => typeof one === 'object' && one !== null) : []
}

/** Did the recorder leave this serialised node out (rrweb's `blockSelector`): only its class and its size came. */
export const is_left_out = (node: unknown): boolean => {
  const attributes = field_of(node, 'attributes')
  return typeof attributes === 'object' && attributes !== null && ('rr_width' in attributes || 'rr_height' in attributes)
}

/** What `left_out` knows of a recording so far. */
export type TLeftOut = {
  /** Is this node a left-out part: drawn as a panel, nothing ever in it. */
  readonly panel: (id: unknown) => boolean
  /**
   * The event with everything inside a left-out part taken out: the same event when nothing of
   * it was, a copy of it when some was, `undefined` when nothing of it is left.
   */
  readonly kept: <E extends TDomEvent>(event: E) => E | undefined
}

/**
 * What lies inside a left-out part, followed through a recording, so nothing of it is sent or
 * drawn (2026-12-06). rrweb leaves out a blocked element's children, but not a blocked frame's
 * page: once a same-origin frame has loaded, it records the frame's document as a change that
 * attaches it to the frame (`isAttachIframe`), and every change in it after. A player that draws
 * the left-out frame as a panel (`censorer`) has no frame to put that document in, and rrweb builds
 * it into the replay's own page instead: the whole page white. Keawloon's every visit played white
 * from v0.2.0 to v0.3.2, its pages holding a blank frame; the recorder had sent the frame's page.
 *
 * One per recording or player, given every event in order: it learns the left-out parts from each
 * full snapshot and each addition, and what was added into them after. A full snapshot starts it
 * again, as it starts rrweb's own record of the page.
 */
export const left_out = (): TLeftOut => {
  /** Ids as keys: a plain object, so neither a `Map` nor Effect's collections reach a guest's page. */
  let panels: Record<number, true> = {}
  let inside: Record<number, true> = {}
  const id_of = (node: unknown): number | undefined => {
    const id = field_of(node, 'id')
    return typeof id === 'number' ? id : undefined
  }
  const has = (ids: Record<number, true>, id: unknown): boolean => typeof id === 'number' && id in ids
  const held = (id: unknown): boolean => has(panels, id) || has(inside, id)
  /** A node and all it holds, as it came: each left-out part in it, a panel. */
  const learn = (node: unknown): void => {
    const id = id_of(node)
    if (id !== undefined && is_left_out(node)) panels[id] = true
    for (const child of list_of(node, 'childNodes')) learn(child)
  }
  /** A node added into a left-out part, and all it holds: never sent, never drawn. */
  const bury = (node: unknown): void => {
    const id = id_of(node)
    if (id !== undefined) inside[id] = true
    for (const child of list_of(node, 'childNodes')) bury(child)
  }
  const kept = <E extends TDomEvent>(event: E): E | undefined => {
    if (event.type === DOM_EVENT.FullSnapshot) {
      panels = {}
      inside = {}
      learn(data_field(event, 'node'))
      return event
    }
    if (event.type !== DOM_EVENT.IncrementalSnapshot) return event
    if (data_field(event, 'source') === DOM_SOURCE.Mutation) {
      const adds = list_of(event.data, 'adds').filter((add) => {
        if (!held(field_of(add, 'parentId'))) {
          learn(field_of(add, 'node'))
          return true
        }
        bury(field_of(add, 'node'))
        return false
      })
      const removes = list_of(event.data, 'removes').filter(
        (remove) => !held(field_of(remove, 'parentId')) && !has(inside, field_of(remove, 'id')),
      )
      const texts = list_of(event.data, 'texts').filter((change) => !has(inside, field_of(change, 'id')))
      const attributes = list_of(event.data, 'attributes').filter((change) => !has(inside, field_of(change, 'id')))
      const before = ['adds', 'removes', 'texts', 'attributes'].reduce((n, key) => n + list_of(event.data, key).length, 0)
      const after = adds.length + removes.length + texts.length + attributes.length
      if (after === before) return event
      if (after === 0) return undefined
      return { ...event, data: { ...(typeof event.data === 'object' ? event.data : {}), adds, removes, texts, attributes } }
    }
    // Any other change aimed at a node inside a left-out part: a scroll, a field, a click, a move.
    if (has(inside, data_field(event, 'id'))) return undefined
    for (const key of ['positions', 'ranges']) {
      const said = data_field(event, key)
      if (!Array.isArray(said)) continue
      const left = list_of(event.data, key).filter(
        (one) => !has(inside, field_of(one, 'id')) && !has(inside, field_of(one, 'start')) && !has(inside, field_of(one, 'end')),
      )
      if (left.length === said.length) return event
      if (left.length === 0) return undefined
      return { ...event, data: { ...(typeof event.data === 'object' ? event.data : {}), [key]: left } }
    }
    return event
  }
  return { panel: (id) => has(panels, id), kept }
}
