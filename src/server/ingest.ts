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
import * as Arr from 'effect/Array'
import * as ByteSize from 'effect/ByteSize'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'
import * as Struct from 'effect/Struct'
import { HttpIncomingMessage, HttpServerRequest, HttpServerResponse } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'

import { ReplayApi, ReplayDoor, ReplayOver, ReplayRefused, ReplayTooLarge, ReplayWatcher } from '../api'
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
import { ReplayEvents, ReplayGate, ReplayOurs, ReplayVisits, type TChunkComing, type TReplayVisits } from '../seams'
import { STEP_NAME } from '../say'
import { source_filter_of } from '../sources/source'
import { story_filter_of } from '../story/model'
import {
  admitted,
  as_route,
  BYTES,
  choice_of,
  chunk_answer,
  gzip,
  missing,
  refused,
  said_weight,
  unavailable,
  unkept,
  weighed,
} from './door'
import { base64_of, HEALTH_MS } from './health'
import { Replays } from './store'

/** How far ahead of the Worker a tab's clock may say its visit started. */
export const AHEAD_MS = 24 * 60 * 60 * 1000

/* ── Where ───────────────────────────────────────────────────────────────── */

/** How much of a town's or a region's name a head keeps. */
const WHERE_KEPT = 80

/** How much of a network's name a head keeps: *Telenor Norge AS*, *Amazon.com, Inc.*. */
const NETWORK_KEPT = 100

/** A string Cloudflare may leave out, or say as something else: kept only when it is one. */
const SaidText = Schema.optionalKey(Schema.String.pipe(Schema.catchDecoding(() => Effect.succeedNone)))

/** A whole number from `minimum` to `maximum` Cloudflare may leave out, or say as something else. */
const SaidCount = (minimum: number, maximum: number) =>
  Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum, maximum })).pipe(Schema.catchDecoding(() => Effect.succeedNone)),
  )

/**
 * What the Worker reads of what Cloudflare reads off the address (`request.cf`):
 * each field only when it is what its name says, every other field (the
 * postal code, the coordinates) never. A round trip of 0 is one not measured
 * (a QUIC connection).
 */
export const CfSaid = Schema.Struct({
  country: SaidText,
  city: SaidText,
  region: SaidText,
  continent: SaidText,
  asOrganization: SaidText,
  asn: SaidCount(1, 4_294_967_295),
  colo: SaidText,
  clientTcpRtt: SaidCount(0, 60_000),
})
export type TCfSaid = typeof CfSaid.Type

const decode_cf = Schema.decodeUnknownOption(CfSaid)

/** Every field the Worker reads, by name. */
const CF_FIELDS = Struct.keys(CfSaid.fields)

/** A string Cloudflare said, trimmed and cut to `most`: empty for none. */
const trimmed = (value: string | undefined, most: number): string => clip(Str.trim(value ?? ''), most)

/** The fields a value makes, when there is one; none otherwise. */
const when = <A, B extends object>(value: Option.Option<A>, make: (found: A) => B): B | {} =>
  Option.match(value, { onNone: () => ({}), onSome: make })

/** Said, when it is not empty. */
const filled = (text: string): Option.Option<string> => Option.liftPredicate(text, (said) => said !== '')

/**
 * What the Worker knows of a visit that the tab does not say (`ReplayWhere`):
 * the browser and device from its agent, and from what Cloudflare reads off
 * the address (`request.cf`) the country, the town, a robot's network
 * (`robot_network`), the region, the continent, the network and its number,
 * the data centre and the round trip to it — each only when Cloudflare said
 * it, and is what its name says. Never the postal code, nor the coordinates.
 */
export const where_of = (
  // effect-allow(no-unknown): what Cloudflare said, as the platform hands it over: decoded by `CfSaid` here
  cf: Readonly<Record<string, unknown>> | undefined,
  agent: string,
): Omit<TReplayWhere, 'chunks'> => where_said(Option.getOrElse(decode_cf(cf), (): TCfSaid => ({})), agent)

