/**
 * What `scripts/fuzz.mjs` puts in its page, built once over each checkout it compares: the DOM
 * recorder over the sample's seams, what it sent read back, and the player.
 */
// @effect-diagnostics globalJson:off asyncFunction:off preferEffectArray:off a page's own code, called by a script from outside it
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as ManagedRuntime from 'effect/ManagedRuntime'

import { HEAD_HEADER } from '../src/domain'
import type { TDomEvent } from '../src/domain/dom'
import { events_in, unzipped } from '../src/player-dom'
import { dom_player } from '../src/player-dom/play'
import { start_dom_recording } from '../src/record-dom'
import { ReplayMask, ReplayShare, ReplayTags } from '../src/seams'
import { SAMPLE_MASK, sample_seams } from '../src/testing/sample'

/** The global this build is under: `here`, or `base`. */
declare const FUZZ_NAME: string

const chunks: Array<{ readonly seq: number; readonly body: Promise<ArrayBuffer | Uint8Array | string> }> = []
let flush: () => void = () => {}

const start = () => {
  ManagedRuntime.make(
    Layer.mergeAll(
      sample_seams(),
      Layer.succeed(ReplayShare, { now: () => ({ _tag: 'Own' }), heard: () => () => {} }),
      Layer.succeed(ReplayMask, SAMPLE_MASK),
      Layer.succeed(ReplayTags, { now: () => ({}) }),
    ),
  ).runFork(
    Effect.gen(function* () {
      const recording = yield* start_dom_recording({
        build: 'fuzz',
        worker: true,
        person: () => true,
        fetch: (_url, init) => {
          const { body } = init
          const { seq } = JSON.parse(new Headers(init.headers).get(HEAD_HEADER) ?? '{"seq":0}')
          if (typeof body === 'string' || body instanceof ArrayBuffer || body instanceof Uint8Array) chunks.push({ seq, body: Promise.resolve(body) })
          else if (body instanceof Blob) chunks.push({ seq, body: body.arrayBuffer() })
          return Promise.resolve(new Response(null, { status: 204 }))
        },
      })
      flush = () => recording.flush(false)
      return yield* Effect.never
    }).pipe(Effect.scoped),
  )
}

/** Every chunk's text, in order. */
const texts = async (): Promise<ReadonlyArray<string>> => {
  const said: Array<string> = []
  for (const { body } of chunks.toSorted((a, b) => a.seq - b.seq)) {
    const bytes = await body
    said.push(typeof bytes === 'string' ? bytes : await Effect.runPromise(unzipped(bytes)))
  }
  return said
}

Object.assign(globalThis, {
  [FUZZ_NAME]: {
    start,
    flush: () => flush(),
    texts,
    events: async (): Promise<ReadonlyArray<TDomEvent>> => (await texts()).flatMap((text) => events_in(text)),
    player: (events: ReadonlyArray<TDomEvent>, root: HTMLElement) => dom_player(events, { root }),
  },
})
