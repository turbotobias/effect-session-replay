/**
 * Did a replay draw? What each format's player can find wrong with what it
 * drew, named the same in every product, so one report and one alert serve
 * them all (v0.5.0).
 *
 * In December 2026 every Keawloon replay played white for a day and nothing
 * said so: the player drew quietly, and no check looked at what it drew. Now
 * every player checks the page it drew (`page_problem`, and each format's own:
 * `drawn_problem` in `../player-dom`, `marks_drawn_problem` in
 * `../player-marks`, `log_problem` in `../player`), tells the product
 * (`tell_drawn`, `../health`), and the product keeps the report where its
 * nightly probe reads it and alerts a person.
 *
 * Plain and Schema-free: a console's page loads it. Its shapes are Schemas (`./shape.ts`:
 * `DrawnReport`, `DrawnDocument`), read here as types alone.
 */
import * as Predicate from 'effect/Predicate'

import type { DrawnDocument, DrawnReport } from './shape'

/**
 * - `no-picture` — the visit holds nothing to draw: no full snapshot (DOM),
 *   no part of the page mounted (the log);
 * - `no-page` — the page the player drew into is gone or did not load (a
 *   frame wiped, a page that answered 404, a frame from another origin);
 * - `blank` — the page loaded and is white where the visit had something;
 * - `no-marks` — a marks visit with no mark in it;
 * - `unplaced` — marks with no page or no window to place them on;
 * - `no-log` — a log visit with no frame and no sample;
 * - `unreadable` — a chunk the player fetched did not read;
 * - `throws` — the player threw while it drew.
 */
export const REPLAY_PROBLEMS = [
  'no-picture',
  'no-page',
  'blank',
  'no-marks',
  'unplaced',
  'no-log',
  'unreadable',
  'throws',
] as const

export type TReplayProblem = (typeof REPLAY_PROBLEMS)[number]

/** Which of a product's players heard it: lower case, a few words joined by `-` (`web`, `thumb`, `app`, `admin-log`). */
export const PLAYER_NAME = /^[a-z][a-z0-9-]{0,23}$/

/** What a player tells its product: which player, and what it found. Nothing of the visit's own (`DrawnReport`). */
export type TDrawnReport = typeof DrawnReport.Type

/** As much of a drawn document as the checks read: a browser's `Document`, or a test's (`DrawnDocument`). */
export type TDrawnDocument = typeof DrawnDocument.Type

/**
 * What is wrong with a page a player drew into, if anything: none there
 * (`no-page`), or one whose body holds no element (`blank`). `status`, when
 * the player asked for the page itself, is what the site answered: 400 and
 * over is `no-page`, for a frame shows the site's own error page as though
 * it were the one.
 */
export const page_problem = (
  doc: TDrawnDocument | null | undefined,
  status?: number,
): 'no-page' | 'blank' | undefined => {
  if (Predicate.isNotUndefined(status) && status >= 400) return 'no-page'
  if (Predicate.isNullish(doc) || Predicate.isNullish(doc.documentElement)) return 'no-page'
  if (Predicate.isNull(doc.body) || doc.body.childElementCount === 0) return 'blank'
  return undefined
}
