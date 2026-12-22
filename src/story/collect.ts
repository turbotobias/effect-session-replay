/**
 * A visit's story, collected in a Scope: `./gather.ts`, which says what is collected and what it
 * costs, for the recorders whose page runs Effect.
 *
 * @see ./mark.ts — the marks and their summary
 */
import * as Effect from 'effect/Effect'

import { gather_story, type TStoryCollect } from './gather'

export { NO_ANSWER_WAIT_MS, spaced_text, type TStoryCollect } from './gather'

/**
 * Collect this page's story while the Scope is open: what the page said, its own errors, its
 * requests, its taps and its load, each told to `emit`. Everything it puts on the page is taken
 * off as the Scope closes, and nothing is marked after.
 */
export const collecting_story = Effect.fn('replay.story.collect')(function* (options: TStoryCollect) {
  yield* Effect.acquireRelease(
    Effect.sync(() => gather_story(options)),
    (stop) => Effect.sync(stop),
  )
})
