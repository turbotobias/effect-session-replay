/**
 * The DOM recorder's shapes, as Schemas: the visit it keeps in the tab, a chunk it sends, the
 * events its capture makes, and what `record()` is told.
 *
 * Read for their types only (`import type`): the recorder's own chunk carries no Schema (a guest's
 * page pays for every kilobyte, `test/browser.test.ts`), so it builds these by hand, and these say
 * what it must build. A test, a console or a Worker decodes with them.
 *
 * @see ./capture.ts — the events
 * @see ./index.ts — the visit and its chunks
 */
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'

import { DOM_INTERACTION, DOM_POINTER, DOM_SOURCE, type TDomNode } from '../domain/dom'
import { REPLAY_ID } from '../domain/plain'
import { CanvasFrame, DomAttribute, ReplayHead } from '../domain/shape'
import { StoryMark } from '../domain/story'

/* ── What `record()` is told ─────────────────────────────────────────────── */

/** The product's tags, in its words: `{ user: 'u_123', plan: 'pro' }`. */
export const RecordTags = Schema.Record(Schema.String, Schema.String)

/** A function that gives the tags: which, a function's type does not say until it is called. */
const is_tags_now = <A>(value: A): value is A & (() => typeof RecordTags.Type) => Predicate.isFunction(value)

/** The tags, read as each chunk goes. */
export const RecordTagsNow = Schema.declare(is_tags_now, { expected: 'a function that gives the tags' })

/** What `record` can be told (`../browser`); every part has a default. */
export const RecordOptions = Schema.Struct({
  /** Where your server mounts the replay routes, on this origin: `/api` by default (`handler`'s `endpoint`). */
  endpoint: Schema.optionalKey(Schema.Union([Schema.TemplateLiteral(['/', Schema.String]), Schema.Literal('')])),
  /** Pages never recorded, by path: `/^\/(account|checkout)/`. None by default. */
  private: Schema.optionalKey(Schema.instanceOf(RegExp)),
  /** The opt-out cookie: a browser holding `<cookie>=off` is never recorded. `replay` by default. */
  cookie: Schema.optionalKey(Schema.String),
  /** Elements whose words are masked (a reader's details), as a CSS selector. `[data-replay-mask]` by default. */
  mask: Schema.optionalKey(Schema.String),
  /** Elements left out entirely, sent as their size alone, as a CSS selector. `[data-replay-block]` by default. */
  block: Schema.optionalKey(Schema.String),
  /**
   * Canvases whose drawing is recorded, a few frames a second, as a CSS selector: `canvas`, or `#map`.
   * None by default, and their place is left empty: what is drawn cannot be masked, so name only those that
   * never show what a reader wrote. One inside a `mask` or a `block` part is never recorded.
   */
  canvas: Schema.optionalKey(Schema.String),
  /** The build the page runs, shown on each visit: a version or a commit. */
  build: Schema.optionalKey(Schema.String),
  /**
   * Whose visit it is, in your words, read as each chunk goes: `{ user: 'u_123', plan: 'pro' }`, or
   * a function that gives them. At most eight; shown on the visit, and the viewer finds by them.
   */
  tags: Schema.optionalKey(Schema.Union([RecordTags, RecordTagsNow])),
  /**
   * Gzip a big chunk in a worker, off your page's thread: yes by default. The worker comes from a
   * `blob:` address, so a Content-Security-Policy needs `worker-src blob:`; without it the browser
   * says so once a tab, and the page's own thread does it. `false` never tries.
   */
  worker: Schema.optionalKey(Schema.Boolean),
})

/* ── The visit and its chunks ────────────────────────────────────────────── */

/** The visit the tab records, as it keeps it between pages (`sessionStorage`). */
export const DomVisit = Schema.Struct({
  /** 32 hex digits: the recorder's own, or the product's (`ReplayShare`). */
  id: Schema.String.check(Schema.isPattern(REPLAY_ID)),
  /** The next chunk's number. */
  seq: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  /** A person's own touch was seen on it. */
  proved: Schema.Boolean,
  head: ReplayHead,
})

/** What the tab sends with: the browser's `fetch`, or a test's own. */
const is_send = <A>(value: A): value is A & ((input: string, init: RequestInit) => Promise<Response>) =>
  Predicate.isFunction(value)
/** Had a person touched the page? */
const is_touched = <A>(value: A): value is A & (() => boolean) => Predicate.isFunction(value)

