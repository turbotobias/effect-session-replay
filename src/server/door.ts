/**
 * What every door of the core's stands on, whatever the format (`./ingest.ts`, `../server-marks/ingest.ts`): what a
 * request says of itself, the product's gate, a request turned away with the reason on its span, and an endpoint as a
 * route. Not exported from the package.
 */
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
import * as SchemaIssue from 'effect/SchemaIssue'
import { HttpRouter, HttpServer, type HttpServerError, HttpServerRequest, HttpServerResponse } from 'effect/http'
import type { HttpApiError } from 'effect/http-api'

import { ReplayNotFound, ReplayOver, ReplayTooMany, ReplayUnavailable } from '../api'
import { choice_in, type TRecordingChoice } from '../gate'
import { ReplayGate } from '../seams'
import type { ErrorReplays } from './store'

/** A chunk is bytes, whatever the tab calls them. */
export const BYTES = 'application/octet-stream'

/* ── What a request says ─────────────────────────────────────────────────── */

/** The address a request came from, as Cloudflare says it: `unknown`, one address to the gate, when it does not. */
const address_of = (request: HttpServerRequest.HttpServerRequest): string =>
  request.headers['cf-connecting-ip'] ?? 'unknown'

/** What the browser's cookie says the owner chose for it, in the product's gate's cookie. */
export const choice_of = (
  request: HttpServerRequest.HttpServerRequest,
  cookie: string,
): Option.Option<TRecordingChoice> => Option.fromNullOr(choice_in(request.headers['cookie'] ?? '', cookie))

/** What the request says its body weighs, before it is read: none when it says nothing that is a number. */
export const said_weight = (request: HttpServerRequest.HttpServerRequest): Option.Option<number> =>
  Option.fromUndefinedOr(request.headers['content-length']).pipe(Option.map(Number), Option.filter(Number.isFinite))

/* ── Turned away ─────────────────────────────────────────────────────────── */

/** Why a request is turned away: words of ours, so nothing a visitor typed can reach a span. */
export type TRefusal =
  // the chunk itself
  | 'head_heavy'
  | 'started_ahead'
  | 'said_heavy'
  | 'came_heavy'
  | 'empty'
  | 'not_a_chunk'
  | 'not_gzipped'
  | 'cut_short'
  | 'address'
  | 'undecoded'
  // who sent it
  | 'elsewhere'
  | 'past_rate'
  | 'visit_over'
  | 'not_let_in'
  // the store, by its own reasons, and the product's visits
  | ErrorReplays['reason']
  | 'visits'

/** What a refusal says beside its reason: numbers, and names of ours. */
type TSaid = Readonly<Record<string, number | string>>

/** A request turned away, on its span and in the debug log: what it is answered, why, and the numbers that say so. */
const turned_away = Effect.fnUntraced(function* (answer: string, why: TRefusal, sizes: TSaid = {}) {
  const said = { 'replay.refused': answer, 'replay.why': why, ...sizes }
  yield* Effect.annotateCurrentSpan(said)
  yield* Effect.logDebug('replay request refused').pipe(Effect.annotateLogs(said))
})

/** Turn a request away with `error`, and say why. */
export const refused = Effect.fnUntraced(function* <E extends { readonly _tag: string }>(
  error: E,
  why: TRefusal,
  sizes?: TSaid,
): Effect.fn.Return<never, E> {
  yield* turned_away(error._tag, why, sizes)
  return yield* Effect.fail(error)
})

const issues_of = SchemaIssue.makeFormatterStandardSchemaV1()

/**
 * Which fields did not decode, by their names two deep (`x-replay-head.started`): ours, so safe on a span, where what
 * they held is not.
 */
export const fields_of = (error: Schema.SchemaError): string =>
  Arr.join(
    new Set(Arr.map(issues_of(error.issue).issues, ({ path }) => Arr.join(Arr.map((path ?? []).slice(0, 2), String), '.'))),
    ',',
  )

/** A chunk's weight and the most it may be, as a refusal says them. */
export const weighed = (bytes: number, most: number) => ({ 'replay.bytes': bytes, 'replay.most': most })

/** Past the product's gate, or a 429. */
export const admitted = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  const gate = yield* ReplayGate
  const admits = yield* gate.admits(address_of(request))
  if (!admits) return yield* refused(ReplayTooMany.make(), 'past_rate')
})

/** The store's failure, as a tab is told it: a 502, with what was asked for on the span. */
export const unavailable = (error: ErrorReplays): Effect.Effect<never, ReplayUnavailable> =>
  refused(ReplayUnavailable.make(), error.reason, { 'replay.key': error.key })

/** The same for a chunk: one of a replay that was forgotten is told its visit is over, and its tab stops. */
export const unkept = (error: ErrorReplays): Effect.Effect<never, ReplayOver | ReplayUnavailable> =>
  error.reason === 'forgotten' ? refused(ReplayOver.make(), error.reason, { 'replay.key': error.key }) : unavailable(error)

