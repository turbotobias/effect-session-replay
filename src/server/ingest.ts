/**
 * The wire's handlers (`../api`): the tab's door — one chunk at a time, and a
 * replay forgotten by the tab that made it — and the console's reads.
 *
 * The door is public, because every reader's tab sends there, so everything a
 * tab says is checked before it is kept: the id is 32 hex digits, the number
 * at most `MAX_SEQ`, the head decodes and weighs at most `MAX_HEAD_CHARS`, a
 * chunk weighs at most `MAX_CHUNK_BYTES` — by what the tab says of it before
 * the body is read, and by what came — and one address sends no more than the
 * product's gate admits. A browser marked as the owner's is answered as
 * though kept, and nothing is: the tab does not record there in the first
 * place; this is for a tab that started before the mark.
 *
 * A visit's first chunk kept is told to the product (`ReplayEvents`).
 *
 * Each endpoint is an `HttpApiBuilder.endpoint`: an Effect a product mounts
 * on its own router at its own path, with the core's `ReplayDoor` and its own
 * `ReplayGate`, `Replays` and (for `watch`) `ReplayWatcher` provided.
 *
 * @see ../record — the other end
 * @see ./store.ts — the bucket
 */
import * as ByteSize from 'effect/ByteSize'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Result from 'effect/Result'
import {
  HttpIncomingMessage,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'

import {
  ReplayApi,
  ReplayDoor,
  ReplayNotFound,
  ReplayOver,
  ReplayRefused,
  ReplayTooLarge,
  ReplayTooMany,
  ReplayUnavailable,
  ReplayWatcher,
} from '../api'
import {
  HEAD_HEADER,
  MAX_CHUNK_BYTES,
  MAX_HEAD_CHARS,
  browser_of,
  clip,
  device_of,
  os_of,
  replay_name,
  robot_network,
  type TReplayHead,
  type TReplayWhere,
} from '../domain/shape'
import { choice_in } from '../gate'
import { ReplayEvents, ReplayGate, ReplayVisits, type TChunkComing, type TReplayVisits } from '../seams'
import { story_filter_of } from '../story/model'
import { base64_of, HEALTH_MS } from './health'
import { ErrorReplays, Replays } from './store'

/** How far ahead of the Worker a tab's clock may say its visit started. */
export const AHEAD_MS = 24 * 60 * 60 * 1000

/* ── Where ───────────────────────────────────────────────────────────────── */

/** How much of a town's or a region's name a head keeps. */
const WHERE_KEPT = 80

/** How much of a network's name a head keeps: *Telenor Norge AS*, *Amazon.com, Inc.*. */
const NETWORK_KEPT = 100

/** A string Cloudflare said, trimmed and cut to `most`: empty for none, or for anything else. */
const said_of = (value: unknown, most: number): string =>
  typeof value === 'string' ? clip(value.trim(), most) : ''

/** A whole number Cloudflare said, when it is one from `least` to `most`. */
const count_of = (value: unknown, least: number, most: number): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value >= least && value <= most
    ? value
    : undefined

/**
 * What the Worker knows of a visit that the tab does not say (`ReplayWhere`):
 * the browser and device from its agent, and from what Cloudflare reads off
 * the address (`request.cf`) the country, the town, a robot's network
 * (`robot_network`), the region, the continent, the network and its number,
 * the data centre and the round trip to it — each only when Cloudflare said
 * it, and is what its name says. Never the postal code, nor the coordinates.
 * A round trip of 0 is one not measured (a QUIC connection): left out.
 */
export const where_of = (
  cf: Readonly<Record<string, unknown>> | undefined,
  agent: string,
): Omit<TReplayWhere, 'chunks'> => {
  const city = said_of(cf?.['city'], WHERE_KEPT)
  const region = said_of(cf?.['region'], WHERE_KEPT)
  const continent = said_of(cf?.['continent'], 2)
  const network = said_of(cf?.['asOrganization'], NETWORK_KEPT)
  const asn = count_of(cf?.['asn'], 1, 4_294_967_295)
  const colo = said_of(cf?.['colo'], 4)
  const rtt_ms = count_of(cf?.['clientTcpRtt'], 1, 60_000)
  return {
    country: said_of(cf?.['country'], 2),
    device: device_of(agent),
    browser: browser_of(agent),
    os: os_of(agent),
    ...(city === '' ? {} : { city }),
    ...(robot_network(cf?.['asn']) ? { bot: true } : {}),
    ...(region === '' ? {} : { region }),
    ...(/^[A-Z]{2}$/.test(continent) ? { continent } : {}),
    ...(network === '' ? {} : { network }),
    ...(asn === undefined ? {} : { asn }),
    ...(/^[A-Z]{3,4}$/.test(colo) ? { colo } : {}),
    ...(rtt_ms === undefined ? {} : { rtt_ms }),
  }
}

/** What Cloudflare reads off the address, riding on the request the platform handed over. */
const cf_of = (request: HttpServerRequest.HttpServerRequest): Readonly<Record<string, unknown>> | undefined => {
  const source: unknown = request.source
  if (typeof source !== 'object' || source === null || !('cf' in source)) return undefined
  const cf: unknown = source.cf
  return typeof cf === 'object' && cf !== null ? Object.fromEntries(Object.entries(cf)) : undefined
}

/* ── The door ────────────────────────────────────────────────────────────── */

/** A chunk is bytes, whatever the tab calls them. */
const BYTES = 'application/octet-stream'

/**
 * `ReplayDoor`, the core's: what costs nothing is read before the body is.
 * A browser marked as the owner's is answered 204 as though kept, so the tab
 * does not try again; a head too heavy is refused, and a chunk that says it
 * is too large. The body is then read as bytes, and never past the most.
 */
export const ReplayDoorLive: Layer.Layer<ReplayDoor, never, ReplayGate> = Layer.effect(
  ReplayDoor,
  Effect.gen(function* () {
    const gate = yield* ReplayGate
    return ReplayDoor.of((endpoint) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        if (choice_in(request.headers['cookie'] ?? '', gate.cookie) === 'off')
          return HttpServerResponse.empty({ status: 204 })
        if ((request.headers[HEAD_HEADER] ?? '').length > MAX_HEAD_CHARS)
          return yield* new ReplayRefused({ reason: 'head' })
        if (Number(request.headers['content-length'] ?? '0') > MAX_CHUNK_BYTES)
          return yield* new ReplayTooLarge()
        const as_bytes =
          request.headers['content-type'] === BYTES
            ? request
            : request.modify({ headers: { ...request.headers, 'content-type': BYTES } })
        return yield* endpoint.pipe(
          Effect.provideService(HttpServerRequest.HttpServerRequest, as_bytes),
          Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(MAX_CHUNK_BYTES)),
        )
      }),
    )
  }),
)

