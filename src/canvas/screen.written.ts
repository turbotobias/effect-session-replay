// Written by @turbotobias/nononono from Screen: change the machine, not this file.

export type State =
  | { readonly _tag: 'Shut' }
  | { readonly _tag: 'Reading'; readonly by: string }
  | { readonly _tag: 'Failed' }
  | { readonly _tag: 'Retrying'; readonly by: string }

export type Event =
  | { readonly _tag: 'Ask'; readonly by: string }
  | { readonly _tag: 'Drew' }
  | { readonly _tag: 'Broke' }
  | { readonly _tag: 'Close' }

export type Command =
  | { readonly _tag: 'Say' }

export type Refusal = never

export type Work =
  | { readonly _tag: 'decode'; readonly by: string }

export interface Told {
  readonly tell: (command: Command) => void
  readonly refuse: (refusal: Refusal) => void
}

type In<T extends State['_tag']> = Extract<State, { readonly _tag: T }>

const kept_Reading = (was: In<'Reading'>, made: In<'Reading'>): State =>
  was.by === made.by
    ? was
    : made

const kept_Retrying = (was: In<'Retrying'>, made: In<'Retrying'>): State =>
  was.by === made.by
    ? was
    : made

const on = (state: State, event: Event, _now: number, sink: Told): State => {
  switch (state._tag) {
    case 'Shut':
      switch (event._tag) {
        case 'Ask': {
          return { _tag: 'Reading', by: event.by }
        }
        default:
          return state
      }
    case 'Reading':
      switch (event._tag) {
        case 'Ask': {
          return kept_Reading(state, { _tag: 'Reading', by: event.by })
        }
        case 'Broke': {
          sink.tell({ _tag: 'Say' })
          return { _tag: 'Failed' }
        }
        case 'Close': {
          return { _tag: 'Shut' }
        }
        default:
          return state
      }
    case 'Failed':
      switch (event._tag) {
        case 'Ask': {
          return { _tag: 'Retrying', by: event.by }
        }
        case 'Close': {
          return { _tag: 'Shut' }
        }
        default:
          return state
      }
    case 'Retrying':
      switch (event._tag) {
        case 'Ask': {
          return kept_Retrying(state, { _tag: 'Retrying', by: event.by })
        }
        case 'Drew': {
          return { _tag: 'Reading', by: state.by }
        }
        case 'Broke': {
          return { _tag: 'Failed' }
        }
        case 'Close': {
          return { _tag: 'Shut' }
        }
        default:
          return state
      }
  }
}

const work = (state: State): ReadonlyArray<Work> => {
  switch (state._tag) {
    case 'Reading':
      return [{ _tag: 'decode', by: state.by }]
    case 'Retrying':
      return [{ _tag: 'decode', by: state.by }]
    default:
      return []
  }
}

export const Screen = {
  step: on,
  work,
}
