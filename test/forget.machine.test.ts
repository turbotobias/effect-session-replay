import { apart, check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'

import { Forget } from '../src/viewer/forget.machine'
import { Forget as Written } from '../src/viewer/forget.written'
import { answered_by } from './recorders'

describe('a visit forgotten', () => {
  it.effect('is asked for one at a time, and gone only when that is known', () =>
    Effect.gen(function* () {
      const { problems, cases } = yield* check(Forget, {
        start: { _tag: 'Idle' },
        ends: answered_by({ forget: ['Done', 'Refused', 'Unknown'] }),
        moves: {
          'no other is asked for until this one is answered': (before, after) => before._tag !== 'Asking' || after._tag !== 'Asking' || before === after,
        },
      })
      assert.deepStrictEqual(problems, [])
      assert.deepStrictEqual(apart(cases, Written), [])
      const unknown = Arr.findFirst(cases, ({ state, event }) => state._tag === 'Asking' && Option.exists(event, ({ _tag }) => _tag === 'Unknown'))
      assert.deepStrictEqual(Option.map(unknown, ({ told }) => Arr.map(told, ({ _tag }) => _tag)), Option.some(['Unknown']), 'no answer is taken for neither a yes nor a no')
    }),
  )
})
