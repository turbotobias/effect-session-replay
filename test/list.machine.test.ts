import { apart, check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'

import { List } from '../src/viewer/list.machine'
import { List as Written } from '../src/viewer/list.written'
import { answered_by } from './recorders'

describe('the viewer’s list of visits', () => {
  it.effect('goes on from where it is, once at a time, and never from a list asked for before', () =>
    Effect.gen(function* () {
      const { problems, cases } = yield* check(List, {
        start: { _tag: 'Unasked' },
        ends: answered_by({ list: ['All', 'Some', 'Broke'], more: ['All', 'Some', 'Broke'] }),
        moves: {
          'the next page is asked for from the rows there are': (before, after) =>
            after._tag !== 'Reading' || ((before._tag === 'Partly' || before === after) && before.had === after.had && before.cursor === after.cursor),
          'asked for again, the ask before is ended': (before, after) => before._tag !== 'Asking' || after._tag !== 'Asking' || before === after || before.turn !== after.turn,
          'a list that could not be read goes on from nowhere': (before, after) => before._tag !== 'Denied' || after._tag === 'Denied' || after._tag === 'Asking',
          'a page that could not be read takes no row away': (before, after) => before._tag !== 'Reading' || after._tag !== 'Denied',
        },
      })
      assert.deepStrictEqual(problems, [])
      assert.deepStrictEqual(apart(cases, Written), [])
    }),
  )
})
