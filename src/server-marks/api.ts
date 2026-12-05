/**
 * The marks format's watch wire (`tt1`): what a console or a product's
 * other reader — Desk, for turbotobias.com — asks of a product's Worker to
 * play one visit, behind `ReplayWatcher`, the product's own sign-in:
 *
 * - `GET /replays/:id` — the manifest: when it started, how long it is, its
 *   chunks and their format, the window, whether it is still being recorded;
 * - `GET /replays/:id/chunks/:seq` — one chunk, gzipped as kept.
 *
 * That is Desk's contract for a site's replays (Desk's `src/lib/replays.ts`,
 * "a site serves"), as turbotobias.com served it by hand before the core: a
 * product mounts the group wherever its readers look (turbotobias: `/api/yes`
 * for Desk, `/admin` for its own player).
 *
 * The tab's own door (`POST <base>/replays?…`) is not here: what a chunk says
 * of itself is in its address, read as `MarksAddress` by `./ingest.ts`.
 */
import * as Schema from 'effect/Schema'
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'

import { ChunkBytes, DrawnReport, ReplayNotFound, ReplayUnavailable, ReplayWatcher } from '../api'
import { HttpApiSchema } from 'effect/http-api'

/**
 * Not a chunk of a marks visit: an address that does not say one
 * (`MarksAddress`), a body that is empty, or neither gzip nor a JSON array.
 */
export class MarksRefused extends Schema.TaggedError<MarksRefused>()(
  'MarksRefused',
  { reason: Schema.Literals(['address', 'empty', 'unreadable']) },
  { httpApiStatus: 400 },
) {}

/** A marks visit's id as a path says it: a UUID. */
const IdParam = Schema.String.check(Schema.isUUID())

/** A chunk's number as a path says it. */
const SeqParam = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 9_999 }))

/** What a player needs before the chunks: Desk's manifest, as a site serves it. */
export const MarksManifest = Schema.Struct({
  /** When the visit started, ms since 1970. */
  startedAt: Schema.Number,
  durationMs: Schema.Number,
  /** The chunks there are, by number, in order. */
  chunks: Schema.Array(Schema.Int),
  /** `tt1`, or `rrweb` for a visit recorded before (a chunk with no format). */
  format: Schema.Literals(['tt1', 'rrweb']),
  /** The window, as the visit started, when said. */
  width: Schema.optionalKey(Schema.Int),
  height: Schema.optionalKey(Schema.Int),
  /** Still being recorded: a chunk came within the last minute. */
  live: Schema.Boolean,
})
export type TMarksManifest = typeof MarksManifest.Type

/** The probe's visit, read back whole (v0.5.0): its format, and every chunk's gzipped bytes in base64, in order. */
export const MarksProbeTaken = Schema.Struct({
  format: Schema.Literals(['tt1', 'rrweb']),
  chunks: Schema.Array(Schema.String.check(Schema.isBase64())),
})

/** A visit whose newest chunk is younger than this is still being recorded: one comes every 5 seconds while the reader does something. */
export const LIVE_MS = 60_000

export class MarksWatchApi extends HttpApiGroup.make('marks')
  .add(
    HttpApiEndpoint.get('manifest', '/replays/:id', {
      params: { id: IdParam },
      success: MarksManifest,
      error: [ReplayNotFound, ReplayUnavailable],
    }),
    HttpApiEndpoint.get('chunk', '/replays/:id/chunks/:seq', {
      params: { id: IdParam, seq: SeqParam },
      success: ChunkBytes,
      error: [ReplayNotFound, ReplayUnavailable],
    }),
    HttpApiEndpoint.post('drawn', '/replays/:id/drawn', {
      params: { id: IdParam },
      payload: DrawnReport,
      success: HttpApiSchema.NoContent,
      error: [ReplayNotFound, ReplayUnavailable],
    }),
  )
  .middleware(ReplayWatcher) {}

/** The marks watch wire, at the root: what the handlers are built from. */
export class MarksApi extends HttpApi.make('replay-marks').add(MarksWatchApi) {}

/** The marks watch wire as a product mounts it, under its base: a client's. */
export const marks_api = <const W extends `/${string}`>(watch: W) =>
  HttpApi.make('replay-marks').add(MarksWatchApi.prefix(watch))
