/**
 * A console's player, telling its product what it found wrong with a replay
 * it drew (v0.5.0): `tell_drawn` sends the report to the product's watch wire,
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
export const tell_drawn = (path: string, report: TDrawnReport): Effect.Effect<boolean> =>
  Effect.sync(() => {
    const beacon: unknown = Reflect.get(navigator, 'sendBeacon')
    if (typeof beacon !== 'function') return false
    const body = new Blob([JSON.stringify(report)], { type: 'application/json' })
    return navigator.sendBeacon(path, body)
  }).pipe(Effect.withSpan('replay.drawn.tell', { attributes: { 'replay.player': report.player, 'replay.problem': report.problem } }))