/** `where_of`, from what Cloudflare said once it is decoded. */
export const where_said = (cloudflare: TCfSaid, agent: string): Omit<TReplayWhere, 'chunks'> => {
  const city = trimmed(cloudflare.city, WHERE_KEPT)
  const region = trimmed(cloudflare.region, WHERE_KEPT)
  const continent = trimmed(cloudflare.continent, 2)
  const network = trimmed(cloudflare.asOrganization, NETWORK_KEPT)
  const colo = trimmed(cloudflare.colo, 4)
  return {
    country: trimmed(cloudflare.country, 2),
    device: device_of(agent),
    browser: browser_of(agent),
    os: os_of(agent),
    ...when(filled(city), (found) => ({ city: found })),
    ...(robot_network(cloudflare.asn) ? { bot: true } : {}),
    ...when(filled(region), (found) => ({ region: found })),
    ...when(Option.liftPredicate(continent, (text) => /^[A-Z]{2}$/.test(text)), (found) => ({ continent: found })),
    ...when(filled(network), (found) => ({ network: found })),
    ...when(Option.fromUndefinedOr(cloudflare.asn), (found) => ({ asn: found })),
    ...when(Option.liftPredicate(colo, (text) => /^[A-Z]{3,4}$/.test(text)), (found) => ({ colo: found })),
    ...when(Option.filter(Option.fromUndefinedOr(cloudflare.clientTcpRtt), (ms) => ms > 0), (found) => ({ rtt_ms: found })),
  }
}

/** What Cloudflare reads off the address, riding on the request the platform handed over, decoded: nothing elsewhere. */
export const cf_of = (request: HttpServerRequest.HttpServerRequest): TCfSaid =>
  Predicate.hasProperty(request.source, 'cf')
    ? Option.getOrElse(decode_cf(request.source.cf), (): TCfSaid => ({}))
    : {}

/** The fields Cloudflare said on `request` that are not what their name says, so `read` has none of them. */
const cf_unread = (request: HttpServerRequest.HttpServerRequest, read: TCfSaid): Array<keyof TCfSaid> => {
  const cf = Predicate.hasProperty(request.source, 'cf') ? request.source.cf : undefined
  return Arr.filter(
    CF_FIELDS,
    (field) => Predicate.hasProperty(cf, field) && Predicate.isNotNullish(cf[field]) && Predicate.isUndefined(read[field]),
  )
}

/* ── The door ────────────────────────────────────────────────────────────── */

/**
 * `ReplayDoor`, the core's: what costs nothing is read before the body is.
 * A browser marked as the owner's is answered 204 as though kept, so the tab
 * does not try again; a head too heavy is refused, and a chunk that says it
 * is too large. The body is then read as bytes, and never past the most.
 */
const door = Effect.map(ReplayGate, (gate) =>
  ReplayDoor.of(
    Effect.fn('replay.door.check')(function* (endpoint) {
      const request = yield* HttpServerRequest.HttpServerRequest
      if (Option.contains(choice_of(request, gate.cookie), 'off')) return HttpServerResponse.empty({ status: 204 })
      const head_chars = Str.length(request.headers[HEAD_HEADER] ?? '')
      if (head_chars > MAX_HEAD_CHARS) {
        const sizes = { 'replay.head_chars': head_chars, 'replay.most': MAX_HEAD_CHARS }
        return yield* refused(ReplayRefused.make({ reason: 'head' }), 'head_heavy', sizes)
      }
      const said = said_weight(request)
      if (Option.isSome(said) && said.value > MAX_CHUNK_BYTES)
        return yield* refused(ReplayTooLarge.make(), 'said_heavy', weighed(said.value, MAX_CHUNK_BYTES))
      const as_bytes =
        request.headers['content-type'] === BYTES
          ? request
          : request.modify({ headers: { ...request.headers, 'content-type': BYTES } })
      return yield* endpoint.pipe(
        Effect.provideService(HttpServerRequest.HttpServerRequest, as_bytes),
        Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(MAX_CHUNK_BYTES)),
      )
    }),
  ),
)

/** The door, as the Layer a product's `chunk_endpoint` stands on. */
export const ReplayDoorLive: Layer.Layer<ReplayDoor, never, ReplayGate> = Layer.effect(ReplayDoor, door)

/* ── Ingest ──────────────────────────────────────────────────────────────── */

/**
 * A chunk's bytes as they are kept: gzipped. A tab gzips every chunk but the
 * one a closing page sends as it is (the DOM recorder's last, `../record-dom`),
 * which is gzipped here, so every chunk a console reads is gzip.
 */
export const gzipped = Effect.fnUntraced(function* (payload: Uint8Array) {
  return yield* Effect.catchTag(gzip(payload), 'ErrorGzip', ({ bytes }) =>
    refused(ReplayRefused.make({ reason: 'unreadable' }), 'not_gzipped', { 'replay.bytes': bytes }),
  )
})