/** Is this address within what the product's gate admits? */
const admitted = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  const gate = yield* ReplayGate
  return yield* gate.admits(request.headers['cf-connecting-ip'] ?? 'unknown')
})

/** The bucket's failure, as a tab or a console is told it. */
const unavailable = (error: ErrorReplays) =>
  error.reason === 'not_found' ? new ReplayNotFound() : new ReplayUnavailable()

/* ── Ingest ──────────────────────────────────────────────────────────────── */

/** Is this gzip, by its first two bytes? */
const is_gzip = (bytes: Uint8Array): boolean => bytes[0] === 0x1f && bytes[1] === 0x8b

/**
 * A chunk's bytes as they are kept: gzipped. A tab gzips every chunk but the
 * one a closing page sends as it is (the DOM recorder's last, `../record-dom`),
 * which is gzipped here, so every chunk a console reads is gzip.
 */
export const gzipped = Effect.fn('replay.gzip')(function* (payload: Uint8Array) {
  const copy = payload.slice().buffer
  if (is_gzip(payload)) return copy
  yield* Effect.annotateCurrentSpan({ 'replay.bytes': payload.byteLength })
  return yield* Effect.tryPromise({
    try: () => new Response(new Blob([copy]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(),
    catch: () => new ReplayRefused({ reason: 'unreadable' }),
  })
})

/** The head as the store keeps it: with only the tags the product says to keep. */
const stored_head = (head: TReplayHead, visits: TReplayVisits): TReplayHead => {
  const { tags, ...bare } = head
  if (tags === undefined) return bare
  const kept = visits.stored(tags)
  return Object.keys(kept).length === 0 ? bare : { ...bare, tags: kept }
}

/** One chunk of a tab's replay, checked and kept; the first of a visit is told. */
export const chunk_endpoint = HttpApiBuilder.endpoint(ReplayApi, 'ingest', 'chunk', ({ params, headers, payload }) =>
  Effect.gen(function* () {
    const head = headers[HEAD_HEADER]
    if (head.started > Date.now() + AHEAD_MS) return yield* new ReplayRefused({ reason: 'ahead' })
    if (payload.byteLength === 0) return yield* new ReplayRefused({ reason: 'empty' })
    if (payload.byteLength > MAX_CHUNK_BYTES) return yield* new ReplayTooLarge()
    if (!(yield* admitted)) return yield* new ReplayTooMany()

    const request = yield* HttpServerRequest.HttpServerRequest
    const agent = request.headers['user-agent'] ?? ''
    const where = where_of(cf_of(request), agent)
    const name = replay_name(head.started, params.id)
    // A copy of its own, so what is kept is this chunk's bytes alone; gzipped, if the page was
    // closing and sent it as it was.
    const body = yield* gzipped(payload)
    const replays = yield* Replays
    // The nightly probe's visit (v0.5.0): kept apart, and nothing of the product's is told of it.
    if (choice_in(request.headers['cookie'] ?? '', (yield* ReplayGate).cookie) === 'probe') {
      yield* Effect.annotateCurrentSpan({ 'replay.probe': true })
      const probed = yield* Effect.result(
        replays.probe.put({ name, seq: params.seq, body, head: { ...head, chunks: params.seq + 1, ...where } }),
      )
      if (Result.isFailure(probed)) return yield* new ReplayUnavailable()
      return
    }
    const visits = yield* ReplayVisits
    const chunk: TChunkComing = { id: params.id, name, seq: params.seq, head, where, agent, bytes: body.byteLength }
    // The product's say: a visit it calls over keeps nothing more, and its tab stops.
    if ((yield* visits.coming(chunk)) === 'over') return yield* new ReplayOver()
    const kept = yield* Effect.result(
      replays.put({ name, seq: params.seq, body, head: { ...stored_head(head, visits), chunks: params.seq + 1, ...where } }),
    )
    if (Result.isFailure(kept)) return yield* new ReplayUnavailable()
    yield* visits.kept(chunk)
    // A visit's first chunk, kept: the product hears of it once (its name is the key).
    if (params.seq === 0) yield* (yield* ReplayEvents).begun({ name, head, where })
  }).pipe(Effect.withSpan('replay.chunk', { kind: 'server' })),
)

/** A tab deletes its own replay: the id is the key, the start names the head. */
export const forget_endpoint = HttpApiBuilder.endpoint(ReplayApi, 'ingest', 'forget', ({ params, query }) =>
  Effect.gen(function* () {
    if (!(yield* admitted)) return yield* new ReplayTooMany()
    const replays = yield* Replays
    const name = replay_name(query.started, params.id)
    const forgotten = yield* Effect.result(replays.forget(name))
    if (Result.isFailure(forgotten)) return yield* new ReplayUnavailable()
    // What the product kept of the visit itself goes with it.
    yield* (yield* ReplayVisits).forgotten({ id: params.id, name })
  }).pipe(Effect.withSpan('replay.forget', { kind: 'server' })),
)

/**
 * The nightly probe reads its own visit back (v0.5.0): whole, then it is gone. Only a visit a
 * `probe` browser sent is under `probe/`, so no reader's visit can be read here.
 */
export const probe_endpoint = HttpApiBuilder.endpoint(ReplayApi, 'ingest', 'probe', ({ params, query }) =>
  Effect.gen(function* () {
    if (!(yield* admitted)) return yield* new ReplayTooMany()
    const replays = yield* Replays
    const taken = yield* replays.probe.take(replay_name(query.started, params.id)).pipe(Effect.mapError(unavailable))
    return { replay: taken.replay, chunks: taken.chunks.map((chunk) => base64_of(new Uint8Array(chunk))) }
  }).pipe(Effect.withSpan('replay.probe', { kind: 'server' })),
)

/** How many replays the consoles' players found wanting in the last day: a count, for the probe. */
export const health_endpoint = HttpApiBuilder.endpoint(ReplayApi, 'ingest', 'health', () =>
  Effect.gen(function* () {
    if (!(yield* admitted)) return yield* new ReplayTooMany()
    const since = Date.now() - HEALTH_MS
    const undrawn = yield* (yield* Replays).undrawn(since).pipe(Effect.mapError(() => new ReplayUnavailable()))
    yield* Effect.annotateCurrentSpan({ 'replay.undrawn': undrawn })
    return { undrawn, since }
  }).pipe(Effect.withSpan('replay.health', { kind: 'server' })),
)

/* ── Watch ───────────────────────────────────────────────────────────────── */

/**
 * What a console's player heard of a replay it drew (`../health`): kept once a replay, player
 * and problem, and said in the product's logs, its telemetry.
 */
export const drawn_endpoint = HttpApiBuilder.endpoint(ReplayApi, 'watch', 'drawn', ({ params, payload }) =>
  Effect.gen(function* () {
    const replays = yield* Replays
    yield* replays.drawn(params.name, payload)
    yield* Effect.logWarning('replay undrawn').pipe(
      Effect.annotateLogs({ 'replay.player': payload.player, 'replay.problem': payload.problem }),
    )
  }).pipe(
    Effect.mapError(unavailable),
    Effect.withSpan('replay.watch.drawn', {
      kind: 'server',
      attributes: { 'replay.player': payload.player, 'replay.problem': payload.problem },
    }),
  ),
)


/** A page of the replays, newest first; `cursor` from the page before; `story` a filter (v0.4.0), one that is not none. */
export const list_endpoint = HttpApiBuilder.endpoint(ReplayApi, 'watch', 'list', ({ query }) =>
  Effect.gen(function* () {
    const replays = yield* Replays
    return yield* replays.list(query.cursor ?? null, undefined, story_filter_of(query.story))
  }).pipe(Effect.mapError(() => new ReplayUnavailable()), Effect.withSpan('replay.watch.list', { kind: 'server' })),
)

/** One replay's row and the numbers of its chunks. */
export const open_endpoint = HttpApiBuilder.endpoint(ReplayApi, 'watch', 'open', ({ params }) =>
  Effect.gen(function* () {
    const replays = yield* Replays
    return yield* replays.open(params.name)
  }).pipe(Effect.mapError(unavailable), Effect.withSpan('replay.watch.open', { kind: 'server' })),
)

/** One chunk, gzipped as the tab sent it: a console unzips it, and may keep it, as it never changes. */
export const watch_chunk_endpoint = HttpApiBuilder.endpoint(ReplayApi, 'watch', 'chunk', ({ params }) =>
  Effect.gen(function* () {
    const replays = yield* Replays
    const bytes = yield* replays.chunk(params.name, params.seq)
    return HttpServerResponse.uint8Array(new Uint8Array(bytes), {
      contentType: BYTES,
      headers: { 'cache-control': 'private, max-age=86400, immutable' },
    })
  }).pipe(Effect.mapError(unavailable), Effect.withSpan('replay.watch.chunk', { kind: 'server' })),
)

/** Delete a replay, chunks and head. */
export const watch_forget_endpoint = HttpApiBuilder.endpoint(ReplayApi, 'watch', 'forget', ({ params }) =>
  Effect.gen(function* () {
    const replays = yield* Replays
    yield* replays.forget(params.name)
    return { forgotten: true }
  }).pipe(Effect.mapError(unavailable), Effect.withSpan('replay.watch.forget', { kind: 'server' })),
)

/* ── Mounting ────────────────────────────────────────────────────────────── */

/**
 * An endpoint as a route's handler, for a product's router: built with the
 * platform's services an endpoint asks for (`HttpServer.layerServices`), then
 * run. What it still needs is the product's: `Replays`, `ReplayGate` (and
 * the core's door with it, for a chunk), `ReplayWatcher` for `watch`.
 */
const as_route = <A, E, R, E2, R2>(endpoint: Effect.Effect<Effect.Effect<A, E, R>, E2, R2>) =>
  Effect.flatten(endpoint).pipe(Effect.provide(HttpServer.layerServices))

/** `POST <ingest>/replay/:id/probe?started=`: the probe's visit, read back once. Public, as the door is. */
export const probe_route = as_route(probe_endpoint)

/** `GET <ingest>/replay/health`: how many replays the players found wanting lately. Public: a count. */
export const health_route = as_route(health_endpoint)

/** `POST <watch>/replays/:name/drawn`, behind the product's `ReplayWatcher`: what a console's player heard. */
export const drawn_route = as_route(drawn_endpoint)

/** `POST <ingest>/replay/:id/:seq`. */
export const chunk_route = as_route(chunk_endpoint).pipe(Effect.provide(ReplayDoorLive))

/** `POST <ingest>/replay/:id/forget?started=`. */
export const forget_route = as_route(forget_endpoint)

/** `GET <watch>/replays?cursor=`. */
export const list_route = as_route(list_endpoint)

/** `GET <watch>/replays/:name`. */
export const open_route = as_route(open_endpoint)

/** `GET <watch>/replays/:name/:seq`. */
export const watch_chunk_route = as_route(watch_chunk_endpoint)

/** `POST <watch>/replays/:name/forget`. */
export const watch_forget_route = as_route(watch_forget_endpoint)

/**
 * `ReplayWatcher` for a product whose own sign-in already stands around the
 * `watch` routes (Pace's admin gate): whoever reaches the endpoint was let in
 * by it. Never provide it to a route its gate does not stand in front of.
 */
export const watched_behind: Layer.Layer<ReplayWatcher> = Layer.succeed(
  ReplayWatcher,
  ReplayWatcher.of((endpoint) => endpoint),
)
