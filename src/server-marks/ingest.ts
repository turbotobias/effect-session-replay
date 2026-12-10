/**
 * The marks format's Worker half (`tt1`): the tab's door, where a chunk comes
 * in, and the watch wire's handlers (`./api.ts`), where a console or Desk
 * reads a visit back.
 *
 * ## The door
 *
 * `POST <base>/replays?<MarksAddress>`, the chunk the body: gzipped by the
 * tab, or plain JSON when the page was closing and had no time to compress it
 * (a beacon). It is public, because every reader's tab sends there, so
 * everything a tab says is checked before anything is kept:
 *
 * - it comes from the product's own pages (`Sec-Fetch-Site`, or `Origin`);
 * - a browser marked as the owner's (`ReplayGate.cookie` is `off`) is
 *   answered as though kept, and nothing is;
 * - one address sends no more than the product's gate admits;
 * - the address says a chunk (`MarksAddress`): a visit's UUID, a number
 *   below `MARKS_MAX_CHUNKS`, …;
 * - the body weighs at most `MAX_CHUNK_BYTES`, by what the tab says of it and
 *   by what came, and is gzip or a JSON array.
 *
 * Then the chunk is kept (`MarksStore`, gzipped, marked with its format),
 * then what it says of the visit (`ReplayMarksVisits.kept`, the product's), and a
 * visit's first chunk is told (`ReplayMarksEvents.begun`).
 *
 * @see ../record-marks — the other end
 * @see ./store.ts — the bucket
 */
import * as ByteSize from 'effect/ByteSize'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import { HttpIncomingMessage, HttpServer, HttpServerRequest, HttpServerResponse } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'

import {
  ReplayForbidden,
  ReplayHealth,
  ReplayNotFound,
  ReplayTooLarge,
  ReplayTooMany,
  ReplayUnavailable,
} from '../api'
import { MAX_CHUNK_BYTES } from '../domain/shape'
import { choice_in } from '../gate'
import { MarksAddress } from '../marks/visit'
import { ReplayGate, ReplayMarksEvents, ReplayMarksVisits, type TMarksAbout } from '../seams'
import { base64_of, HEALTH_MS } from '../server/health'
import { ErrorReplays } from '../server/store'
import { LIVE_MS, MarksApi, MarksProbeTaken, MarksRefused } from './api'
import { MarksStore } from './store'

/** What the door answers when it turns a chunk away: its status, and its tag as HttpApi says one. */
type TTurnedAway = MarksRefused | ReplayForbidden | ReplayTooLarge | ReplayTooMany | ReplayUnavailable

const STATUS: Record<TTurnedAway['_tag'], number> = {
  MarksRefused: 400,
  ReplayForbidden: 403,
  ReplayTooLarge: 413,
  ReplayTooMany: 429,
  ReplayUnavailable: 502,
}

const answer = (error: TTurnedAway) =>
  HttpServerResponse.jsonUnsafe(
    error._tag === 'MarksRefused' ? { _tag: error._tag, reason: error.reason } : { _tag: error._tag },
    { status: STATUS[error._tag] },
  )

/**
 * From one of the product's own pages: a browser says where a request came
 * from in `Sec-Fetch-Site`, and in `Origin` with every POST, which a page
 * elsewhere cannot fake.
 */
export const same_origin = (request: HttpServerRequest.HttpServerRequest, url: URL): boolean =>
  Option.match(Option.fromUndefinedOr(request.headers['sec-fetch-site']), {
    onNone: () => request.headers['origin'] === url.origin,
    onSome: (site) => site === 'same-origin',
  })

const decode_address = Schema.decodeUnknownEffect(MarksAddress)

/** The request's own address, or `address` refused: a request the platform could not place. */
const url_of = (request: HttpServerRequest.HttpServerRequest): Effect.Effect<URL, MarksRefused> =>
  Option.match(HttpServerRequest.toURL(request), {
    onNone: () => Effect.fail(new MarksRefused({ reason: 'address' })),
    onSome: Effect.succeed,
  })