/** The head as the store keeps it: with only the tags the product says to keep. */
export const stored_head = (head: TReplayHead, visits: TReplayVisits): TReplayHead => {
  const { tags, ...bare } = head
  return Option.fromUndefinedOr(tags).pipe(
    Option.map(visits.stored),
    Option.filter((kept) => !Record.isEmptyReadonlyRecord(kept)),
    Option.match({ onNone: () => bare, onSome: (kept) => ({ ...bare, tags: kept }) }),
  )
}

/** One chunk of a tab's replay, checked and kept; the first of a visit is told. */
export const chunk_endpoint = /* @__PURE__ */ HttpApiBuilder.endpoint(
  ReplayApi,
  'ingest',
  'chunk',
  /* @__PURE__ */ Effect.fn('replay.ingest.chunk', { kind: 'server' })(function* ({ params: { id, seq }, headers, payload }) {
    const head = headers[HEAD_HEADER]
    const came = payload.byteLength
    yield* Effect.annotateCurrentSpan({ 'replay.id': id, 'replay.seq': seq, 'replay.bytes': came })
    const ahead = head.started - (yield* Clock.currentTimeMillis)
    if (ahead > AHEAD_MS)
      return yield* refused(ReplayRefused.make({ reason: 'ahead' }), 'started_ahead', { 'replay.ahead_ms': ahead })
    if (came === 0) return yield* refused(ReplayRefused.make({ reason: 'empty' }), 'empty')
    if (came > MAX_CHUNK_BYTES)
      return yield* refused(ReplayTooLarge.make(), 'came_heavy', weighed(came, MAX_CHUNK_BYTES))
    yield* admitted

    const request = yield* HttpServerRequest.HttpServerRequest
    const agent = request.headers['user-agent'] ?? ''
    const cloudflare = cf_of(request)
    const unread = cf_unread(request, cloudflare)
    if (unread.length > 0) yield* Effect.annotateCurrentSpan({ 'replay.cf_unread': Arr.join(unread, ',') })
    const ours = yield* ReplayOurs
    const said = yield* ours.who(request, { robot_network: robot_network(cloudflare.asn) })
    yield* Effect.annotateCurrentSpan({ 'replay.who': `${said.who}/${said.why}` })
    const where = { ...where_said(cloudflare, agent), ...said }
    const name = replay_name(head.started, id)
    const body = yield* gzipped(payload)
    const replays = yield* Replays
    const gate = yield* ReplayGate
    // The nightly probe's visit: kept apart, and nothing of the product's is told of it.
    if (Option.contains(choice_of(request, gate.cookie), 'probe')) {
      yield* Effect.annotateCurrentSpan({ 'replay.probe': true })
      return yield* replays.probe
        .put({ name, seq, body, head: { ...head, chunks: seq + 1, ...where } })
        .pipe(Effect.asVoid, Effect.catchTag('ErrorReplays', unavailable))
    }
    const visits = yield* ReplayVisits
    const chunk: TChunkComing = { id, name, seq, head, where, agent, bytes: body.byteLength }
    // The product's say: a visit it calls over keeps nothing more, and its tab stops.
    const verdict = yield* visits.coming(chunk)
    if (verdict === 'over') return yield* refused(ReplayOver.make(), 'visit_over')
    const { first } = yield* replays.put({ name, seq, body, head: { ...stored_head(head, visits), chunks: seq + 1, ...where } }).pipe(
      // Forgotten before it came: what the product wrote down as it was coming goes too.
      Effect.tapError(({ reason }) => (reason === 'forgotten' ? visits.forgotten({ id, name }) : Effect.void)),
      Effect.catchTag('ErrorReplays', unkept),
    )
    yield* visits.kept(chunk)
    // A visit's first chunk, kept: the product hears of it once (its name is the key).
    if (first) {
      yield* Effect.logDebug('replay visit begun').pipe(Effect.annotateLogs({ 'replay.name': name }))
      const events = yield* ReplayEvents
      yield* events.begun({ name, head, where })
    }
  }),
)

