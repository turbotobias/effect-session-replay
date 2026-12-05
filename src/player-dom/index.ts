/**
 * The player's model for the rrweb format (v0.2.0): a chunk's bytes to its
 * events, the visit's line (its pages and its taps), where a live follow
 * starts, and what was kept back drawn as kept back. Drawing the page is
 * rrweb's `Replayer` in the product's console, with its own controls: the
 * core gives it the events as it should draw them.
 *
 * **What was kept back looks kept back** (Keawloon, 2026-12-05: "mask it with
 * something artificially looking so that it is indicative of censoring and
 * not looking like a bug"). A part the recorder left out (`ReplayMask`'s
 * `blocked`, every frame) is a hatched panel that says so, where rrweb would
 * draw an empty box; a masked letter is a black bar, where rrweb wrote a
 * star. Recordings keep their stars: the player draws them as bars, older
 * ones too.
 *
 * rrweb is not loaded here: the events are read as the core reads them
 * (`../domain/dom.ts`), and handed back of the type they came as.
 *
 * Plain functions (R1), and one Effect: unzipping a chunk. No Schema and no
 * seams: a console that only draws imports none of Effect.
 */
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'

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

import { mark_of } from '../story/mark'
import { story_moments, type TStoryMoment } from '../story/model'

export * from '../domain/dom'

/** A chunk that does not read: not gzip, nor JSON, nor rrweb's events. A `Data` error: a console's player carries no Schema. */
export class ErrorReplayChunk extends Data.TaggedError('ErrorReplayChunk')<{
  readonly reason: 'unzip' | 'json'
}> {}

/* ── A chunk ─────────────────────────────────────────────────────────────── */

/** Is this gzip, by its first two bytes? */
const is_gzip = (bytes: Uint8Array): boolean => bytes[0] === 0x1f && bytes[1] === 0x8b

/**
 * A chunk's text: its bytes unzipped, as every chunk is kept (the store's
 * `chunk`), or as they are when they were never zipped.
 */
export const unzipped = /* @__PURE__ */ Effect.fn('replay.dom.unzip')(function* (bytes: ArrayBuffer | Uint8Array) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  yield* Effect.annotateCurrentSpan({ 'replay.bytes': view.byteLength })
  if (!is_gzip(view)) return new TextDecoder().decode(view)
  const copy = view.slice().buffer
  return yield* Effect.tryPromise({
    try: () => new Response(new Blob([copy]).stream().pipeThrough(new DecompressionStream('gzip'))).text(),
    catch: () => new ErrorReplayChunk({ reason: 'unzip' }),
  })
})

/**
 * A chunk's events from its text, in the order they happened: anything in it
 * that is not one of rrweb's events is left out, never the chunk. Text that is
 * not a JSON array is none.
 */
export const events_in = (text: string): ReadonlyArray<TDomEvent> => {
  const parsed = Option.liftThrowable((json: string): unknown => JSON.parse(json))(text)
  if (Option.isNone(parsed) || !Array.isArray(parsed.value)) return []
  return parsed.value.filter(is_dom_event).toSorted((a, b) => a.timestamp - b.timestamp)
}

/** A chunk's events, from its bytes as the store keeps them. */
export const chunk_events = (bytes: ArrayBuffer | Uint8Array) => Effect.map(unzipped(bytes), events_in)

/** A visit's events, every chunk's, in the order they happened. */
export const visit_events = <E extends TDomEvent>(chunks: ReadonlyArray<ReadonlyArray<E>>): ReadonlyArray<E> =>
  chunks.flat().toSorted((a, b) => a.timestamp - b.timestamp)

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
  return typeof x === 'number' && typeof y === 'number' ? Option.some({ x, y }) : Option.none()
}

/** Is this a tap or a click? */
export const is_tap = (event: TDomEvent): boolean => Option.isSome(tap_of(event))

/** The address a page was drawn at, as its Meta event says it, or empty. */
export const page_href = (event: TDomEvent): string => {
  const href = data_field(event, 'href')
  return is_page(event) && typeof href === 'string' ? href : ''
}

/** The visit's line: each page drawn and each tap, in ms from its first event. */
export type TDomMarks = {
  readonly pages: ReadonlyArray<{ readonly at: number; readonly href: string }>
  readonly taps: ReadonlyArray<{ readonly at: number; readonly x: number; readonly y: number }>
}

