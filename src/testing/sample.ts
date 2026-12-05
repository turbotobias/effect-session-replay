/**
 * The seams of a product that is nobody's, for the core's own tests and its
 * conformance run: a cookie, two private screens, the ingest under `/api`, a
 * limiter a test turns, and a list of the visits it was told of.
 */
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'

import type { TGateRules } from '../gate'
import {
  ReplayEvents,
  ReplayGate,
  ReplayPages,
  ReplayStorage,
  ReplayTransport,
  type TReplayBucket,
  type TVisitBegun,
} from '../seams'
import { memory_bucket } from './bucket'

/** The sample's gate, as its first load holds it. */
export const SAMPLE_RULES: TGateRules = {
  cookie: 'sample_replay',
  private: /^\/(console|account)(\/|$)/,
}

/** The sample's ingest base. */
export const SAMPLE_BASE = '/api'

/**
 * The sample's seams over `bucket`: every address admitted unless `admits`
 * is false, and each visit begun pushed onto `told`.
 */
export const sample_seams = (
  options: {
    readonly bucket?: TReplayBucket
    readonly admits?: boolean
    readonly told?: Array<TVisitBegun>
  } = {},
) =>
  Layer.mergeAll(
    ReplayGate.layer({
      cookie: SAMPLE_RULES.cookie,
      admits: () => Effect.succeed(options.admits ?? true),
    }),
    ReplayPages.layer({ private: SAMPLE_RULES.private, here: () => '/' }),
    ReplayTransport.layer(SAMPLE_BASE),
    ReplayStorage.layer(options.bucket ?? memory_bucket()),
    Layer.succeed(ReplayEvents, {
      begun: (visit) => Effect.sync(() => void options.told?.push(visit)),
    }),
  )
