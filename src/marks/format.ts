/**
 * `tt1`: a visit recorded as marks — where the pointer went, what was clicked
 * and scrolled, which pages, and what the reader did that says something (a
 * link to another site, the product's chat, copying, leaving the tab, how far
 * down each page) — never the page itself, and nothing typed. turbotobias.com
 * made it (2026-12-03) for pages that are its own HTML, and the core took it
 * whole (v0.3.0), under the same name, so every chunk it ever kept still reads.
 *
 * One chunk is one JSON array of events, gzipped by the tab, each `{ k, t, … }`:
 * `k` its kind, `t` ms from the recording's start. Positions are CSS pixels:
 * `x`, `y` in the window (`clientX`, `clientY`); the scroll in the page. A
 * recording's first event is `start`, which names the format; each page
 * opened is a `page`. A key pressed is only that, never which; a click names
 * what was clicked, never a field's value.
 *
 * Schemas only grow: a player leaves out an event it does not know, never the
 * chunk (`events_of`).
 *
 * Total and synchronous, so plain values and Schemas (R1).
 *
 * @see ./visit.ts — what a chunk says of itself and of the visitor
 * @see ./tally.ts — what a recording says the reader did
 */
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

/** The format of what the marks recorder writes: in its first event, each chunk's address and each chunk kept. */
export const MARKS_FORMAT = 'tt1'

/**
 * What a visit kept by a marks product can be in: `tt1`, or rrweb's events,
 * which turbotobias.com recorded before December 2026 and kept beside them
 * (a chunk with no format).
 */
export type TMarksFormat = typeof MARKS_FORMAT | 'rrweb'

/** A recording stops at 30 minutes. */
export const MAX_RECORDING_MS = 30 * 60 * 1000

/** What a summary allows: up to 4 hours, as recordings before allowed. */
export const MAX_MS = 4 * 60 * 60 * 1000

/** How many chunks a visit may send: 400 is over half an hour, at one every 5 seconds. */
export const MARKS_MAX_CHUNKS = 400

const Ms = Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 0, maximum: MAX_MS }))
const Px = Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: -1_000_000, maximum: 1_000_000 }))
const Size = Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 0, maximum: 1_000_000 }))

/** Text of at most `max` characters. */
export const Text = (max: number) => Schema.String.check(Schema.isMaxLength(max))

/** The events a player lays on its tracks (`effect-session-replay/player-marks`), each by its kind: see {@link MarkEvent}. */
export const PageMark = Schema.Struct({ k: Schema.Literal('page'), t: Ms, path: Text(300), title: Text(200), w: Size, h: Size, dh: Size })
export const ResizeMark = Schema.Struct({ k: Schema.Literal('resize'), t: Ms, w: Size, h: Size, dh: Size })
export const ScrollMark = Schema.Struct({ k: Schema.Literal('scroll'), t: Ms, x: Px, y: Px })
export const MoveMark = Schema.Struct({ k: Schema.Literal('move'), t: Ms, x: Px, y: Px })
export const TouchMark = Schema.Struct({ k: Schema.Literal('touch'), t: Ms, x: Px, y: Px })
export const ClickMark = Schema.Struct({ k: Schema.Literal('click'), t: Ms, x: Px, y: Px, tag: Text(20), text: Text(60) })
export const HiddenMark = Schema.Struct({ k: Schema.Literal('hidden'), t: Ms })
export const VisibleMark = Schema.Struct({ k: Schema.Literal('visible'), t: Ms })

/**
 * One event of a recording, by its kind:
 *
 * - `start` — the recording starts: always its first event;
 * - `page` — a page opened, the window's size and the page's height (`dh`);
 * - `resize` — the window resized;
 * - `scroll` — the page scrolled to;
 * - `move` — the mouse moved to; `touch` — a finger touched or moved to;
 * - `click` — a click or tap: where, the element's tag and a few words of its text;
 * - `key` — a key pressed, never which;
 * - `hidden`, `visible` — they switched to another tab or app, and back;
 * - `link` — a link to another site;
 * - `chat`, `wrote` — opened the product's chat; wrote in it (never what);
 * - `copy` — copied: the words, unless out of a field;
 * - `depth` — how far down the page they have seen, in %;
 * - `error`, `request`, `dead`, `load`, `step` — the visit's story (v0.4.0, `effect-session-replay/story`):
 *   our own script's error, a request to our site failed or slow (its method, its path with keys
 *   cut, its status, its ms — never its query or a body), a tap on what looked tappable and did
 *   nothing, the page's load time, the product's own step. Rage is the clicks' own (`./tally.ts`).
 */
export const MarkEvent = Schema.Union([
  Schema.Struct({ k: Schema.Literal('start'), t: Ms, format: Schema.Literal(MARKS_FORMAT) }),
  PageMark,
  ResizeMark,
  ScrollMark,
  MoveMark,
  TouchMark,
  ClickMark,
  Schema.Struct({ k: Schema.Literal('key'), t: Ms }),
  HiddenMark,
  VisibleMark,
  Schema.Struct({ k: Schema.Literal('link'), t: Ms, href: Text(300), text: Text(60) }),
  Schema.Struct({ k: Schema.Literal('chat'), t: Ms }),
  Schema.Struct({ k: Schema.Literal('wrote'), t: Ms }),
  Schema.Struct({ k: Schema.Literal('copy'), t: Ms, text: Schema.optional(Text(80)) }),
  Schema.Struct({
    k: Schema.Literal('depth'),
    t: Ms,
    path: Text(300),
    pct: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
  }),
  Schema.Struct({ k: Schema.Literal('error'), t: Ms, what: Text(300), where: Text(200) }),
  Schema.Struct({
    k: Schema.Literal('request'),
    t: Ms,
    method: Text(10),
    path: Text(200),
    status: Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 0, maximum: 999 })),
    ms: Size,
  }),
  Schema.Struct({ k: Schema.Literal('dead'), t: Ms, x: Px, y: Px, tag: Text(20), text: Text(60) }),
  Schema.Struct({ k: Schema.Literal('load'), t: Ms, path: Text(200), ms: Size }),
  Schema.Struct({ k: Schema.Literal('step'), t: Ms, name: Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]{0,39}$/)) }),
])
export type TMarkEvent = typeof MarkEvent.Type
export type TMarkOf<K extends TMarkEvent['k']> = Extract<TMarkEvent, { readonly k: K }>

const decode_event = Schema.decodeUnknownOption(MarkEvent)

/** A chunk's events, those that are events: one this player does not know is left out, not the chunk. */
// effect-allow(no-unknown): the input a Schema decodes (`MarkEvent`): a chunk as its JSON read
export const events_of = (chunk: unknown): ReadonlyArray<TMarkEvent> =>
  Arr.isArray(chunk) ? Arr.flatMap(chunk, (item) => Option.toArray(decode_event(item))) : []
