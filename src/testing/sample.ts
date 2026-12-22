/**
 * The seams of a product that is nobody's, for the core's own tests and its
 * conformance run: a cookie, two private screens, the ingest under `/api`, a
 * limiter a test turns, and a list of the visits it was told of.
 */
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Record from 'effect/Record'

import type { TGateRules } from '../gate'
import {
  DOM_MASK,
  DOM_WORDS_EN,
  ReplayEvents,
  ReplayGate,
  ReplayPages,
  ReplayStorage,
  ReplayTransport,
  ReplayVisits,
  replay_visits,
  type TDomMask,
  type TReplayBucket,
  type TReplayVisits,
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
    readonly visits?: TReplayVisits
  } = {},
) =>
  Layer.mergeAll(
    Layer.succeed(ReplayVisits, options.visits ?? replay_visits({})),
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

/**
 * The sample's DOM pages: what it masks, leaves out and cuts — a
 * made-up key in its links (`/key/<8>`) — and its secret tag (`key`).
 */
export const SAMPLE_MASK: TDomMask = {
  ...DOM_MASK,
  cut: (json) => json.replace(/\/key\/[a-z0-9]{8}/g, '/key/-'),
}

/**
 * The sample's say over its visits: a visit it was told is over keeps
 * nothing more, and its `key` tag is never stored.
 */
export const sample_visits = (ended: ReadonlyArray<string>, forgot: Array<string> = []): TReplayVisits =>
  replay_visits({
    coming: (chunk) => Effect.succeed(ended.includes(chunk.id) ? 'over' : 'keep'),
    stored: (tags) => Record.filter(tags, (_, name) => name !== 'key'),
    forgotten: ({ name }) => Effect.sync(() => void forgot.push(name)),
  })

/** The sample's DOM player speaks English. */
export const SAMPLE_DOM_WORDS = [DOM_WORDS_EN]
