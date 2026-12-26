/** A canvas's film read by the browser's decoder, or not to be read. Written out as `./screen.written.ts`. */
import { Machine } from '@turbotobias/interlock'
import * as Schema from 'effect/Schema'

/** How a film is read, as one text: its codec and what its colours mean. */
const Read = { by: Schema.String }

export const Screen = Machine.make({
  name: 'Screen',
  states: {
    /** No decoder: nothing was asked for yet, or it is closed. */
    Shut: {},
    Reading: Read,
    /** What was asked for last could not be read, and that was said. */
    Failed: {},
    /** Another decoder, for what was asked for after that: it says no more until a picture has come of it. */
    Retrying: Read,
  },
  events: { Ask: Read, Drew: {}, Broke: {}, Close: {} },
  commands: { Say: {} },
  work: { decode: Read },
}).handle({
  '*': { Close: ({ to }) => to.Shut() },
  Shut: { Ask: ({ event, to }) => to.Reading({ by: event.by }), else: 'ignore' },
  Reading: {
    Ask: ({ event, to }) => to.Reading({ by: event.by }),
    Broke: ({ to }) => to.Failed().tell.Say(),
    run: ({ state, run }) => run.decode({ by: state.by }),
    else: 'ignore',
  },
  Failed: { Ask: ({ event, to }) => to.Retrying({ by: event.by }), else: 'ignore' },
  Retrying: {
    Ask: ({ event, to }) => to.Retrying({ by: event.by }),
    Drew: ({ state, to }) => to.Reading({ by: state.by }),
    Broke: ({ to }) => to.Failed(),
    run: ({ state, run }) => run.decode({ by: state.by }),
    else: 'ignore',
  },
})
