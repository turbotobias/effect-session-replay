/** A part fetched only when it is needed, and stopped whenever its page says, come or not. Written out as `./late.written.ts`. */
import { Machine } from '@turbotobias/interlock'

export const Late = Machine.make({
  name: 'Late',
  states: { Unasked: {}, Loading: {}, Running: {}, Stopped: {} },
  events: { Ask: {}, Came: {}, Stop: {} },
  commands: { Load: {}, Run: {}, End: {} },
}).handle({
  Unasked: { Ask: ({ to }) => to.Loading().tell.Load(), Stop: ({ to }) => to.Stopped(), else: 'ignore' },
  Loading: { Came: ({ to }) => to.Running().tell.Run(), Stop: ({ to }) => to.Stopped(), else: 'ignore' },
  Running: { Stop: ({ to }) => to.Stopped().tell.End(), else: 'ignore' },
  Stopped: { else: 'ignore' },
})
