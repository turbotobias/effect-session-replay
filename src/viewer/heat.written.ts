// Written by @turbotobias/nononono from Heat: change the machine, not this file.

export type Device = 'phone' | 'tablet' | 'desktop'

export interface Aim {
  readonly device: Device
  readonly picked: boolean
}

export type Why = 'unasked' | 'none' | 'unread'

export type State =
  | { readonly _tag: 'Bare'; readonly aim: Aim; readonly why: Why }
  | { readonly _tag: 'Listing'; readonly aim: Aim; readonly turn: boolean }
  | { readonly _tag: 'Reading'; readonly aim: Aim; readonly path: string }
  | { readonly _tag: 'Filling'; readonly aim: Aim; readonly path: string }
  | { readonly _tag: 'Whole'; readonly aim: Aim; readonly path: string }
  | { readonly _tag: 'Short'; readonly aim: Aim; readonly path: string }
  | { readonly _tag: 'Unread'; readonly aim: Aim; readonly path: string }

export type Event =
  | { readonly _tag: 'Open' }
  | { readonly _tag: 'Listed'; readonly path: string }
  | { readonly _tag: 'NoPages' }
  | { readonly _tag: 'Choose'; readonly path: string }
  | { readonly _tag: 'Some'; readonly most: Device }
  | { readonly _tag: 'All'; readonly most: Device }
  | { readonly _tag: 'Broke' }
  | { readonly _tag: 'Pick'; readonly device: Device }

export type Command =
  | { readonly _tag: 'Draw' }

export type Refusal = never

export type Work =
  | { readonly _tag: 'pages'; readonly turn: boolean }
  | { readonly _tag: 'sum'; readonly path: string }
  | { readonly _tag: 'lay'; readonly path: string; readonly device: Device }

export interface Told {
  readonly tell: (command: Command) => void
  readonly refuse: (refusal: Refusal) => void
}

type In<T extends State['_tag']> = Extract<State, { readonly _tag: T }>

const kept_Bare = (was: In<'Bare'>, made: In<'Bare'>): State =>
  (was.aim === made.aim || (was.aim.device === made.aim.device && was.aim.picked === made.aim.picked)) &&
  was.why === made.why
    ? was
    : made

const kept_Listing = (was: In<'Listing'>, made: In<'Listing'>): State =>
  (was.aim === made.aim || (was.aim.device === made.aim.device && was.aim.picked === made.aim.picked)) &&
  was.turn === made.turn
    ? was
    : made

const kept_Reading = (was: In<'Reading'>, made: In<'Reading'>): State =>
  (was.aim === made.aim || (was.aim.device === made.aim.device && was.aim.picked === made.aim.picked)) &&
  was.path === made.path
    ? was
    : made

const kept_Filling = (was: In<'Filling'>, made: In<'Filling'>): State =>
  (was.aim === made.aim || (was.aim.device === made.aim.device && was.aim.picked === made.aim.picked)) &&
  was.path === made.path
    ? was
    : made

const kept_Whole = (was: In<'Whole'>, made: In<'Whole'>): State =>
  (was.aim === made.aim || (was.aim.device === made.aim.device && was.aim.picked === made.aim.picked)) &&
  was.path === made.path
    ? was
    : made

const kept_Short = (was: In<'Short'>, made: In<'Short'>): State =>
  (was.aim === made.aim || (was.aim.device === made.aim.device && was.aim.picked === made.aim.picked)) &&
  was.path === made.path
    ? was
    : made

const kept_Unread = (was: In<'Unread'>, made: In<'Unread'>): State =>
  (was.aim === made.aim || (was.aim.device === made.aim.device && was.aim.picked === made.aim.picked)) &&
  was.path === made.path
    ? was
    : made

