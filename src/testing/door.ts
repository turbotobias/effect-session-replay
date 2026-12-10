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
import type { TReplayBucket, TVisitBegun } from '../seams'
import { WORDS_EN } from '../seams'
import {
  chunk_route,
  drawn_route,
  forget_route,
  health_route,
  list_route,
  open_route,
  probe_route,
  watch_chunk_route,
  watch_forget_route,
  watched_behind,
} from '../server/ingest'
import { Replays } from '../server/store'
import { memory_bucket } from './bucket'
import { SAMPLE_BASE, SAMPLE_DOM_WORDS, SAMPLE_MASK, SAMPLE_RULES, sample_seams, sample_visits } from './sample'

/**
 * A fresh Worker of the sample's: `admits` false turns every address away;
 * `bucket` is where it keeps replays (a fresh one in memory by default).
 */
export const sample_door = (
  admits = true,
  bucket: TReplayBucket = memory_bucket(),
): TConformanceDoor & { readonly begun: ReadonlyArray<TVisitBegun>; readonly forgot: ReadonlyArray<string> } => {
  const begun: Array<TVisitBegun> = []
  const ended: Array<string> = []
  const forgot: Array<string> = []
  const seams = Replays.layer.pipe(
    Layer.provideMerge(sample_seams({ bucket, admits, told: begun, visits: sample_visits(ended, forgot) })),
  )
  const served = <E, R>(route: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>) =>
    route.pipe(Effect.provide(Layer.mergeAll(seams, watched_behind)))
  const app = HttpRouter.toWebHandler(
    HttpRouter.addAll([
      HttpRouter.route('POST', `${SAMPLE_BASE}/replay/:id/forget`, served(forget_route)),
      HttpRouter.route('POST', `${SAMPLE_BASE}/replay/:id/probe`, served(probe_route)),
      HttpRouter.route('GET', `${SAMPLE_BASE}/replay/health`, served(health_route)),
      HttpRouter.route('POST', `${SAMPLE_BASE}/admin/replays/:name/drawn`, served(drawn_route)),
      HttpRouter.route('POST', `${SAMPLE_BASE}/replay/:id/:seq([0-9]+)`, served(chunk_route)),
      HttpRouter.route('GET', `${SAMPLE_BASE}/admin/replays`, served(list_route)),
      HttpRouter.route('GET', `${SAMPLE_BASE}/admin/replays/:name`, served(open_route)),
      HttpRouter.route('GET', `${SAMPLE_BASE}/admin/replays/:name/:seq([0-9]+)`, served(watch_chunk_route)),
      HttpRouter.route('POST', `${SAMPLE_BASE}/admin/replays/:name/forget`, served(watch_forget_route)),
    ]),
    { disableLogger: true },
  )
  return {
    fetch: (request) => app.handler(request),
    bucket,
    told: () => begun.length,
    begun,
    forgot,
    // effect-allow(no-async): the conformance run (`../conformance`) awaits a Promise; the sample's end is a push
    end: async (id) => void ended.push(id),
  }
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

/**
 * The sample product recording its pages as rrweb's events (v0.2.0), over
 * the buckets `bucket` makes (a fresh one in memory each, by default; a test
 * gives one over SQL).
 */
export const sample_dom_product = (bucket: () => TReplayBucket = () => memory_bucket()): TConformanceProduct => ({
  ...SAMPLE_PRODUCT,
  door: (admits) => sample_door(admits, bucket()),
  dom: {
    mask: SAMPLE_MASK,
    cuts: [{ text: '[{"data":{"href":"https://sample.test/key/abcd1234"}}]', never: 'abcd1234' }],
    secret_tags: ['key'],
    words: SAMPLE_DOM_WORDS,
  },
})
