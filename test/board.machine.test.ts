import { apart, check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'

import { Board } from '../src/viewer/board.machine'
import { Board as Written, type State } from '../src/viewer/board.written'
import { answered_by } from './recorders'

/** Numbers stand on the board: those counted last, also while the next are counted. */
const stand = (state: State): boolean => state._tag === 'Counted' || (state._tag === 'Counting' && state.had)

describe('a board of numbers', () => {
  it.effect('shows those counted last while the next are counted, and none once that failed', () =>
    Effect.gen(function* () {
      const { problems, cases } = yield* check(Board, {
        start: { _tag: 'Unasked' },
        ends: answered_by({ count: ['Came', 'Unnamed', 'Broke'] }),
        moves: {
          'numbers stand because they were counted, or stood already': (before, after) => !stand(after) || stand(before) || (before._tag === 'Counting' && after._tag === 'Counted'),
          'numbers that failed or named nothing are gone until others are counted': (before, after) =>
            (before._tag !== 'Failed' && before._tag !== 'Unnamed') || !stand(after),
          'asked for again, the ask before is ended': (before, after) => before._tag !== 'Counting' || after._tag !== 'Counting' || before === after || before.turn !== after.turn,
        },
      })
      assert.deepStrictEqual(problems, [])
      assert.deepStrictEqual(apart(cases, Written), [])
    }),
  )
})
