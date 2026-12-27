// Written by @turbotobias/nononono from Styles: change the machine, not this file.

export const AGAIN_MS = 500

export type State =
  | { readonly _tag: 'Read' }
  | { readonly _tag: 'Soon'; readonly changed: boolean }
  | { readonly _tag: 'Waiting'; readonly until: number }
  | { readonly _tag: 'Listing'; readonly until: number }

export type Event =
  | { readonly _tag: 'Reached' }
  | { readonly _tag: 'Touched' }
  | { readonly _tag: 'Changed' }
  | { readonly _tag: 'Done' }
  | { readonly _tag: 'Leave' }

export type Command =
  | { readonly _tag: 'Look'; readonly changed: boolean }
  | { readonly _tag: 'Compare' }

export type Refusal = never

export type Work =
  | { readonly _tag: 'script' }

export interface Told {
  readonly tell: (command: Command) => void
  readonly refuse: (refusal: Refusal) => void
}

type In<T extends State['_tag']> = Extract<State, { readonly _tag: T }>

const kept_Soon = (was: In<'Soon'>, made: In<'Soon'>): State =>
  was.changed === made.changed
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
      sink.tell({ _tag: 'Look', changed: true })
      return { _tag: 'Read' }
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
    case 'Read':
      switch (event._tag) {
        case 'Reached': {
          return { _tag: 'Soon', changed: false }
        }
        case 'Touched': {
          return { _tag: 'Soon', changed: true }
        }
        case 'Changed': {
          return { _tag: 'Waiting', until: now + AGAIN_MS }
        }
        default:
          return state
      }
    case 'Soon':
      switch (event._tag) {
        case 'Touched': {
          return kept_Soon(state, { _tag: 'Soon', changed: true })
        }
        case 'Done':
        case 'Leave': {
          sink.tell({ _tag: 'Look', changed: state.changed })
          return { _tag: 'Read' }
        }
        default:
          return state
      }
    case 'Waiting':
      switch (event._tag) {
        case 'Reached': {
          return { _tag: 'Listing', until: state.until }
        }
        case 'Leave': {
          sink.tell({ _tag: 'Look', changed: true })
          return { _tag: 'Read' }
        }
        default:
          return state
      }
    case 'Listing':
      switch (event._tag) {
        case 'Done': {
          sink.tell({ _tag: 'Compare' })
          return { _tag: 'Waiting', until: state.until }
        }
        case 'Leave': {
          sink.tell({ _tag: 'Look', changed: true })
          return { _tag: 'Read' }
        }
        default:
          return state
      }
  }
}

const work = (state: State): ReadonlyArray<Work> => {
  switch (state._tag) {
    case 'Soon':
      return [{ _tag: 'script' }]
    case 'Listing':
      return [{ _tag: 'script' }]
    default:
      return []
  }
}

export const Styles = {
  step: (state: State, event: Event, now: number, sink: Told): State => on(wake(state, now, sink), event, now, sink),
  on,
  wake,
  soon,
  work,
}
