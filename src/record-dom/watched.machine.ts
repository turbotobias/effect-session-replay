/**
 * Which visit a page records, and what may be sent of it: nothing before a person is seen, nothing of a page the
 * product calls private, nothing after the Worker called it over. Written out as `./watched.written.ts`; the visit, what it gathers and the page watched are
 * `./engine.ts`'s.
 */
import { add, EpochMs, eq, is_none, Machine, none, some } from '@turbotobias/interlock'
import * as Schema from 'effect/Schema'

/** A visit's id. */
const Id = Schema.String

export const Watched = Machine.make({
  name: 'Watched',
  states: {
    /** The page records no visit now. */
    None: {},
    /** Recorded and held here: nobody has been seen to be a person yet. */
    Held: { visit: Id },
    /** A person's: what it gathers goes at `goes`, set by the first of it. */
    Proved: { visit: Id, goes: Schema.Option(EpochMs) },
    /** A script turned to a private page: still watched, so that leaving it is seen, and nothing of it is gathered. */
    Private: { visit: Id },
    /** The Worker called this visit over: this page never records it again, another it may. */
    Over: { visit: Id },
    /** Recording has ended for this page. */
    Closed: {},
  },
  events: {
    /** The visit to record from now on, the one before it ended; `proved`: a person was seen on a page of it before this one. */
    Named: { visit: Id, proved: Schema.Boolean },
    Touched: {},
    /** The first of what goes in the next chunk, `ms` from now. */
    Gathered: { ms: Schema.Int.check(Schema.isGreaterThan(0)) },
    /** The page they are on now is private. */
    Turned: {},
    /** No longer to be recorded: not shared now, too long, or held too long; or a private page left, for the next to begin again. */
    Ended: {},
    CalledOver: { visit: Id },
    Close: {},
  },
  commands: { Prove: {}, Flush: {} },
  work: {
    /** The page watched, for one visit: its picture, then its changes. */
    watch: { visit: Id },
    /** A person's first touch listened for. */
    hear: {},
  },
}).handle({
  '*': { Close: ({ to }) => to.Closed() },
  None: {
    Named: ({ event, to, when }) => when(event.proved, to.Proved({ visit: event.visit, goes: none }), to.Held({ visit: event.visit })),
    else: 'ignore',
  },
  Held: {
    Touched: ({ state, to }) => to.Proved({ visit: state.visit, goes: none }).tell.Prove(),
    Turned: ({ state, to }) => to.Private({ visit: state.visit }),
    Ended: ({ to }) => to.None(),
    run: ({ state, run }) => [run.watch({ visit: state.visit }), run.hear()],
    else: 'ignore',
  },
  Proved: {
    Gathered: ({ state, event, now, to, when, stay }) =>
      when(is_none(state.goes), to.Proved({ visit: state.visit, goes: some(add(now, event.ms)) }), stay),
    Turned: ({ state, to }) => to.Private({ visit: state.visit }),
    Ended: ({ to }) => to.None(),
    CalledOver: ({ state, event, to, when, stay }) => when(eq(event.visit, state.visit), to.Over({ visit: state.visit }), stay),
    due: ({ state, at, to }) => at(state.goes, to.Proved({ visit: state.visit, goes: none }).tell.Flush()),
    run: ({ state, run }) => run.watch({ visit: state.visit }),
    else: 'ignore',
  },
  Private: {
    Ended: ({ to }) => to.None(),
    CalledOver: ({ state, event, to, when, stay }) => when(eq(event.visit, state.visit), to.Over({ visit: state.visit }), stay),
    run: ({ state, run }) => run.watch({ visit: state.visit }),
    else: 'ignore',
  },
  Over: {
    Named: ({ state, event, to, when, stay }) =>
      when(
        eq(event.visit, state.visit),
        stay,
        when(event.proved, to.Proved({ visit: event.visit, goes: none }), to.Held({ visit: event.visit })),
      ),
    else: 'ignore',
  },
  Closed: { Close: ({ stay }) => stay, else: 'ignore' },
})
