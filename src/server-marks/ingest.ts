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
import * as Arr from 'effect/Array'
import * as ByteSize from 'effect/ByteSize'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'
import { HttpIncomingMessage, type HttpServerError, HttpServerRequest, HttpServerResponse } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'

import {
  ReplayForbidden,
  ReplayHealth,
  ReplayNotFound,
  ReplayTooLarge,
  type ReplayTooMany,
  ReplayUnavailable,
} from '../api'
import { MAX_CHUNK_BYTES, robot_network } from '../domain/shape'
import { MarksAddress } from '../marks/visit'
import {
  type ErrorMarksVisits,
  ReplayGate,
  ReplayMarksEvents,
  ReplayMarksVisits,
  ReplayOurs,
  type TMarksAbout,
  type TMarksKept,
} from '../seams'
import {
  admitted,
  as_route,
  choice_of,
  chunk_answer,
  fields_of,
  gzip,
  is_gzip,
  missing,
  refused,
  said_weight,
  unavailable,
  weighed,
} from '../server/door'
import { base64_of, HEALTH_MS } from '../server/health'
import { cf_of } from '../server/ingest'
import { LIVE_MS, MarksApi, MarksProbeTaken, MarksRefused } from './api'
import { MarksStore } from './store'

/** What the door answers when it turns a request away: its status, and its tag as HttpApi says one. */
type TTurnedAway =
  | MarksRefused
  | ReplayForbidden
  | ReplayNotFound
  | ReplayTooLarge
  | ReplayTooMany
  | ReplayUnavailable

const STATUS: Record<TTurnedAway['_tag'], number> = {
  MarksRefused: 400,
  ReplayForbidden: 403,
  ReplayNotFound: 404,
  ReplayTooLarge: 413,
  ReplayTooMany: 429,
  ReplayUnavailable: 502,
}

const answer = (error: TTurnedAway): Effect.Effect<HttpServerResponse.HttpServerResponse> =>
  Effect.succeed(
    HttpServerResponse.jsonUnsafe(
      error._tag === 'MarksRefused' ? { _tag: error._tag, reason: error.reason } : { _tag: error._tag },
      { status: STATUS[error._tag] },
    ),
  )

/** Kept, or as though it was. */
const KEPT = HttpServerResponse.empty({ status: 204 })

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

/** The request's own address, or `address` refused: a request the platform could not place. */
const url_of = (request: HttpServerRequest.HttpServerRequest): Effect.Effect<URL, MarksRefused> =>
  Option.match(HttpServerRequest.toURL(request), {
    onNone: () => refused(MarksRefused.make({ reason: 'address' }), 'address'),
    onSome: Effect.succeed,
  })

/** An address that does not say what it should, by the fields that did not read. */
const misaddressed = (error: Schema.SchemaError): Effect.Effect<never, MarksRefused> =>
  refused(MarksRefused.make({ reason: 'address' }), 'address', { 'replay.fields': fields_of(error) })

/** The product's own store of visits did not answer: said in its logs with what it threw. */
const visits_down = (error: ErrorMarksVisits): Effect.Effect<never, ReplayUnavailable> =>
  Effect.andThen(
    Effect.logWarning('replay marks visits did not answer', error.cause),
    refused(ReplayUnavailable.make(), 'visits'),
  )

const decode_address = Schema.decodeUnknownEffect(MarksAddress)

/** A body the platform could not read: past the most, where it stops, or cut short on its way. */
const unread = ({ reason }: HttpServerError.HttpServerError): Effect.Effect<never, MarksRefused | ReplayTooLarge> =>
  reason._tag === 'RequestParseError' && reason.reason === 'BodyTooLarge'
    ? refused(ReplayTooLarge.make(), 'came_heavy', { 'replay.most': MAX_CHUNK_BYTES })
    : refused(MarksRefused.make({ reason: 'unreadable' }), 'cut_short')

/** A chunk's body, read no further than the most it may weigh, gzipped. */
const body_in = Effect.fnUntraced(function* (request: HttpServerRequest.HttpServerRequest) {
  const said = said_weight(request)
  if (Option.isSome(said) && said.value > MAX_CHUNK_BYTES)
    return yield* refused(ReplayTooLarge.make(), 'said_heavy', weighed(said.value, MAX_CHUNK_BYTES))
  const bytes = yield* request.arrayBuffer.pipe(
    Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(MAX_CHUNK_BYTES)),
    Effect.map((body) => new Uint8Array(body)),
    Effect.catchTag('HttpServerError', unread),
  )
  if (bytes.byteLength < 2) return yield* refused(MarksRefused.make({ reason: 'empty' }), 'empty')
  if (bytes.byteLength > MAX_CHUNK_BYTES)
    return yield* refused(ReplayTooLarge.make(), 'came_heavy', weighed(bytes.byteLength, MAX_CHUNK_BYTES))
  // A page that was closing sends its last small chunk as it is: `[`, a JSON array.
  if (!is_gzip(bytes) && bytes[0] !== 0x5b)
    return yield* refused(MarksRefused.make({ reason: 'unreadable' }), 'not_a_chunk', { 'replay.bytes': bytes.byteLength })
  return yield* Effect.catchTag(gzip(bytes), 'ErrorGzip', (error) =>
    refused(MarksRefused.make({ reason: 'unreadable' }), 'not_gzipped', { 'replay.bytes': error.bytes }),
  )
})

