// Written by @turbotobias/nononono from Film: change the machine, not this file.

export const EVERY_MS = 250
export const HELD_MS = 2000
export const IDLE_MS = 5000
export const FAILS_MOST = 3

export type State =
  | { readonly _tag: 'Blank' }
  | { readonly _tag: 'Filming'; readonly until: number; readonly fresh: boolean; readonly left: number; readonly fails: number }
  | { readonly _tag: 'Resting'; readonly until: number; readonly fails: number }
  | { readonly _tag: 'Still'; readonly fails: number }
  | { readonly _tag: 'Never' }

export type Event =
  | { readonly _tag: 'Copied'; readonly left: number }
  | { readonly _tag: 'Anew'; readonly left: number }
  | { readonly _tag: 'Unseen' }
  | { readonly _tag: 'Behind' }
  | { readonly _tag: 'Away' }
  | { readonly _tag: 'Refused' }
  | { readonly _tag: 'Came' }
  | { readonly _tag: 'Broke' }
  | { readonly _tag: 'TakenBack' }

export type Command =
  | { readonly _tag: 'Give' }
  | { readonly _tag: 'LetGo' }

export type Refusal = never

export type Work = never

export interface Told {
  readonly tell: (command: Command) => void
  readonly refuse: (refusal: Refusal) => void
}

type In<T extends State['_tag']> = Extract<State, { readonly _tag: T }>

const kept_Filming = (was: In<'Filming'>, made: In<'Filming'>): State =>
  was.until === made.until &&
  was.fresh === made.fresh &&
  was.left === made.left &&
  was.fails === made.fails
    ? was
    : made

const kept_Resting = (was: In<'Resting'>, made: In<'Resting'>): State =>
  was.until === made.until &&
  was.fails === made.fails
    ? was
    : made

const soon = (state: State): number => {
  switch (state._tag) {
    case 'Filming':
      return state.until
    case 'Resting':
      return state.until
    default:
      return Number.POSITIVE_INFINITY
  }
}

const fire = (state: State, now: number, sink: Told): State => {
  switch (state._tag) {
    case 'Filming': {
      if (state.fresh) {
        sink.tell({ _tag: 'Give' })
        return kept_Filming(state, { _tag: 'Filming', until: now + EVERY_MS, fresh: false, left: state.left, fails: state.fails })
      }
      if (state.left > 0) {
        sink.tell({ _tag: 'Give' })
        return kept_Filming(state, { _tag: 'Filming', until: now + EVERY_MS, fresh: false, left: state.left - 1, fails: state.fails })
      }
      return { _tag: 'Resting', until: now + IDLE_MS, fails: state.fails }
    }
    case 'Resting': {
      sink.tell({ _tag: 'LetGo' })
      return { _tag: 'Still', fails: state.fails }
    }
    default:
      return state
  }
}

const wake = (from: State, now: number, sink: Told): State => {
  let state = from
  for (let turn = 0; turn < 64 && soon(state) <= now; turn++) state = fire(state, now, sink)
  return state
}

const on = (state: State, event: Event, now: number, sink: Told): State => {
  switch (state._tag) {
    case 'Blank':
      switch (event._tag) {
        case 'Copied': {
          sink.tell({ _tag: 'Give' })
          return { _tag: 'Filming', until: now + EVERY_MS, fresh: false, left: event.left, fails: 0 }
        }
        case 'Anew': {
          sink.tell({ _tag: 'Give' })
          return { _tag: 'Filming', until: now + EVERY_MS, fresh: false, left: event.left, fails: 0 }
        }
        case 'Refused': {
          return { _tag: 'Never' }
        }
        default:
          return state
      }
    case 'Filming':
      switch (event._tag) {
        case 'Copied': {
          return kept_Filming(state, { _tag: 'Filming', until: state.until, fresh: true, left: event.left, fails: state.fails })
        }
        case 'Anew': {
          sink.tell({ _tag: 'LetGo' })
          return kept_Filming(state, { _tag: 'Filming', until: state.until, fresh: true, left: event.left, fails: state.fails })
        }
        case 'Unseen': {
          return kept_Filming(state, { _tag: 'Filming', until: now + HELD_MS, fresh: state.fresh, left: state.left, fails: state.fails })
        }
        case 'Behind': {
          return kept_Filming(state, { _tag: 'Filming', until: state.until, fresh: true, left: state.left, fails: state.fails })
        }
        case 'Away': {
          sink.tell({ _tag: 'LetGo' })
          return { _tag: 'Still', fails: state.fails }
        }
        case 'Refused': {
          sink.tell({ _tag: 'LetGo' })
          return { _tag: 'Never' }
        }
        case 'Came': {
          return kept_Filming(state, { _tag: 'Filming', until: state.until, fresh: state.fresh, left: state.left, fails: 0 })
        }
        case 'Broke': {
          if ((state.fails + 1) >= FAILS_MOST) {
            sink.tell({ _tag: 'LetGo' })
            return { _tag: 'Never' }
          }
          sink.tell({ _tag: 'LetGo' })
          return kept_Filming(state, { _tag: 'Filming', until: state.until, fresh: true, left: state.left, fails: state.fails + 1 })
        }
        case 'TakenBack': {
          sink.tell({ _tag: 'LetGo' })
          return state
        }
        default:
          return state
      }
    case 'Resting':
      switch (event._tag) {
        case 'Copied': {
          sink.tell({ _tag: 'Give' })
          return { _tag: 'Filming', until: now + EVERY_MS, fresh: false, left: event.left, fails: state.fails }
        }
        case 'Anew': {
          sink.tell({ _tag: 'LetGo' })
          sink.tell({ _tag: 'Give' })
          return { _tag: 'Filming', until: now + EVERY_MS, fresh: false, left: event.left, fails: state.fails }
        }
        case 'Came': {
          return kept_Resting(state, { _tag: 'Resting', until: state.until, fails: 0 })
        }
        case 'Broke': {
          if ((state.fails + 1) >= FAILS_MOST) {
            sink.tell({ _tag: 'LetGo' })
            return { _tag: 'Never' }
          }
          sink.tell({ _tag: 'LetGo' })
          return { _tag: 'Still', fails: state.fails + 1 }
        }
        case 'TakenBack': {
          sink.tell({ _tag: 'LetGo' })
          return { _tag: 'Still', fails: state.fails }
        }
        default:
          return state
      }
    case 'Still':
      switch (event._tag) {
        case 'Copied': {
          sink.tell({ _tag: 'Give' })
          return { _tag: 'Filming', until: now + EVERY_MS, fresh: false, left: event.left, fails: state.fails }
        }
        case 'Anew': {
          sink.tell({ _tag: 'Give' })
          return { _tag: 'Filming', until: now + EVERY_MS, fresh: false, left: event.left, fails: state.fails }
        }
        default:
          return state
      }
    default:
      return state
  }
}

export const Film = {
  step: (state: State, event: Event, now: number, sink: Told): State => on(wake(state, now, sink), event, now, sink),
  on,
  wake,
  soon,
}
