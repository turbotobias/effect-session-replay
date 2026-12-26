/**
 * A thing said once, a while after it was called for: `ms` after the first call, or after the last. Written out as
 * `./rest.written.ts`.
 */
import { add, EpochMs, Machine } from '@turbotobias/interlock'
import * as Schema from 'effect/Schema'

const Wait = Schema.Int.check(Schema.isGreaterThan(0))

export const Rest = Machine.make({
  name: 'Rest',
  states: {
    /** Nothing waits to be said. */
    Quiet: {},
    /** Said at `until`. */
    Waiting: { until: EpochMs },
  },
  events: {
    /** Said `ms` after this, whatever is called meanwhile. */
    Called: { ms: Wait },
    /** Said `ms` after this, unless it is called again before. */
    PutOff: { ms: Wait },
  },
  commands: { Say: {} },
}).handle({
  '*': { PutOff: ({ event, now, to }) => to.Waiting({ until: add(now, event.ms) }) },
  Quiet: { Called: ({ event, now, to }) => to.Waiting({ until: add(now, event.ms) }), else: 'ignore' },
  Waiting: { due: ({ state, at, to }) => at(state.until, to.Quiet().tell.Say()), else: 'ignore' },
})
