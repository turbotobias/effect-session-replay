/**
 * A replay in the DOM format (the head's `format` is `rrweb`): each chunk is a
 * JSON array of events, with what the product masks and cuts already done in
 * the tab (`../record-dom`).
 *
 * The wire is rrweb 2's, its numbers written out here and fixed: visits rrweb's
 * own recorder made (before v0.6.0) are kept in it, and play in the core's
 * player (`../player-dom/play.ts`) as the core's own do.
 *
 * Total and synchronous, so plain values (R1). Its shapes are Schemas (`./shape.ts`: `DomEvent`,
 * `DomAttribute`, `DomOffset`, `DomWords`), read here as types alone: the recorder and the player
 * run in a guest's tab, which carries no Schema, so what they read of the wire is checked here by
 * `Predicate`, field by field.
 */
// @effect-diagnostics preferEffectArray:off a visitor's page reads its marks with this and carries no effect/Array (scripts/cost.mjs --payload; docs/effect-rules.md, hot paths)
import * as Predicate from 'effect/Predicate'

import type { DomAttribute, DomEvent, DomOffset, DomWords } from './shape'

/** One of rrweb's events, as the core reads it: its kind, its moment, its data (`DomEvent`). */
export type TDomEvent = typeof DomEvent.Type

/** Anything an event's data may hold: read field by field, never trusted. */
type TWire = TDomEvent['data']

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
  /** What was drawn on a canvas, in the core's own shape (`./canvas.ts`); rrweb's, which this is not, was never recorded. */
  Canvas: 9,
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

/** An attribute's value as a serialised node carries it: rrweb wrote some as numbers or `true` (`DomAttribute`). */
export type TDomAttribute = typeof DomAttribute.Type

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
 * - `rr_popover_open` — a popover shown.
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

/** Where a still page was scrolled to as its picture was taken (`DomOffset`). */
export type TDomOffset = typeof DomOffset.Type

/** The one pseudo-class a drawn page cannot have by itself: a rule for `:hover` is copied for this class. */
export const HOVER_CLASS = 'rp-hover'

/**
 * The custom event the recorder adds while a still page is in view, so a
 * reader who is only reading shows as still there.
 */
export const ALIVE_TAG = 'alive'

/**
 * The custom event a page is named by as the tab comes to it (v0.14.0), `{ tag: 'page', payload: { path } }`: as the
 * product names it (`ReplayPages.here`), and also where a script turned the page with no new picture.
 */
export const PAGE_TAG = 'page'

/** The custom event a mark of the visit's story is kept as: `{ tag: 'story', payload: TStoryMark }`. */
export const STORY_TAG = 'story'

/** A field of an event's data, whatever the data is. */
export const data_field = (event: TDomEvent, key: string) => field_of(event.data, key)

/** Is this something rrweb's events are made of: an object with a kind and a moment, both finite numbers? */
export const is_dom_event = <I>(value: I): value is I & TDomEvent =>
  Number.isFinite(field_of(value, 'type')) && Number.isFinite(field_of(value, 'timestamp'))

/** What a DOM player draws in words: the panel where a part was left out (`DomWords`). */
export type TDomWords = typeof DomWords.Type

/** The core's English. */
export const DOM_WORDS_EN: TDomWords = { hidden: 'Hidden for privacy' }

/* ── Inside a left-out part ──────────────────────────────────────────────── */

/**
 * An object's field, whatever the object is (an array's too): nothing of what is not one. One
 * `Reflect.get`, not `Predicate.hasProperty` (`in`, then the read): this runs for every node of
 * every picture, and one lookup is a fifth faster over a 33k-node page and 40k changes (measured).
 */
const field_of = <A>(value: A, key: string): TWire =>
  Predicate.isObjectOrArray(value) ? Reflect.get(value, key) : undefined

/** The objects in a list field, or none. */
const list_of = <A>(value: A, key: string): ReadonlyArray<object> => {
  const list = field_of(value, key)
  return Array.isArray(list) ? list.filter(Predicate.isObjectOrArray) : []
}

/** Did the recorder leave this serialised node out (rrweb's `blockSelector`): only its class and its size came. */
export const is_left_out = <A>(node: A): boolean => {
  const attributes = field_of(node, 'attributes')
  return (
    Predicate.isObjectOrArray(attributes) &&
    (Predicate.hasProperty(attributes, 'rr_width') || Predicate.hasProperty(attributes, 'rr_height'))
  )
}

