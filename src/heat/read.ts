/**
 * A page's heatmap read whole: an answer at a time, each added to the last and told as it lands, so a month's map is
 * on the screen at its first answer and says how many visits it is of.
 *
 * ```ts
 * yield* heat_read((cursor) => client.heat.sum({ query: { path, since, until, cursor } }), (read) => drawn(read))
 * ```
 */
import * as Effect from 'effect/Effect'
import * as Predicate from 'effect/Predicate'

import type { THeatAnswer } from './api'
import type { THeat } from './shape'
import { HEAT_NONE, heat_sum } from './sum'

/** The answers one map asks for, at most: some forty visits each. */
export const HEAT_ANSWERS = 25

/** A map as far as it is read: of how many visits, how many could not be, and whether there is more to come. */
// effect-allow(prefer-schema): summed from answers already decoded, and drawn: never kept nor sent
export type THeatRead = { readonly heat: THeat; readonly visits: number; readonly unread: number; readonly more: boolean }

/** Nothing read yet. */
export const HEAT_UNREAD: THeatRead = { heat: HEAT_NONE, visits: 0, unread: 0, more: true }

/** One more answer on what was read: `more` while it has somewhere to go on from. */
export const heat_read_on = (was: THeatRead, answer: THeatAnswer): THeatRead => ({
  heat: heat_sum([was.heat, answer.heat]),
  visits: was.visits + answer.visits,
  unread: was.unread + answer.unread,
  more: Predicate.isNotNull(answer.cursor),
})

/** Ask until there is no more, or {@link HEAT_ANSWERS} are read; `told` hears of every one. It ends as `ask` fails. */
export const heat_read = Effect.fn('replay.heat.whole')(function* <E, R, R2>(
  ask: (cursor: string | null) => Effect.Effect<THeatAnswer, E, R>,
  told: (read: THeatRead) => Effect.Effect<void, never, R2>,
) {
  const on = Effect.fnUntraced(function* (was: THeatRead, cursor: string | null, asked: number): Effect.fn.Return<THeatRead, E, R | R2> {
    const answer = yield* ask(cursor)
    const all = heat_read_on(was, answer)
    const read = asked < HEAT_ANSWERS ? all : { ...all, more: false }
    yield* told(read)
    return read.more ? yield* on(read, answer.cursor, asked + 1) : read
  })
  const read = yield* on(HEAT_UNREAD, null, 1)
  yield* Effect.annotateCurrentSpan({ 'replay.visits': read.visits, 'replay.unread': read.unread })
  return read
})
