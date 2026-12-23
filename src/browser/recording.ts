/**
 * `recording(options)`: what `record()` does, as an Effect for a page that runs Effect of its own, on
 * its clock and its logger, each send a span of its tracer. Its own module, so that a page that calls
 * only `record` downloads none of it (`./index.ts`).
 */
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Predicate from 'effect/Predicate'

import { not_recorded, tab_now } from '../gate'
import { DEFAULT_ENDPOINT, ReplayGate, ReplayMask, ReplayPages, ReplayTags, ReplayTransport } from '../seams'
import { rules_of } from '../seams/defaults'
import { hear_touch } from '../record-dom/touch'
import { mask_of, tags_now, type TRecordOptions } from './record'

/** The recorder's chunk did not load: offline, or a build gone since the page came. */
// @effect-diagnostics-next-line preferSchemaTaggedError:off Schema is 14.9 kB gzipped of a guest's page; this chunk carries none (test/browser.test.ts)
export class ErrorReplayLoad extends /* @__PURE__ */ Data.TaggedError('ErrorReplayLoad')<{
  // effect-allow(no-unknown): whatever the browser threw, carried to the log and never read
  readonly cause: unknown
}> {}

/**
 * Record this page for as long as it lives, as an Effect that never fails: a tab the gate turns
 * away is done at once, and fetches nothing. On a server (no `document`) it does nothing.
 */
export const recording = /* @__PURE__ */ Effect.fn('replay.browser.record')(function* (options: TRecordOptions = {}) {
  // A server's global has no `document`, whatever its types say.
  if (Predicate.isNullish(globalThis.document)) return
  const rules = rules_of(options)
  const refused = not_recorded(tab_now(), rules)
  if (Predicate.isNotNull(refused)) return yield* Effect.annotateCurrentSpan({ 'replay.not_recorded': refused })
  const seams = Layer.mergeAll(
    ReplayGate.layer({ cookie: rules.cookie }),
    ReplayPages.layer({ private: rules.private }),
    ReplayTransport.layer(options.endpoint ?? DEFAULT_ENDPOINT),
  )
  const { build, canvas = '', worker = true } = options
  // As `record`: a person's touch before the recorder has come is heard.
  const { touched, stop } = hear_touch()
  // The recorder's own chunk, fetched only now: a tab turned away above never loads it.
  yield* Effect.tryPromise({
    try: () => import('../record-dom'),
    catch: (cause) => new ErrorReplayLoad({ cause }),
  }).pipe(
    Effect.flatMap(({ record_page }) => record_page({ canvas, worker, touched, ...(Predicate.isUndefined(build) ? {} : { build }) })),
    Effect.catch((error) => Effect.logWarning('replay: this page is not recorded', error)),
    Effect.ensuring(Effect.sync(stop)),
    // @effect-diagnostics-next-line strictEffectProvide:off the entry point of a page with no Effect of its own: the one place its seams are provided
    Effect.provide(seams),
    Effect.provideService(ReplayMask, mask_of(options)),
    Effect.provideService(ReplayTags, { now: tags_now(options) }),
  )
})
