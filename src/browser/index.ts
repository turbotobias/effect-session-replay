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
import * as Fiber from 'effect/Fiber'
import * as Layer from 'effect/Layer'

import { not_recorded, tab_now } from '../gate'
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

/** What `record` can be told; every part has a default. */
export type TRecordOptions = {
  /** Where your server mounts the replay routes, on this origin: `/api` by default (`handler`'s `endpoint`). */
  readonly endpoint?: `/${string}` | ''
  /** Pages never recorded, by path: `/^\/(account|checkout)/`. None by default. */
  readonly private?: RegExp
  /** The opt-out cookie: a browser holding `<cookie>=off` is never recorded. `replay` by default. */
  readonly cookie?: string
  /** Elements whose words are masked (a reader's details), as a CSS selector. `[data-replay-mask]` by default. */
  readonly mask?: string
  /** Elements left out entirely, sent as their size alone, as a CSS selector. `[data-replay-block]` by default. */
  readonly block?: string
  /** The build the page runs, shown on each visit: a version or a commit. */
  readonly build?: string
  /**
   * Whose visit it is, in your words, read as each chunk goes: `{ user: 'u_123', plan: 'pro' }`, or
   * a function that gives them. At most eight; shown on the visit, and the viewer finds by them.
   */
  readonly tags?: Readonly<Record<string, string>> | (() => Readonly<Record<string, string>>)
}

/**
 * Record this page for as long as it lives, as an Effect that never fails: a tab the gate turns
 * away is done at once, and fetches nothing. On a server (no `document`) it does nothing.
 */
export const recording = (options: TRecordOptions = {}): Effect.Effect<void> =>
  Effect.suspend(() => {
    if (typeof document === 'undefined') return Effect.void
    const rules = { cookie: options.cookie ?? DEFAULT_COOKIE, private: options.private ?? NO_PAGE }
    if (not_recorded(tab_now(), rules) !== null) return Effect.void
    const seams = Layer.mergeAll(
      ReplayGate.layer({ cookie: rules.cookie }),
      ReplayPages.layer({ private: rules.private }),
      ReplayTransport.layer(options.endpoint ?? DEFAULT_ENDPOINT),
    )
    const mask = { ...DOM_MASK, personal: options.mask ?? DOM_MASK.personal, blocked: options.block ?? DOM_MASK.blocked }
    const tags = options.tags
    return Effect.promise(() => import('../record-dom')).pipe(
      Effect.flatMap(({ record_page }) => record_page(options.build === undefined ? {} : { build: options.build })),
      Effect.provide(seams),
      Effect.provideService(ReplayMask, mask),
      Effect.provideService(ReplayTags, { now: typeof tags === 'function' ? tags : () => tags ?? {} }),
    )
  })

/**
 * Record this page, with no Effect of your own: `record()` and it is done. The answer stops it.
 */
export const record = (options: TRecordOptions = {}): (() => void) => {
  const fiber = Effect.runFork(recording(options))
  return () => void Effect.runFork(Fiber.interrupt(fiber))
}
