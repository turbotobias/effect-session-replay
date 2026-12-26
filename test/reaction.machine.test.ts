import { apart, check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'

import { Reaction } from '../src/story/reaction.machine'
import { Reaction as Written } from '../src/story/reaction.written'

describe('the page watched after a tap', () => {
  it.effect('is said not to have answered once its time is up, and only when it did not', () =>
    Effect.gen(function* () {
      const { problems, cases } = yield* check(Reaction, { start: { _tag: 'Still' } })
      assert.deepStrictEqual(problems, [])
      assert.deepStrictEqual(apart(cases, Written), [])
      for (const { state, now, told } of cases) assert.lengthOf(told, state._tag === 'Watched' && state.until <= now ? 1 : 0)
    }),
  )
})