/** The address a request came from, as Cloudflare says it: `unknown` when it does not. */
const address_of = (request: HttpServerRequest.HttpServerRequest): string =>
  request.headers['cf-connecting-ip'] ?? 'unknown'

/** gzip, as the tab would have. */
const gzip = (body: ArrayBuffer) =>
  Effect.tryPromise({
    try: () => new Response(new Blob([body]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(),
    catch: () => new MarksRefused({ reason: 'unreadable' }),
  })

/** One chunk, checked and kept, and what it says of the visit with it. */
const chunk_in = Effect.fn('replay.marks.chunk')(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  const gate = yield* ReplayGate
  const url = yield* url_of(request)
  if (!same_origin(request, url)) return yield* new ReplayForbidden()
  const choice = choice_in(request.headers['cookie'] ?? '', gate.cookie)
  // The owner's browser: as though kept, so the tab does not try again.
  if (choice === 'off') return HttpServerResponse.empty({ status: 204 })
  if (!(yield* gate.admits(address_of(request)))) return yield* new ReplayTooMany()

  const address = yield* decode_address(Object.fromEntries(url.searchParams)).pipe(
    Effect.mapError(() => new MarksRefused({ reason: 'address' })),
  )
  yield* Effect.annotateCurrentSpan({ 'replay.id': address.id, 'replay.seq': address.seq })
  if (Number(request.headers['content-length'] ?? '0') > MAX_CHUNK_BYTES) return yield* new ReplayTooLarge()
  const body = yield* request.arrayBuffer.pipe(
    Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(MAX_CHUNK_BYTES)),
    Effect.mapError(() => new ReplayTooLarge()),
  )
  const bytes = new Uint8Array(body)
  if (bytes.byteLength < 2) return yield* new MarksRefused({ reason: 'empty' })
  if (bytes.byteLength > MAX_CHUNK_BYTES) return yield* new ReplayTooLarge()
  const is_gzip = bytes[0] === 0x1f && bytes[1] === 0x8b
  // A page that was closing sends its last small chunk as it is: `[`, a JSON array.
  const is_json = bytes[0] === 0x5b
  if (!is_gzip && !is_json) return yield* new MarksRefused({ reason: 'unreadable' })
  const gzipped = is_gzip ? body : yield* gzip(body)
  yield* Effect.annotateCurrentSpan({ 'replay.bytes': gzipped.byteLength })

  const store = yield* MarksStore
  // The nightly probe's visit (v0.5.0): kept apart, and nothing of the product's is told of it.
  if (choice === 'probe') {
    yield* Effect.annotateCurrentSpan({ 'replay.probe': true })
    yield* store.probe
      .put({ id: address.id, seq: address.seq, body: gzipped, format: address.f })
      .pipe(Effect.mapError(() => new ReplayUnavailable()))
    return HttpServerResponse.empty({ status: 204 })
  }
  const visits = yield* ReplayMarksVisits
  yield* store
    .put({ id: address.id, seq: address.seq, body: gzipped, format: address.f })
    .pipe(Effect.mapError(() => new ReplayUnavailable()))
  const kept = { address, bytes: gzipped.byteLength, request }
  yield* visits.kept(kept).pipe(
    Effect.tapError((error) => Effect.logWarning('replay marks visits did not answer', error.cause)),
    Effect.mapError(() => new ReplayUnavailable()),
  )
  // A visit's first chunk, kept: the product hears of it once (the id is the key).
  if (address.seq === 0) {
    yield* Effect.logDebug('replay marks visit begun').pipe(Effect.annotateLogs({ 'replay.id': address.id }))
    yield* (yield* ReplayMarksEvents).begun(kept)
  }
  return HttpServerResponse.empty({ status: 204 })
})

