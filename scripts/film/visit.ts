/**
 * The page the README's films record (`../film.mjs`): a small booking form, recorded by the core's
 * own DOM recorder over the core's sample seams, as a product's page is. What the recorder sends
 * goes to the stage around it (`./stage.ts`) instead of an ingest. What is typed is masked, as every
 * field is; its note is left out (`data-replay-block`); and its booking fails as a product's might:
 * a 500 the page reads as JSON, which throws and leaves the button stuck.
 */
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'

import { unzipped } from '../../src/player-dom'
import { start_dom_recording } from '../../src/record-dom'
import { ReplayShare, ReplayTags } from '../../src/seams'
import { sample_seams } from '../../src/testing/sample'

/** How often the film's recorder sends: far more often than a product's, so the replay follows a moment behind. */
const FLUSH_MS = 150

const seams = Layer.mergeAll(
  sample_seams(),
  Layer.succeed(ReplayShare, { now: () => ({ _tag: 'Shared', id: 'f'.repeat(32), started: Date.now() }), heard: () => () => {} }),
  Layer.succeed(ReplayTags, { now: () => ({}) }),
)

Effect.runFork(
  Effect.scoped(
    Effect.gen(function* () {
      const recording = yield* start_dom_recording({
        build: 'film',
        fetch: async (_url, init) => {
          const body = init.body
          const bytes = body instanceof ArrayBuffer ? new Uint8Array(body) : body instanceof Uint8Array ? body : new Uint8Array(0)
          const text = await Effect.runPromise(unzipped(bytes))
          parent.postMessage({ film: text }, location.origin)
          return new Response(null, { status: 204 })
        },
      })
      setInterval(() => recording.flush(false), FLUSH_MS)
      return yield* Effect.never
    }).pipe(Effect.provide(seams)),
  ),
)

/** The booking: once it has failed, the button stays busy, as a page whose handler threw does. */
let busy = false
const book = async () => {
  if (busy) return
  busy = true
  const answer = await fetch('/api/book', { method: 'POST', body: JSON.stringify({ seats: 2 }) })
  const booked: unknown = await answer.json()
  busy = false
  document.querySelector('#book')?.replaceChildren(String(booked))
}
document.querySelector('#book')?.addEventListener('click', () => void book())
