// Written by @turbotobias/nononono from Watched: change the machine, not this file.

export type State =
  | { readonly _tag: 'None' }
  | { readonly _tag: 'Held'; readonly visit: string }
  | { readonly _tag: 'Proved'; readonly visit: string; readonly goes: number | null }
  | { readonly _tag: 'Private'; readonly visit: string }
  | { readonly _tag: 'Over'; readonly visit: string }
  | { readonly _tag: 'Closed' }

export type Event =
  | { readonly _tag: 'Named'; readonly visit: string; readonly proved: boolean }
  | { readonly _tag: 'Touched' }
  | { readonly _tag: 'Gathered'; readonly ms: number }
  | { readonly _tag: 'Turned' }
  | { readonly _tag: 'Ended' }
  | { readonly _tag: 'CalledOver'; readonly visit: string }
  | { readonly _tag: 'Close' }

export type Command =
  | { readonly _tag: 'Prove' }
  | { readonly _tag: 'Flush' }

export type Refusal = never

export type Work =
  | { readonly _tag: 'watch'; readonly visit: string }
  | { readonly _tag: 'hear' }

export interface Told {
  readonly tell: (command: Command) => void
  readonly refuse: (refusal: Refusal) => void
}

type In<T extends State['_tag']> = Extract<State, { readonly _tag: T }>

const kept_Proved = (was: In<'Proved'>, made: In<'Proved'>): State =>
  was.visit === made.visit &&
  was.goes === made.goes
    ? was
    : made

const soon = (state: State): number => {
  switch (state._tag) {
    case 'Proved':
      return (state.goes ?? Number.POSITIVE_INFINITY)
    default:
      return Number.POSITIVE_INFINITY
  }
}

const fire = (state: State, _now: number, sink: Told): State => {
  switch (state._tag) {
    case 'Proved': {
      sink.tell({ _tag: 'Flush' })
      return kept_Proved(state, { _tag: 'Proved', visit: state.visit, goes: null })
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
    case 'None':
      switch (event._tag) {
        case 'Named': {
          if (event.proved) {
            return { _tag: 'Proved', visit: event.visit, goes: null }
          }
          return { _tag: 'Held', visit: event.visit }
        }
        case 'Close': {
          return { _tag: 'Closed' }
        }
        default:
          return state
      }
    case 'Held':
      switch (event._tag) {
        case 'Touched': {
          sink.tell({ _tag: 'Prove' })
          return { _tag: 'Proved', visit: state.visit, goes: null }
        }
        case 'Turned': {
          return { _tag: 'Private', visit: state.visit }
        }
        case 'Ended': {
          return { _tag: 'None' }
        }
        case 'Close': {
          return { _tag: 'Closed' }
        }
        default:
          return state
      }
    case 'Proved':
      switch (event._tag) {
        case 'Gathered': {
          if (!((state.goes !== null))) {
            return kept_Proved(state, { _tag: 'Proved', visit: state.visit, goes: now + event.ms })
          }
          return state
        }
        case 'Turned': {
          return { _tag: 'Private', visit: state.visit }
        }
        case 'Ended': {
          return { _tag: 'None' }
        }
        case 'CalledOver': {
          if (event.visit === state.visit) {
            return { _tag: 'Over', visit: state.visit }
          }
          return state
        }
        case 'Close': {
          return { _tag: 'Closed' }
        }
        default:
          return state
      }
    case 'Private':
      switch (event._tag) {
        case 'Ended': {
          return { _tag: 'None' }
        }
        case 'CalledOver': {
          if (event.visit === state.visit) {
            return { _tag: 'Over', visit: state.visit }
          }
          return state
        }
        case 'Close': {
          return { _tag: 'Closed' }
        }
        default:
          return state
      }
    case 'Over':
      switch (event._tag) {
        case 'Named': {
          if (event.visit === state.visit) {
            return state
          }
          if (event.proved) {
            return { _tag: 'Proved', visit: event.visit, goes: null }
          }
          return { _tag: 'Held', visit: event.visit }
        }
        case 'Close': {
          return { _tag: 'Closed' }
        }
        default:
          return state
      }
    default:
      return state
  }
}

const work = (state: State): ReadonlyArray<Work> => {
  switch (state._tag) {
    case 'Held':
      return [{ _tag: 'watch', visit: state.visit }, { _tag: 'hear' }]
    case 'Proved':
      return [{ _tag: 'watch', visit: state.visit }]
    case 'Private':
      return [{ _tag: 'watch', visit: state.visit }]
    default:
      return []
  }
}

export const Watched = {
  step: (state: State, event: Event, now: number, sink: Told): State => on(wake(state, now, sink), event, now, sink),
  on,
  wake,
  soon,
  work,
}
