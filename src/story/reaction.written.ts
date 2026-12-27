// Written by @turbotobias/nononono from Reaction: change the machine, not this file.

export type State =
  | { readonly _tag: 'Still' }
  | { readonly _tag: 'Watched'; readonly until: number }
  | { readonly _tag: 'Changed' }

export type Event =
  | { readonly _tag: 'Tapped'; readonly ms: number }
  | { readonly _tag: 'Changed' }
  | { readonly _tag: 'Stop' }

export type Command =
  | { readonly _tag: 'Unanswered' }

export type Refusal = never

export type Work =
  | { readonly _tag: 'watch'; readonly until: number }

export interface Told {
  readonly tell: (command: Command) => void
  readonly refuse: (refusal: Refusal) => void
}

type In<T extends State['_tag']> = Extract<State, { readonly _tag: T }>

const kept_Watched = (was: In<'Watched'>, made: In<'Watched'>): State =>
  was.until === made.until
    ? was
    : made

const soon = (state: State): number => {
  switch (state._tag) {
    case 'Watched':
      return state.until
    default:
      return Number.POSITIVE_INFINITY
  }
}

const fire = (state: State, _now: number, sink: Told): State => {
  switch (state._tag) {
    case 'Watched': {
      sink.tell({ _tag: 'Unanswered' })
      return { _tag: 'Still' }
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

const on = (state: State, event: Event, now: number, _sink: Told): State => {
  switch (state._tag) {
    case 'Still':
      switch (event._tag) {
        case 'Tapped': {
          return { _tag: 'Watched', until: now + event.ms }
        }
        default:
          return state
      }
    case 'Watched':
      switch (event._tag) {
        case 'Tapped': {
          return kept_Watched(state, { _tag: 'Watched', until: now + event.ms })
        }
        case 'Changed': {
          return { _tag: 'Changed' }
        }
        case 'Stop': {
          return { _tag: 'Still' }
        }
        default:
          return state
      }
    case 'Changed':
      switch (event._tag) {
        case 'Tapped': {
          return { _tag: 'Watched', until: now + event.ms }
        }
        case 'Stop': {
          return { _tag: 'Still' }
        }
        default:
          return state
      }
  }
}

const work = (state: State): ReadonlyArray<Work> => {
  switch (state._tag) {
    case 'Watched':
      return [{ _tag: 'watch', until: state.until }]
    default:
      return []
  }
}

export const Reaction = {
  step: (state: State, event: Event, now: number, sink: Told): State => on(wake(state, now, sink), event, now, sink),
  on,
  wake,
  soon,
  work,
}
