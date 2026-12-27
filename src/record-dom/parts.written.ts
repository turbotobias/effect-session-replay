// Written by @turbotobias/nononono from Parts: change the machine, not this file.

export type State =
  | { readonly _tag: 'Whole' }
  | { readonly _tag: 'Same'; readonly at: number }
  | { readonly _tag: 'Changed' }

export type Event =
  | { readonly _tag: 'Cut'; readonly at: number }
  | { readonly _tag: 'Changed' }
  | { readonly _tag: 'Said' }

export type Command = never

export type Refusal = never

export type Work =
  | { readonly _tag: 'slices' }

export interface Told {
  readonly tell: (command: Command) => void
  readonly refuse: (refusal: Refusal) => void
}

const on = (state: State, event: Event, _now: number, _sink: Told): State => {
  switch (state._tag) {
    case 'Whole':
      switch (event._tag) {
        case 'Cut': {
          return { _tag: 'Same', at: event.at }
        }
        default:
          return state
      }
    case 'Same':
      switch (event._tag) {
        case 'Changed': {
          return { _tag: 'Changed' }
        }
        case 'Said': {
          return { _tag: 'Whole' }
        }
        default:
          return state
      }
    case 'Changed':
      switch (event._tag) {
        case 'Said': {
          return { _tag: 'Whole' }
        }
        default:
          return state
      }
  }
}

const work = (state: State): ReadonlyArray<Work> => {
  switch (state._tag) {
    case 'Same':
      return [{ _tag: 'slices' }]
    case 'Changed':
      return [{ _tag: 'slices' }]
    default:
      return []
  }
}

export const Parts = {
  step: on,
  work,
}
