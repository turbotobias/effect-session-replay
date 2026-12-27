// Written by @turbotobias/nononono from Sends: change the machine, not this file.

export const MOST_FAILURES = 3

export type State =
  | { readonly _tag: 'Open'; readonly failures: number }
  | { readonly _tag: 'Sending'; readonly failures: number; readonly again: boolean }
  | { readonly _tag: 'Leaving'; readonly failures: number; readonly again: boolean }
  | { readonly _tag: 'Over' }
  | { readonly _tag: 'Forgetting' }
  | { readonly _tag: 'Forgotten' }

export type Event =
  | { readonly _tag: 'Flush'; readonly leaving: boolean; readonly gathered: boolean }
  | { readonly _tag: 'Left'; readonly gathered: boolean }
  | { readonly _tag: 'Landed'; readonly gathered: boolean }
  | { readonly _tag: 'Failed'; readonly too_much: boolean }
  | { readonly _tag: 'Owner'; readonly sent: boolean }

export type Command =
  | { readonly _tag: 'Send'; readonly leaving: boolean; readonly retry: boolean }
  | { readonly _tag: 'Keep' }
  | { readonly _tag: 'Drop' }
  | { readonly _tag: 'Disown' }
  | { readonly _tag: 'Forget' }

export type Refusal = never

export type Work = never

export interface Told {
  readonly tell: (command: Command) => void
  readonly refuse: (refusal: Refusal) => void
}

type In<T extends State['_tag']> = Extract<State, { readonly _tag: T }>

const kept_Sending = (was: In<'Sending'>, made: In<'Sending'>): State =>
  was.failures === made.failures &&
  was.again === made.again
    ? was
    : made

const kept_Leaving = (was: In<'Leaving'>, made: In<'Leaving'>): State =>
  was.failures === made.failures &&
  was.again === made.again
    ? was
    : made

const on = (state: State, event: Event, _now: number, sink: Told): State => {
  switch (state._tag) {
    case 'Open':
      switch (event._tag) {
        case 'Flush': {
          if (event.gathered) {
            sink.tell({ _tag: 'Send', leaving: event.leaving, retry: state.failures > 0 })
            return { _tag: 'Sending', failures: state.failures, again: false }
          }
          return state
        }
        case 'Left': {
          if (event.gathered) {
            sink.tell({ _tag: 'Send', leaving: true, retry: state.failures > 0 })
            return { _tag: 'Leaving', failures: state.failures, again: false }
          }
          return { _tag: 'Over' }
        }
        case 'Owner': {
          if (event.sent) {
            sink.tell({ _tag: 'Disown' })
            sink.tell({ _tag: 'Forget' })
            return { _tag: 'Forgotten' }
          }
          sink.tell({ _tag: 'Disown' })
          return { _tag: 'Forgotten' }
        }
        default:
          return state
      }
    case 'Sending':
      switch (event._tag) {
        case 'Flush': {
          if (event.leaving) {
            return kept_Sending(state, { _tag: 'Sending', failures: state.failures, again: true })
          }
          return state
        }
        case 'Left': {
          return { _tag: 'Leaving', failures: state.failures, again: true }
        }
        case 'Landed': {
          if (state.again && event.gathered) {
            sink.tell({ _tag: 'Send', leaving: true, retry: false })
            return kept_Sending(state, { _tag: 'Sending', failures: 0, again: false })
          }
          sink.tell({ _tag: 'Keep' })
          return { _tag: 'Open', failures: 0 }
        }
        case 'Failed': {
          if (event.too_much || (state.failures + 1) >= MOST_FAILURES) {
            sink.tell({ _tag: 'Drop' })
            sink.tell({ _tag: 'Keep' })
            return { _tag: 'Over' }
          }
          if (state.again) {
            sink.tell({ _tag: 'Send', leaving: true, retry: true })
            return kept_Sending(state, { _tag: 'Sending', failures: state.failures + 1, again: false })
          }
          sink.tell({ _tag: 'Keep' })
          return { _tag: 'Open', failures: state.failures + 1 }
        }
        case 'Owner': {
          sink.tell({ _tag: 'Disown' })
          return { _tag: 'Forgetting' }
        }
        default:
          return state
      }
    case 'Leaving':
      switch (event._tag) {
        case 'Landed': {
          if (state.again && event.gathered) {
            sink.tell({ _tag: 'Send', leaving: true, retry: false })
            return kept_Leaving(state, { _tag: 'Leaving', failures: 0, again: false })
          }
          return { _tag: 'Over' }
        }
        case 'Failed': {
          if (state.again && !(event.too_much) && !((state.failures + 1) >= MOST_FAILURES)) {
            sink.tell({ _tag: 'Send', leaving: true, retry: true })
            return kept_Leaving(state, { _tag: 'Leaving', failures: state.failures + 1, again: false })
          }
          sink.tell({ _tag: 'Drop' })
          return { _tag: 'Over' }
        }
        case 'Owner': {
          sink.tell({ _tag: 'Disown' })
          return { _tag: 'Forgetting' }
        }
        default:
          return state
      }
    case 'Over':
      switch (event._tag) {
        case 'Owner': {
          if (event.sent) {
            sink.tell({ _tag: 'Disown' })
            sink.tell({ _tag: 'Forget' })
            return { _tag: 'Forgotten' }
          }
          sink.tell({ _tag: 'Disown' })
          return { _tag: 'Forgotten' }
        }
        default:
          return state
      }
    case 'Forgetting':
      switch (event._tag) {
        case 'Landed': {
          sink.tell({ _tag: 'Forget' })
          return { _tag: 'Forgotten' }
        }
        case 'Failed': {
          sink.tell({ _tag: 'Drop' })
          sink.tell({ _tag: 'Forget' })
          return { _tag: 'Forgotten' }
        }
        default:
          return state
      }
    default:
      return state
  }
}

export const Sends = {
  step: on,
}