/** The same where there may be no such replay: a 404 for one there is not. */
export const missing = (error: ErrorReplays): Effect.Effect<never, ReplayNotFound | ReplayUnavailable> =>
  error.reason === 'not_found'
    ? refused(ReplayNotFound.make(), error.reason, { 'replay.key': error.key })
    : unavailable(error)

/* ── A chunk's bytes ─────────────────────────────────────────────────────── */

/** The platform could not gzip a chunk: how much there was of it, and what it threw. */
export class ErrorGzip extends Schema.TaggedError<ErrorGzip, { readonly brand: unique symbol }>()('ErrorGzip', {
  bytes: Schema.Int,
  cause: Schema.Defect(),
}) {}

/** Is this gzip, by its first two bytes? */
export const is_gzip = (bytes: Uint8Array): boolean => bytes[0] === 0x1f && bytes[1] === 0x8b

/** Bytes in a buffer that holds nothing else: their own when it is so already, or a copy. */
const alone = (bytes: Uint8Array): ArrayBuffer =>
  bytes.buffer instanceof ArrayBuffer && bytes.buffer.byteLength === bytes.byteLength
    ? bytes.buffer
    : bytes.slice().buffer

/**
 * A chunk's bytes as they are kept: gzipped. A tab gzips every chunk but the one a closing page sends as it is, which is
 * gzipped here.
 */
export const gzip = Effect.fn('replay.chunk.gzip')(function* (payload: Uint8Array) {
  const came_gzipped = is_gzip(payload)
  yield* Effect.annotateCurrentSpan({ 'replay.bytes': payload.byteLength, 'replay.came_gzipped': came_gzipped })
  const bytes = alone(payload)
  if (came_gzipped) return bytes
  return yield* Effect.tryPromise({
    try: () => new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(),
    catch: (cause) => ErrorGzip.make({ bytes: payload.byteLength, cause }),
  }).pipe(Effect.tapError((error) => Effect.logWarning('replay chunk could not be gzipped', error.cause)))
})

/** A chunk as a console reads it: gzipped as kept, and never read twice, as it never changes. */
export const chunk_answer = (bytes: ArrayBuffer): HttpServerResponse.HttpServerResponse =>
  HttpServerResponse.uint8Array(new Uint8Array(bytes), {
    contentType: BYTES,
    headers: { 'cache-control': 'private, max-age=86400, immutable' },
  })

/* ── Mounting ────────────────────────────────────────────────────────────── */

// The platform's two errors, told by their tags: its own `is` would bring every error it has into a Worker (0.6 kB).
// effect-allow(no-unknown): a defect is whatever was thrown; it is told apart here
const is_undecoded = (defect: unknown): defect is HttpApiError.HttpApiSchemaError =>
  Predicate.isTagged(defect, 'HttpApiSchemaError')
// effect-allow(no-unknown): as above
const is_unread = (defect: unknown): defect is HttpServerError.HttpServerError =>
  Predicate.isTagged(defect, 'HttpServerError')

/**
 * What the platform turns away before a handler runs, said as our own refusals are: a path, a query, a head or a report
 * that does not decode, and a body past the most, which it stops reading.
 */
// effect-allow(no-unknown): a defect is whatever was thrown; it is told apart here
const undecoded = (defect: unknown): Effect.Effect<void> => {
  if (is_undecoded(defect))
    return turned_away(defect.name, 'undecoded', { 'replay.part': defect.kind, 'replay.fields': fields_of(defect.cause) })
  if (is_unread(defect) && defect.reason._tag === 'RequestParseError')
    return turned_away(defect.reason._tag, defect.reason.reason === 'BodyTooLarge' ? 'came_heavy' : 'undecoded')
  return Effect.void
}

/**
 * An endpoint as a route's handler, for a product's router: built with the platform's services an endpoint asks for
 * (`HttpServer.layerServices`), then run.
 */
export const as_route = <A, E, R, E2, R2>(endpoint: Effect.Effect<Effect.Effect<A, E, R>, E2, R2>) =>
  // @effect-diagnostics-next-line strictEffectProvide:off a route mounted by itself is its own edge, 10 µs a request; `mounted` builds it once
  endpoint.pipe(Effect.flatten, Effect.tapDefect(undecoded), Effect.provide(HttpServer.layerServices))

/**
 * An endpoint as a route of a router's layer, for `HttpRouter.addAll`: built once, as that layer is, so a request
 * builds nothing (half the work of a chunk, measured on `handler`).
 */
export const mounted = <E, R, E2, R2>(
  method: 'GET' | 'POST',
  path: HttpRouter.PathInput,
  endpoint: Effect.Effect<Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>, E2, R2>,
) => endpoint.pipe(Effect.map((answer) => HttpRouter.route(method, path, Effect.tapDefect(answer, undecoded))))

/**
 * Routes over their seams, for a router: the routes' own layer built with them once, and each request handed what was
 * built.
 */
export const over_seams = <A, E, R, SA, SE, SR>(routes: Layer.Layer<A, E, R>, seams: Layer.Layer<SA, SE, SR>) =>
  routes.pipe(HttpRouter.provideRequest(seams), Layer.provide([seams, HttpServer.layerServices]))
