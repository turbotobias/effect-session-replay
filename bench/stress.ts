/**
 * The page `scripts/stress.mjs` opens: the DOM recorder over the sample's seams on a heavy page, and
 * the player on a long visit. Built once over each checkout it compares.
 */
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as ManagedRuntime from 'effect/ManagedRuntime'

import type { TDomEvent } from '../src/domain/dom'
import { dom_player, type TDomPlayer } from '../src/player-dom/play'
import { start_dom_recording } from '../src/record-dom'
import { ReplayMask, ReplayShare, ReplayTags } from '../src/seams'
import { SAMPLE_MASK, sample_seams } from '../src/testing/sample'

const sent = { requests: 0, bytes: 0 }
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
        build: 'stress',
        worker: true,
        person: () => true,
        fetch: (_url, init) => {
          const { body } = init
          sent.requests += 1
          sent.bytes += body instanceof ArrayBuffer || body instanceof Uint8Array ? body.byteLength : typeof body === 'string' ? body.length : 0
          return Promise.resolve(new Response(null, { status: 204 }))
        },
      })
      flush = () => recording.flush(false)
      return yield* Effect.never
    }).pipe(Effect.scoped),
  )
}

let player: TDomPlayer | undefined
/** What `stress.mjs` calls. */
Object.assign(globalThis, {
  stress: {
    start,
    flush: () => flush(),
    sent: () => ({ ...sent }),
    play: (events: ReadonlyArray<TDomEvent>, root: HTMLElement) => (player = dom_player(events, { root })),
    player: () => player,
  },
})
