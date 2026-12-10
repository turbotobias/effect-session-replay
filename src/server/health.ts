/**
 * What the Worker keeps of a replay's health (v0.5.0), in the product's own
 * bucket beside the replays, for both formats' stores (`./store.ts`,
 * `../server-marks/store.ts`):
 *
 * - **the probe's visits**, under `probe/`: a browser whose choice is `probe`
 *   (`../gate`) is the nightly probe (`scripts/probe.mjs`), and what it sends
 *   is kept there, apart from every reader's — the console's list never
 *   reaches it, the product's seams are never told of it — until the probe
 *   reads it back, once, and it is gone;
 * - **what players heard**, under `drawn/`: a console's player that found a
 *   replay it drew wanting tells it (`../health`), and it is kept as a key with
 *   no body, `drawn/<visit>/<player>/<problem>`, its time in its metadata, so a
 *   visit's problem counts once however often it is played. `count_drawn` is
 *   how many since a moment: the probe reads it (`health_route`) and pages a
 *   person when there were any.
 *
 * @see ../domain/drawn.ts — the problems
 */
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import { Base64 } from 'effect/encoding'

import type { TDrawnReport } from '../domain/drawn'
import type { TReplayBucket } from '../seams'
import {
  bucket_of_layer,
  delete_all,
  listed,
  objects_of,
  objects_under,
  ReplayObjects,
  type ErrorBucket,
  type TBucketObject,
  type TReplayObjects,
} from './bucket'

/** Where the probe's visits are kept, apart. */
export const PROBES = 'probe/'

/** Where what the players heard is kept. */
export const DRAWN = 'drawn/'

/** How far back the health route counts: the probe runs nightly, so a day and a little. */
export const HEALTH_MS = 26 * 60 * 60 * 1000

/**
 * The same bucket, every key under `prefix`: a store built over it never sees
 * another key. Each call is the bucket's own, through `objects_under`.
 */
export const prefixed = (bucket: TReplayBucket, prefix: string): TReplayBucket =>
  bucket_of_layer(Layer.succeed(ReplayObjects, objects_under(objects_of(bucket), prefix)))

/** A report's key: one a visit, a player and a problem. */
export const drawn_key = (visit: string, report: TDrawnReport): string =>
  `${DRAWN}${visit}/${report.player}/${report.problem}`

/** A report's metadata: when it was heard, ms since 1970, as a string. */
export const DrawnMeta = Schema.Struct({ at: Schema.NumberFromString })
export type TDrawnMeta = typeof DrawnMeta.Type

const encode_meta = Schema.encodeSync(DrawnMeta)
const decode_meta = Schema.decodeUnknownOption(DrawnMeta)

/** When a report was heard: a report kept with no time reads as the first moment there was. */
export const heard_at = (object: TBucketObject): number =>
  Option.match(decode_meta(object.customMetadata), { onNone: () => 0, onSome: (meta) => meta.at })

/** Keep what a player heard of a visit, now. */
export const keep_drawn = Effect.fn('replays.drawn.put')(function* (
  objects: TReplayObjects,
  visit: string,
  report: TDrawnReport,
): Effect.fn.Return<void, ErrorBucket> {
  const at = yield* Clock.currentTimeMillis
  yield* Effect.annotateCurrentSpan({ 'replay.player': report.player, 'replay.problem': report.problem })
  yield* objects.put(drawn_key(visit, report), null, encode_meta({ at }))
})

/** Every report kept, as the bucket hands them over. */
const drawn_kept = (objects: TReplayObjects) => listed(objects, { prefix: DRAWN, include: ['customMetadata'] })

/** How many reports were heard since `since`. */
export const count_drawn = Effect.fn('replays.drawn.count')(function* (
  objects: TReplayObjects,
  since: number,
): Effect.fn.Return<number, ErrorBucket> {
  const heard = yield* drawn_kept(objects).pipe(
    Stream.filter((object) => heard_at(object) >= since),
    Stream.runCount,
  )
  yield* Effect.annotateCurrentSpan({ 'replay.undrawn': heard })
  return heard
})

/** Retention: every report heard before `before` goes. How many went. */
export const sweep_drawn = Effect.fn('replays.drawn.sweep')(function* (
  objects: TReplayObjects,
  before: number,
): Effect.fn.Return<number, ErrorBucket> {
  const old = yield* drawn_kept(objects).pipe(
    Stream.filter((object) => heard_at(object) < before),
    Stream.map((object) => object.key),
    Stream.runCollect,
  )
  yield* delete_all(objects, old)
  yield* Effect.annotateCurrentSpan({ 'replay.swept': old.length })
  return old.length
})

/** Bytes as base64 (`effect/encoding`), as the probe reads its chunks back. */
export const base64_of = (bytes: Uint8Array): string => Base64.encode(bytes)
