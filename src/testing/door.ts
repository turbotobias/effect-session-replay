/**
 * The sample product's Worker: the core's ingest under `/api` and its watch
 * routes under `/api/admin` (with no console sign-in in front: a test's), over
 * a bucket of its own. What the core's tests and its conformance run send to;
 * a product's own door is the same few routes behind its own seams.
 */
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { HttpRouter, type HttpServerResponse } from 'effect/http'

import type { TConformanceDoor, TConformanceProduct } from '../conformance'
import type { TVisitBegun } from '../seams'
import { WORDS_EN } from '../seams'
import {
  chunk_route,
  forget_route,
  list_route,
  open_route,
  watch_chunk_route,
  watch_forget_route,
  watched_behind,
} from '../server/ingest'
import { Replays } from '../server/store'
import { memory_bucket } from './bucket'
import { SAMPLE_BASE, SAMPLE_RULES, sample_seams } from './sample'

/** A fresh Worker of the sample's: `admits` false turns every address away. */
export const sample_door = (admits = true): TConformanceDoor & { readonly begun: ReadonlyArray<TVisitBegun> } => {
  const bucket = memory_bucket()
  const begun: Array<TVisitBegun> = []
  const seams = Replays.layer.pipe(Layer.provideMerge(sample_seams({ bucket, admits, told: begun })))
  const served = <E, R>(route: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>) =>
    route.pipe(Effect.provide(Layer.mergeAll(seams, watched_behind)))
  const app = HttpRouter.toWebHandler(
    HttpRouter.addAll([
      HttpRouter.route('POST', `${SAMPLE_BASE}/replay/:id/forget`, served(forget_route)),
      HttpRouter.route('POST', `${SAMPLE_BASE}/replay/:id/:seq([0-9]+)`, served(chunk_route)),
      HttpRouter.route('GET', `${SAMPLE_BASE}/admin/replays`, served(list_route)),
      HttpRouter.route('GET', `${SAMPLE_BASE}/admin/replays/:name`, served(open_route)),
      HttpRouter.route('GET', `${SAMPLE_BASE}/admin/replays/:name/:seq([0-9]+)`, served(watch_chunk_route)),
      HttpRouter.route('POST', `${SAMPLE_BASE}/admin/replays/:name/forget`, served(watch_forget_route)),
    ]),
    { disableLogger: true },
  )
  return { fetch: (request) => app.handler(request), bucket, told: () => begun.length, begun }
}

/** The sample product, as a product hands itself to `conformance`. */
export const SAMPLE_PRODUCT: TConformanceProduct = {
  rules: SAMPLE_RULES,
  base: SAMPLE_BASE,
  public_pages: ['/', '/events/oslo', '/accounts'],
  private_pages: ['/console', '/console/replays', '/account', '/account/plan'],
  words: [WORDS_EN],
  door: sample_door,
}
