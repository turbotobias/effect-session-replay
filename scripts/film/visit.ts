/**
 * The page the README's films record (`../film.mjs`): a small booking form, recorded by the core's
 * own DOM recorder over the core's sample seams, as a product's page is. What the recorder sends
 * goes to the stage around it (`./stage.ts`) instead of an ingest. What is typed is masked, as every
 * field is; its note is left out (`data-replay-block`); and its booking fails as a product's might:
 * a 500 the page reads as JSON, which throws and leaves the button stuck.
 */
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as ManagedRuntime from 'effect/ManagedRuntime'
import * as Schedule from 'effect/Schedule'

import { unzipped } from '../../src/player-dom'
import { start_dom_recording } from '../../src/record-dom'
import { ReplayShare, ReplayTags } from '../../src/seams'
import { sample_seams } from '../../src/testing/sample'

/** How often the film's recorder sends: far more often than a product's, so the replay follows a moment behind. */
const FLUSH = '150 millis'

const page = ManagedRuntime.make(
  Layer.mergeAll(
    sample_seams(),
    Layer.effect(
      ReplayShare,
      Clock.currentTimeMillis.pipe(
        Effect.map((started) => ({ now: () => ({ _tag: 'Shared' as const, id: 'f'.repeat(32), started }), heard: () => () => {} })),
      ),
    ),
    Layer.succeed(ReplayTags, { now: () => ({}) }),
  ),
)

/** A chunk, read and given to the stage around, as an ingest would have taken it. */
const to_stage = Effect.fn('film.to_stage')(function* (body: BodyInit | null | undefined) {
  const bytes = body instanceof ArrayBuffer ? new Uint8Array(body) : body instanceof Uint8Array ? body : new Uint8Array(0)
  const film = yield* unzipped(bytes)
  parent.postMessage({ film }, location.origin)
  return new Response(null, { status: 204 })
})

page.runFork(
  Effect.gen(function* () {
    const recording = yield* start_dom_recording({ build: 'film', fetch: (_url, init) => page.runPromise(to_stage(init.body)) })
    return yield* Effect.sync(() => recording.flush(false)).pipe(Effect.repeat(Schedule.spaced(FLUSH)))
  }).pipe(Effect.scoped),
)

/**
 * The booking: once it has failed, the button stays busy, as a page whose handler threw does. Plain code
 * on purpose: this is anyone's page, and what it asks and throws is what the film shows.
 */
let busy = false
// @effect-diagnostics-next-line asyncFunction:off the page being recorded is anyone's, with no Effect in it
const book = async () => {
  if (busy) return
  busy = true
  // @effect-diagnostics-next-line globalFetch:off the recorder hears the page's own fetch fail
  const answer = await fetch('/api/book', { method: 'POST', body: '{"seats":2}' })
  const booked: unknown = await answer.json()
  busy = false
  document.querySelector('#book')?.replaceChildren(String(booked))
}
document.querySelector('#book')?.addEventListener('click', () => void book())