/** A tab deletes its own replay: the id is the key, the start names the head. */
export const forget_endpoint = /* @__PURE__ */ HttpApiBuilder.endpoint(
  ReplayApi,
  'ingest',
  'forget',
  /* @__PURE__ */ Effect.fn('replay.ingest.forget', { kind: 'server' })(function* ({ params: { id }, query }) {
    yield* Effect.annotateCurrentSpan({ 'replay.id': id })
    yield* admitted
    const replays = yield* Replays
    const name = replay_name(query.started, id)
    yield* replays.forget(name).pipe(Effect.catchTag('ErrorReplays', unavailable))
    // What the product kept of the visit itself goes with it.
    const visits = yield* ReplayVisits
    yield* visits.forgotten({ id, name })
  }),
)

/**
 * The nightly probe reads its own visit back: whole, then it is gone. Only a visit a
 * `probe` browser sent is under `probe/`, so no reader's visit can be read here.
 */
export const probe_endpoint = /* @__PURE__ */ HttpApiBuilder.endpoint(
  ReplayApi,
  'ingest',
  'probe',
  /* @__PURE__ */ Effect.fn('replay.ingest.probe', { kind: 'server' })(function* ({ params: { id }, query }) {
    yield* Effect.annotateCurrentSpan({ 'replay.id': id })
    yield* admitted
    const replays = yield* Replays
    const taken = yield* replays.probe
      .take(replay_name(query.started, id))
      .pipe(Effect.catchTag('ErrorReplays', missing))
    yield* Effect.annotateCurrentSpan({ 'replay.chunks': taken.chunks.length })
    return { replay: taken.replay, chunks: Arr.map(taken.chunks, (chunk) => base64_of(new Uint8Array(chunk))) }
  }),
)

/** How many replays the consoles' players found wanting in the last day: a count, for the probe. */
export const health_endpoint = /* @__PURE__ */ HttpApiBuilder.endpoint(
  ReplayApi,
  'ingest',
  'health',
  /* @__PURE__ */ Effect.fn('replay.ingest.health', { kind: 'server' })(function* () {
    yield* admitted
    const since = (yield* Clock.currentTimeMillis) - HEALTH_MS
    const replays = yield* Replays
    const undrawn = yield* replays.undrawn(since).pipe(Effect.catchTag('ErrorReplays', unavailable))
    yield* Effect.annotateCurrentSpan({ 'replay.undrawn': undrawn })
    return { undrawn, since }
  }),
)

/* ── Watch ───────────────────────────────────────────────────────────────── */

/**
 * What a console's player heard of a replay it drew (`../health`): kept once a replay, player
 * and problem, and said in the product's logs, its telemetry.
 */
export const drawn_endpoint = /* @__PURE__ */ HttpApiBuilder.endpoint(
  ReplayApi,
  'watch',
  'drawn',
  /* @__PURE__ */ Effect.fn('replay.watch.drawn', { kind: 'server' })(function* ({ params, payload }) {
    yield* Effect.annotateCurrentSpan({ 'replay.player': payload.player, 'replay.problem': payload.problem })
    const replays = yield* Replays
    yield* replays.drawn(params.name, payload).pipe(Effect.catchTag('ErrorReplays', missing))
    yield* Effect.logWarning('replay undrawn').pipe(
      Effect.annotateLogs({ 'replay.player': payload.player, 'replay.problem': payload.problem }),
    )
  }),
)

/** What is there of a query's optional key. */
const said = <K extends string, A>(key: K, value: Option.Option<A>): { readonly [P in K]?: A } =>
  Option.match(value, { onNone: () => ({}), onSome: (one) => Record.singleton(key, one) })

/**
 * A page of the replays, newest first; `cursor` from the page before; `story` a filter, one that is not none; `from`,
 * `device` and `days` as the table of sources was asked for.
 */
export const list_endpoint = /* @__PURE__ */ HttpApiBuilder.endpoint(
  ReplayApi,
  'watch',
  'list',
  /* @__PURE__ */ Effect.fn('replay.watch.list', { kind: 'server' })(function* ({ query }) {
    const replays = yield* Replays
    return yield* replays
      .list(query.cursor ?? null, undefined, story_filter_of(query.story), {
        ...said('from', source_filter_of(query.from)),
        ...said('device', Option.fromUndefinedOr(query.device)),
        ...said('days', Option.fromUndefinedOr(query.days)),
      })
      .pipe(Effect.catchTag('ErrorReplays', unavailable))
  }),
)

