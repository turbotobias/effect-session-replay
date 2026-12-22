/**
 * The player's model for the DOM format (v0.2.0): a chunk's bytes to its events, the visit's line
 * (its pages and its taps), where a live follow starts, and what was kept back drawn as kept back.
 * Drawing the page is `dom_player` (`./play.ts`), in the product's console, with its own controls.
 *
 * **What was kept back looks kept back.** A part the recorder left out (`ReplayMask`'s `blocked`,
 * every frame) is a hatched panel that says so, so it reads as censoring and not as a fault; a
 * masked letter is a black bar. Recordings hold a star for each: the player draws the bars.
 *
 * Plain functions over the events, handed back of the type they came as, and two Effects: unzipping
 * a chunk, and a chunk's events. It never reaches `effect/Schema` (`test/browser.test.ts`: a
 * console's page would load it, 13.8 kB more for the viewer, `scripts/cost.mjs --payload`), so the
 * wire is read by Predicate guards (`./wire.ts`) and its shapes are types.
 */
import * as Arr from 'effect/Array'
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Order from 'effect/Order'
import * as Predicate from 'effect/Predicate'

import { page_problem, type TDrawnDocument, type TReplayProblem } from '../domain/drawn'
import {
  DOM_CLICK,
  DOM_EVENT,
  DOM_NODE,
  DOM_SOURCE,
  DOM_WORDS_EN,
  STORY_TAG,
  data_field,
  is_dom_event,
  is_left_out,
  left_out,
  type TDomEvent,
  type TDomWords,
} from '../domain/dom'

import { mark_of } from '../story/read'
import { story_moments, type TStoryMoment } from '../story/model'
import { is_fields, objects_of, type TFields, type TWire } from './wire'

export * from '../domain/dom'
export * from './play'
export { fitted, is_phone, shell_side } from './shell'

/** A chunk that does not read: not gzip, or no JSON list. */
// @effect-diagnostics-next-line preferSchemaTaggedError:off Schema would add 13.8 kB to the viewer (scripts/cost.mjs --payload), and the player never reaches it (test/browser.test.ts)
export class ErrorReplayChunk extends Data.TaggedError('ErrorReplayChunk')<{
  readonly reason: 'unzip' | 'json'
  /** Which chunk of its visit, when its reader said (`unzipped`, `chunk_events`). */
  readonly seq: number | undefined
  /** Its size as it was kept. */
  readonly bytes: number
  /** What went wrong with it: never a word of what it holds. */
  readonly why: string
}> {}

/* ── The wire, read ──────────────────────────────────────────────────────── */

/** A serialised node, as far as the panel reads one: an object with a kind. */
const is_node = (value: TWire): value is TFields => is_fields(value) && Predicate.isNumber(value['type'])
/** An object's own fields, copied, or none. */
const record_of = (value: TWire): TFields => (is_fields(value) ? { ...value } : {})
/** The nodes a serialised node holds, or none. */
const children_of = (node: TFields): ReadonlyArray<TWire> => {
  const children = node['childNodes']
  return Arr.isArray(children) ? children : []
}

/** Events in the order they happened; those of one moment as they came. */
const by_time = /* @__PURE__ */ Order.mapInput(Order.Number, (event: TDomEvent) => event.timestamp)

/* ── A chunk ─────────────────────────────────────────────────────────────── */

/** Is this gzip, by its first two bytes? */
const is_gzip = (bytes: Uint8Array): boolean => bytes[0] === 0x1f && bytes[1] === 0x8b

/** Which chunk a span is of, when its reader said. */
const seq_said = (seq: number | undefined) => (Predicate.isUndefined(seq) ? {} : { 'replay.seq': seq })

/**
 * A chunk's text: its bytes unzipped, as every chunk is kept (the store's
 * `chunk`), or as they are when they were never zipped. `seq` is its place in
 * its visit, for its span and its failure to say.
 */
export const unzipped = /* @__PURE__ */ Effect.fn('replay.dom.unzip')(function* (bytes: ArrayBuffer | Uint8Array, seq?: number) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const gzip = is_gzip(view)
  yield* Effect.annotateCurrentSpan({ 'replay.bytes': view.byteLength, 'replay.gzip': gzip, ...seq_said(seq) })
  if (!gzip) return new TextDecoder().decode(view)
  // A copy of the view alone: a Node `Buffer`'s own `slice` shares the pool it was cut from.
  const copy = new Uint8Array(view).buffer
  return yield* Effect.tryPromise({
    try: () => new Response(new Blob([copy]).stream().pipeThrough(new DecompressionStream('gzip'))).text(),
    catch: (cause) => new ErrorReplayChunk({ reason: 'unzip', seq, bytes: view.byteLength, why: String(cause) }),
  })
})

