/**
 * The server's half of a funnel: a period's, over the store's heads (`Replays.list`), never a chunk.
 *
 * One request reads the newest {@link FUNNEL_MOST} heads at most, and says how many visits it covers
 * and whether that was all of them. A drop's visits are found by reading the same heads again, by the
 * same rule (`left_at`): nothing is kept between the two.
 *
 * A robot's visit (`bot`, a known robot's network) is counted apart: it opens a page and goes, and
 * would be a loss nobody had.
 *
 * @see ./count.ts — the counting
 * @see ./wire.ts — what a console asks
 */
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import { HttpApiBuilder } from 'effect/http-api'

import type { TReplay } from '../domain/shape'
import { LIST_MOST } from '../server/bucket'
import { as_route, unavailable } from '../server/door'
import { LIST_PAGE, Replays, type ErrorReplays } from '../server/store'
import { is_ours, is_person } from '../who'
import { funnels_of, left_at } from './count'
import type { FunnelPeriod } from './shape'
import { ReplayFunnelApi } from './wire'

export * from './wire'

/** How many heads one request reads at most: the newest. */
export const FUNNEL_MOST = 5_000

/** The heads from `cursor` on, newest first, down to one that began before `since`: `most` of them, and whether that was all. */
const heads_since = Effect.fnUntraced(function* (
  replays: Replays['Service'],
  since: number,
  cursor: string | null,
  had: ReadonlyArray<TReplay>,
  most: number,
): Effect.fn.Return<{ readonly rows: ReadonlyArray<TReplay>; readonly whole: boolean }, ErrorReplays> {
  const page = yield* replays.list(cursor, Math.min(LIST_MOST, most))
  const rows = Arr.appendAll(had, page.replays)
  const past = Option.exists(Arr.last(page.replays), (row) => row.started < since)
  if (past || Option.isNone(Option.fromNullOr(page.cursor))) return { rows, whole: true }
  // Counted by what was asked for, not by what came: heads that do not read cost as much as those that do.
  const left = most - LIST_MOST
  return left > 0 ? yield* heads_since(replays, since, page.cursor, rows, left) : { rows, whole: false }
})

/** A period's visits: people's and how many were robots', and what it came to cover. */
export const visits_in = Effect.fn('replay.funnel.read')(function* ({ since, until }: typeof FunnelPeriod.Type) {
  const replays = yield* Replays
  const { rows, whole } = yield* heads_since(replays, since ?? 0, null, [], FUNNEL_MOST)
  // A tab's clock may be ahead of ours: with no end named, a visit just begun is still one of these.
  const now = yield* Clock.currentTimeMillis
  const newest = Option.match(Arr.head(rows), { onNone: () => now, onSome: (row) => Math.max(now, row.started + 1) })
  const end = until ?? newest
  const oldest = Option.match(Arr.last(rows), { onNone: () => since ?? end, onSome: (row) => row.started })
  const from = whole ? (since ?? oldest) : Math.max(since ?? 0, oldest)
  const within = Arr.filter(rows, (row) => row.started >= from && row.started < end)
  const others = Arr.filter(within, (row) => !is_ours(row.who))
  const visits = Arr.filter(others, (row) => row.bot !== true && is_person(row.who))
  const robots = others.length - visits.length
  const ours = within.length - others.length
  yield* Effect.annotateCurrentSpan({
    'replay.heads': rows.length,
    'replay.visits': visits.length,
    'replay.robots': robots,
    'replay.ours': ours,
    'replay.whole': whole,
  })
  return { visits, since: from, until: end, whole, robots, ours }
})

/** A period's funnel, of all its visits and by what they were on. */
export const funnel_endpoint = /* @__PURE__ */ HttpApiBuilder.endpoint(
  ReplayFunnelApi,
  'funnel',
  'count',
  /* @__PURE__ */ Effect.fn('replay.watch.funnel', { kind: 'server' })(function* ({ query }) {
    yield* Effect.annotateCurrentSpan({ 'replay.steps': Arr.join(query.steps, ',') })
    const { visits, ...covers } = yield* visits_in(query).pipe(Effect.catchTag('ErrorReplays', unavailable))
    return { ...covers, ...funnels_of(visits, query.steps) }
  }),
)

/** The visits of a period that got just so far, newest first, a page at a time: `cursor` is how many came before. */
export const funnel_visits_endpoint = /* @__PURE__ */ HttpApiBuilder.endpoint(
  ReplayFunnelApi,
  'funnel',
  'visits',
  /* @__PURE__ */ Effect.fn('replay.watch.funnel_visits', { kind: 'server' })(function* ({ query }) {
    const { steps, far, device, cursor = 0 } = query
    yield* Effect.annotateCurrentSpan({ 'replay.steps': Arr.join(steps, ','), 'replay.far': far })
    const { visits } = yield* visits_in(query).pipe(Effect.catchTag('ErrorReplays', unavailable))
    const theirs = Arr.filter(visits, (visit) => (device ?? visit.device) === visit.device && left_at(visit, steps, far))
    const next = cursor + LIST_PAGE
    return { replays: theirs.slice(cursor, next), cursor: next < theirs.length ? String(next) : null }
  }),
)

/** `GET <watch>/replays/funnel?steps=…&since=…&until=…`, behind the product's `ReplayWatcher`. */
export const funnel_route = /* @__PURE__ */ as_route(funnel_endpoint)

/** `GET <watch>/replays/funnel/visits?…&far=…&device=…&cursor=…`, behind the product's `ReplayWatcher`. */
export const funnel_visits_route = /* @__PURE__ */ as_route(funnel_visits_endpoint)
