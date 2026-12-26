import { apart, check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'

import { Throttle } from '../src/record-dom/throttle.machine'
import { Throttle as Written } from '../src/record-dom/throttle.written'

describe('what is said at most so often', () => {
  it.effect('is said once each time, and never waits longer than it was told to', () =>
    Effect.gen(function* () {
      const { problems, cases } = yield* check(Throttle, {
        start: { _tag: 'Quiet', from: 0 },
        moves: {
          'a call while one waits moves nothing': (before, after) => before._tag !== 'Waiting' || after._tag !== 'Waiting' || before === after,
        },
      })
      assert.deepStrictEqual(problems, [])
      assert.deepStrictEqual(apart(cases, Written), [])
    }),
  )
})
