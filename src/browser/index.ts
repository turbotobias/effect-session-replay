/**
 * Session replay on a page, in one line and with no Effect of your own:
 *
 * ```ts
 * import { record } from 'effect-session-replay'
 * record()
 * ```
 *
 * The page is recorded as it was drawn (the DOM format) and sent to your server's replay routes
 * (`effect-session-replay/handler`, under `/api` by default). A tab that is not recorded — a machine, a
 * reader who sent GPC or DNT, a private page, a browser holding the opt-out cookie — loads this
 * file and the gate, and never fetches the recorder.
 *
 * `recording(options)` is the same as an Effect, to fork in your own runtime.
 *
 * @see ../record-dom — the recorder, and everything it never sends
 * @see ../handler — the server's half
 */
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Predicate from 'effect/Predicate'

import { not_recorded, tab_now } from '../gate'
import type { RecordOptions } from '../record-dom/shapes'
import {
  DEFAULT_COOKIE,
  DEFAULT_ENDPOINT,
  DOM_MASK,
  ReplayGate,
  ReplayMask,
  ReplayPages,
  ReplayTags,
  ReplayTransport,
} from '../seams'

export { DEFAULT_COOKIE, DEFAULT_ENDPOINT } from '../seams'

/** A pattern no path matches: no page is private unless you say so. */
const NO_PAGE = /(?!)/

/** The recorder's chunk did not load: offline, or a build gone since the page came. */
// @effect-diagnostics-next-line preferSchemaTaggedError:off Schema is 14.9 kB gzipped of a guest's page; this chunk carries none (test/browser.test.ts)
export class ErrorReplayLoad extends Data.TaggedError('ErrorReplayLoad')<{
  // effect-allow(no-unknown): whatever the browser threw, carried to the log and never read
  readonly cause: unknown
}> {}

/** What `record` can be told; every part has a default (`RecordOptions`, `../record-dom/shapes.ts`). */
export type TRecordOptions = typeof RecordOptions.Type

/**
 * Record this page for as long as it lives, as an Effect that never fails: a tab the gate turns
 * away is done at once, and fetches nothing. On a server (no `document`) it does nothing.
 */
export const recording = Effect.fn('replay.browser.record')(function* (options: TRecordOptions = {}) {
  // A server's global has no `document`, whatever its types say.
  if (Predicate.isNullish(globalThis.document)) return
  const rules = { cookie: options.cookie ?? DEFAULT_COOKIE, private: options.private ?? NO_PAGE }
  const refused = not_recorded(tab_now(), rules)
  if (Predicate.isNotNull(refused)) return yield* Effect.annotateCurrentSpan({ 'replay.not_recorded': refused })
  const seams = Layer.mergeAll(
    ReplayGate.layer({ cookie: rules.cookie }),
    ReplayPages.layer({ private: rules.private }),
    ReplayTransport.layer(options.endpoint ?? DEFAULT_ENDPOINT),
  )
  const mask = { ...DOM_MASK, personal: options.mask ?? DOM_MASK.personal, blocked: options.block ?? DOM_MASK.blocked }
  const { build, tags } = options
  // The recorder's own chunk, fetched only now: a tab turned away above never loads it.
  yield* Effect.tryPromise({
    try: () => import('../record-dom'),
    catch: (cause) => new ErrorReplayLoad({ cause }),
  }).pipe(
    Effect.flatMap(({ record_page }) => record_page(Predicate.isUndefined(build) ? {} : { build })),
    Effect.catch((error) => Effect.logWarning('replay: this page is not recorded', error)),
    // @effect-diagnostics-next-line strictEffectProvide:off the entry point of a page with no Effect of its own: the one place its seams are provided
    Effect.provide(seams),
    Effect.provideService(ReplayMask, mask),
    Effect.provideService(ReplayTags, { now: Predicate.isFunction(tags) ? tags : () => tags ?? {} }),
  )
})

/**
 * Record this page, with no Effect of your own: `record()` and it is done. The answer stops it.
 */
export const record = (options: TRecordOptions = {}): (() => void) => {
  // effect-allow(no-run): the edge — record() is how a page without Effect starts the recorder, its one run
  const fiber = Effect.runFork(recording(options))
  return () => fiber.interruptUnsafe()
}
