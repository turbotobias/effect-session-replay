/** What the recorders say at most so often: run by `./throttle.machine.ts`. No Effect: a visitor's page loads it with its recorder. */
import { start } from '../host'
import { Throttle, type Event } from './throttle.written'
import type { TLater } from './watch'

/** `then` at most every `ms`, and once more after the last call, for where it came to rest. */
export const throttled = (now: () => number, later: TLater, ms: number, then: () => void): (() => void) => {
  const called: Event = { _tag: 'Called', ms }
  const { send } = start(Throttle, { start: { _tag: 'Quiet', from: Number.NEGATIVE_INFINITY }, now, later, tell: then })
  return () => void send(called)
}
