/**
 * A thing said at most once every `ms`, and once more after the last call for it: what a page scrolls,
 * types and is resized faster than a replay needs. Written out as `./throttle.written.ts`.
 */
import { add, EpochMs, gte, Machine } from '@turbotobias/interlock'
import * as Schema from 'effect/Schema'

const Rate = Schema.Int.check(Schema.isGreaterThan(0))

export const Throttle = Machine.make({
  name: 'Throttle',
  states: {
    /** Nothing waits to be said; the next call is, at once, from `from` on. */
    Quiet: { from: EpochMs },
    /** Called too soon: said at `until`, however often it is called before. */
    Waiting: { until: EpochMs, ms: Rate },
  },
  events: { Called: { ms: Rate } },
  commands: { Say: {} },
}).handle({
  Quiet: {
    Called: ({ state, event, now, to, when }) =>
      when(gte(now, state.from), to.Quiet({ from: add(now, event.ms) }).tell.Say(), to.Waiting({ until: state.from, ms: event.ms })),
  },
  Waiting: {
    due: ({ state, now, at, to }) => at(state.until, to.Quiet({ from: add(now, state.ms) }).tell.Say()),
    else: 'ignore',
  },
})
