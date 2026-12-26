/** What the recorders say once it has rested, or once enough has gathered: run by `./rest.machine.ts`. No Effect: a visitor's page loads it with its recorder. */
import { start } from '../host'
import { Rest, type Event } from './rest.written'
import type { TLater } from './watch'

const resting = (later: TLater, then: () => void) => start(Rest, { start: { _tag: 'Quiet' }, now: later.now ?? Date.now, later, tell: then })

/** `then`, once `ms` have passed since the last call: a window still being resized is not said yet. */
export const rested = (later: TLater, ms: number, then: () => void): (() => void) => {
  const { send } = resting(later, then)
  const called: Event = { _tag: 'PutOff', ms }
  return () => void send(called)
}

/** `then`, `ms` after the first call since it last ran: a pointer's moves go together. A call while one waits costs a look at the state. */
export const gathered = (later: TLater, ms: number, then: () => void): (() => void) => {
  const rest = resting(later, then)
  const called: Event = { _tag: 'Called', ms }
  return () => {
    if (rest.state._tag === 'Quiet') rest.send(called)
  }
}