/**
 * `POST <base>/replays?…`: a tab's chunk, as a route's handler for the
 * product's router. What it needs is the product's: `ReplayGate`,
 * `MarksStore` (over its `ReplayStorage`) and `ReplayMarksVisits`; its
 * `ReplayMarksEvents` when it gives one. It never fails: what it turns away
 * is answered with its status.
 */
export const marks_chunk_route = Effect.suspend(chunk_in).pipe(
  Effect.catch((error) => Effect.succeed(answer(error))),
  Effect.withSpan('replay.marks.door', { kind: 'server' }),
)

/* ── The probe and the count ─────────────────────────────────────────────── */

const decode_probe = Schema.decodeUnknownEffect(Schema.Struct({ id: Schema.String.check(Schema.isUUID()) }))

/** The probe's visit, read back once: only ever one a `probe` browser sent, under `probe/`. */
const probe_in = Effect.fn('replay.marks.probe')(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  const gate = yield* ReplayGate
  const url = yield* url_of(request)
  if (!(yield* gate.admits(address_of(request)))) return yield* new ReplayTooMany()
  const { id } = yield* decode_probe(Object.fromEntries(url.searchParams)).pipe(
    Effect.mapError(() => new MarksRefused({ reason: 'address' })),
  )
  yield* Effect.annotateCurrentSpan({ 'replay.id': id })
  const store = yield* MarksStore
  const taken = yield* store.probe.take(id).pipe(Effect.mapError(unavailable))
  yield* Effect.annotateCurrentSpan({ 'replay.chunks': taken.chunks.length })
  return yield* HttpServerResponse.schemaJson(MarksProbeTaken)({
    format: taken.format,
    chunks: taken.chunks.map((chunk) => base64_of(new Uint8Array(chunk))),
  }).pipe(Effect.orDie)
})

/** How many visits the consoles' players found wanting in the last day: a count, nothing of any visit. */
const health_in = Effect.fn('replay.marks.health')(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  const gate = yield* ReplayGate
  if (!(yield* gate.admits(address_of(request)))) return yield* new ReplayTooMany()
  const since = (yield* Clock.currentTimeMillis) - HEALTH_MS
  const undrawn = yield* (yield* MarksStore).undrawn(since).pipe(Effect.mapError(() => new ReplayUnavailable()))
  yield* Effect.annotateCurrentSpan({ 'replay.undrawn': undrawn })
  return yield* HttpServerResponse.schemaJson(ReplayHealth)({ undrawn, since }).pipe(Effect.orDie)
})

/** What the door answers when the probe's read or the count is turned away. */
const answered = (error: MarksRefused | ReplayNotFound | ReplayTooMany | ReplayUnavailable) =>
  error._tag === 'ReplayNotFound'
    ? HttpServerResponse.jsonUnsafe({ _tag: error._tag }, { status: 404 })
    : answer(error)

/**
 * `POST <base>/replays/probe?id=<uuid>`: the nightly probe reads its own visit back, once
 * (v0.5.0), `MarksProbeTaken`. Public, as the door is: no reader's visit is under `probe/`.
 */
export const marks_probe_route = Effect.suspend(probe_in).pipe(
  Effect.catch((error) => Effect.succeed(answered(error))),
  Effect.withSpan('replay.marks.probe.door', { kind: 'server' }),
)

/** `GET <base>/replays/health`: how many visits the players found wanting lately, `ReplayHealth`. Public: a count. */
export const marks_health_route = Effect.suspend(health_in).pipe(
  Effect.catch((error) => Effect.succeed(answered(error))),
  Effect.withSpan('replay.marks.health.door', { kind: 'server' }),
)

/* ── Watch ───────────────────────────────────────────────────────────────── */

/** The store's failure, as a reader is told it. */
const unavailable = (error: ErrorReplays) =>
  error.reason === 'not_found' ? new ReplayNotFound() : new ReplayUnavailable()