/**
 * `POST <base>/replays?…`: a tab's chunk, checked and kept, and what it says
 * of the visit with it, as a route's handler for the product's router. What it
 * needs is the product's: `ReplayGate`, `MarksStore` (over its
 * `ReplayStorage`) and `ReplayMarksVisits`; its `ReplayMarksEvents` when it
 * gives one. It never fails: what it turns away is answered with its status.
 */
export const marks_chunk_route = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  const gate = yield* ReplayGate
  const url = yield* url_of(request)
  if (!same_origin(request, url)) return yield* refused(ReplayForbidden.make(), 'elsewhere')
  const choice = choice_of(request, gate.cookie)
  // The owner's browser: as though kept, so the tab does not try again.
  if (Option.contains(choice, 'off')) return KEPT
  yield* admitted

  const address = yield* decode_address(Record.fromEntries(url.searchParams)).pipe(
    Effect.catchTag('SchemaError', misaddressed),
  )
  yield* Effect.annotateCurrentSpan({ 'replay.id': address.id, 'replay.seq': address.seq })
  const body = yield* body_in(request)
  yield* Effect.annotateCurrentSpan({ 'replay.bytes': body.byteLength })

  const store = yield* MarksStore
  const chunk = { id: address.id, seq: address.seq, body, format: address.f }
  // The nightly probe's visit: kept apart, and nothing of the product's is told of it.
  if (Option.contains(choice, 'probe')) {
    yield* Effect.annotateCurrentSpan({ 'replay.probe': true })
    yield* store.probe.put(chunk).pipe(Effect.catchTag('ErrorReplays', unavailable))
    return KEPT
  }
  const put = yield* store.put(chunk).pipe(
    Effect.asSome,
    Effect.catchTag('ErrorReplays', (error) => (error.reason === 'forgotten' ? Effect.succeedNone : unavailable(error))),
  )
  // Forgotten while its reader was still there: as though kept, so the tab does not try again, and nothing is told.
  if (Option.isNone(put)) {
    yield* Effect.annotateCurrentSpan({ 'replay.forgotten': true })
    return KEPT
  }
  const ours = yield* ReplayOurs
  const said = yield* ours.who(request, { robot_network: robot_network(cf_of(request).asn) })
  yield* Effect.annotateCurrentSpan({ 'replay.who': `${said.who}/${said.why}` })
  const kept: TMarksKept = { address, bytes: body.byteLength, request, said }
  const visits = yield* ReplayMarksVisits
  yield* visits.kept(kept).pipe(Effect.catchTag('ErrorMarksVisits', visits_down))
  // A visit's first chunk, kept: the product hears of it once (the id is the key).
  if (put.value.first) {
    yield* Effect.logDebug('replay marks visit begun').pipe(Effect.annotateLogs({ 'replay.id': address.id }))
    const events = yield* ReplayMarksEvents
    yield* events.begun(kept)
  }
  return KEPT
}).pipe(Effect.catch(answer), Effect.withSpan('replay.marks_ingest.chunk', { kind: 'server' }))

/* ── The probe and the count ─────────────────────────────────────────────── */

const decode_probe = Schema.decodeUnknownEffect(Schema.Struct({ id: Schema.String.check(Schema.isUUID()) }))

/**
 * `POST <base>/replays/probe?id=<uuid>`: the nightly probe reads its own visit back, once,
 * `MarksProbeTaken`. Public, as the door is: only a visit a `probe` browser sent is under `probe/`.
 */
