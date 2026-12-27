// Written by @turbotobias/nononono from Sight: change the machine, not this file.
// @effect-diagnostics preferEffectNumber:off plain sums keep a page small

export const EVERY_MS = 250
export const STILL_MS = 1000
export const BLANK_MS = 1000
export const BLANK_MOST_MS = 1024000

export type State =
  | { readonly _tag: 'Away' }
  | { readonly _tag: 'Blank'; readonly until: number; readonly wait: number }
  | { readonly _tag: 'Heard' }
  | { readonly _tag: 'Afar'; readonly until: number; readonly wait: number }
  | { readonly _tag: 'AfarAway' }

export type Event =
  | { readonly _tag: 'Found' }
  | { readonly _tag: 'Drawn' }
  | { readonly _tag: 'Handed' }
  | { readonly _tag: 'Left' }
  | { readonly _tag: 'Moved' }
  | { readonly _tag: 'Same' }

export type Command =
  | { readonly _tag: 'Look' }
  | { readonly _tag: 'Take' }
  | { readonly _tag: 'Again' }

export type Refusal = never

export type Work = never

export interface Told {
  readonly tell: (command: Command) => void
  readonly refuse: (refusal: Refusal) => void
}

type In<T extends State['_tag']> = Extract<State, { readonly _tag: T }>

const kept_Blank = (was: In<'Blank'>, made: In<'Blank'>): State =>
  was.until === made.until &&
  was.wait === made.wait
    ? was
    : made

const kept_Afar = (was: In<'Afar'>, made: In<'Afar'>): State =>
  was.until === made.until &&
  was.wait === made.wait
    ? was
    : made

const soon = (state: State): number => {
  switch (state._tag) {
    case 'Blank':
      return state.until
    case 'Afar':
      return state.until
    default:
      return Number.POSITIVE_INFINITY
  }
}

const fire = (state: State, now: number, sink: Told): State => {
  switch (state._tag) {
    case 'Blank': {
      sink.tell({ _tag: 'Look' })
      return kept_Blank(state, { _tag: 'Blank', until: now + Math.min((state.wait * 2), BLANK_MOST_MS), wait: Math.min((state.wait * 2), BLANK_MOST_MS) })
    }
    case 'Afar': {
      sink.tell({ _tag: 'Take' })
      return kept_Afar(state, { _tag: 'Afar', until: now + state.wait, wait: state.wait })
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
    case 'Away':
      switch (event._tag) {
        case 'Found': {
          sink.tell({ _tag: 'Look' })
          return { _tag: 'Blank', until: now + BLANK_MS, wait: BLANK_MS }
        }
        case 'Drawn': {
          return { _tag: 'Heard' }
        }
        case 'Handed': {
          sink.tell({ _tag: 'Take' })
          return { _tag: 'Afar', until: now + EVERY_MS, wait: EVERY_MS }
        }
        default:
          return state
      }
    case 'Blank':
      switch (event._tag) {
        case 'Found': {
          sink.tell({ _tag: 'Look' })
          return kept_Blank(state, { _tag: 'Blank', until: now + BLANK_MS, wait: BLANK_MS })
        }
        case 'Drawn': {
          return { _tag: 'Heard' }
        }
        case 'Handed': {
          sink.tell({ _tag: 'Take' })
          return { _tag: 'Afar', until: now + EVERY_MS, wait: EVERY_MS }
        }
        case 'Left': {
          return { _tag: 'Away' }
        }
        default:
          return state
      }
    case 'Heard':
      switch (event._tag) {
        case 'Found': {
          sink.tell({ _tag: 'Again' })
          return state
        }
        case 'Handed': {
          sink.tell({ _tag: 'Take' })
          return { _tag: 'Afar', until: now + EVERY_MS, wait: EVERY_MS }
        }
        default:
          return state
      }
    case 'Afar':
      switch (event._tag) {
        case 'Found': {
          sink.tell({ _tag: 'Again' })
          return state
        }
        case 'Handed': {
          sink.tell({ _tag: 'Take' })
          return kept_Afar(state, { _tag: 'Afar', until: now + EVERY_MS, wait: EVERY_MS })
        }
        case 'Left': {
          return { _tag: 'AfarAway' }
        }
        case 'Moved': {
          return kept_Afar(state, { _tag: 'Afar', until: now + EVERY_MS, wait: EVERY_MS })
        }
        case 'Same': {
          return kept_Afar(state, { _tag: 'Afar', until: now + Math.min((state.wait * 2), STILL_MS), wait: Math.min((state.wait * 2), STILL_MS) })
        }
        default:
          return state
      }
    case 'AfarAway':
      switch (event._tag) {
        case 'Found': {
          sink.tell({ _tag: 'Again' })
          return { _tag: 'Afar', until: now + EVERY_MS, wait: EVERY_MS }
        }
        case 'Handed': {
          sink.tell({ _tag: 'Take' })
          return { _tag: 'Afar', until: now + EVERY_MS, wait: EVERY_MS }
        }
        default:
          return state
      }
  }
}

export const Sight = {
  step: (state: State, event: Event, now: number, sink: Told): State => on(wake(state, now, sink), event, now, sink),
  on,
  wake,
  soon,
}
