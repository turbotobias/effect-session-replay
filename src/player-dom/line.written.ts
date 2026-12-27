// Written by @turbotobias/nononono from Line: change the machine, not this file.

export type State =
  | { readonly _tag: 'Still'; readonly at: number; readonly rate: number }
  | { readonly _tag: 'Playing'; readonly from: number; readonly since: number; readonly rate: number }
  | { readonly _tag: 'Live'; readonly from: number; readonly since: number; readonly rate: number }
  | { readonly _tag: 'Stuck'; readonly from: number; readonly since: number; readonly rate: number }
  | { readonly _tag: 'Gone'; readonly at: number }

export type Event =
  | { readonly _tag: 'Play'; readonly at: number }
  | { readonly _tag: 'Stop'; readonly at: number }
  | { readonly _tag: 'Follow'; readonly from: number }
  | { readonly _tag: 'Pace'; readonly rate: number }
  | { readonly _tag: 'Pass'; readonly at: number }
  | { readonly _tag: 'End'; readonly at: number }
  | { readonly _tag: 'Came' }
  | { readonly _tag: 'Broke' }
  | { readonly _tag: 'Destroy' }

export type Command =
  | { readonly _tag: 'Finish' }

export type Refusal = never

export type Work =
  | { readonly _tag: 'frames' }

export interface Told {
  readonly tell: (command: Command) => void
  readonly refuse: (refusal: Refusal) => void
}

type In<T extends State['_tag']> = Extract<State, { readonly _tag: T }>

const kept_Still = (was: In<'Still'>, made: In<'Still'>): State =>
  was.at === made.at &&
  was.rate === made.rate
    ? was
    : made

const kept_Playing = (was: In<'Playing'>, made: In<'Playing'>): State =>
  was.from === made.from &&
  was.since === made.since &&
  was.rate === made.rate
    ? was
    : made

const kept_Live = (was: In<'Live'>, made: In<'Live'>): State =>
  was.from === made.from &&
  was.since === made.since &&
  was.rate === made.rate
    ? was
    : made

const kept_Stuck = (was: In<'Stuck'>, made: In<'Stuck'>): State =>
  was.from === made.from &&
  was.since === made.since &&
  was.rate === made.rate
    ? was
    : made

const on = (state: State, event: Event, now: number, sink: Told): State => {
  switch (state._tag) {
    case 'Still':
      switch (event._tag) {
        case 'Play': {
          return { _tag: 'Playing', from: event.at, since: now, rate: state.rate }
        }
        case 'Stop': {
          return kept_Still(state, { _tag: 'Still', at: event.at, rate: state.rate })
        }
        case 'Follow': {
          return { _tag: 'Live', from: event.from, since: now, rate: state.rate }
        }
        case 'Pace': {
          return kept_Still(state, { _tag: 'Still', at: state.at, rate: event.rate })
        }
        case 'Destroy': {
          return { _tag: 'Gone', at: state.at }
        }
        default:
          return state
      }
    case 'Playing':
      switch (event._tag) {
        case 'Play': {
          return kept_Playing(state, { _tag: 'Playing', from: event.at, since: now, rate: state.rate })
        }
        case 'Stop': {
          return { _tag: 'Still', at: event.at, rate: state.rate }
        }
        case 'Follow': {
          return { _tag: 'Live', from: event.from, since: now, rate: state.rate }
        }
        case 'Pace': {
          return kept_Playing(state, { _tag: 'Playing', from: state.from + ((now - state.since) * state.rate), since: now, rate: event.rate })
        }
        case 'Pass': {
          return kept_Playing(state, { _tag: 'Playing', from: event.at, since: now, rate: state.rate })
        }
        case 'End': {
          sink.tell({ _tag: 'Finish' })
          return { _tag: 'Still', at: event.at, rate: state.rate }
        }
        case 'Broke': {
          return { _tag: 'Still', at: state.from + ((now - state.since) * state.rate), rate: state.rate }
        }
        case 'Destroy': {
          return { _tag: 'Gone', at: state.from + ((now - state.since) * state.rate) }
        }
        default:
          return state
      }
    case 'Live':
      switch (event._tag) {
        case 'Play': {
          return { _tag: 'Playing', from: event.at, since: now, rate: state.rate }
        }
        case 'Stop': {
          return { _tag: 'Still', at: event.at, rate: state.rate }
        }
        case 'Follow': {
          return kept_Live(state, { _tag: 'Live', from: event.from, since: now, rate: state.rate })
        }
        case 'Pace': {
          return kept_Live(state, { _tag: 'Live', from: state.from, since: state.since, rate: event.rate })
        }
        case 'Broke': {
          return { _tag: 'Stuck', from: state.from, since: state.since, rate: state.rate }
        }
        case 'Destroy': {
          return { _tag: 'Gone', at: state.from + (now - state.since) }
        }
        default:
          return state
      }
    case 'Stuck':
      switch (event._tag) {
        case 'Play': {
          return { _tag: 'Playing', from: event.at, since: now, rate: state.rate }
        }
        case 'Stop': {
          return { _tag: 'Still', at: event.at, rate: state.rate }
        }
        case 'Follow': {
          return { _tag: 'Live', from: event.from, since: now, rate: state.rate }
        }
        case 'Pace': {
          return kept_Stuck(state, { _tag: 'Stuck', from: state.from, since: state.since, rate: event.rate })
        }
        case 'Came': {
          return { _tag: 'Live', from: state.from, since: state.since, rate: state.rate }
        }
        case 'Destroy': {
          return { _tag: 'Gone', at: state.from + (now - state.since) }
        }
        default:
          return state
      }
    default:
      return state
  }
}

const work = (state: State): ReadonlyArray<Work> => {
  switch (state._tag) {
    case 'Playing':
      return [{ _tag: 'frames' }]
    case 'Live':
      return [{ _tag: 'frames' }]
    default:
      return []
  }
}

export const Line = {
  step: on,
  work,
}
