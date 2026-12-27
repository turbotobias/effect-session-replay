// Written by @turbotobias/nononono from Packs: change the machine, not this file.

export const ANSWER_MS = 10000
export const REST_MS = 5000
export const MOST_SILENT = 2

export type State =
  | { readonly _tag: 'None'; readonly silent: number }
  | { readonly _tag: 'Working'; readonly silent: number; readonly until: number }
  | { readonly _tag: 'Resting'; readonly until: number }
  | { readonly _tag: 'Alone' }

export type Event =
  | { readonly _tag: 'Asked' }
  | { readonly _tag: 'Answered' }
  | { readonly _tag: 'Refused' }

export type Command =
  | { readonly _tag: 'Ask' }
  | { readonly _tag: 'Gzip' }
  | { readonly _tag: 'Remember' }

export type Refusal = never

export type Work =
  | { readonly _tag: 'worker' }

export interface Told {
  readonly tell: (command: Command) => void
  readonly refuse: (refusal: Refusal) => void
}

const soon = (state: State): number => {
  switch (state._tag) {
    case 'Working':
      return state.until
    case 'Resting':
      return state.until
    default:
      return Number.POSITIVE_INFINITY
  }
}

const fire = (state: State, _now: number, sink: Told): State => {
  switch (state._tag) {
    case 'Working': {
      if ((state.silent + 1) >= MOST_SILENT) {
        sink.tell({ _tag: 'Gzip' })
        return { _tag: 'Alone' }
      }
      sink.tell({ _tag: 'Gzip' })
      return { _tag: 'None', silent: state.silent + 1 }
    }
    case 'Resting': {
      return { _tag: 'None', silent: 0 }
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
    case 'None':
      switch (event._tag) {
        case 'Asked': {
          sink.tell({ _tag: 'Ask' })
          return { _tag: 'Working', silent: state.silent, until: now + ANSWER_MS }
        }
        default:
          return state
      }
    case 'Working':
      switch (event._tag) {
        case 'Answered': {
          return { _tag: 'Resting', until: now + REST_MS }
        }
        case 'Refused': {
          sink.tell({ _tag: 'Remember' })
          sink.tell({ _tag: 'Gzip' })
          return { _tag: 'Alone' }
        }
        default:
          return state
      }
    case 'Resting':
      switch (event._tag) {
        case 'Asked': {
          sink.tell({ _tag: 'Ask' })
          return { _tag: 'Working', silent: 0, until: now + ANSWER_MS }
        }
        case 'Refused': {
          return { _tag: 'None', silent: 0 }
        }
        default:
          return state
      }
    case 'Alone':
      switch (event._tag) {
        case 'Asked': {
          sink.tell({ _tag: 'Gzip' })
          return state
        }
        default:
          return state
      }
  }
}

const work = (state: State): ReadonlyArray<Work> => {
  switch (state._tag) {
    case 'Working':
      return [{ _tag: 'worker' }]
    case 'Resting':
      return [{ _tag: 'worker' }]
    default:
      return []
  }
}

export const Packs = {
  step: (state: State, event: Event, now: number, sink: Told): State => on(wake(state, now, sink), event, now, sink),
  on,
  wake,
  soon,
  work,
}
