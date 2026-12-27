// Written by @turbotobias/nononono from Showing: change the machine, not this file.

export type State =
  | { readonly _tag: 'Idle' }
  | { readonly _tag: 'Making' }
  | { readonly _tag: 'Behind' }
  | { readonly _tag: 'Closed' }

export type Event =
  | { readonly _tag: 'Drew' }
  | { readonly _tag: 'Ready'; readonly address: string; readonly scale: number }
  | { readonly _tag: 'Broke' }
  | { readonly _tag: 'Close' }

export type Command =
  | { readonly _tag: 'Make' }
  | { readonly _tag: 'Show'; readonly address: string; readonly scale: number }
  | { readonly _tag: 'Drop'; readonly address: string }
  | { readonly _tag: 'Say' }
  | { readonly _tag: 'End' }

export type Refusal = never

export type Work = never

export interface Told {
  readonly tell: (command: Command) => void
  readonly refuse: (refusal: Refusal) => void
}

const on = (state: State, event: Event, _now: number, sink: Told): State => {
  switch (state._tag) {
    case 'Idle':
      switch (event._tag) {
        case 'Drew': {
          sink.tell({ _tag: 'Make' })
          return { _tag: 'Making' }
        }
        case 'Ready': {
          sink.tell({ _tag: 'Drop', address: event.address })
          return state
        }
        case 'Close': {
          sink.tell({ _tag: 'End' })
          return { _tag: 'Closed' }
        }
        default:
          return state
      }
    case 'Making':
      switch (event._tag) {
        case 'Drew': {
          return { _tag: 'Behind' }
        }
        case 'Ready': {
          sink.tell({ _tag: 'Show', address: event.address, scale: event.scale })
          return { _tag: 'Idle' }
        }
        case 'Broke': {
          sink.tell({ _tag: 'Say' })
          return { _tag: 'Idle' }
        }
        case 'Close': {
          sink.tell({ _tag: 'End' })
          return { _tag: 'Closed' }
        }
        default:
          return state
      }
    case 'Behind':
      switch (event._tag) {
        case 'Ready': {
          sink.tell({ _tag: 'Show', address: event.address, scale: event.scale })
          sink.tell({ _tag: 'Make' })
          return { _tag: 'Making' }
        }
        case 'Broke': {
          sink.tell({ _tag: 'Say' })
          sink.tell({ _tag: 'Make' })
          return { _tag: 'Making' }
        }
        case 'Close': {
          sink.tell({ _tag: 'End' })
          return { _tag: 'Closed' }
        }
        default:
          return state
      }
    case 'Closed':
      switch (event._tag) {
        case 'Ready': {
          sink.tell({ _tag: 'Drop', address: event.address })
          return state
        }
        default:
          return state
      }
  }
}

export const Showing = {
  step: on,
}