const on = (state: State, event: Event, _now: number, sink: Told): State => {
  switch (state._tag) {
    case 'Bare':
      switch (event._tag) {
        case 'Open': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Listing', aim: state.aim, turn: false }
        }
        case 'Choose': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Reading', aim: state.aim, path: event.path }
        }
        case 'Pick': {
          sink.tell({ _tag: 'Draw' })
          return kept_Bare(state, { _tag: 'Bare', aim: { device: event.device, picked: true }, why: state.why })
        }
        default:
          return state
      }
    case 'Listing':
      switch (event._tag) {
        case 'Open': {
          sink.tell({ _tag: 'Draw' })
          return kept_Listing(state, { _tag: 'Listing', aim: state.aim, turn: !(state.turn) })
        }
        case 'Listed': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Reading', aim: state.aim, path: event.path }
        }
        case 'NoPages': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Bare', aim: state.aim, why: 'none' }
        }
        case 'Broke': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Bare', aim: state.aim, why: 'unread' }
        }
        case 'Pick': {
          sink.tell({ _tag: 'Draw' })
          return kept_Listing(state, { _tag: 'Listing', aim: { device: event.device, picked: true }, turn: state.turn })
        }
        default:
          return state
      }
    case 'Reading':
      switch (event._tag) {
        case 'Open': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Listing', aim: state.aim, turn: false }
        }
        case 'Choose': {
          sink.tell({ _tag: 'Draw' })
          return kept_Reading(state, { _tag: 'Reading', aim: state.aim, path: event.path })
        }
        case 'Some': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Filling', aim: { device: state.aim.picked ? state.aim.device : event.most, picked: state.aim.picked }, path: state.path }
        }
        case 'All': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Whole', aim: { device: state.aim.picked ? state.aim.device : event.most, picked: state.aim.picked }, path: state.path }
        }
        case 'Broke': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Unread', aim: state.aim, path: state.path }
        }
        case 'Pick': {
          sink.tell({ _tag: 'Draw' })
          return kept_Reading(state, { _tag: 'Reading', aim: { device: event.device, picked: true }, path: state.path })
        }
        default:
          return state
      }
    case 'Filling':
      switch (event._tag) {
        case 'Open': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Listing', aim: state.aim, turn: false }
        }
        case 'Choose': {
          if (event.path === state.path) {
            return state
          }
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Reading', aim: state.aim, path: event.path }
        }
        case 'Some': {
          sink.tell({ _tag: 'Draw' })
          return state
        }
        case 'All': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Whole', aim: state.aim, path: state.path }
        }
        case 'Broke': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Short', aim: state.aim, path: state.path }
        }
        case 'Pick': {
          sink.tell({ _tag: 'Draw' })
          return kept_Filling(state, { _tag: 'Filling', aim: { device: event.device, picked: true }, path: state.path })
        }
        default:
          return state
      }
    case 'Whole':
      switch (event._tag) {
        case 'Open': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Listing', aim: state.aim, turn: false }
        }
        case 'Choose': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Reading', aim: state.aim, path: event.path }
        }
        case 'Pick': {
          sink.tell({ _tag: 'Draw' })
          return kept_Whole(state, { _tag: 'Whole', aim: { device: event.device, picked: true }, path: state.path })
        }
        default:
          return state
      }
    case 'Short':
      switch (event._tag) {
        case 'Open': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Listing', aim: state.aim, turn: false }
        }
        case 'Choose': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Reading', aim: state.aim, path: event.path }
        }
        case 'Pick': {
          sink.tell({ _tag: 'Draw' })
          return kept_Short(state, { _tag: 'Short', aim: { device: event.device, picked: true }, path: state.path })
        }
        default:
          return state
      }
    case 'Unread':
      switch (event._tag) {
        case 'Open': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Listing', aim: state.aim, turn: false }
        }
        case 'Choose': {
          sink.tell({ _tag: 'Draw' })
          return { _tag: 'Reading', aim: state.aim, path: event.path }
        }
        case 'Pick': {
          sink.tell({ _tag: 'Draw' })
          return kept_Unread(state, { _tag: 'Unread', aim: { device: event.device, picked: true }, path: state.path })
        }
        default:
          return state
      }
  }
}

const work = (state: State): ReadonlyArray<Work> => {
  switch (state._tag) {
    case 'Listing':
      return [{ _tag: 'pages', turn: state.turn }]
    case 'Reading':
      return [{ _tag: 'sum', path: state.path }]
    case 'Filling':
      return [{ _tag: 'sum', path: state.path }, { _tag: 'lay', path: state.path, device: state.aim.device }]
    case 'Whole':
      return [{ _tag: 'lay', path: state.path, device: state.aim.device }]
    case 'Short':
      return [{ _tag: 'lay', path: state.path, device: state.aim.device }]
    default:
      return []
  }
}

export const Heat = {
  step: on,
  work,
}