/** Is this input a person's own? */
const is_person = <A>(value: A): value is A & ((event: Event) => boolean) => Predicate.isFunction(value)
/** A clock: the time now, in milliseconds. */
const is_clock = <A>(value: A): value is A & (() => number) => Predicate.isFunction(value)

/** What a product says to its DOM recorder beside its seams. */
export const DomOptions = Schema.Struct({
  /** The build the page runs, said on the head. */
  build: Schema.optionalKey(Schema.String),
  /** Where the tab keeps its visit between pages: `DOM_VISIT_KEY` by default. */
  visit_key: Schema.optionalKey(Schema.String),
  /**
   * Gzip a big chunk in a worker, off the page's thread (`./pack.ts`): no, unless the product says so,
   * as its Content-Security-Policy must let one come from a `blob:` address (`worker-src blob:`).
   */
  worker: Schema.optionalKey(Schema.Boolean),
  /** Canvases whose drawing is recorded, as a CSS selector (`RecordOptions`' own): none by default. */
  canvas: Schema.optionalKey(Schema.String),
  /** What the tab sends with: the browser's `fetch`; a test's own. */
  fetch: Schema.optionalKey(Schema.declare(is_send, { expected: 'a fetch' })),
  /** Is this input a person's own? The browser's `isTrusted`; a test says so for its own. */
  person: Schema.optionalKey(Schema.declare(is_person, { expected: 'a test of an event' })),
  /** Had a person touched the page before the recorder came (`hear_touch`, `./touch.ts`)? The visit is then theirs from the start. */
  touched: Schema.optionalKey(Schema.declare(is_touched, { expected: 'whether a person has touched the page' })),
  /** The clock: Effect's (`Clock`); a test's own. */
  now: Schema.optionalKey(Schema.declare(is_clock, { expected: 'a clock' })),
})

/** One chunk ready to go: where, its head's header, and its events as JSON. */
export const DomChunk = Schema.Struct({
  url: Schema.String,
  head: Schema.String,
  body: Schema.String,
})

/* ── The events the capture makes (`../domain/dom.ts`'s wire) ────────────── */

/** An id the capture gave a node; `-1` for a place inside nothing it sent. */
const NodeId = Schema.Int

const Attributes = Schema.Record(Schema.String, DomAttribute)

