/**
 * A part of the recorder fetched late, by `./late.machine.ts`. It is in every page's first load, so it steps its
 * machine by hand: `../host.ts` holds timers and work this one has none of, and is 0.7 kB more.
 */
// effect-allow-file(no-let): the same
// @effect-diagnostics preferEffectArray:off the same
import { Late, type Command, type State } from './late.written'

/** Fetches a part once it is asked for, and has it `run` until it is stopped: one that comes after that never starts. */
export const late = <Part>(load: (come: (part: Part) => void) => void, run: (part: Part) => () => void) => {
  let state: State = { _tag: 'Unasked' }
  let begin = () => () => {}
  let end = () => {}
  const does: Readonly<Record<Command['_tag'], () => void>> = {
    Load: () =>
      load((part) => {
        begin = () => run(part)
        send('Came')
      }),
    Run: () => {
      end = begin()
      // Stopped while it began.
      if (state._tag === 'Stopped') end()
    },
    End: () => end(),
  }
  const send = (_tag: 'Ask' | 'Came' | 'Stop') => {
    const told = new Array<Command>()
    state = Late.step(state, { _tag }, 0, { tell: (command) => void told.push(command), refuse: () => {} })
    told.forEach((command) => does[command._tag]())
  }
  return { ask: () => send('Ask'), stop: () => send('Stop'), stopped: () => state._tag === 'Stopped' }
}