/** Where the visits kept come from, and how they went: what `Replays.sources` sums. */
export const sources_endpoint = /* @__PURE__ */ HttpApiBuilder.endpoint(
  ReplayApi,
  'watch',
  'sources',
  /* @__PURE__ */ Effect.fn('replay.watch.sources', { kind: 'server' })(function* ({ query }) {
    const replays = yield* Replays
    return yield* replays
      .sources({
        ...said('days', Option.fromUndefinedOr(query.days)),
        ...said('device', Option.fromUndefinedOr(query.device)),
        goals: Arr.filter(Str.split(query.goal ?? '', ','), (step) => STEP_NAME.test(step)),
      })
      .pipe(Effect.catchTag('ErrorReplays', unavailable))
  }),
)

/** One replay's row and the numbers of its chunks. */
export const open_endpoint = /* @__PURE__ */ HttpApiBuilder.endpoint(
  ReplayApi,
  'watch',
  'open',
  /* @__PURE__ */ Effect.fn('replay.watch.open', { kind: 'server' })(function* ({ params }) {
    const replays = yield* Replays
    return yield* replays.open(params.name).pipe(Effect.catchTag('ErrorReplays', missing))
  }),
)

/** One chunk, gzipped as the tab sent it: a console unzips it, and may keep it, as it never changes. */
export const watch_chunk_endpoint = /* @__PURE__ */ HttpApiBuilder.endpoint(
  ReplayApi,
  'watch',
  'chunk',
  /* @__PURE__ */ Effect.fn('replay.watch.chunk', { kind: 'server' })(function* ({ params }) {
    const replays = yield* Replays
    const bytes = yield* replays.chunk(params.name, params.seq).pipe(Effect.catchTag('ErrorReplays', missing))
    return chunk_answer(bytes)
  }),
)

/** Delete a replay, chunks and head. */
export const watch_forget_endpoint = /* @__PURE__ */ HttpApiBuilder.endpoint(
  ReplayApi,
  'watch',
  'forget',
  /* @__PURE__ */ Effect.fn('replay.watch.forget', { kind: 'server' })(function* ({ params }) {
    const replays = yield* Replays
    yield* replays.forget(params.name).pipe(Effect.catchTag('ErrorReplays', missing))
    return { forgotten: true }
  }),
)

/* ── Mounting ────────────────────────────────────────────────────────────── */

/*
 * Each endpoint as a route's handler, for a product's router. What it still needs is the product's: `Replays`,
 * `ReplayGate` (and the core's door with it, for a chunk), `ReplayWatcher` for `watch`.
 */

/** `POST <ingest>/replay/:id/probe?started=`: the probe's visit, read back once. Public, as the door is. */
export const probe_route = /* @__PURE__ */ as_route(probe_endpoint)

/** `GET <ingest>/replay/health`: how many replays the players found wanting lately. Public: a count. */
export const health_route = /* @__PURE__ */ as_route(health_endpoint)

/** `POST <watch>/replays/:name/drawn`, behind the product's `ReplayWatcher`: what a console's player heard. */
export const drawn_route = /* @__PURE__ */ as_route(drawn_endpoint)

/** `POST <ingest>/replay/:id/:seq`. */
export const chunk_route = /* @__PURE__ */ chunk_endpoint.pipe(
  as_route,
  /* @__PURE__ */ Effect.provideServiceEffect(ReplayDoor, door),
)

/** `POST <ingest>/replay/:id/forget?started=`. */
export const forget_route = /* @__PURE__ */ as_route(forget_endpoint)

/** `GET <watch>/replays?cursor=`. */
export const list_route = /* @__PURE__ */ as_route(list_endpoint)

/** `GET <watch>/replays/sources?days=&device=&goal=`: mounted before `/replays/:name`, or on a router that prefers a name. */
export const sources_route = /* @__PURE__ */ as_route(sources_endpoint)

/** `GET <watch>/replays/:name`. */
export const open_route = /* @__PURE__ */ as_route(open_endpoint)

/** `GET <watch>/replays/:name/:seq`. */
export const watch_chunk_route = /* @__PURE__ */ as_route(watch_chunk_endpoint)

/** `POST <watch>/replays/:name/forget`. */
export const watch_forget_route = /* @__PURE__ */ as_route(watch_forget_endpoint)

/**
 * `ReplayWatcher` for a product whose own sign-in already stands around the
 * `watch` routes (Pace's admin gate): whoever reaches the endpoint was let in
 * by it. Never provide it to a route its gate does not stand in front of.
 */
export const watched_behind: Layer.Layer<ReplayWatcher> = /* @__PURE__ */ Layer.succeed(
  ReplayWatcher,
  ReplayWatcher.of((endpoint) => endpoint),
)