/** A node as a full snapshot or an addition carries it (`TDomNode`). */
export const DomNode: Schema.Codec<TDomNode> = Schema.Union([
  Schema.Struct({
    type: Schema.Literal(0),
    id: NodeId,
    childNodes: Schema.Array(Schema.suspend((): Schema.Codec<TDomNode> => DomNode)),
    compatMode: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({ type: Schema.Literal(1), id: NodeId, name: Schema.String, publicId: Schema.String, systemId: Schema.String }),
  Schema.Struct({
    type: Schema.Literal(2),
    id: NodeId,
    tagName: Schema.String,
    attributes: Attributes,
    childNodes: Schema.Array(Schema.suspend((): Schema.Codec<TDomNode> => DomNode)),
    isSVG: Schema.optionalKey(Schema.Literal(true)),
    needBlock: Schema.optionalKey(Schema.Boolean),
  }),
  Schema.Struct({ type: Schema.Literal(3), id: NodeId, textContent: Schema.String, isStyle: Schema.optionalKey(Schema.Literal(true)) }),
  Schema.Struct({ type: Schema.Literals([4, 5]), id: NodeId, textContent: Schema.String }),
])

/** A node gone from its parent. */
export const DomRemove = Schema.Struct({ parentId: NodeId, id: NodeId })

/** A node added: its parent, the sent sibling it goes before (none: last), and the node whole. */
export const DomAdd = Schema.Struct({ parentId: NodeId, nextId: Schema.NullOr(NodeId), node: DomNode })

/** A text's words now. */
export const DomText = Schema.Struct({ id: NodeId, value: Schema.String })

/** An element's attributes now: `null` is one taken away. */
export const DomAttributes = Schema.Struct({ id: NodeId, attributes: Attributes })

/** What the page added, removed, wrote and set. */
export const DomMutation = Schema.Struct({
  source: Schema.Literal(DOM_SOURCE.Mutation),
  removes: Schema.Array(DomRemove),
  adds: Schema.Array(DomAdd),
  texts: Schema.Array(DomText),
  attributes: Schema.Array(DomAttributes),
})

/** Where the pointer was, against when the samples went (`timeOffset`, ms, at most 0). */
export const DomPosition = Schema.Struct({ x: Schema.Finite, y: Schema.Finite, id: NodeId, timeOffset: Schema.Finite })

/** The pointer's samples since the last went: a mouse's or a finger's. */
export const DomMoves = Schema.Struct({
  source: Schema.Literals([DOM_SOURCE.MouseMove, DOM_SOURCE.TouchMove]),
  positions: Schema.Array(DomPosition),
})

/** A press, a tap, a click: what, on which node, where, and what pressed. */
export const DomInteraction = Schema.Struct({
  source: Schema.Literal(DOM_SOURCE.MouseInteraction),
  type: Schema.Literals([
    DOM_INTERACTION.MouseUp,
    DOM_INTERACTION.MouseDown,
    DOM_INTERACTION.Click,
    DOM_INTERACTION.ContextMenu,
    DOM_INTERACTION.DblClick,
    DOM_INTERACTION.TouchStart,
    DOM_INTERACTION.TouchEnd,
    DOM_INTERACTION.TouchCancel,
  ]),
  id: NodeId,
  x: Schema.Finite,
  y: Schema.Finite,
  pointerType: Schema.Literals([DOM_POINTER.Mouse, DOM_POINTER.Pen, DOM_POINTER.Touch]),
})

/** A part, or the page, scrolled to. */
export const DomScroll = Schema.Struct({
  source: Schema.Literal(DOM_SOURCE.Scroll),
  id: NodeId,
  x: Schema.Finite,
  y: Schema.Finite,
  /** The page's height, when it is the page that scrolled. */
  page: Schema.optionalKey(Schema.Finite),
})

/** The window's new size. */
export const DomResize = Schema.Struct({
  source: Schema.Literal(DOM_SOURCE.ViewportResize),
  width: Schema.Finite,
  height: Schema.Finite,
})

/** A field changed: its value as stars, or whether a box is ticked. */
export const DomInput = Schema.Struct({
  source: Schema.Literal(DOM_SOURCE.Input),
  id: NodeId,
  text: Schema.String,
  isChecked: Schema.Boolean,
})

/** A rule's place: its index in its sheet, or the index of each rule that holds it, then its own. */
const RuleIndex = Schema.Union([Schema.Int, Schema.Array(Schema.Int)])

/** A stylesheet's rule put in by script, or taken out. */
export const DomSheetRule = Schema.Struct({
  source: Schema.Literal(DOM_SOURCE.StyleSheetRule),
  id: NodeId,
  adds: Schema.Struct({ rule: Schema.String, index: RuleIndex }).pipe(Schema.Array, Schema.optionalKey),
  removes: Schema.Struct({ index: RuleIndex }).pipe(Schema.Array, Schema.optionalKey),
})

/** A rule's own declaration set by script, or taken away. */
export const DomDeclaration = Schema.Struct({
  source: Schema.Literal(DOM_SOURCE.StyleDeclaration),
  id: NodeId,
  index: Schema.Array(Schema.Int),
  set: Schema.optionalKey(
    Schema.Struct({ property: Schema.String, value: Schema.NullOr(Schema.String), priority: Schema.String }),
  ),
  remove: Schema.optionalKey(Schema.Struct({ property: Schema.String })),
})

/** A frame of what was drawn on a canvas. */
export const DomCanvas = Schema.Struct({ source: Schema.Literal(DOM_SOURCE.Canvas), id: NodeId, ...CanvasFrame.fields })

/** Everything a change after the picture says. */
export const DomIncremental = Schema.Union([
  DomMutation,
  DomMoves,
  DomInteraction,
  DomScroll,
  DomResize,
  DomInput,
  DomSheetRule,
  DomDeclaration,
  DomCanvas,
])

/** The page the picture is of, its window, and how high the page is. */
export const DomMeta = Schema.Struct({ href: Schema.String, width: Schema.Finite, height: Schema.Finite, page: Schema.Finite })

/** The picture: every node, and where the page was scrolled to. */
export const DomSnapshot = Schema.Struct({
  node: DomNode,
  initialOffset: Schema.Struct({ left: Schema.Finite, top: Schema.Finite }),
})

/** The mark a still page in view makes (`ALIVE_TAG`): nothing but that it is there. */
export const DomAlive = Schema.Struct({})

/** The page the tab came to (`PAGE_TAG`), as the product names it. */
export const DomPage = Schema.Struct({ path: Schema.String })

/** A custom event: a mark of the visit's story (`STORY_TAG`), the page they came to (`PAGE_TAG`), or the page alive (`ALIVE_TAG`). */
export const DomCustom = Schema.Struct({ tag: Schema.String, payload: Schema.Union([StoryMark, DomPage, DomAlive]) })
