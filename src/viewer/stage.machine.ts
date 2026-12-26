/**
 * What the viewer's stage holds: nothing yet, a wait for the newest visit there is, or one visit, from its reading to its
 * playing, on its own time or as it happens. Only a visit on the stage has a name, so only that one can be forgotten.
 * Written out as `./stage.written.ts`.
 */
import { add, EpochMs, eq, Machine } from '@turbotobias/interlock'
import * as Schema from 'effect/Schema'

const Name = Schema.NonEmptyString

export const Stage = Machine.make({
  name: 'Stage',
  constants: {
    /** How long after there was no visit to follow it is asked for again. */
    AGAIN_MS: 1_500,
  },
  states: {
    Empty: {},
    /** The newest visit asked for, to be followed. */
    Seeking: {},
    /** There was none, or no answer: asked for again at `until`. */
    Waiting: { until: EpochMs },
    /** The visit to follow is known: the list is asked again first, so that its row is there to be marked. */
    Coming: { name: Name },
    Loading: { name: Name, follows: Schema.Boolean },
    /** Played on its own time, from its start. */
    Playing: { name: Name },
    /** Followed, at its newest moment. */
    Live: { name: Name },
    /** Followed, and played from somewhere else by hand. */
    Steered: { name: Name },
    /** Read, and nothing of it to play. */
    Blank: { name: Name },
    Forgotten: {},
  },
  events: {
    Open: { name: Name },
    Follow: { name: Name },
    FollowNewest: {},
    /** What came of asking for the newest. */
    Found: { name: Name },
    Nobody: {},
    /** The list is drawn again. */
    Listed: {},
    /** What came of reading the visit: something to play, or nothing. */
    Read: {},
    Unread: {},
    /** Play, the range or a moment used by hand. */
    Steer: {},
    /** To its newest moment: Live pressed, or the first of it came. */
    ToEdge: {},
    /** This visit is forgotten, whatever is on the stage by now. */
    Gone: { name: Name },
  },
  commands: {
    Say: { said: Schema.Literals(['waiting', 'forgotten']) },
    Opened: { name: Name },
    /** No visit is on the stage any more. */
    Closed: {},
    /** What was asked for is on the stage, or never will be. */
    Rested: {},
    /** Play from its newest moment. */
    Edge: {},
  },
  work: {
    seek: {},
    relist: {},
    read: { name: Name, follows: Schema.Boolean },
    play: { name: Name, follows: Schema.Boolean },
  },
}).handle({
  '*': {
    Open: ({ event, to }) => to.Loading({ name: event.name, follows: false }).tell.Opened({ name: event.name }),
    Follow: ({ event, to }) => to.Coming({ name: event.name }).tell.Say({ said: 'waiting' }).tell.Closed(),
    FollowNewest: ({ to }) => to.Seeking().tell.Say({ said: 'waiting' }).tell.Closed(),
  },
  Empty: { else: 'ignore' },
  Seeking: {
    Found: ({ event, to }) => to.Coming({ name: event.name }),
    Nobody: ({ now, k, to }) => to.Waiting({ until: add(now, k.AGAIN_MS) }),
    run: ({ run }) => run.seek(),
    else: 'ignore',
  },
  Waiting: { due: ({ state, at, to }) => at(state.until, to.Seeking()), else: 'ignore' },
  Coming: {
    Listed: ({ state, to }) => to.Loading({ name: state.name, follows: true }).tell.Opened({ name: state.name }),
    run: ({ run }) => run.relist(),
    else: 'ignore',
  },
  Loading: {
    Read: ({ state, to, when }) => when(state.follows, to.Live({ name: state.name }), to.Playing({ name: state.name })).tell.Rested(),
    Unread: ({ state, to }) => to.Blank({ name: state.name }).tell.Rested(),
    Gone: ({ state, event, to, when, stay }) =>
      when(eq(state.name, event.name), to.Forgotten().tell.Say({ said: 'forgotten' }).tell.Closed().tell.Rested(), stay),
    run: ({ state, run }) => run.read({ name: state.name, follows: state.follows }),
    else: 'ignore',
  },
  Playing: {
    Gone: ({ state, event, to, when, stay }) =>
      when(eq(state.name, event.name), to.Forgotten().tell.Say({ said: 'forgotten' }).tell.Closed().tell.Rested(), stay),
    run: ({ state, run }) => run.play({ name: state.name, follows: false }),
    else: 'ignore',
  },
  Live: {
    Steer: ({ state, to }) => to.Steered({ name: state.name }),
    ToEdge: ({ stay }) => stay.tell.Edge(),
    Gone: ({ state, event, to, when, stay }) =>
      when(eq(state.name, event.name), to.Forgotten().tell.Say({ said: 'forgotten' }).tell.Closed().tell.Rested(), stay),
    run: ({ state, run }) => run.play({ name: state.name, follows: true }),
    else: 'ignore',
  },
  Steered: {
    ToEdge: ({ state, to }) => to.Live({ name: state.name }).tell.Edge(),
    Gone: ({ state, event, to, when, stay }) =>
      when(eq(state.name, event.name), to.Forgotten().tell.Say({ said: 'forgotten' }).tell.Closed().tell.Rested(), stay),
    run: ({ state, run }) => run.play({ name: state.name, follows: true }),
    else: 'ignore',
  },
  Blank: {
    Gone: ({ state, event, to, when, stay }) =>
      when(eq(state.name, event.name), to.Forgotten().tell.Say({ said: 'forgotten' }).tell.Closed().tell.Rested(), stay),
    else: 'ignore',
  },
  Forgotten: { else: 'ignore' },
})
