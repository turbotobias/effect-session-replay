// Written by @turbotobias/nononono from List: change the machine, not this file.

export type State =
  | { readonly _tag: 'Unasked' }
  | { readonly _tag: 'Asking'; readonly turn: boolean }
  | { readonly _tag: 'Whole' }
  | { readonly _tag: 'Partly'; readonly had: number; readonly cursor: string }
  | { readonly _tag: 'Reading'; readonly had: number; readonly cursor: string }
  | { readonly _tag: 'Denied' }

export type Event =
  | { readonly _tag: 'Ask' }
  | { readonly _tag: 'More' }
  | { readonly _tag: 'All' }
  | { readonly _tag: 'Some'; readonly had: number; readonly cursor: string }
  | { readonly _tag: 'Broke' }

export type Command = never

export type Refusal = never

export type Work =
  | { readonly _tag: 'list'; readonly turn: boolean }
  | { readonly _tag: 'more'; readonly had: number; readonly cursor: string }

export interface Told {
  readonly tell: (command: Command) => void
  readonly refuse: (refusal: Refusal) => void
}

type In<T extends State['_tag']> = Extract<State, { readonly _tag: T }>

const kept_Asking = (was: In<'Asking'>, made: In<'Asking'>): State =>
  was.turn === made.turn
    ? was
    : made

const on = (state: State, event: Event, _now: number, _sink: Told): State => {
  switch (state._tag) {
    case 'Unasked':
      switch (event._tag) {
        case 'Ask': {
          return { _tag: 'Asking', turn: false }
        }
        default:
          return state
      }
    case 'Asking':
      switch (event._tag) {
        case 'Ask': {
          return kept_Asking(state, { _tag: 'Asking', turn: !(state.turn) })
        }
        case 'All': {
          return { _tag: 'Whole' }
        }
        case 'Some': {
          return { _tag: 'Partly', had: event.had, cursor: event.cursor }
        }
        case 'Broke': {
          return { _tag: 'Denied' }
        }
        default:
          return state
      }
    case 'Whole':
      switch (event._tag) {
        case 'Ask': {
          return { _tag: 'Asking', turn: false }
        }
        default:
          return state
      }
    case 'Partly':
      switch (event._tag) {
        case 'Ask': {
          return { _tag: 'Asking', turn: false }
        }
        case 'More': {
          return { _tag: 'Reading', had: state.had, cursor: state.cursor }
        }
        default:
          return state
      }
    case 'Reading':
      switch (event._tag) {
        case 'Ask': {
          return { _tag: 'Asking', turn: false }
        }
        case 'All': {
          return { _tag: 'Whole' }
        }
        case 'Some': {
          return { _tag: 'Partly', had: event.had, cursor: event.cursor }
        }
        case 'Broke': {
          return { _tag: 'Partly', had: state.had, cursor: state.cursor }
        }
        default:
          return state
      }
    case 'Denied':
      switch (event._tag) {
        case 'Ask': {
          return { _tag: 'Asking', turn: false }
        }
        default:
          return state
      }
  }
}

const work = (state: State): ReadonlyArray<Work> => {
  switch (state._tag) {
    case 'Asking':
      return [{ _tag: 'list', turn: state.turn }]
    case 'Reading':
      return [{ _tag: 'more', had: state.had, cursor: state.cursor }]
    default:
      return []
  }
}

export const List = {
  step: on,
  work,
}
