/**
 * The seams of the marks format (`tt1`, `effect-session-replay/marks`): what a product
 * decides when it records its pages as marks. Beside the core's own seams
 * (`./index.ts`), which the marks recorder and Worker read too: `ReplayGate`
 * (the owner's cookie and the rate), `ReplayPages` (where the tab is, the
 * pages it keeps nothing on), `ReplayTransport` (the ingest's base),
 * `ReplayStorage` (the bucket the chunks go in) and `ReplayWatcher` (who may
 * watch, `../api`).
 *
 * Browser-safe: Context and Data, and a request's type, never its code; never `effect/Schema`,
 * which every page that imports `effect-session-replay/seams` would ship (test/browser.test.ts).
 */
import * as Context from 'effect/Context'
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import type * as Option from 'effect/Option'
import type { HttpServerRequest } from 'effect/http'

import type { TMarksAddress } from '../marks/visit'

/** The page, as `ReplayMarksTags`' default reads it: said here, so a Worker's types (no DOM) read the seams too. */
declare const document: { readonly documentElement: { readonly lang: string } }

/* ── Blocks: what the recorder leaves out ────────────────────────────────── */

/**
 * What the marks recorder leaves out:
 *
 * - `unnamed` — a click inside one of these is kept as a click, but names
 *   nothing of what was clicked. A field always (`input`, `textarea`,
 *   `select`, anything editable), whatever the product says;
 * - `chat` — the product's chat beside its pages, if it has one: a click
 *   inside it (`within`) is the chat opened (a `chat` mark), never a click,
 *   and the chat says so itself with a window event as it opens (`opened`).
 */
export type TMarksBlocks = {
  readonly unnamed: string
  readonly chat: { readonly within: string; readonly opened: string } | null
}

/** The core's: `data-replay-block` names nothing, and there is no chat. */
export const MARKS_BLOCKS_DEFAULT: TMarksBlocks = { unnamed: '[data-replay-block]', chat: null }

export const ReplayMarksBlocks = /* @__PURE__ */ Context.Reference<TMarksBlocks>('effect-session-replay/ReplayMarksBlocks', {
  defaultValue: () => MARKS_BLOCKS_DEFAULT,
})

/* ── Tags: what the product tells of its reader ──────────────────────────── */

/**
 * What the product tells the marks recorder of its reader, the things only
 * it knows:
 *
 * - `language` — the page's language, said with the visit's first chunk
 *   (`<html lang>` by default);
 * - `wrote` — whether the reader has written in the product's chat: asked as
 *   a visit starts (the first chunk says `chatted_before`), and every few
 *   seconds after (a `wrote` mark, once, the first time it turns true).
 */
export type TMarksTags = {
  readonly language: () => string
  readonly wrote: () => boolean
}

export const ReplayMarksTags = /* @__PURE__ */ Context.Reference<TMarksTags>('effect-session-replay/ReplayMarksTags', {
  defaultValue: () => ({
    language: () => (typeof document === 'undefined' ? '' : document.documentElement.lang),
    wrote: () => false,
  }),
})

/* ── Visits: what the product keeps beside the chunks ────────────────────── */

/** A chunk of a marks visit, just kept in the bucket: what it says, how much it weighed, and the request it came in. */
export type TMarksKept = {
  readonly address: TMarksAddress
  /** The chunk's size, gzipped, as kept. */
  readonly bytes: number
  /** The request it came in: the product reads what it keeps of the visitor off it (the browser, the network). */
  readonly request: HttpServerRequest.HttpServerRequest
}

/** What the product keeps of a visit that a player needs before its chunks. */
export type TMarksAbout = {
  /** When it started, ms since 1970. */
  readonly started: number
  /** When its newest chunk came. */
  readonly updated: number
  /** Ms from its start to its last event. */
  readonly duration: number
  /** The window, as the visit started, when said. */
  readonly width: number | null
  readonly height: number | null
}

/** The product's own store of visits did not answer. */
export class ErrorMarksVisits extends Data.TaggedError('ErrorMarksVisits')<{
  readonly cause: unknown
}> {}

/**
 * Where a marks product keeps what is known of each visit — its list, and
 * what it knows of the visitor — in its own database. The chunks are the
 * core's, in `ReplayStorage`'s bucket:
 *
 * - `kept` — a chunk was kept: write what it says of the visit. Chunks can
 *   come out of order, and the first says the most (`seq` 0);
 * - `about` — what is kept of a visit, for a player's manifest; nothing for
 *   no such visit;
 * - `forget` — the visit forgotten, after its chunks were deleted.
 */
export class ReplayMarksVisits extends Context.Service<
  ReplayMarksVisits,
  {
    readonly kept: (visit: TMarksKept) => Effect.Effect<void, ErrorMarksVisits>
    readonly about: (id: string) => Effect.Effect<Option.Option<TMarksAbout>, ErrorMarksVisits>
    readonly forget: (id: string) => Effect.Effect<void, ErrorMarksVisits>
  }
>()('effect-session-replay/ReplayMarksVisits') {}

/* ── Events: a marks visit begun ─────────────────────────────────────────── */

/**
 * Told once a marks visit's first chunk is kept (its `seq` 0, after
 * `ReplayMarksVisits.kept`): what the product does with a new visit (turbotobias
 * tells its owner, through Desk). By default nothing. Never fails: what it
 * cannot do it keeps to itself, and what may wait it does after the answer.
 */
export const ReplayMarksEvents = /* @__PURE__ */ Context.Reference<{
  readonly begun: (visit: TMarksKept) => Effect.Effect<void>
}>('effect-session-replay/ReplayMarksEvents', { defaultValue: () => ({ begun: () => Effect.void }) })

/* ── Words: what a marks player says ─────────────────────────────────────── */

/**
 * Every word a marks player says, by key: a product's language is a whole
 * record of them, so a missing key is a type error. `{host}` and `{text}` are
 * what a moment names.
 */
export type TMarksWords = {
  /** The stage. */
  readonly loading: string
  readonly nothing_recorded: string
  readonly away: string
  readonly their_page: string
  readonly play: string
  readonly pause: string
  readonly speed: string
  readonly skip_idle: string
  readonly time_in_visit: string
  /** The moments on the visit's line. */
  readonly left_for: string
  readonly left_for_named: string
  readonly opened_chat: string
  readonly wrote_chat: string
  readonly copied: string
  readonly copied_plain: string
  readonly left_tab: string
  readonly came_back: string
  readonly rage: string
}

/** The core's English: turbotobias.com's, as its owner reads it. */
export const MARKS_WORDS_EN: TMarksWords = {
  loading: 'Loading the replay…',
  nothing_recorded: 'Nothing to replay. The visitor left before the first part of the recording arrived.',
  away: 'In another tab or app',
  their_page: 'The page they saw',
  play: 'Play',
  pause: 'Pause',
  speed: 'Speed',
  skip_idle: 'Skip idle',
  time_in_visit: 'Time in the visit',
  left_for: 'Left for {host}',
  left_for_named: 'Left for {host} (“{text}”)',
  opened_chat: 'Opened the chat',
  wrote_chat: 'Wrote in the chat',
  copied: 'Copied “{text}”',
  copied_plain: 'Copied text',
  left_tab: 'Switched to another tab or app',
  came_back: 'Came back',
  rage: 'Clicked one spot over and over',
}

/** The words a console's marks player says: English unless the product gives its own. */
export const ReplayMarksWords = /* @__PURE__ */ Context.Reference<TMarksWords>('effect-session-replay/ReplayMarksWords', {
  defaultValue: () => MARKS_WORDS_EN,
})
