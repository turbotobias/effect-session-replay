import { check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'

import { Vigil } from '../swift/Machines/vigil.machine'

describe("when an iPhone app's screen is looked at again", () => {
  it.effect('wakes the main thread once for what came too soon, and never while the app is left', () =>
    Effect.gen(function* () {
      const { problems } = yield* check(Vigil, {
        start: { _tag: 'Calm', from: 0 },
        also: [{ _tag: 'Asleep' }],
        moves: {
          'ended is for good': (before, after) => before._tag !== 'Ended' || after._tag === 'Ended',
          'left, it is woken for nothing until it is back': (before, after) => before._tag !== 'Asleep' || after._tag !== 'Waiting',
        },
      })
      assert.deepStrictEqual(problems, [])
    }),
  )
})
