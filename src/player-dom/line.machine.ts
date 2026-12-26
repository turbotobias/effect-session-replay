/** What a player is doing, and from when: where it is on its visit's line comes of it (`./line.ts`). Written out as `./line.written.ts`. */
import { add, Machine, mul, sub } from '@turbotobias/interlock'
import type { Expr } from '@turbotobias/interlock/Expr'
import * as Schema from 'effect/Schema'

/** A moment of the visit, or of the clock the player was built on: in ms, and parts of one. */
const Moment = Schema.Finite
/** How many times as fast as it happened. */
const Rate = Schema.Finite.check(Schema.isGreaterThan(0))
/** On from the moment `from` of the visit, since the clock said `since`. Its speed is what it plays at, or will. */
const Moving = { from: Moment, since: Moment, rate: Rate }

/** Where one that moves is, `now`: playing, as fast as it is asked to; following, as it happens. */
const played = (from: Expr<number>, since: Expr<number>, rate: Expr<number>, now: Expr<number>) => add(from, mul(sub(now, since), rate))
const followed = (from: Expr<number>, since: Expr<number>, now: Expr<number>) => add(from, sub(now, since))

export const Line = Machine.make({
  name: 'Line',
  states: {
    /** It stands at one moment. */
    Still: { at: Moment, rate: Rate },
    Playing: Moving,
    /** It follows the visit as it comes. */
    Live: Moving,
    /** It follows, and its last frame failed: on from the next event. */
    Stuck: Moving,
    /** It was let go: nothing moves it any more. */
    Gone: { at: Moment },
  },
  events: {
    Play: { at: Moment },
    Stop: { at: Moment },
    Follow: { from: Moment },
    Pace: { rate: Rate },
    /** Over a quiet stretch. */
    Pass: { at: Moment },
    /** The visit's last moment is drawn. */
    End: { at: Moment },
    /** There is more of the visit. */
    Came: {},
    /** A frame failed. */
    Broke: {},
    Destroy: {},
  },
  commands: { Finish: {} },
  /** Drawn frame after frame. */
  work: { frames: {} },
}).handle({
  Still: {
    Play: ({ state, event, now, to }) => to.Playing({ from: event.at, since: now, rate: state.rate }),
    Stop: ({ state, event, to }) => to.Still({ at: event.at, rate: state.rate }),
    Follow: ({ state, event, now, to }) => to.Live({ from: event.from, since: now, rate: state.rate }),
    Pace: ({ state, event, to }) => to.Still({ at: state.at, rate: event.rate }),
    Destroy: ({ state, to }) => to.Gone({ at: state.at }),
    else: 'ignore',
  },
  Playing: {
    Play: ({ state, event, now, to }) => to.Playing({ from: event.at, since: now, rate: state.rate }),
    Stop: ({ state, event, to }) => to.Still({ at: event.at, rate: state.rate }),
    Follow: ({ state, event, now, to }) => to.Live({ from: event.from, since: now, rate: state.rate }),
    Pace: ({ state, event, now, to }) => to.Playing({ from: played(state.from, state.since, state.rate, now), since: now, rate: event.rate }),
    Pass: ({ state, event, now, to }) => to.Playing({ from: event.at, since: now, rate: state.rate }),
    End: ({ state, event, to }) => to.Still({ at: event.at, rate: state.rate }).tell.Finish(),
    Broke: ({ state, now, to }) => to.Still({ at: played(state.from, state.since, state.rate, now), rate: state.rate }),
    Destroy: ({ state, now, to }) => to.Gone({ at: played(state.from, state.since, state.rate, now) }),
    run: ({ run }) => run.frames(),
    else: 'ignore',
  },
  Live: {
    Play: ({ state, event, now, to }) => to.Playing({ from: event.at, since: now, rate: state.rate }),
    Stop: ({ state, event, to }) => to.Still({ at: event.at, rate: state.rate }),
    Follow: ({ state, event, now, to }) => to.Live({ from: event.from, since: now, rate: state.rate }),
    Pace: ({ state, event, to }) => to.Live({ ...state, rate: event.rate }),
    Broke: ({ state, to }) => to.Stuck({ ...state }),
    Destroy: ({ state, now, to }) => to.Gone({ at: followed(state.from, state.since, now) }),
    run: ({ run }) => run.frames(),
    else: 'ignore',
  },
  Stuck: {
    Play: ({ state, event, now, to }) => to.Playing({ from: event.at, since: now, rate: state.rate }),
    Stop: ({ state, event, to }) => to.Still({ at: event.at, rate: state.rate }),
    Follow: ({ state, event, now, to }) => to.Live({ from: event.from, since: now, rate: state.rate }),
    Pace: ({ state, event, to }) => to.Stuck({ ...state, rate: event.rate }),
    Came: ({ state, to }) => to.Live({ ...state }),
    Destroy: ({ state, now, to }) => to.Gone({ at: followed(state.from, state.since, now) }),
    else: 'ignore',
  },
  Gone: { else: 'ignore' },
})
