// Written by @turbotobias/nononono from Stage: change the machine, not this file.

export const AGAIN_MS = 1500

export type Said = 'waiting' | 'forgotten'

export type State =
  | { readonly _tag: 'Empty' }
  | { readonly _tag: 'Seeking' }
  | { readonly _tag: 'Waiting'; readonly until: number }
  | { readonly _tag: 'Coming'; readonly name: string }
  | { readonly _tag: 'Loading'; readonly name: string; readonly follows: boolean }
  | { readonly _tag: 'Playing'; readonly name: string }
  | { readonly _tag: 'Live'; readonly name: string }
  | { readonly _tag: 'Steered'; readonly name: string }
  | { readonly _tag: 'Blank'; readonly name: string }
  | { readonly _tag: 'Forgotten' }

export type Event =
  | { readonly _tag: 'Open'; readonly name: string }
  | { readonly _tag: 'Follow'; readonly name: string }
  | { readonly _tag: 'FollowNewest' }
  | { readonly _tag: 'Found'; readonly name: string }
  | { readonly _tag: 'Nobody' }
  | { readonly _tag: 'Listed' }
  | { readonly _tag: 'Read' }
  | { readonly _tag: 'Unread' }
  | { readonly _tag: 'Steer' }
  | { readonly _tag: 'ToEdge' }
  | { readonly _tag: 'Gone'; readonly name: string }

export type Command =
  | { readonly _tag: 'Say'; readonly said: Said }
  | { readonly _tag: 'Opened'; readonly name: string }
  | { readonly _tag: 'Closed' }
  | { readonly _tag: 'Rested' }
  | { readonly _tag: 'Edge' }

export type Refusal = never

export type Work =
  | { readonly _tag: 'seek' }
  | { readonly _tag: 'relist' }
  | { readonly _tag: 'read'; readonly name: string; readonly follows: boolean }
  | { readonly _tag: 'play'; readonly name: string; readonly follows: boolean }

export interface Told {
  readonly tell: (command: Command) => void
  readonly refuse: (refusal: Refusal) => void
}

type In<T extends State['_tag']> = Extract<State, { readonly _tag: T }>

const kept_Coming = (was: In<'Coming'>, made: In<'Coming'>): State =>
  was.name === made.name
    ? was
    : made

const kept_Loading = (was: In<'Loading'>, made: In<'Loading'>): State =>
  was.name === made.name &&
  was.follows === made.follows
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

