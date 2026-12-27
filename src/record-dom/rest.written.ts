// Written by @turbotobias/nononono from Rest: change the machine, not this file.

export type State =
  | { readonly _tag: 'Quiet' }
  | { readonly _tag: 'Waiting'; readonly until: number }

export type Event =
  | { readonly _tag: 'Called'; readonly ms: number }
  | { readonly _tag: 'PutOff'; readonly ms: number }

export type Command =
  | { readonly _tag: 'Say' }

export type Refusal = never

export type Work = never

export interface Told {
  readonly tell: (command: Command) => void
  readonly refuse: (refusal: Refusal) => void
}

type In<T extends State['_tag']> = Extract<State, { readonly _tag: T }>

const kept_Waiting = (was: In<'Waiting'>, made: In<'Waiting'>): State =>
  was.until === made.until
    ? was
    : made

const soon = (state: State): number => {
  switch (state._tag) {
    case 'Waiting':
      return state.until
    default:
      return Number.POSITIVE_INFINITY
  }
}

const fire = (state: State, _now: number, sink: Told): State => {
  switch (state._tag) {
    case 'Waiting': {
      sink.tell({ _tag: 'Say' })
      return { _tag: 'Quiet' }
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

const on = (state: State, event: Event, now: number, _sink: Told): State => {
  switch (state._tag) {
    case 'Quiet':
      switch (event._tag) {
        case 'Called': {
          return { _tag: 'Waiting', until: now + event.ms }
        }
        case 'PutOff': {
          return { _tag: 'Waiting', until: now + event.ms }
        }
        default:
          return state
      }
    case 'Waiting':
      switch (event._tag) {
        case 'PutOff': {
          return kept_Waiting(state, { _tag: 'Waiting', until: now + event.ms })
        }
        default:
          return state
      }
  }
}

export const Rest = {
  step: (state: State, event: Event, now: number, sink: Told): State => on(wake(state, now, sink), event, now, sink),
  on,
  wake,
  soon,
}
