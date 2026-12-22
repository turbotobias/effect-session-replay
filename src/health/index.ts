/**
 * A console's player, telling its product what it found wrong with a replay
 * it drew: `tell_drawn` sends the report to the product's watch wire,
 * `POST <watch>/replays/:name/drawn` (`drawn_route`, `../server`, and
 * `marks_drawn_route`, `../server-marks`), behind the product's own
 * `ReplayWatcher`. The store keeps it beside the replays, the Worker logs it
 * to the product's telemetry, and the nightly probe (`scripts/probe.mjs`)
 * reads how many there were and pages a person when there were any.
 *
 * Each format's check is its player's: `drawn_problem` (`../player-dom`),
 * `marks_drawn_problem` (`../player-marks`), `log_problem` (`../player`).
 * The report names the player and the problem, never anything of the visit's
 * own: the visit is the address.
 */
import * as Effect from 'effect/Effect'
import * as Predicate from 'effect/Predicate'

import type { TDrawnReport } from '../domain/drawn'

export {
  PLAYER_NAME,
  page_problem,
  REPLAY_PROBLEMS,
  type TDrawnDocument,
  type TDrawnReport,
  type TReplayProblem,
} from '../domain/drawn'

/** Where a visit's report goes, under the product's watch base: a DOM or log replay by its name, a marks visit by its id. */
export const drawn_path = (watch: string, visit: string): string =>
  `${watch}/replays/${encodeURIComponent(visit)}/drawn`

/**
 * Tell the product: a beacon, so it goes even as the console closes the
 * player, with the console's own cookies. Whether the browser took it; a
 * console tells a visit's problem once.
 */
export const tell_drawn: (path: string, report: TDrawnReport) => Effect.Effect<boolean> = Effect.fn('replay.drawn.tell')(
  function* (path: string, report: TDrawnReport) {
    yield* Effect.annotateCurrentSpan({ 'replay.player': report.player, 'replay.problem': report.problem })
    if (!Predicate.isFunction(Reflect.get(navigator, 'sendBeacon'))) return false
    // @effect-diagnostics-next-line globalJsonInEffect:off a guest's console never loads effect/Schema (test/browser.test.ts); the report is two strings
    const body = new Blob([JSON.stringify(report)], { type: 'application/json' })
    return navigator.sendBeacon(path, body)
  },
)