const fire = (state: State, _now: number, _sink: Told): State => {
  switch (state._tag) {
    case 'Waiting': {
      return { _tag: 'Seeking' }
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
    case 'Empty':
      switch (event._tag) {
        case 'Open': {
          sink.tell({ _tag: 'Opened', name: event.name })
          return { _tag: 'Loading', name: event.name, follows: false }
        }
        case 'Follow': {
          sink.tell({ _tag: 'Say', said: 'waiting' })
          sink.tell({ _tag: 'Closed' })
          return { _tag: 'Coming', name: event.name }
        }
        case 'FollowNewest': {
          sink.tell({ _tag: 'Say', said: 'waiting' })
          sink.tell({ _tag: 'Closed' })
          return { _tag: 'Seeking' }
        }
        default:
          return state
      }
    case 'Seeking':
      switch (event._tag) {
        case 'Open': {
          sink.tell({ _tag: 'Opened', name: event.name })
          return { _tag: 'Loading', name: event.name, follows: false }
        }
        case 'Follow': {
          sink.tell({ _tag: 'Say', said: 'waiting' })
          sink.tell({ _tag: 'Closed' })
          return { _tag: 'Coming', name: event.name }
        }
        case 'FollowNewest': {
          sink.tell({ _tag: 'Say', said: 'waiting' })
          sink.tell({ _tag: 'Closed' })
          return state
        }
        case 'Found': {
          return { _tag: 'Coming', name: event.name }
        }
        case 'Nobody': {
          return { _tag: 'Waiting', until: now + AGAIN_MS }
        }
        default:
          return state
      }
    case 'Waiting':
      switch (event._tag) {
        case 'Open': {
          sink.tell({ _tag: 'Opened', name: event.name })
          return { _tag: 'Loading', name: event.name, follows: false }
        }
        case 'Follow': {
          sink.tell({ _tag: 'Say', said: 'waiting' })
          sink.tell({ _tag: 'Closed' })
          return { _tag: 'Coming', name: event.name }
        }
        case 'FollowNewest': {
          sink.tell({ _tag: 'Say', said: 'waiting' })
          sink.tell({ _tag: 'Closed' })
          return { _tag: 'Seeking' }
        }
        default:
          return state
      }
    case 'Coming':
      switch (event._tag) {
        case 'Open': {
          sink.tell({ _tag: 'Opened', name: event.name })
          return { _tag: 'Loading', name: event.name, follows: false }
        }
        case 'Follow': {
          sink.tell({ _tag: 'Say', said: 'waiting' })
          sink.tell({ _tag: 'Closed' })
          return kept_Coming(state, { _tag: 'Coming', name: event.name })
        }
        case 'FollowNewest': {
          sink.tell({ _tag: 'Say', said: 'waiting' })
          sink.tell({ _tag: 'Closed' })
          return { _tag: 'Seeking' }
        }
        case 'Listed': {
          sink.tell({ _tag: 'Opened', name: state.name })
          return { _tag: 'Loading', name: state.name, follows: true }
        }
        default:
          return state
      }
    case 'Loading':
      switch (event._tag) {
        case 'Open': {
          sink.tell({ _tag: 'Opened', name: event.name })
          return kept_Loading(state, { _tag: 'Loading', name: event.name, follows: false })
        }
        case 'Follow': {
          sink.tell({ _tag: 'Say', said: 'waiting' })
          sink.tell({ _tag: 'Closed' })
          return { _tag: 'Coming', name: event.name }
        }
        case 'FollowNewest': {
          sink.tell({ _tag: 'Say', said: 'waiting' })
          sink.tell({ _tag: 'Closed' })
          return { _tag: 'Seeking' }
        }
        case 'Read': {
          if (state.follows) {
            sink.tell({ _tag: 'Rested' })
            return { _tag: 'Live', name: state.name }
          }
          sink.tell({ _tag: 'Rested' })
          return { _tag: 'Playing', name: state.name }
        }
        case 'Unread': {
          sink.tell({ _tag: 'Rested' })
          return { _tag: 'Blank', name: state.name }
        }
        case 'Gone': {
          if (state.name === event.name) {
            sink.tell({ _tag: 'Say', said: 'forgotten' })
            sink.tell({ _tag: 'Closed' })
            sink.tell({ _tag: 'Rested' })
            return { _tag: 'Forgotten' }
          }
          return state
        }
        default:
          return state
      }
    case 'Playing':
      switch (event._tag) {
        case 'Open': {
          sink.tell({ _tag: 'Opened', name: event.name })
          return { _tag: 'Loading', name: event.name, follows: false }
        }
        case 'Follow': {
          sink.tell({ _tag: 'Say', said: 'waiting' })
          sink.tell({ _tag: 'Closed' })
          return { _tag: 'Coming', name: event.name }
        }
        case 'FollowNewest': {
          sink.tell({ _tag: 'Say', said: 'waiting' })
          sink.tell({ _tag: 'Closed' })
          return { _tag: 'Seeking' }
        }
        case 'Gone': {
          if (state.name === event.name) {
            sink.tell({ _tag: 'Say', said: 'forgotten' })
            sink.tell({ _tag: 'Closed' })
            sink.tell({ _tag: 'Rested' })
            return { _tag: 'Forgotten' }
          }
          return state
        }
        default:
          return state
      }
    case 'Live':
      switch (event._tag) {
        case 'Open': {
          sink.tell({ _tag: 'Opened', name: event.name })
          return { _tag: 'Loading', name: event.name, follows: false }
        }
        case 'Follow': {
          sink.tell({ _tag: 'Say', said: 'waiting' })
          sink.tell({ _tag: 'Closed' })
          return { _tag: 'Coming', name: event.name }
        }
        case 'FollowNewest': {
          sink.tell({ _tag: 'Say', said: 'waiting' })
          sink.tell({ _tag: 'Closed' })
          return { _tag: 'Seeking' }
        }
        case 'Steer': {
          return { _tag: 'Steered', name: state.name }
        }
        case 'ToEdge': {
          sink.tell({ _tag: 'Edge' })
          return state
        }
        case 'Gone': {
          if (state.name === event.name) {
            sink.tell({ _tag: 'Say', said: 'forgotten' })
            sink.tell({ _tag: 'Closed' })
            sink.tell({ _tag: 'Rested' })
            return { _tag: 'Forgotten' }
          }
          return state
        }
        default:
          return state
      }
    case 'Steered':
      switch (event._tag) {
        case 'Open': {
          sink.tell({ _tag: 'Opened', name: event.name })
          return { _tag: 'Loading', name: event.name, follows: false }
        }
        case 'Follow': {
          sink.tell({ _tag: 'Say', said: 'waiting' })
          sink.tell({ _tag: 'Closed' })
          return { _tag: 'Coming', name: event.name }
        }
        case 'FollowNewest': {
          sink.tell({ _tag: 'Say', said: 'waiting' })
          sink.tell({ _tag: 'Closed' })
          return { _tag: 'Seeking' }
        }
        case 'ToEdge': {
          sink.tell({ _tag: 'Edge' })
          return { _tag: 'Live', name: state.name }
        }
        case 'Gone': {
          if (state.name === event.name) {
            sink.tell({ _tag: 'Say', said: 'forgotten' })
            sink.tell({ _tag: 'Closed' })
            sink.tell({ _tag: 'Rested' })
            return { _tag: 'Forgotten' }
          }
          return state
        }
        default:
          return state
      }
    case 'Blank':
      switch (event._tag) {
        case 'Open': {
          sink.tell({ _tag: 'Opened', name: event.name })
          return { _tag: 'Loading', name: event.name, follows: false }
        }
        case 'Follow': {
          sink.tell({ _tag: 'Say', said: 'waiting' })
          sink.tell({ _tag: 'Closed' })
          return { _tag: 'Coming', name: event.name }
        }
        case 'FollowNewest': {
          sink.tell({ _tag: 'Say', said: 'waiting' })
          sink.tell({ _tag: 'Closed' })
          return { _tag: 'Seeking' }
        }
        case 'Gone': {
          if (state.name === event.name) {
            sink.tell({ _tag: 'Say', said: 'forgotten' })
            sink.tell({ _tag: 'Closed' })
            sink.tell({ _tag: 'Rested' })
            return { _tag: 'Forgotten' }
          }
          return state
        }
        default:
          return state
      }
    case 'Forgotten':
      switch (event._tag) {
        case 'Open': {
          sink.tell({ _tag: 'Opened', name: event.name })
          return { _tag: 'Loading', name: event.name, follows: false }
        }
        case 'Follow': {
          sink.tell({ _tag: 'Say', said: 'waiting' })
          sink.tell({ _tag: 'Closed' })
          return { _tag: 'Coming', name: event.name }
        }
        case 'FollowNewest': {
          sink.tell({ _tag: 'Say', said: 'waiting' })
          sink.tell({ _tag: 'Closed' })
          return { _tag: 'Seeking' }
        }
        default:
          return state
      }
  }
}

const work = (state: State): ReadonlyArray<Work> => {
  switch (state._tag) {
    case 'Seeking':
      return [{ _tag: 'seek' }]
    case 'Coming':
      return [{ _tag: 'relist' }]
    case 'Loading':
      return [{ _tag: 'read', name: state.name, follows: state.follows }]
    case 'Playing':
      return [{ _tag: 'play', name: state.name, follows: false }]
    case 'Live':
      return [{ _tag: 'play', name: state.name, follows: true }]
    case 'Steered':
      return [{ _tag: 'play', name: state.name, follows: true }]
    default:
      return []
  }
}

export const Stage = {
  step: (state: State, event: Event, now: number, sink: Told): State => on(wake(state, now, sink), event, now, sink),
  on,
  wake,
  soon,
  work,
}