/** The window a visit started in, when the product kept it. */
const window_of = (visit: TMarksAbout): { readonly width?: number; readonly height?: number } => ({
  ...Option.match(Option.fromNullOr(visit.width), { onNone: () => ({}), onSome: (width) => ({ width }) }),
  ...Option.match(Option.fromNullOr(visit.height), { onNone: () => ({}), onSome: (height) => ({ height }) }),
})

/** A visit's manifest: what the product keeps of it, and the chunks the bucket holds. */
export const marks_manifest_endpoint = HttpApiBuilder.endpoint(
  MarksApi,
  'marks',
  'manifest',
  Effect.fn('replay.marks.manifest', { kind: 'server' })(function* ({ params }) {
    yield* Effect.annotateCurrentSpan({ 'replay.id': params.id })
    const visits = yield* ReplayMarksVisits
    const store = yield* MarksStore
    const [about, chunks] = yield* Effect.all(
      [
        visits.about(params.id).pipe(Effect.mapError(() => new ReplayUnavailable())),
        store.open(params.id).pipe(Effect.mapError(unavailable)),
      ],
      { concurrency: 2 },
    )
    if (Option.isNone(about)) return yield* new ReplayNotFound()
    const visit = about.value
    const now = yield* Clock.currentTimeMillis
    return {
      startedAt: visit.started,
      durationMs: visit.duration,
      chunks: chunks.seqs,
      format: chunks.format,
      ...window_of(visit),
      live: now - visit.updated < LIVE_MS,
    }
  }),
)

/** One chunk, gzipped as kept: a reader unzips it, and may keep it, as it never changes. */
export const marks_watch_chunk_endpoint = HttpApiBuilder.endpoint(
  MarksApi,
  'marks',
  'chunk',
  Effect.fn('replay.marks.watch.chunk', { kind: 'server' })(function* ({ params }) {
    const store = yield* MarksStore
    const bytes = yield* store.chunk(params.id, params.seq).pipe(Effect.mapError(unavailable))
    return HttpServerResponse.uint8Array(new Uint8Array(bytes), {
      contentType: 'application/octet-stream',
      headers: { 'cache-control': 'private, max-age=86400, immutable' },
    })
  }),
)

/**
 * What a console's player heard of a visit it drew (`../health`): kept once a visit, player and
 * problem, and said in the product's logs, its telemetry.
 */
export const marks_drawn_endpoint = HttpApiBuilder.endpoint(
  MarksApi,
  'marks',
  'drawn',
  Effect.fn('replay.marks.watch.drawn', { kind: 'server' })(function* ({ params, payload }) {
    yield* Effect.annotateCurrentSpan({ 'replay.player': payload.player, 'replay.problem': payload.problem })
    const store = yield* MarksStore
    yield* store.drawn(params.id, payload).pipe(Effect.mapError(unavailable))
    yield* Effect.logWarning('replay undrawn').pipe(
      Effect.annotateLogs({ 'replay.player': payload.player, 'replay.problem': payload.problem }),
    )
  }),
)

/** An endpoint as a route's handler, built with the platform's services an endpoint asks for, then run. */
const as_route = <A, E, R, E2, R2>(endpoint: Effect.Effect<Effect.Effect<A, E, R>, E2, R2>) =>
  Effect.flatten(endpoint).pipe(Effect.provide(HttpServer.layerServices))

/** `GET <watch>/replays/:id`, behind the product's `ReplayWatcher`. */
export const marks_manifest_route = as_route(marks_manifest_endpoint)

/** `GET <watch>/replays/:id/chunks/:seq`, behind the product's `ReplayWatcher`. */
export const marks_watch_chunk_route = as_route(marks_watch_chunk_endpoint)

/** `POST <watch>/replays/:id/drawn`, behind the product's `ReplayWatcher`: what a console's player heard. */
export const marks_drawn_route = as_route(marks_drawn_endpoint)
