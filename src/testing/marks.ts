/**
 * The sample product, recording its pages as marks (`tt1`): its visits kept
 * in memory as a product's database would keep them, a watcher who lets in
 * one key, and its Worker — the core's marks door under `/api`, the watch
 * wire under `/api/watch`. What the core's tests and the marks conformance run
 * send to; a product's own door is the same few routes behind its own seams.
 */
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Num from 'effect/Number'
import * as Option from 'effect/Option'
import * as Record from 'effect/Record'
import { HttpRouter, HttpServerRequest } from 'effect/http'

import { ReplayForbidden, ReplayWatcher } from '../api'
import type { TMarksConformanceDoor, TMarksConformanceProduct } from '../conformance-marks'
import { paths_of } from '../marks/visit'
import {
  MARKS_WORDS_EN,
  ReplayMarksEvents,
  ReplayMarksVisits,
  type TMarksAbout,
  type TMarksKept,
} from '../seams'
import {
  marks_chunk_route,
  marks_drawn_endpoint,
  marks_health_route,
  marks_manifest_endpoint,
  marks_probe_route,
  marks_watch_chunk_endpoint,
} from '../server-marks/ingest'
import { mounted, over_seams, refused } from '../server/door'
import { MarksStore } from '../server-marks/store'
import { is_ours, type TSaid } from '../who'
import { memory_bucket } from './bucket'
import { SAMPLE_BASE, SAMPLE_RULES, sample_seams } from './sample'

/** Where the sample's watch wire is mounted. */
export const SAMPLE_WATCH = '/api/watch'

/** The one key the sample's watcher lets in. */
export const SAMPLE_WATCHER_KEY = 'Bearer sample-watcher'

/** A visit as the sample keeps it: what its chunks said, the first's and the newest's. */
export type TSampleVisit = TMarksAbout & {
  readonly chunks: number
  readonly paths: ReadonlyArray<string>
  readonly lang: string | null
  readonly agent: string | null
  readonly said: TSaid
}

/** The sample's database of visits, in memory, and the `ReplayMarksVisits` over it. */
export const memory_visits = () => {
  const rows: Record<string, TSampleVisit> = {}
  const visits = ReplayMarksVisits.of({
    kept: Effect.fn('sample.visits.kept')(function* ({ address, request, said }: TMarksKept) {
      const now = yield* Clock.currentTimeMillis
      const row = rows[address.id]
      rows[address.id] = {
        started: row?.started ?? now - address.d,
        updated: now,
        duration: Math.max(row?.duration ?? 0, address.d),
        width: row?.width ?? address.w ?? null,
        height: row?.height ?? address.h ?? null,
        chunks: (row?.chunks ?? 0) + 1,
        paths: paths_of(address.paths).length > (row?.paths.length ?? 0) ? paths_of(address.paths) : (row?.paths ?? []),
        lang: row?.lang ?? address.lang ?? null,
        agent: row?.agent ?? request.headers['user-agent'] ?? null,
        // Ours once is ours: a chunk that says less later takes nothing back.
        said: Option.fromUndefinedOr(row?.said).pipe(Option.filter(({ who }) => is_ours(who)), Option.getOrElse(() => said)),
      }
    }),
    about: (id) => Effect.sync(() => Option.fromUndefinedOr(rows[id])),
    forget: (id) =>
      Effect.sync(() => {
        delete rows[id]
      }),
  })
  return { rows, visits, layer: Layer.succeed(ReplayMarksVisits, visits) }
}

/** The sample's watcher: the one key, or 403. */
export const sample_watcher: Layer.Layer<ReplayWatcher> = Layer.succeed(
  ReplayWatcher,
  ReplayWatcher.of(
    Effect.fn('sample.watcher')(function* (endpoint) {
      const request = yield* HttpServerRequest.HttpServerRequest
      if (request.headers['authorization'] !== SAMPLE_WATCHER_KEY) return yield* refused(ReplayForbidden.make(), 'not_let_in')
      return yield* endpoint
    }),
  ),
)

/** A fresh Worker of the sample's, recording as marks: `admits` false turns every address away. */
export const sample_marks_door = (
  admits = true,
): TMarksConformanceDoor & {
  readonly rows: Record<string, TSampleVisit>
  readonly begun: ReadonlyArray<TMarksKept>
} => {
  const bucket = memory_bucket()
  const begun: Array<TMarksKept> = []
  const visits = memory_visits()
  const seams = Layer.mergeAll(
    MarksStore.layer,
    visits.layer,
    Layer.succeed(ReplayMarksEvents, { begun: (visit) => Effect.sync(() => void begun.push(visit)) }),
    sample_watcher,
  ).pipe(Layer.provideMerge(sample_seams({ bucket, admits })))
  const routes = HttpRouter.addAll(
    Effect.all(
      [
        Effect.succeed(HttpRouter.route('POST', `${SAMPLE_BASE}/replays`, marks_chunk_route)),
        Effect.succeed(HttpRouter.route('POST', `${SAMPLE_BASE}/replays/probe`, marks_probe_route)),
        Effect.succeed(HttpRouter.route('GET', `${SAMPLE_BASE}/replays/health`, marks_health_route)),
        mounted('POST', `${SAMPLE_WATCH}/replays/:id/drawn`, marks_drawn_endpoint),
        mounted('GET', `${SAMPLE_WATCH}/replays/:id`, marks_manifest_endpoint),
        mounted('GET', `${SAMPLE_WATCH}/replays/:id/chunks/:seq`, marks_watch_chunk_endpoint),
      ],
      { concurrency: 1 },
    ),
  )
  const app = HttpRouter.toWebHandler(over_seams(routes, seams), { disableLogger: true })
  return {
    fetch: (request) => app.handler(request),
    bucket,
    kept: () => Num.sumAll(Arr.map(Record.values(visits.rows), (row) => row.chunks)),
    told: () => begun.length,
    // @effect-diagnostics-next-line asyncFunction:off the conformance run (`../conformance-marks`) awaits a Promise; the sample's own answer is at hand
    said: async () => Option.match(Arr.head(Record.values(visits.rows)), { onNone: () => 'no visit', onSome: ({ said }) => `${said.who}/${said.why}` }),
    rows: visits.rows,
    begun,
  }
}

/** The sample product, as a marks product hands itself to `conformance_marks`. */
export const SAMPLE_MARKS_PRODUCT: TMarksConformanceProduct = {
  rules: SAMPLE_RULES,
  base: SAMPLE_BASE,
  watch: SAMPLE_WATCH,
  watcher: { authorization: SAMPLE_WATCHER_KEY },
  public_pages: ['/', '/events/oslo', '/accounts'],
  private_pages: ['/console', '/console/replays', '/account', '/account/plan'],
  words: [MARKS_WORDS_EN],
  door: sample_marks_door,
}