export const marks_of = (events: ReadonlyArray<TDomEvent>): TDomMarks => {
  const first = events[0]?.timestamp ?? 0
  return {
    pages: events.filter(is_page).map((event) => ({ at: event.timestamp - first, href: page_href(event) })),
    taps: events.flatMap((event) =>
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
    events.flatMap((event) => {
      if (event.type !== DOM_EVENT.Custom || data_field(event, 'tag') !== STORY_TAG) return []
      const mark = mark_of(data_field(event, 'payload'))
      return mark === undefined ? [] : [{ at: Math.max(0, mark.at - first), mark }]
    }),
  )
}

/**
 * Where a live follow starts: the reader's latest page, from its Meta event
 * (the one before its full picture) — so a player following a visit as it
 * goes draws the page they are on, not the whole visit. 0 for none.
 */
export const latest_page_from = (events: ReadonlyArray<TDomEvent>): number => {
  for (let at = events.length - 1; at >= 0; at -= 1) {
    if (events[at]?.type !== DOM_EVENT.FullSnapshot) continue
    return at > 0 && events[at - 1]?.type === DOM_EVENT.Meta ? at - 1 : at
  }
  return 0
}

/** How long the visit is so far, first event to last. */
export const length_of = (events: ReadonlyArray<TDomEvent>): number =>
  events.length < 2 ? 0 : (events.at(-1)?.timestamp ?? 0) - (events[0]?.timestamp ?? 0)

/* ── Kept back, drawn as kept back ───────────────────────────────────────── */

/** What a masked letter is drawn as. */
export const BAR = '█'

/** The class a left-out part is drawn with. */
export const CENSORED = 'rp-censored'

/** A word as CSS's `content` says it: quoted, a line break `\A`. */
const css_text = (text: string): string =>
  `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' \\A ')}"`

/**
 * The panel's look, put into the replayed page (rrweb's `insertStyleRules`):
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

/** A serialised node, as far as the panel reads one. */
type TNode = {
  readonly type: number
  readonly id?: number
  readonly tagName?: string
  readonly attributes?: Readonly<Record<string, unknown>>
  readonly childNodes?: ReadonlyArray<TNode>
  readonly textContent?: unknown
  readonly isStyle?: boolean
  readonly isSVG?: boolean
}

const is_node = (value: unknown): value is TNode =>
  typeof value === 'object' && value !== null && typeof Reflect.get(value, 'type') === 'number'

/** Every star a mask wrote, a bar. */
const barred = (text: string): string => text.replace(/\*+/g, (run) => BAR.repeat(run.length))

/** An object's own fields, copied, or none. */
const record_of = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? { ...value } : {}

/** A list of objects from a field, or none. */
const objects_of = (value: unknown): ReadonlyArray<Record<string, unknown>> =>
  Array.isArray(value) ? value.filter((one): one is Record<string, unknown> => typeof one === 'object' && one !== null) : []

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
  const node = (n: TNode): TNode => {
    if (n.type === DOM_NODE.Text)
      return n.isStyle === true || typeof n.textContent !== 'string' ? n : { ...n, textContent: barred(n.textContent) }
    if (n.type !== DOM_NODE.Element && n.type !== DOM_NODE.Document) return n
    const attributes = n.attributes ?? {}
    // Left out by the recorder: only its class and its size came; a panel of that size.
    if (is_left_out(n)) {
      const kept = typeof attributes['class'] === 'string' ? `${attributes['class']} ` : ''
      return { ...n, tagName: 'div', isSVG: false, attributes: { ...attributes, class: `${kept}${CENSORED}` }, childNodes: [] }
    }
    const value = attributes['value']
    return {
      ...n,
      ...(typeof value === 'string' ? { attributes: { ...attributes, value: barred(value) } } : {}),
      ...(n.childNodes === undefined ? {} : { childNodes: n.childNodes.map(node) }),
    }
  }
  const drawn = (recorded: TDomEvent): TDomEvent => {
    const event = parts.kept(recorded)
    // Nothing of it may be drawn. A change: the same change, empty. Anything else (a scroll, a
    // click, a move in it) names a node the player never built, which rrweb passes over.
    if (event === undefined)
      return data_field(recorded, 'source') === DOM_SOURCE.Mutation
        ? {
            ...recorded,
            data: {
              ...Object.fromEntries(Object.entries(record_of(recorded.data)).filter(([key]) => key !== 'isAttachIframe')),
              adds: [],
              removes: [],
              texts: [],
              attributes: [],
            },
          }
        : recorded
    if (event.type === DOM_EVENT.FullSnapshot) {
      const root = data_field(event, 'node')
      return is_node(root) ? { ...event, data: { ...record_of(event.data), node: node(root) } } : event
    }
    if (event.type !== DOM_EVENT.IncrementalSnapshot) return event
    const source = data_field(event, 'source')
    const text = data_field(event, 'text')
    if (source === DOM_SOURCE.Input && typeof text === 'string')
      return { ...event, data: { ...record_of(event.data), text: barred(text) } }
    if (source !== DOM_SOURCE.Mutation) return event
    return {
      ...event,
      data: {
        ...record_of(event.data),
        adds: objects_of(data_field(event, 'adds')).map((add) => {
          const added = add['node']
          return is_node(added) ? { ...add, node: node(added) } : add
        }),
        texts: objects_of(data_field(event, 'texts')).map((change) =>
          typeof change['value'] === 'string' ? { ...change, value: barred(change['value']) } : change,
        ),
        attributes: objects_of(data_field(event, 'attributes')).map((change) => {
          const next = record_of(change['attributes'])
          if (typeof next['value'] === 'string') next['value'] = barred(next['value'])
          if (parts.panel(change['id']) && typeof next['class'] === 'string')
            next['class'] = `${next['class']} ${CENSORED}`
          return { ...change, attributes: next }
        }),
      },
    }
  }
  // A copy of the event it was given with its data drawn: the same kind of event, its data of the
  // same shape with only its letters and left-out parts changed, so of the type it came as.
  return <E extends TDomEvent>(event: E): E => ({ ...event, ...drawn(event) }) as E
}

