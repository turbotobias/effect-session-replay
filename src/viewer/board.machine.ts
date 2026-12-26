/**
 * A board of numbers counted from the visits (`../funnel/draw.ts`, `../sources/draw.ts`): what was counted before stands
 * only while the next is counted, never once that failed. Written out as `./board.written.ts`.
 */
import { Machine, not } from '@turbotobias/interlock'
import * as Schema from 'effect/Schema'

export const Board = Machine.make({
  name: 'Board',
  states: {
    Unasked: {},
    /** What was asked for names nothing to count. */
    Unnamed: {},
    /** `had`: the numbers counted before are drawn still. `turn` tells it from the ask before it. */
    Counting: { turn: Schema.Boolean, had: Schema.Boolean },
    Counted: {},
    Failed: {},
  },
  events: {
    Count: {},
    /** There is something to name now that was not there before. */
    Named: {},
    Came: {},
    Unnamed: {},
    Broke: {},
  },
  commands: { Draw: {} },
  work: { count: { turn: Schema.Boolean } },
}).handle({
  '*': { Count: ({ to }) => to.Counting({ turn: false, had: false }).tell.Draw() },
  Unasked: { else: 'ignore' },
  Unnamed: { Named: ({ to }) => to.Counting({ turn: false, had: false }).tell.Draw(), else: 'ignore' },
  Counting: {
    Count: ({ state, to }) => to.Counting({ turn: not(state.turn), had: state.had }).tell.Draw(),
    Came: ({ to }) => to.Counted().tell.Draw(),
    Unnamed: ({ to }) => to.Unnamed().tell.Draw(),
    Broke: ({ to }) => to.Failed().tell.Draw(),
    run: ({ state, run }) => run.count({ turn: state.turn }),
    else: 'ignore',
  },
  Counted: { Count: ({ to }) => to.Counting({ turn: false, had: true }).tell.Draw(), else: 'ignore' },
  Failed: { else: 'ignore' },
})
