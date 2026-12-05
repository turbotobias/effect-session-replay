/**
 * The page `scripts/bench.mjs` opens in Chromium: the core's DOM and marks recorders over the sample's
 * seams, each sending to nowhere and counting what it would have sent. What a guest's tab pays for
 * being recorded, measured by the bench as script time and bytes against a tab recording nothing.
 */
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { HttpClient, HttpClientResponse } from 'effect/http'

import { start_dom_recording } from '../src/record-dom'
import { start_marks, type TMarksTab } from '../src/record-marks'
import { ReplayMask, ReplayShare, ReplayTags } from '../src/seams'
import { SAMPLE_MASK, sample_seams } from '../src/testing/sample'

/** What the recorders sent: requests, and bytes as they went (gzipped, or as they are by beacon). */
const sent = { requests: 0, bytes: 0 }
const count = (body: unknown) => {
  sent.requests += 1
  sent.bytes +=
    body instanceof ArrayBuffer || body instanceof Uint8Array ? body.byteLength : typeof body === 'string' ? body.length : body instanceof Blob ? body.size : 0
}

let flush: (leaving: boolean) => void = () => {}

const dom = () => {
  const seams = Layer.mergeAll(
    sample_seams(),
    Layer.succeed(ReplayShare, { now: () => ({ _tag: 'Own' }), heard: () => () => {} }),
    Layer.succeed(ReplayMask, SAMPLE_MASK),
    Layer.succeed(ReplayTags, { now: () => ({}) }),
  )
  Effect.runFork(
    Effect.scoped(
      Effect.gen(function* () {
        const recording = yield* start_dom_recording({
          build: 'bench',
          fetch: async (_url, init) => {
            count(init.body)
            return new Response(null, { status: 204 })
          },
        })
        flush = recording.flush
        return yield* Effect.never
      }).pipe(Effect.provide(seams)),
    ),
  )
}

const marks = () => {
  const client = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.sync(() => {
        count(request.body._tag === 'Uint8Array' ? request.body.body : null)
        return HttpClientResponse.fromWeb(request, new Response(null, { status: 204 }))
      }),
    ),
  )
  const tab: TMarksTab = {
    window,
    document,
    now: () => Date.now(),
    path: () => location.pathname,
    beacon: (_url, body) => {
      count(body)
      return true
    },
  }
  Effect.runFork(
    start_marks({ tab }).pipe(
      Effect.tap((recording) => Effect.sync(() => (flush = recording.flush))),
      Effect.provide(Layer.mergeAll(sample_seams(), client)),
    ),
  )
}

Object.assign(globalThis, {
  bench_start: (which: 'none' | 'dom' | 'marks') => (which === 'dom' ? dom() : which === 'marks' ? marks() : undefined),
  bench_flush: () => flush(false),
  bench_sent: () => ({ ...sent }),
})