/* ── Did it draw ─────────────────────────────────────────────────────────── */

/** What can be wrong with what a player drew. */
export type TDrawnProblem =
  /** The visit holds no full picture of a page: nothing to draw from. */
  | 'no-picture'
  /** The player has no page in its frame: rrweb never built one, or something took it away. */
  | 'no-page'
  /** The page it drew has nothing in its body, where the visit's page had something. */
  | 'blank'

/** The replayed document, as far as `drawn_problem` reads one: a `Document`. */
export type TDrawnDocument = {
  readonly documentElement: unknown
  readonly body: { readonly childElementCount: number } | null
}

/** Has any full picture in these events a body with something in it? */
const pictured = (events: ReadonlyArray<TDomEvent>): boolean | undefined => {
  let any: boolean | undefined
  for (const event of events) {
    if (event.type !== DOM_EVENT.FullSnapshot) continue
    any ??= false
    const body = (function find(node: unknown): unknown {
      if (!is_node(node)) return undefined
      if (node.type === DOM_NODE.Element && node.tagName === 'body') return node
      for (const child of node.childNodes ?? []) {
        const found = find(child)
        if (found !== undefined) return found
      }
      return undefined
    })(data_field(event, 'node'))
    if (is_node(body) && (body.childNodes ?? []).some((child) => child.type === DOM_NODE.Element)) return true
  }
  return any
}

/**
 * What is wrong with what a player drew from these events, or nothing (v0.3.3). A player asks it
 * once rrweb has built the page (its `fullsnapshot-rebuilded` event), after each jump, and every
 * few seconds while it plays, with `replayer.iframe.contentDocument` and the events it was given;
 * and it reports what it hears, once a visit, to the product's own telemetry: a white page is a
 * failure someone is told of, never a page a member of staff looks at and gives up on (Keawloon,
 * 2026-12-06: every visit played white for a day, and nothing said so).
 */
export const drawn_problem = (
  doc: TDrawnDocument | null | undefined,
  events: ReadonlyArray<TDomEvent>,
): TDrawnProblem | undefined => {
  const had = pictured(events)
  if (had === undefined) return 'no-picture'
  if (doc === null || doc === undefined || doc.documentElement === null || doc.documentElement === undefined) return 'no-page'
  if (had && (doc.body === null || doc.body.childElementCount === 0)) return 'blank'
  return undefined
}