export const marks_probe_route = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  const url = yield* url_of(request)
  yield* admitted
  const { id } = yield* decode_probe(Record.fromEntries(url.searchParams)).pipe(
    Effect.catchTag('SchemaError', misaddressed),
  )
  yield* Effect.annotateCurrentSpan({ 'replay.id': id })
  const store = yield* MarksStore
  const taken = yield* store.probe.take(id).pipe(Effect.catchTag('ErrorReplays', missing))
  yield* Effect.annotateCurrentSpan({ 'replay.chunks': taken.chunks.length })
  const chunks = Arr.map(taken.chunks, (chunk) => base64_of(new Uint8Array(chunk)))
  return HttpServerResponse.jsonUnsafe({ format: taken.format, chunks } satisfies typeof MarksProbeTaken.Type)
}).pipe(Effect.catch(answer), Effect.withSpan('replay.marks_ingest.probe', { kind: 'server' }))

/** `GET <base>/replays/health`: how many visits the players found wanting in the last day, `ReplayHealth`. Public: a count. */
export const marks_health_route = Effect.gen(function* () {
  yield* admitted
  const since = (yield* Clock.currentTimeMillis) - HEALTH_MS
  const store = yield* MarksStore
  const undrawn = yield* store.undrawn(since).pipe(Effect.catchTag('ErrorReplays', unavailable))
  yield* Effect.annotateCurrentSpan({ 'replay.undrawn': undrawn })
  return HttpServerResponse.jsonUnsafe({ undrawn, since } satisfies typeof ReplayHealth.Type)
}).pipe(Effect.catch(answer), Effect.withSpan('replay.marks_ingest.health', { kind: 'server' }))

/* ── Watch ───────────────────────────────────────────────────────────────── */

/** The window a visit started in, when the product kept it. */
const window_of = (visit: TMarksAbout): { readonly width?: number; readonly height?: number } => ({
  ...Option.match(Option.fromNullOr(visit.width), { onNone: () => ({}), onSome: (width) => ({ width }) }),
  ...Option.match(Option.fromNullOr(visit.height), { onNone: () => ({}), onSome: (height) => ({ height }) }),
})

/** A visit's manifest: what the product keeps of it, and the chunks the bucket holds. */
export const marks_manifest_endpoint = /* @__PURE__ */ HttpApiBuilder.endpoint(
  MarksApi,
  'marks',
  'manifest',
  /* @__PURE__ */ Effect.fn('replay.marks_watch.manifest', { kind: 'server' })(function* ({ params }) {
    yield* Effect.annotateCurrentSpan({ 'replay.id': params.id })
    const visits = yield* ReplayMarksVisits
    const store = yield* MarksStore
    const told = visits.about(params.id).pipe(Effect.catchTag('ErrorMarksVisits', visits_down))
    const kept = store.open(params.id).pipe(Effect.catchTag('ErrorReplays', missing))
    const [about, chunks] = yield* Effect.all([told, kept], { concurrency: 2 })
    if (Option.isNone(about)) return yield* refused(ReplayNotFound.make(), 'not_found')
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
export const marks_watch_chunk_endpoint = /* @__PURE__ */ HttpApiBuilder.endpoint(
  MarksApi,
  'marks',
  'chunk',
  /* @__PURE__ */ Effect.fn('replay.marks_watch.chunk', { kind: 'server' })(function* ({ params }) {
    const store = yield* MarksStore
    const bytes = yield* store.chunk(params.id, params.seq).pipe(Effect.catchTag('ErrorReplays', missing))
    return chunk_answer(bytes)
  }),
)

/**
 * What a console's player heard of a visit it drew (`../health`): kept once a visit, player and
 * problem, and said in the product's logs, its telemetry.
 */
export const marks_drawn_endpoint = /* @__PURE__ */ HttpApiBuilder.endpoint(
  MarksApi,
  'marks',
  'drawn',
  /* @__PURE__ */ Effect.fn('replay.marks_watch.drawn', { kind: 'server' })(function* ({ params, payload }) {
    yield* Effect.annotateCurrentSpan({ 'replay.player': payload.player, 'replay.problem': payload.problem })
    const store = yield* MarksStore
    yield* store.drawn(params.id, payload).pipe(Effect.catchTag('ErrorReplays', missing))
    yield* Effect.logWarning('replay undrawn').pipe(
      Effect.annotateLogs({ 'replay.player': payload.player, 'replay.problem': payload.problem }),
    )
  }),
)

/** `GET <watch>/replays/:id`, behind the product's `ReplayWatcher`. */
export const marks_manifest_route = /* @__PURE__ */ as_route(marks_manifest_endpoint)

/** `GET <watch>/replays/:id/chunks/:seq`, behind the product's `ReplayWatcher`. */
export const marks_watch_chunk_route = /* @__PURE__ */ as_route(marks_watch_chunk_endpoint)

/** `POST <watch>/replays/:id/drawn`, behind the product's `ReplayWatcher`: what a console's player heard. */
export const marks_drawn_route = /* @__PURE__ */ as_route(marks_drawn_endpoint)
