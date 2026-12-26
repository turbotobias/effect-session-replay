/** Did the page do anything after a tap? Watched until it changes, for so long at most. Written out as `./reaction.written.ts`. */
import { add, EpochMs, Machine } from '@turbotobias/interlock'
import * as Schema from 'effect/Schema'

export const Reaction = Machine.make({
  name: 'Reaction',
  states: {
    /** Not watched: no tap yet, or the page did nothing all the while. */
    Still: {},
    /** A tap came: a change of the page before `until` is its answer. */
    Watched: { until: EpochMs },
    /** The page changed. */
    Changed: {},
  },
  events: { Tapped: { ms: Schema.Int.check(Schema.isGreaterThan(0)) }, Changed: {}, Stop: {} },
  commands: { Unanswered: {} },
  work: { watch: { until: EpochMs } },
}).handle({
  '*': {
    Tapped: ({ event, now, to }) => to.Watched({ until: add(now, event.ms) }),
    Stop: ({ to }) => to.Still(),
  },
  Still: { else: 'ignore' },
  Watched: {
    Changed: ({ to }) => to.Changed(),
    due: ({ state, at, to }) => at(state.until, to.Still().tell.Unanswered()),
    // Of this tap: what the page did before it is no answer.
    run: ({ state, run }) => run.watch({ until: state.until }),
    else: 'ignore',
  },
  Changed: { else: 'ignore' },
})
