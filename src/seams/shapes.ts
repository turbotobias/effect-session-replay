/**
 * The data the seams carry, as Schemas: what a product's seams are handed and
 * hand back, each type in `./index.ts` and `./marks.ts` read off its Schema
 * here. The seams import these as types only, so a guest's browser, which
 * loads the seams, never reaches `effect/Schema` (test/browser.test.ts); a
 * Worker, or a product's tests, decode with them (`effect-session-replay/server`).
 */
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
import * as Struct from 'effect/Struct'
import { HttpServerRequest } from 'effect/http'

import { ReplayHead, ReplayWhere } from '../domain/shape'
import { MarksAddress } from '../marks/visit'
import { Said } from '../who/shape'

/* ── The DOM format's seams ──────────────────────────────────────────────── */

/**
 * Every word a player's model says, by key: a product's language is a whole
 * record of them, so a missing key is a type error. `build_moved` names its
 * two builds `{recorded}` and `{here}`.
 */
export const PlayerWords = Schema.Struct({
  pressed: Schema.String,
  left_tab: Schema.String,
  back_tab: Schema.String,
  nothing_recorded: Schema.String,
  build_moved: Schema.String,
  play: Schema.String,
  pause: Schema.String,
  play_again: Schema.String,
})

/** Where a visit was, as the Worker read it: all of `ReplayWhere` but the count of chunks. */
export const VisitWhere = Schema.Struct(Struct.omit(ReplayWhere.fields, ['chunks']))

/** A visit whose first chunk was just kept: its name, its head, and where it was. */
export const VisitBegun = Schema.Struct({
  name: Schema.String,
  head: ReplayHead,
  where: VisitWhere,
})

/** A chunk at the Worker's door, past the core's own checks, before it is kept. */
export const ChunkComing = Schema.Struct({
  /** The replay's id, 32 hex digits, and its name in the store. */
  id: Schema.String,
  name: Schema.String,
  seq: Schema.Int,
  /** The head as the tab sent it, its tags whole. */
  head: ReplayHead,
  where: VisitWhere,
  /** The browser's own word for itself: a product reads more into it than the core keeps. */
  agent: Schema.String,
  /** What the chunk weighs as it is kept, gzipped. */
  bytes: Schema.Int,
})

/** What a product says of a chunk at its door: keep it, or the visit is over (410: the tab stops). */
export const ChunkSaid = Schema.Literals(['keep', 'over'])

/* ── The marks format's seams ────────────────────────────────────────────── */

/**
 * What the marks recorder leaves out: `unnamed`, where a click names nothing
 * of what was clicked; `chat`, the product's chat beside its pages, if it has
 * one (`within` it, a click is the chat opened; `opened`, the window event it
 * says so with).
 */
export const MarksBlocks = Schema.Struct({
  unnamed: Schema.String,
  chat: Schema.NullOr(Schema.Struct({ within: Schema.String, opened: Schema.String })),
})

/** The request a chunk came in, as the platform hands it over. */
export const ServerRequest = Schema.declare(
  (input): input is HttpServerRequest.HttpServerRequest => Predicate.hasProperty(input, HttpServerRequest.TypeId),
)

/** A chunk of a marks visit, just kept in the bucket: what it says, how much it weighed, and the request it came in. */
export const MarksKept = Schema.Struct({
  address: MarksAddress,
  /** The chunk's size, gzipped, as kept. */
  bytes: Schema.Int,
  /** The request it came in: the product reads what it keeps of the visitor off it (the browser, the network). */
  request: ServerRequest,
  /** Who made the visit, and what said so (`ReplayOurs`, v0.15.0): the product keeps it with the visit, and counts people. */
  said: Said,
})

/** What the product keeps of a visit that a player needs before its chunks. */
export const MarksAbout = Schema.Struct({
  /** When it started, ms since 1970. */
  started: Schema.Finite,
  /** When its newest chunk came. */
  updated: Schema.Finite,
  /** Ms from its start to its last event. */
  duration: Schema.Finite,
  /** The window, as the visit started, when said. */
  width: Schema.NullOr(Schema.Finite),
  height: Schema.NullOr(Schema.Finite),
})

/**
 * Every word a marks player says, by key: a product's language is a whole
 * record of them, so a missing key is a type error. `{host}` and `{text}` are
 * what a moment names.
 */
export const MarksPlayerWords = Schema.Struct({
  /** The stage. */
  loading: Schema.String,
  nothing_recorded: Schema.String,
  away: Schema.String,
  their_page: Schema.String,
  play: Schema.String,
  pause: Schema.String,
  speed: Schema.String,
  skip_idle: Schema.String,
  time_in_visit: Schema.String,
  /** The moments on the visit's line. */
  left_for: Schema.String,
  left_for_named: Schema.String,
  opened_chat: Schema.String,
  wrote_chat: Schema.String,
  copied: Schema.String,
  copied_plain: Schema.String,
  left_tab: Schema.String,
  came_back: Schema.String,
  rage: Schema.String,
})
