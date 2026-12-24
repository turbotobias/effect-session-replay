/**
 * The wire: `ReplayApi`, every request a tab or a console makes of a
 * product's Worker, as Schemas.
 *
 * - **`ingest`**, public — every reader's tab sends here: one chunk of a visit
 *   (`POST /replay/:id/:seq`, the head in its header, the gzipped chunk the
 *   body) and a tab forgetting the replay it made (`POST /replay/:id/forget`).
 *   A chunk passes `ReplayDoor` first, which reads what costs nothing before
 *   the body is read.
 * - **`watch`**, behind `ReplayWatcher`, the product's console sign-in: a page
 *   of the list, where visits come from, one replay opened, one chunk, a replay
 *   deleted.
 *
 * A product mounts each group under its own base (Pace: `/api` and
 * `/api/admin`), with `replay_api` saying the same to a client. The handlers
 * are `../server`'s. Errors carry their status, so a client reads them as the
 * tagged errors they are.
 */
import * as Schema from 'effect/Schema'
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware, HttpApiSchema } from 'effect/http-api'

import {
  HEAD_HEADER,
  MAX_SEQ,
  REPLAY_ID,
  REPLAY_NAME,
  Replay,
  ReplayHead,
  ReplayList,
  ReplayOpened,
} from '../domain/shape'
import { PLAYER_NAME, REPLAY_PROBLEMS } from '../domain/drawn'
import { Device, NAME_MOST, SourcesAnswer } from '../sources/shape'

/* ── Errors ──────────────────────────────────────────────────────────────── */

/**
 * Not a chunk of a replay: a head that is too heavy, a visit that starts more
 * than a day ahead of the Worker's clock, a body that is empty or could not be
 * read. (A path or a head that does not decode is answered 400 before a
 * handler runs.)
 */
export class ReplayRefused extends Schema.TaggedError<ReplayRefused, { readonly brand: unique symbol }>()(
  'ReplayRefused',
  { reason: Schema.Literals(['head', 'ahead', 'empty', 'unreadable']) },
  { httpApiStatus: 400 },
) {}

/** A chunk past `MAX_CHUNK_BYTES`, by what the tab said of it or by what came. */
export class ReplayTooLarge extends Schema.TaggedError<ReplayTooLarge, { readonly brand: unique symbol }>()(
  'ReplayTooLarge',
  {},
  { httpApiStatus: 413 },
) {}

/** An address past what the product's gate admits (`ReplayGate.admits`). */
export class ReplayTooMany extends Schema.TaggedError<ReplayTooMany, { readonly brand: unique symbol }>()(
  'ReplayTooMany',
  {},
  { httpApiStatus: 429 },
) {}

/**
 * The visit is over, as the product's `ReplayVisits` says (past its caps,
 * ended, a robot's): nothing more of it is kept, and the DOM recorder stops.
 * Never answered unless a product says so.
 */
export class ReplayOver extends Schema.TaggedError<ReplayOver, { readonly brand: unique symbol }>()(
  'ReplayOver',
  {},
  { httpApiStatus: 410 },
) {}

/** No replay by that name, or no such chunk of it. */
export class ReplayNotFound extends Schema.TaggedError<ReplayNotFound, { readonly brand: unique symbol }>()(
  'ReplayNotFound',
  {},
  { httpApiStatus: 404 },
) {}

/** The bucket did not answer: a tab tries its next chunk, not this one again. */
export class ReplayUnavailable extends Schema.TaggedError<ReplayUnavailable, { readonly brand: unique symbol }>()(
  'ReplayUnavailable',
  {},
  { httpApiStatus: 502 },
) {}

/** Somebody the product's console does not let watch. */
export class ReplayForbidden extends Schema.TaggedError<ReplayForbidden, { readonly brand: unique symbol }>()(
  'ReplayForbidden',
  {},
  { httpApiStatus: 403 },
) {}

/* ── Middleware ──────────────────────────────────────────────────────────── */

/**
 * The chunk's door, the core's own (`../server`'s `ReplayDoorLive`): before
 * the body is read, a browser marked as the owner's is answered 204 as though
 * kept, and a chunk that says it is too large or a head too heavy is refused.
 */
export class ReplayDoor extends HttpApiMiddleware.Service<ReplayDoor>()('effect-session-replay/ReplayDoor', {
  error: [ReplayRefused, ReplayTooLarge],
}) {}

/**
 * Who may watch: the product's console sign-in, in front of every `watch`
 * endpoint. The product gives its Layer; a product whose own gate already
 * stands around the routes says so with `../server`'s `watched_behind`.
 */
export class ReplayWatcher extends HttpApiMiddleware.Service<ReplayWatcher>()(
  'effect-session-replay/ReplayWatcher',
  { error: ReplayForbidden },
) {}

/* ── Fields ──────────────────────────────────────────────────────────────── */

/** A replay's id as a path says it: 32 hex digits. */
const IdParam = Schema.String.check(Schema.isPattern(REPLAY_ID))

/** A chunk's number as a path says it: 0 to `MAX_SEQ`. */
const SeqParam = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: MAX_SEQ }))

/** A replay's name as a path says it: its head's key after `heads/`. */
const NameParam = Schema.String.check(Schema.isPattern(REPLAY_NAME))

/** The head as its header says it: JSON, every character past ASCII escaped (`head_header`). */
export const HeadInHeader = Schema.fromJsonString(ReplayHead)

