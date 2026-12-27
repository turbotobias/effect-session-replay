// Written by @turbotobias/nononono from Late: change the machine, not this file.

export type State =
  | { readonly _tag: 'Unasked' }
  | { readonly _tag: 'Loading' }
  | { readonly _tag: 'Running' }
  | { readonly _tag: 'Stopped' }

export type Event =
  | { readonly _tag: 'Ask' }
  | { readonly _tag: 'Came' }
  | { readonly _tag: 'Stop' }

export type Command =
  | { readonly _tag: 'Load' }
  | { readonly _tag: 'Run' }
  | { readonly _tag: 'End' }

export type Refusal = never

export type Work = never

export interface Told {
  readonly tell: (command: Command) => void
  readonly refuse: (refusal: Refusal) => void
}

const on = (state: State, event: Event, _now: number, sink: Told): State => {
  switch (state._tag) {
    case 'Unasked':
      switch (event._tag) {
        case 'Ask': {
          sink.tell({ _tag: 'Load' })
          return { _tag: 'Loading' }
        }
        case 'Stop': {
          return { _tag: 'Stopped' }
        }
        default:
          return state
      }
    case 'Loading':
      switch (event._tag) {
        case 'Came': {
          sink.tell({ _tag: 'Run' })
          return { _tag: 'Running' }
        }
        case 'Stop': {
          return { _tag: 'Stopped' }
        }
        default:
          return state
      }
    case 'Running':
      switch (event._tag) {
        case 'Stop': {
          sink.tell({ _tag: 'End' })
          return { _tag: 'Stopped' }
        }
        default:
          return state
      }
    default:
      return state
  }
}

export const Late = {
  step: on,
}
