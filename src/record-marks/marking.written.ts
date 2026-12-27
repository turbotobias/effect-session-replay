// Written by @turbotobias/nononono from Marking: change the machine, not this file.

export type State =
  | { readonly _tag: 'Recording'; readonly looks: number | null }
  | { readonly _tag: 'Ending' }
  | { readonly _tag: 'Stopped' }

export type Event =
  | { readonly _tag: 'Marked'; readonly ms: number }
  | { readonly _tag: 'Stop' }
  | { readonly _tag: 'Ended' }
  | { readonly _tag: 'Taken' }

export type Command =
  | { readonly _tag: 'Look' }
  | { readonly _tag: 'End' }
  | { readonly _tag: 'Off' }

export type Refusal = never

export type Work = never

export interface Told {
  readonly tell: (command: Command) => void
  readonly refuse: (refusal: Refusal) => void
}

type In<T extends State['_tag']> = Extract<State, { readonly _tag: T }>

const kept_Recording = (was: In<'Recording'>, made: In<'Recording'>): State =>
  was.looks === made.looks
    ? was
    : made

const soon = (state: State): number => {
  switch (state._tag) {
    case 'Recording':
      return (state.looks ?? Number.POSITIVE_INFINITY)
    default:
      return Number.POSITIVE_INFINITY
  }
}

const fire = (state: State, _now: number, sink: Told): State => {
  switch (state._tag) {
    case 'Recording': {
      sink.tell({ _tag: 'Look' })
      return kept_Recording(state, { _tag: 'Recording', looks: null })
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
    case 'Recording':
      switch (event._tag) {
        case 'Marked': {
          if (!((state.looks !== null))) {
            return kept_Recording(state, { _tag: 'Recording', looks: now + event.ms })
          }
          return state
        }
        case 'Stop': {
          sink.tell({ _tag: 'End' })
          return { _tag: 'Ending' }
        }
        case 'Taken': {
          sink.tell({ _tag: 'Off' })
          return { _tag: 'Stopped' }
        }
        default:
          return state
      }
    case 'Ending':
      switch (event._tag) {
        case 'Ended': {
          sink.tell({ _tag: 'Off' })
          return { _tag: 'Stopped' }
        }
        default:
          return state
      }
    default:
      return state
  }
}

export const Marking = {
  step: (state: State, event: Event, now: number, sink: Told): State => on(wake(state, now, sink), event, now, sink),
  on,
  wake,
  soon,
}