/** The list a chunk's text is, its entries not yet read, or nothing for text that is no JSON list. */
const list_in = (text: string): Option.Option<ReadonlyArray<TWire>> =>
  // @effect-diagnostics-next-line globalJson:off Schema.fromJsonString would add 13.8 kB to the viewer (scripts/cost.mjs --payload); each entry is decoded at once, by is_dom_event
  Option.filter(Option.liftThrowable((): TWire => JSON.parse(text))(), (said) => Arr.isArray(said))

/** The events of a chunk's list, in the order they happened: an entry that is not one is left out. */
const events_of = (entries: ReadonlyArray<TWire>): ReadonlyArray<TDomEvent> => Arr.sort(Arr.filter(entries, is_dom_event), by_time)

/**
 * A chunk's events from its text, in the order they happened: anything in it
 * that is not one of rrweb's events is left out, never the chunk. Text that is
 * not a JSON array is none; `chunk_events` fails on it, saying which chunk.
 */
export const events_in = (text: string): ReadonlyArray<TDomEvent> => Option.match(list_in(text), { onNone: () => [], onSome: events_of })

/** A chunk's events, from its bytes as the store keeps them; `seq` as `unzipped` takes it. */
export const chunk_events = /* @__PURE__ */ Effect.fn('replay.dom.read')(function* (bytes: ArrayBuffer | Uint8Array, seq?: number) {
  const text = yield* unzipped(bytes, seq)
  const entries = yield* Effect.fromOption(
    list_in(text),
    () => new ErrorReplayChunk({ reason: 'json', seq, bytes: bytes.byteLength, why: 'no JSON list' }),
  )
  const events = events_of(entries)
  yield* Effect.annotateCurrentSpan({ 'replay.events': events.length, 'replay.dropped': entries.length - events.length, ...seq_said(seq) })
  return events
})

/** A visit's events, every chunk's, in the order they happened. */
export const visit_events = <E extends TDomEvent>(chunks: ReadonlyArray<ReadonlyArray<E>>): ReadonlyArray<E> =>
  Arr.sort(chunks.flat(), by_time)

/* ── The line ────────────────────────────────────────────────────────────── */

/** A page drawn: a Meta event, rrweb's start of every page. */
export const is_page = (event: TDomEvent): boolean => event.type === DOM_EVENT.Meta

/** A tap or a click, where it fell on the page. */
export const tap_of = (event: TDomEvent): Option.Option<{ readonly x: number; readonly y: number }> => {
  if (event.type !== DOM_EVENT.IncrementalSnapshot) return Option.none()
  if (data_field(event, 'source') !== DOM_SOURCE.MouseInteraction || data_field(event, 'type') !== DOM_CLICK)
    return Option.none()
  const x = data_field(event, 'x')
  const y = data_field(event, 'y')
  return Predicate.isNumber(x) && Predicate.isNumber(y) ? Option.some({ x, y }) : Option.none()
}

/** Is this a tap or a click? */
export const is_tap = (event: TDomEvent): boolean => Option.isSome(tap_of(event))

/** The address a page was drawn at, as its Meta event says it, or empty. */
export const page_href = (event: TDomEvent): string => {
  const href = data_field(event, 'href')
  return is_page(event) && Predicate.isString(href) ? href : ''
}

/** The visit's line: each page drawn and each tap, in ms from its first event. */
// effect-allow(prefer-schema): the player never reaches effect/Schema at run time (test/browser.test.ts: 42 KB to every visitor); a type alone
export type TDomMarks = {
  readonly pages: ReadonlyArray<{ readonly at: number; readonly href: string }>
  readonly taps: ReadonlyArray<{ readonly at: number; readonly x: number; readonly y: number }>
}

export const marks_of = (events: ReadonlyArray<TDomEvent>): TDomMarks => {
  const first = events[0]?.timestamp ?? 0
  return {
    pages: Arr.map(Arr.filter(events, is_page), (event) => ({ at: event.timestamp - first, href: page_href(event) })),
    taps: Arr.flatMap(events, (event) =>
      Option.match(tap_of(event), {
        onNone: () => [],
        onSome: ({ x, y }) => [{ at: event.timestamp - first, x, y }],
      }),
    ),
  }
}

/**
 * The visit's story on its line (v0.4.0): each mark the recorder kept as a custom event
 * (`story`), at its moment in ms from the first event — a dead tap at the tap, not a second
 * later when it was found dead. A visit recorded before v0.4.0 has none.
 */
