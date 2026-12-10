/**
 * Session replay on a page, in one line and with no Effect of your own (v0.7.0):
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
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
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

/** What `record` can be told; every part has a default (`RecordOptions`, `../record-dom/shapes.ts`). */
export type TRecordOptions = typeof RecordOptions.Type

/**
 * Record this page for as long as it lives, as an Effect that never fails: a tab the gate turns
 * away is done at once, and fetches nothing. On a server (no `document`) it does nothing.
 */
export const recording = Effect.fn('replay.browser.recording')(function* (options: TRecordOptions = {}) {
  // A server's global has no `document`; its types say every global has one.
  if (Option.isNone(Option.fromNullishOr(globalThis.document))) return
  const rules = { cookie: options.cookie ?? DEFAULT_COOKIE, private: options.private ?? NO_PAGE }
  const refused = Option.fromNullishOr(not_recorded(tab_now(), rules))
  if (Option.isSome(refused)) {
    yield* Effect.annotateCurrentSpan({ 'replay.not_recorded': refused.value })
    return
  }
  const seams = Layer.mergeAll(
    ReplayGate.layer({ cookie: rules.cookie }),
    ReplayPages.layer({ private: rules.private }),
    ReplayTransport.layer(options.endpoint ?? DEFAULT_ENDPOINT),
  )
  const mask = { ...DOM_MASK, personal: options.mask ?? DOM_MASK.personal, blocked: options.block ?? DOM_MASK.blocked }
  const tags = options.tags
  // The recorder's own chunk, fetched only now: a tab turned away above never loads it.
  const { record_page } = yield* Effect.promise(() => import('../record-dom'))
  const build = Option.match(Option.fromNullishOr(options.build), { onNone: () => ({}), onSome: (named) => ({ build: named }) })
  return yield* record_page(build).pipe(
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
