/**
 * One finger on the screen of an iPhone app, from where it comes down to where it goes: what a replay may be told of it. Each
 * window hears its own. Written out as `../Sources/SessionReplay/Press.swift`, which `Watch.swift` steps, on the touches' own clock.
 */
import { all, EpochMs, lt, Machine, sub } from '@turbotobias/interlock'
import * as Schema from 'effect/Schema'

const at = { x: Schema.Int, y: Schema.Int }

export const Press = Machine.make({
  name: 'Press',
  constants: {
    /** Down for longer than this, and it is no tap. */
    TAP_MS: 600,
  },
  states: {
    Up: {},
    /** It came down where nothing may be known: nothing is said of it to its end, for what it touched may be gone by then. */
    Hidden: {},
    /** Down where it came, and maybe a tap. */
    Down: { ...at, since: EpochMs },
    /** It went too far to be a tap, and was last said to be here. */
    Dragged: at,
  },
  events: {
    Came: at,
    /** One came down where nothing may be known. */
    Kept: {},
    /** It went further than a tap does. */
    Strayed: {},
    Moved: at,
    /** `whole`: it was lifted, and not taken over by the system. */
    Gone: { whole: Schema.Boolean },
    /** Nobody hears of it any more. */
    Lost: {},
  },
  commands: { Start: at, End: at, Tap: at },
}).handle({
  '*': {
    Came: ({ event, now, to }) => to.Down({ ...event, since: now }).tell.Start({ ...event }),
    Kept: ({ to }) => to.Hidden(),
    Lost: ({ to }) => to.Up(),
  },
  Up: { else: 'ignore' },
  Hidden: { Gone: ({ to }) => to.Up(), else: 'ignore' },
  Down: {
    Strayed: ({ state, to }) => to.Dragged({ x: state.x, y: state.y }),
    Gone: ({ state, event, now, k, to, when }) =>
      when(
        all(event.whole, lt(sub(now, state.since), k.TAP_MS)),
        to.Up().tell.End({ x: state.x, y: state.y }).tell.Tap({ x: state.x, y: state.y }),
        to.Up().tell.End({ x: state.x, y: state.y }),
      ),
    else: 'ignore',
  },
  Dragged: {
    Moved: ({ event, to }) => to.Dragged({ ...event }),
    Gone: ({ state, to }) => to.Up().tell.End({ ...state }),
    else: 'ignore',
  },
})