export const story_of_dom = (events: ReadonlyArray<TDomEvent>): ReadonlyArray<TStoryMoment> => {
  const first = events[0]?.timestamp ?? 0
  return story_moments(
    Arr.flatMap(events, (event) =>
      event.type !== DOM_EVENT.Custom || data_field(event, 'tag') !== STORY_TAG
        ? []
        : Option.match(Option.fromNullishOr(mark_of(data_field(event, 'payload'))), {
            onNone: () => [],
            onSome: (mark) => [{ at: Math.max(0, mark.at - first), mark }],
          }),
    ),
  )
}

/**
 * Where a live follow starts: the reader's latest page, from its Meta event
 * (the one before its full picture) — so a player following a visit as it
 * goes draws the page they are on, not the whole visit. With no picture yet, the first event.
 */
export const latest_page_from = (events: ReadonlyArray<TDomEvent>): number =>
  Option.match(
    Arr.findLastIndex(events, (event) => event.type === DOM_EVENT.FullSnapshot),
    {
      onNone: () => 0,
      onSome: (at) => (at > 0 && events[at - 1]?.type === DOM_EVENT.Meta ? at - 1 : at),
    },
  )

/** How long the visit is so far, first event to last. */
export const length_of = (events: ReadonlyArray<TDomEvent>): number =>
  (events.at(-1)?.timestamp ?? 0) - (events[0]?.timestamp ?? 0)

/* ── Kept back, drawn as kept back ───────────────────────────────────────── */

/** What a masked letter is drawn as. */
export const BAR = '█'

/** The class a left-out part is drawn with. */
export const CENSORED = 'rp-censored'

/** A word as CSS's `content` says it: quoted, a line break `\A`. */
const css_text = (text: string): string =>
  `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' \\A ')}"`

/**
 * The panel's look, put into the replayed page (the player's `rules`):
 * hatched, its words in the middle, in the product's words (`TDomWords`).
 */
export const censor_rules = (words: TDomWords = DOM_WORDS_EN): ReadonlyArray<string> => [
  `.${CENSORED}{position:relative!important;overflow:hidden!important;` +
    'background:repeating-linear-gradient(135deg,#2e2d2a 0 9px,#3d3b37 9px 18px)!important;' +
    'border-radius:10px!important;box-shadow:none!important}',
  `.${CENSORED}::after{content:${css_text(words.hidden)};white-space:pre;` +
    'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;' +
    'text-align:center;font:600 12px/1.5 -apple-system,system-ui,sans-serif;' +
    'letter-spacing:.04em;color:#f3f2ee}',
]

/** Every star a mask wrote, a bar. */
const barred = (text: string): string => text.replace(/\*+/g, (run) => BAR.repeat(run.length))

/** A node as a player should draw it: every masked letter a bar, a left-out part a panel. */
const censored_node = (node: TFields): TFields => {
  const kind = node['type']
  if (kind === DOM_NODE.Text) {
    const text = node['textContent']
    return node['isStyle'] === true || !Predicate.isString(text) ? node : { ...node, textContent: barred(text) }
  }
  if (kind !== DOM_NODE.Element && kind !== DOM_NODE.Document) return node
  const attributes = record_of(node['attributes'])
  // Left out by the recorder: only its class and its size came; a panel of that size.
  if (is_left_out(node)) {
    const named = attributes['class']
    const kept = Predicate.isString(named) ? `${named} ` : ''
    return { ...node, tagName: 'div', isSVG: false, attributes: { ...attributes, class: `${kept}${CENSORED}` }, childNodes: [] }
  }
  const value = attributes['value']
  const children = node['childNodes']
  return {
    ...node,
    ...(Predicate.isString(value) ? { attributes: { ...attributes, value: barred(value) } } : {}),
    ...(Arr.isArray(children) ? { childNodes: Arr.map(children, (child) => (is_fields(child) ? censored_node(child) : child)) } : {}),
  }
}

/**
 * Every event as a player should draw it, each a copy (the recorded ones stay
 * as they came), of the type it came as. One per player built, given every
 * event in order: it remembers which parts it hid (`left_out`), so a later
 * change to one keeps it hidden, and nothing added into one is drawn: a
 * recording made before v0.3.3 holds a left-out frame's page, and drawn into
 * the panel it would take the whole replayed page with it.
 */
