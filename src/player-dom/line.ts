/** Where a player is on its visit's line, by what it is doing (`./line.machine.ts`). */
import type { State } from './line.written'

/** The moment of the visit it is at, when its clock says `now`. Asked each frame. */
export const head_of = (state: State, now: number): number => {
  switch (state._tag) {
    case 'Still':
    case 'Gone':
      return state.at
    case 'Playing':
      return state.from + (now - state.since) * state.rate
    // As it happens, at whatever speed it plays.
    case 'Live':
    case 'Stuck':
      return state.from + (now - state.since)
  }
}
