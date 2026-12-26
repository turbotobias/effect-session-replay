/**
 * A page's marks, from its first to its last: recorded, ended by their time or by their page, or left to another
 * page. Written out as `./marking.written.ts`; the marks, the visit and its tally are `./engine.ts`'s.
 */
import { add, EpochMs, is_none, Machine, none, some } from '@turbotobias/interlock'
import * as Schema from 'effect/Schema'

export const Marking = Machine.make({
  name: 'Marking',
  states: {
    /** Marks are kept; what is gathered goes at `looks`, set by the first of it. */
    Recording: { looks: Schema.Option(EpochMs) },
    /** The last marks are made and go: nothing they do ends it again. */
    Ending: {},
    /** Nothing more is marked, sent or kept. */
    Stopped: {},
  },
  events: {
    /** Something was marked, or waits to be: looked at in `ms`. */
    Marked: { ms: Schema.Int.check(Schema.isGreaterThan(0)) },
    Stop: {},
    Ended: {},
    /** Another page has the tab's visit now: it is not this one's to write any more. */
    Taken: {},
  },
  commands: {
    /** What they did meanwhile is marked, and the chunk goes. */
    Look: {},
    /** The last marks, and the last chunk. */
    End: {},
    /** Everything put on the page is taken off. */
    Off: {},
  },
}).handle({
  Recording: {
    Marked: ({ state, event, now, to, when, stay }) => when(is_none(state.looks), to.Recording({ looks: some(add(now, event.ms)) }), stay),
    Stop: ({ to }) => to.Ending().tell.End(),
    Taken: ({ to }) => to.Stopped().tell.Off(),
    due: ({ state, at, to }) => at(state.looks, to.Recording({ looks: none }).tell.Look()),
    else: 'ignore',
  },
  Ending: { Ended: ({ to }) => to.Stopped().tell.Off(), else: 'ignore' },
  Stopped: { else: 'ignore' },
})
