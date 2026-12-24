/**
 * The sample product's Worker: the core's ingest under `/api` and its watch
 * routes under `/api/admin` (with no console sign-in in front: a test's), over
 * a bucket of its own. What the core's tests and its conformance run send to;
 * a product's own door is the same few routes behind its own seams.
 */
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { HttpRouter } from 'effect/http'

import type { TConformanceDoor, TConformanceProduct } from '../conformance'
import { funnel_endpoint, funnel_visits_endpoint } from '../funnel/serve'
import type { TReplayBucket, TVisitBegun } from '../seams'
import { WORDS_EN } from '../seams'
import {
  chunk_endpoint,
  drawn_endpoint,
  forget_endpoint,
  health_endpoint,
  list_endpoint,
  open_endpoint,
  probe_endpoint,
  ReplayDoorLive,
  sources_endpoint,
  watch_chunk_endpoint,
  watch_forget_endpoint,
  watched_behind,
} from '../server/ingest'
import { mounted, over_seams } from '../server/door'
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
  const product = sample_seams({ bucket, admits, told: begun, visits: sample_visits(ended, forgot) })
  const seams = Layer.mergeAll(Replays.layer, ReplayDoorLive).pipe(
    Layer.provideMerge(product),
    Layer.merge(watched_behind),
  )
  const routes = HttpRouter.addAll(
    Effect.all(
      [
        mounted('POST', `${SAMPLE_BASE}/replay/:id/forget`, forget_endpoint),
        mounted('POST', `${SAMPLE_BASE}/replay/:id/probe`, probe_endpoint),
        mounted('GET', `${SAMPLE_BASE}/replay/health`, health_endpoint),
        mounted('POST', `${SAMPLE_BASE}/admin/replays/:name/drawn`, drawn_endpoint),
        mounted('POST', `${SAMPLE_BASE}/replay/:id/:seq([0-9]+)`, chunk_endpoint),
        mounted('GET', `${SAMPLE_BASE}/admin/replays`, list_endpoint),
        mounted('GET', `${SAMPLE_BASE}/admin/replays/sources`, sources_endpoint),
        mounted('GET', `${SAMPLE_BASE}/admin/replays/:name`, open_endpoint),
        mounted('GET', `${SAMPLE_BASE}/admin/replays/:name/:seq([0-9]+)`, watch_chunk_endpoint),
        mounted('POST', `${SAMPLE_BASE}/admin/replays/:name/forget`, watch_forget_endpoint),
        mounted('GET', `${SAMPLE_BASE}/admin/replays/funnel`, funnel_endpoint),
        mounted('GET', `${SAMPLE_BASE}/admin/replays/funnel/visits`, funnel_visits_endpoint),
      ],
      { concurrency: 1 },
    ),
  )
  const app = HttpRouter.toWebHandler(over_seams(routes, seams), { disableLogger: true })
  return {
    fetch: (request) => app.handler(request),
    bucket,
    told: () => begun.length,
    begun,
    forgot,
    // @effect-diagnostics-next-line asyncFunction:off the conformance run (`../conformance`) awaits a Promise; the sample's end is a push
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
 * The sample product recording its pages as rrweb's events, over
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
