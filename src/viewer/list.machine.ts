/**
 * The viewer's list of visits: asked for from the newest, and then a page at a time. What comes next belongs to the list
 * it is the rest of: asked for once, and not heard once another list is. Written out as `./list.written.ts`.
 */
import { Machine, not } from '@turbotobias/interlock'
import * as Schema from 'effect/Schema'

/** The rows so far, and where the list goes on from. */
const Rest = { had: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)), cursor: Schema.NonEmptyString }

export const List = Machine.make({
  name: 'List',
  states: {
    Unasked: {},
    /** Asked for from its start; the rows there were stay until it is answered. `turn` tells it from the ask before it. */
    Asking: { turn: Schema.Boolean },
    /** Every one of them listed. */
    Whole: {},
    Partly: Rest,
    /** The next page asked for. */
    Reading: Rest,
    Denied: {},
  },
  events: { Ask: {}, More: {}, All: {}, Some: Rest, Broke: {} },
  work: { list: { turn: Schema.Boolean }, more: Rest },
}).handle({
  '*': { Ask: ({ to }) => to.Asking({ turn: false }) },
  Unasked: { else: 'ignore' },
  Asking: {
    Ask: ({ state, to }) => to.Asking({ turn: not(state.turn) }),
    All: ({ to }) => to.Whole(),
    Some: ({ event, to }) => to.Partly({ had: event.had, cursor: event.cursor }),
    Broke: ({ to }) => to.Denied(),
    run: ({ state, run }) => run.list({ turn: state.turn }),
    else: 'ignore',
  },
  Whole: { else: 'ignore' },
  Partly: { More: ({ state, to }) => to.Reading({ had: state.had, cursor: state.cursor }), else: 'ignore' },
  Reading: {
    All: ({ to }) => to.Whole(),
    Some: ({ event, to }) => to.Partly({ had: event.had, cursor: event.cursor }),
    // Offered again: the rows there are stay.
    Broke: ({ state, to }) => to.Partly({ had: state.had, cursor: state.cursor }),
    run: ({ state, run }) => run.more({ had: state.had, cursor: state.cursor }),
    else: 'ignore',
  },
  Denied: { else: 'ignore' },
})