/** A chunk's bytes, gzipped by the tab, as the body carries them. */
export const ChunkBytes = Schema.Uint8Array.pipe(
  HttpApiSchema.asUint8Array({ contentType: 'application/octet-stream' }),
)

/** What a console's player heard, as its beacon says it (`../health`): which player, and the problem. */
export const DrawnReport = Schema.Struct({
  player: Schema.String.check(Schema.isPattern(PLAYER_NAME)),
  problem: Schema.Literals(REPLAY_PROBLEMS),
})

/** The probe's visit, read back whole: its row, and every chunk's gzipped bytes in base64, in order. */
export const ProbeTaken = Schema.Struct({
  replay: Replay,
  chunks: Schema.Array(Schema.String.check(Schema.isBase64())),
})

/** A source's filter as an address says it (`../sources`' `source_filter_said`): `search`, `search:Google`, `direct`. */
const FromParam = Schema.String.check(
  Schema.isPattern(/^(?:(?:ads|search|social|ai|messaging|email|site)(?::\s*\S.*)?|direct)$/),
  Schema.isMaxLength(NAME_MOST + 20),
)

/** How many days back a list or a table goes. */
const DaysParam = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 366 }))

/** How many replays a console's players found wanting since `since` (ms since 1970). */
export const ReplayHealth = Schema.Struct({ undrawn: Schema.Int, since: Schema.Int })

/* ── Groups ──────────────────────────────────────────────────────────────── */

export class IngestApi extends HttpApiGroup.make('ingest').add(
  HttpApiEndpoint.post('chunk', '/replay/:id/:seq', {
    params: { id: IdParam, seq: SeqParam },
    headers: { [HEAD_HEADER]: HeadInHeader },
    payload: ChunkBytes,
    success: HttpApiSchema.NoContent,
    error: [ReplayRefused, ReplayTooLarge, ReplayTooMany, ReplayOver, ReplayUnavailable],
  }).middleware(ReplayDoor),
  HttpApiEndpoint.post('forget', '/replay/:id/forget', {
    params: { id: IdParam },
    query: { started: Schema.Int },
    success: HttpApiSchema.NoContent,
    error: [ReplayTooMany, ReplayUnavailable],
  }),
  // The nightly probe reads its own visit back, once: only ever one a `probe` browser sent.
  HttpApiEndpoint.post('probe', '/replay/:id/probe', {
    params: { id: IdParam },
    query: { started: Schema.Int },
    success: ProbeTaken,
    error: [ReplayNotFound, ReplayTooMany, ReplayUnavailable],
  }),
  // How many replays the consoles' players found wanting lately: a count, nothing of any visit.
  HttpApiEndpoint.get('health', '/replay/health', {
    success: ReplayHealth,
    error: [ReplayTooMany, ReplayUnavailable],
  }),
) {}

export class WatchApi extends HttpApiGroup.make('watch')
  .add(
    HttpApiEndpoint.get('list', '/replays', {
      // `story`: only visits whose story says it — `problem`, `error`, `rage`, `reached:<step>`… (`story_filter_of`).
      // `from`, `device`, `days`: only those of a source, on a device, of the last days, as a table counted them.
      query: {
        cursor: Schema.optional(Schema.String),
        story: Schema.optional(Schema.String.check(Schema.isMaxLength(60))),
        from: Schema.optional(FromParam),
        device: Schema.optional(Device),
        days: Schema.optional(DaysParam),
      },
      success: ReplayList,
      error: ReplayUnavailable,
    }),
    // Where visits come from and how they went (`../sources`). `goal`: the steps that are the product's goal, by commas.
    HttpApiEndpoint.get('sources', '/replays/sources', {
      query: {
        days: Schema.optional(DaysParam),
        device: Schema.optional(Device),
        goal: Schema.optional(Schema.String.check(Schema.isMaxLength(500))),
      },
      success: SourcesAnswer,
      error: ReplayUnavailable,
    }),
    HttpApiEndpoint.get('open', '/replays/:name', {
      params: { name: NameParam },
      success: ReplayOpened,
      error: [ReplayNotFound, ReplayUnavailable],
    }),
    HttpApiEndpoint.get('chunk', '/replays/:name/:seq', {
      params: { name: NameParam, seq: SeqParam },
      success: ChunkBytes,
      error: [ReplayNotFound, ReplayUnavailable],
    }),
    HttpApiEndpoint.post('forget', '/replays/:name/forget', {
      params: { name: NameParam },
      success: Schema.Struct({ forgotten: Schema.Boolean }),
      error: [ReplayNotFound, ReplayUnavailable],
    }),
    HttpApiEndpoint.post('drawn', '/replays/:name/drawn', {
      params: { name: NameParam },
      payload: DrawnReport,
      success: HttpApiSchema.NoContent,
      error: [ReplayNotFound, ReplayUnavailable],
    }),
  )
  .middleware(ReplayWatcher) {}

/** The wire, each group at the root: what the handlers are built from. */
export class ReplayApi extends HttpApi.make('replay').add(IngestApi).add(WatchApi) {}

/** The wire as a product mounts it: `ingest` under one base, `watch` under another. A client's. */
export const replay_api = <const I extends `/${string}`, const W extends `/${string}`>(
  ingest: I,
  watch: W,
) => HttpApi.make('replay').add(IngestApi.prefix(ingest)).add(WatchApi.prefix(watch))
