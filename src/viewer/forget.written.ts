// Written by @turbotobias/nononono from Forget: change the machine, not this file.

export type State =
  | { readonly _tag: 'Idle' }
  | { readonly _tag: 'Asking'; readonly name: string }

export type Event =
  | { readonly _tag: 'Ask'; readonly name: string }
  | { readonly _tag: 'Done' }
  | { readonly _tag: 'Refused' }
  | { readonly _tag: 'Unknown' }

export type Command =
  | { readonly _tag: 'Gone'; readonly name: string }
  | { readonly _tag: 'Refused' }
  | { readonly _tag: 'Unknown' }

export type Refusal = never

export type Work =
  | { readonly _tag: 'forget'; readonly name: string }

export interface Told {
  readonly tell: (command: Command) => void
  readonly refuse: (refusal: Refusal) => void
}

const on = (state: State, event: Event, _now: number, sink: Told): State => {
  switch (state._tag) {
    case 'Idle':
      switch (event._tag) {
        case 'Ask': {
          return { _tag: 'Asking', name: event.name }
        }
        default:
          return state
      }
    case 'Asking':
      switch (event._tag) {
        case 'Done': {
          sink.tell({ _tag: 'Gone', name: state.name })
          return { _tag: 'Idle' }
        }
        case 'Refused': {
          sink.tell({ _tag: 'Refused' })
          return { _tag: 'Idle' }
        }
        case 'Unknown': {
          sink.tell({ _tag: 'Unknown' })
          return { _tag: 'Idle' }
        }
        default:
          return state
      }
  }
}

const work = (state: State): ReadonlyArray<Work> => {
  switch (state._tag) {
    case 'Asking':
      return [{ _tag: 'forget', name: state.name }]
    default:
      return []
  }
}

export const Forget = {
  step: on,
  work,
}
