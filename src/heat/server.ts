/**
 * `effect-session-replay/server-heat`: the server's half of a heatmap (`./index.ts`), answered out of the visits
 * already kept.
 *
 * **Read on demand, a part at a time.** Small sums kept as each chunk came in were the other way, and the dearer one
 * (`scripts/heat.mjs`, `docs/next/heatmaps.md`): a tap's place needs the page and the scroll said chunks before it, so
 * every chunk of every visitor would read and write a state in the bucket, for a map that is looked at now and then;
 * it would know nothing of the visits already kept; and it would be one more thing to forget with a visit, and to
 * keep no longer than one.
 *
 * What one answer reads is bounded ({@link HEAT_MOST}), so it stays within a Worker's memory and calls whatever the
 * period: it answers with what it read, how many visits that was, and where to go on from.
 *
 * @see ./visits.ts — which visits, and one of them read
 */
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Num from 'effect/Number'
import * as Option from 'effect/Option'
import { HttpApiBuilder } from 'effect/http-api'

import { ReplayUnavailable } from '../api'
import type { ErrorMarksVisits } from '../seams'
import { as_route, refused, unavailable } from '../server/door'
import type { ErrorReplays } from '../server/store'
import { HeatApi } from './api'
import { heat_path } from './follow'
import { heat_of, heat_sum } from './sum'
import { HeatVisits, type THeatListed } from './visits'

export * from './api'
export * from './shape'
export * from './visits'

/** The most one answer reads. */
export const HEAT_MOST = {
  /** Visits. */
  visits: 40,
  /** Their chunks: a call to the bucket each. */
  chunks: 600,
  /** Their bytes as kept, gzipped: some ten times that once read. */
  bytes: 6_000_000,
  /** One visit's: a larger one is said not to be read, and never is. */
  visit_bytes: 6_000_000,
  /** Visits read at the same time: each is held whole while it is summed. */
  at_once: 4,
} as const

/** The visits one answer takes: as many as fit, and the first whatever it weighs, so an answer always goes on. */
export const heat_taken = (visits: ReadonlyArray<THeatListed>): ReadonlyArray<THeatListed> => {
  const [, sums] = Arr.mapAccum(visits, { bytes: 0, chunks: 0 }, (so_far, visit) => {
    const light = visit.bytes <= HEAT_MOST.visit_bytes
    const now = { bytes: so_far.bytes + (light ? visit.bytes : 0), chunks: so_far.chunks + (light ? visit.chunks : 0) }
    return [now, { visit, ...now }] as const
  })
  const fit = Arr.takeWhile(sums, (sum) => sum.bytes <= HEAT_MOST.bytes && sum.chunks <= HEAT_MOST.chunks)
  return Arr.map(Arr.take(sums, Num.max(1, fit.length)), (sum) => sum.visit)
}

/** The store's failure, or the product's list's, as a console is told it: a 502, and why in the product's logs. */
const unanswered = (error: ErrorReplays | ErrorMarksVisits): Effect.Effect<never, ReplayUnavailable> =>
  error._tag === 'ErrorReplays'
    ? unavailable(error)
    : Effect.andThen(Effect.logWarning('replay heatmap visits did not answer', error.cause), refused(ReplayUnavailable.make(), 'visits'))

/** A page's heatmap over a part of the period's visits. */
export const heat_endpoint = /* @__PURE__ */ HttpApiBuilder.endpoint(
  HeatApi,
  'heat',
  'sum',
  /* @__PURE__ */ Effect.fn('replay.watch.heat', { kind: 'server' })(function* ({ query }) {
    const visits = yield* HeatVisits
    const path = heat_path(query.path)
    const asked = { path, since: query.since, until: query.until, cursor: Option.fromUndefinedOr(query.cursor), most: HEAT_MOST.visits }
    const found = yield* visits.on(asked).pipe(Effect.catch(unanswered))
    const taken = heat_taken(found.visits)
    const light = Arr.filter(taken, (visit) => visit.bytes <= HEAT_MOST.visit_bytes)
    const read = yield* Effect.forEach(light, (visit) => Effect.map(visits.read(visit), (parts) => ({ parts, heat: heat_of(parts, path) })), {
      concurrency: HEAT_MOST.at_once,
    }).pipe(Effect.catch(unanswered))
    // Forgotten since it was listed, or its first chunk lost: it says no page at all.
    const nothing = Arr.countBy(read, ({ parts }) => parts.length === 0)
    const on_page = Arr.filter(read, ({ parts }) => Arr.some(parts, (part) => part.path === path))
    const unread = taken.length - light.length + nothing
    const cut = taken.length < found.visits.length ? Option.map(Arr.last(taken), (visit) => visit.cursor) : found.cursor
    yield* Effect.annotateCurrentSpan({
      'replay.visits': on_page.length,
      'replay.unread': unread,
      'replay.bytes': Num.sumAll(Arr.map(light, (visit) => visit.bytes)),
      'replay.more': Option.isSome(cut),
    })
    return { heat: heat_sum(Arr.map(on_page, ({ heat }) => heat)), visits: on_page.length, unread, cursor: Option.getOrNull(cut) }
  }),
)

/** The pages opened in a period, the most visited first. */
export const heat_pages_endpoint = /* @__PURE__ */ HttpApiBuilder.endpoint(
  HeatApi,
  'heat',
  'pages',
  /* @__PURE__ */ Effect.fn('replay.watch.heat_pages', { kind: 'server' })(function* ({ query }) {
    const visits = yield* HeatVisits
    return yield* visits.pages(query).pipe(Effect.catch(unanswered))
  }),
)

/** `GET <watch>/heat?path=&since=&until=&cursor=`, behind the product's `ReplayWatcher`; what it needs beside is `HeatVisits`. */
export const heat_route = /* @__PURE__ */ as_route(heat_endpoint)

/** `GET <watch>/heat/pages?since=&until=`, behind the same. */
export const heat_pages_route = /* @__PURE__ */ as_route(heat_pages_endpoint)