export const censorer = (): (<E extends TDomEvent>(event: E) => E) => {
  const parts = left_out()
  /** What was kept of an event, with its letters barred and its left-out parts panels. */
  const shown = <E extends TDomEvent>(event: E): E => {
    if (event.type === DOM_EVENT.FullSnapshot) {
      const root = data_field(event, 'node')
      return is_node(root) ? { ...event, data: { ...record_of(event.data), node: censored_node(root) } } : event
    }
    if (event.type !== DOM_EVENT.IncrementalSnapshot) return event
    const source = data_field(event, 'source')
    const text = data_field(event, 'text')
    if (source === DOM_SOURCE.Input && Predicate.isString(text))
      return { ...event, data: { ...record_of(event.data), text: barred(text) } }
    if (source !== DOM_SOURCE.Mutation) return event
    return {
      ...event,
      data: {
        ...record_of(event.data),
        adds: Arr.map(objects_of(data_field(event, 'adds')), (add) => {
          const added = add['node']
          return is_node(added) ? { ...add, node: censored_node(added) } : add
        }),
        texts: Arr.map(objects_of(data_field(event, 'texts')), (change) => {
          const value = change['value']
          return Predicate.isString(value) ? { ...change, value: barred(value) } : change
        }),
        attributes: Arr.map(objects_of(data_field(event, 'attributes')), (change) => {
          const next = record_of(change['attributes'])
          const value = next['value']
          const named = next['class']
          return {
            ...change,
            attributes: {
              ...next,
              ...(Predicate.isString(value) ? { value: barred(value) } : {}),
              ...(parts.panel(change['id']) && Predicate.isString(named) ? { class: `${named} ${CENSORED}` } : {}),
            },
          }
        }),
      },
    }
  }
  const drawn = <E extends TDomEvent>(recorded: E): E =>
    Option.match(Option.fromNullishOr(parts.kept(recorded)), {
      // Nothing of it may be drawn. A change: the same change, empty. Anything else (a scroll, a
      // click, a move in it) names a node the player never built, which rrweb passes over.
      onNone: (): E =>
        data_field(recorded, 'source') === DOM_SOURCE.Mutation
          ? { ...recorded, data: { source: DOM_SOURCE.Mutation, adds: [], removes: [], texts: [], attributes: [] } }
          : recorded,
      onSome: (event): E => shown(event),
    })
  // A copy of the event it was given with its data drawn: the same kind of event, its data of the
  // same shape with only its letters and left-out parts changed, so of the type it came as.
  return <E extends TDomEvent>(event: E): E => ({ ...event, ...drawn(event) })
}

/* ── Did it draw ─────────────────────────────────────────────────────────── */

/** What can be wrong with what a DOM player drew: one of every format's problems (`../domain/drawn.ts`). */
export type TDrawnProblem = Extract<TReplayProblem, 'no-picture' | 'no-page' | 'blank'>

export type { TDrawnDocument, TDrawnReport, TReplayProblem } from '../domain/drawn'

/** The body of a serialised page: the first, depth first. */
const body_of = (node: TWire): Option.Option<TFields> => {
  if (!is_node(node)) return Option.none()
  if (node['type'] === DOM_NODE.Element && node['tagName'] === 'body') return Option.some(node)
  return Arr.findFirst(children_of(node), (child) => body_of(child))
}

/** Has any full picture in these events a body with something in it? None when there is no picture. */
const pictured = (events: ReadonlyArray<TDomEvent>): Option.Option<boolean> => {
  const pictures = Arr.filter(events, (event) => event.type === DOM_EVENT.FullSnapshot)
  return pictures.length === 0
    ? Option.none()
    : Option.some(
        Arr.some(pictures, (event) =>
          Option.exists(body_of(data_field(event, 'node')), (body) =>
            Arr.some(children_of(body), (child) => is_fields(child) && child['type'] === DOM_NODE.Element),
          ),
        ),
      )
}

/**
 * What is wrong with what a player drew from these events, or nothing (v0.3.3). A player asks it
 * once it has built the page (its `drawn`), after each jump, and every few seconds while it plays,
 * with `player.iframe.contentDocument` and the events it was given;
 * and it reports what it hears, once a visit, to the product's own telemetry: a white page is a
 * failure someone is told of, never a page a member of staff looks at and gives up on (Keawloon,
 * 2026-12-06: every visit played white for a day, and nothing said so).
 */
export const drawn_problem = (
  doc: TDrawnDocument | null | undefined,
  events: ReadonlyArray<TDomEvent>,
): TDrawnProblem | undefined => {
  const had = pictured(events)
  if (Option.isNone(had)) return 'no-picture'
  const page = page_problem(doc)
  if (page === 'no-page') return 'no-page'
  return had.value && page === 'blank' ? 'blank' : undefined
}
