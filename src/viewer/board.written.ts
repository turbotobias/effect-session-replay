// Written by @turbotobias/nononono from Board: change the machine, not this file.

export type State =
  | { readonly _tag: 'Unasked' }
  | { readonly _tag: 'Unnamed' }
  | { readonly _tag: 'Counting'; readonly turn: boolean; readonly had: boolean }
  | { readonly _tag: 'Counted' }
  | { readonly _tag: 'Failed' }

export type Event =
  | { readonly _tag: 'Count' }
  | { readonly _tag: 'Named' }
  | { readonly _tag: 'Came' }
  | { readonly _tag: 'Unnamed' }
  | { readonly _tag: 'Broke' }

export type Command =
  | { readonly _tag: 'Draw' }

export type Refusal = never

export type Work =
  | { readonly _tag: 'count'; readonly turn: boolean }

export interface Told {
  readonly tell: (command: Command) => void
  readonly refuse: (refusal: Refusal) => void
}

type In<T extends State['_tag']> = Extract<State, { readonly _tag: T }>

const kept_Counting = (was: In<'Counting'>, made: In<'Counting'>): State =>
  was.turn === made.turn &&
  was.had === made.had
    ? was
    : made

const on = (state: State, event: Event, _now: number, sink: Told): State => {
  switch (state._tag) {
    case 'Unasked':
      switch (event._tag) {
        case 'Count': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Counting', turn: false, had: false }
        }
        default:
          return state
      }
    case 'Unnamed':
      switch (event._tag) {
        case 'Count':
        case 'Named': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Counting', turn: false, had: false }
        }
        default:
          return state
      }
    case 'Counting':
      switch (event._tag) {
        case 'Count': {
          sink.tell({ _tag: 'Draw' })
          return kept_Counting(state, { _tag: 'Counting', turn: !(state.turn), had: state.had })
        }
        case 'Came': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Counted' }
        }
        case 'Unnamed': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Unnamed' }
        }
        case 'Broke': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Failed' }
        }
        default:
          return state
      }
    case 'Counted':
      switch (event._tag) {
        case 'Count': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Counting', turn: false, had: true }
        }
        default:
          return state
      }
    case 'Failed':
      switch (event._tag) {
        case 'Count': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Counting', turn: false, had: false }
        }
        default:
          return state
      }
  }
}

const work = (state: State): ReadonlyArray<Work> => {
  switch (state._tag) {
    case 'Counting':
      return [{ _tag: 'count', turn: state.turn }]
    default:
      return []
  }
}

export const Board = {
  step: on,
  work,
}
