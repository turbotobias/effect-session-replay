/**
 * The sample product, recording its pages as marks (`tt1`): its visits kept
 * in memory as a product's database would keep them, a watcher who lets in
 * one key, and its Worker — the core's marks door under `/api`, the watch
 * wire under `/api/watch`. What the core's tests and the marks conformance run
 * send to; a product's own door is the same few routes behind its own seams.
 */
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import { HttpRouter, HttpServerRequest, type HttpServerResponse } from 'effect/http'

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
  marks_drawn_route,
  marks_health_route,
  marks_manifest_route,
  marks_probe_route,
  marks_watch_chunk_route,
} from '../server-marks/ingest'
import { MarksStore } from '../server-marks/store'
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
}

/** The sample's database of visits, in memory, and the `ReplayMarksVisits` over it. */
export const memory_visits = () => {
  const rows: Record<string, TSampleVisit> = {}
  const visits = ReplayMarksVisits.of({
    kept: Effect.fn('sample.visits.kept')(function* ({ address, request }: TMarksKept) {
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
      if (request.headers['authorization'] !== SAMPLE_WATCHER_KEY) return yield* new ReplayForbidden()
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
  const served = <E, R>(route: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>) =>
    route.pipe(Effect.provide(seams))
  const app = HttpRouter.toWebHandler(
    HttpRouter.addAll([
      HttpRouter.route('POST', `${SAMPLE_BASE}/replays`, served(marks_chunk_route)),
      HttpRouter.route('POST', `${SAMPLE_BASE}/replays/probe`, served(marks_probe_route)),
      HttpRouter.route('GET', `${SAMPLE_BASE}/replays/health`, served(marks_health_route)),
      HttpRouter.route('POST', `${SAMPLE_WATCH}/replays/:id/drawn`, served(marks_drawn_route)),
      HttpRouter.route('GET', `${SAMPLE_WATCH}/replays/:id`, served(marks_manifest_route)),
      HttpRouter.route('GET', `${SAMPLE_WATCH}/replays/:id/chunks/:seq`, served(marks_watch_chunk_route)),
    ]),
    { disableLogger: true },
  )
  return {
    fetch: (request) => app.handler(request),
    bucket,
    kept: () => Object.values(visits.rows).reduce((sum, row) => sum + row.chunks, 0),
    told: () => begun.length,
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
