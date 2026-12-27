// Written by @turbotobias/nononono from Throttle: change the machine, not this file.

export type State =
  | { readonly _tag: 'Quiet'; readonly from: number }
  | { readonly _tag: 'Waiting'; readonly until: number; readonly ms: number }

export type Event =
  | { readonly _tag: 'Called'; readonly ms: number }

export type Command =
  | { readonly _tag: 'Say' }

export type Refusal = never

export type Work = never

export interface Told {
  readonly tell: (command: Command) => void
  readonly refuse: (refusal: Refusal) => void
}

type In<T extends State['_tag']> = Extract<State, { readonly _tag: T }>

const kept_Quiet = (was: In<'Quiet'>, made: In<'Quiet'>): State =>
  was.from === made.from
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

const fire = (state: State, now: number, sink: Told): State => {
  switch (state._tag) {
    case 'Waiting': {
      sink.tell({ _tag: 'Say' })
      return { _tag: 'Quiet', from: now + state.ms }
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
    case 'Quiet':
      switch (event._tag) {
        case 'Called': {
          if (now >= state.from) {
            sink.tell({ _tag: 'Say' })
            return kept_Quiet(state, { _tag: 'Quiet', from: now + event.ms })
          }
          return { _tag: 'Waiting', until: state.from, ms: event.ms }
        }
        default:
          return state
      }
    default:
      return state
  }
}

export const Throttle = {
  step: (state: State, event: Event, now: number, sink: Told): State => on(wake(state, now, sink), event, now, sink),
  on,
  wake,
  soon,
}
