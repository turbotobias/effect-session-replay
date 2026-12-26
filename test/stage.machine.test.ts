import { apart, check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Equal from 'effect/Equal'

import { Stage } from '../src/viewer/stage.machine'
import { Stage as Written, type State } from '../src/viewer/stage.written'
import { answered_by } from './recorders'

/** The visit on the stage, which alone can be forgotten; one that is only waited for is not there yet. */
const open = (state: State): string | false => {
  switch (state._tag) {
    case 'Loading':
    case 'Playing':
    case 'Live':
    case 'Steered':
    case 'Blank':
      return state.name
    default:
      return false
  }
}
const plays = (state: State): boolean => state._tag === 'Playing' || state._tag === 'Live' || state._tag === 'Steered'
const followed = (state: State): boolean => state._tag === 'Live' || state._tag === 'Steered'

describe('what the viewer’s stage holds', () => {
  it.effect('plays a visit only once it is read, forgets only the one there, and never stops waiting for one', () =>
    Effect.gen(function* () {
      const { problems, cases } = yield* check(Stage, {
        start: { _tag: 'Empty' },
        ends: answered_by({ seek: ['Found', 'Nobody'], relist: ['Listed'], read: ['Read', 'Unread'] }),
        always: {
          'a visit waited for is asked for again within 1.5 s': (state, now) => state._tag !== 'Waiting' || state.until <= now + 1_500,
        },
        moves: {
          'a visit plays once it is read, and until another is asked for': (before, after) =>
            !plays(after) || (open(before) === open(after) && (plays(before) || before._tag === 'Loading')),
          'a visit that plays is not drawn again as its newest moment is left or gone to': (before, after) =>
            !plays(before) || !plays(after) || Equal.equals(Written.work(before), Written.work(after)),
          'a visit is forgotten off the stage, and no wait for one': (before, after) => after._tag !== 'Forgotten' || before._tag === 'Forgotten' || open(before) !== false,
          'one on its own time has no newest moment to go to': (before, after) => !plays(before) || !plays(after) || followed(before) === followed(after),
          'one followed is played as it happens, one opened from its start': (before, after) =>
            before._tag !== 'Loading' || !plays(after) || after._tag === (before.follows ? 'Live' : 'Playing'),
          'a wait ends in a visit, or in something else asked for': (before, after) =>
            (before._tag !== 'Seeking' && before._tag !== 'Waiting') || (after._tag !== 'Empty' && after._tag !== 'Forgotten' && after._tag !== 'Blank' && !plays(after)),
        },
      })
      assert.deepStrictEqual(problems, [])
      assert.deepStrictEqual(apart(cases, Written), [])
    }),
  )
})