/** What `left_out` knows of a recording so far. */
export type TLeftOut = {
  /** Is this node a left-out part: drawn as a panel, nothing ever in it. */
  readonly panel: <A>(id: A) => boolean
  /**
   * The event with everything inside a left-out part taken out: the same event when nothing of
   * it was, a copy of it when some was, `undefined` when nothing of it is left.
   */
  readonly kept: <E extends TDomEvent>(event: E) => E | undefined
}

/**
 * What lies inside a left-out part, followed through a recording, so nothing of it is sent or
 * drawn. rrweb leaves out a blocked element's children, but not a blocked frame's page: once a
 * same-origin frame has loaded, it records the frame's document as a change that attaches it to the
 * frame (`isAttachIframe`), and every change in it after. A player that draws the left-out frame as
 * a panel (`censorer`) has no frame to put that document in, and without this the replay's own page
 * would be drawn over by it: white.
 *
 * One per recording or player, given every event in order: it learns the left-out parts from each
 * full snapshot and each addition, and what was added into them after. A full snapshot starts it
 * again, as it starts the record of the page. Its two sets are native and written in place: it runs
 * over every node and every change in a guest's tab.
 */
export const left_out = (): TLeftOut => {
  /** The ids of the left-out parts, and of every node added into one after. */
  const panels = new Set<TWire>()
  const inside = new Set<TWire>()
  const held = (id: TWire): boolean => panels.has(id) || inside.has(id)
  /** A node and all it holds, as it came: each left-out part in it, a panel. */
  const learn = (node: TWire): void => {
    if (is_left_out(node)) keep_id(panels, node)
    list_of(node, 'childNodes').forEach(learn)
  }
  /** A node added into a left-out part, and all it holds: never sent, never drawn. */
  const bury = (node: TWire): void => {
    keep_id(inside, node)
    list_of(node, 'childNodes').forEach(bury)
  }
  /** A change of nodes, with those of a left-out part taken out. */
  const changed = <E extends TDomEvent>(event: E): E | undefined => {
    const said = list_of(event.data, 'adds')
    const adds = said.filter((add) => {
      const shown = !held(field_of(add, 'parentId'))
      ;(shown ? learn : bury)(field_of(add, 'node'))
      return shown
    })
    // Most pages leave nothing out: the rest is as it came.
    if (panels.size === 0 && inside.size === 0) return event
    const removes = list_of(event.data, 'removes')
    const texts = list_of(event.data, 'texts')
    const attributes = list_of(event.data, 'attributes')
    const outside = (change: object): boolean => !inside.has(field_of(change, 'id'))
    const left = {
      adds,
      removes: removes.filter((remove) => !held(field_of(remove, 'parentId')) && outside(remove)),
      texts: texts.filter(outside),
      attributes: attributes.filter(outside),
    }
    const before = said.length + removes.length + texts.length + attributes.length
    const after = left.adds.length + left.removes.length + left.texts.length + left.attributes.length
    if (after === before) return event
    return after === 0 ? undefined : { ...event, data: { ...data_of(event), ...left } }
  }
  const kept = <E extends TDomEvent>(event: E): E | undefined => {
    if (event.type === DOM_EVENT.FullSnapshot) {
      panels.clear()
      inside.clear()
      learn(data_field(event, 'node'))
      return event
    }
    if (event.type !== DOM_EVENT.IncrementalSnapshot) return event
    if (data_field(event, 'source') === DOM_SOURCE.Mutation) return changed(event)
    // Any other change aimed at a node inside a left-out part: a scroll, a field, a click, a move.
    if (inside.size === 0) return event
    if (inside.has(data_field(event, 'id'))) return undefined
    // What a move or a selection lists, each aimed at a node.
    const key = Array.isArray(data_field(event, 'positions')) ? 'positions' : 'ranges'
    const said = data_field(event, key)
    if (!Array.isArray(said)) return event
    const left = list_of(event.data, key).filter(
      (one) => !inside.has(field_of(one, 'id')) && !inside.has(field_of(one, 'start')) && !inside.has(field_of(one, 'end')),
    )
    if (left.length === said.length) return event
    return left.length === 0 ? undefined : { ...event, data: { ...data_of(event), [key]: left } }
  }
  return { panel: (id) => panels.has(id), kept }
}

/** A node's id among `ids`, when it has one: a number, as every node of the wire's is. */
const keep_id = (ids: Set<TWire>, node: TWire): void => {
  const id = field_of(node, 'id')
  if (Predicate.isNumber(id)) ids.add(id)
}

/** An event's data, to copy with what is left of it: nothing of what is not an object, which has no list to cut. */
const data_of = (event: TDomEvent) => (Predicate.isObject(event.data) ? event.data : {})
