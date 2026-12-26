import { check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Array from 'effect/Array'
import * as Effect from 'effect/Effect'

import { Press } from '../swift/Machines/press.machine'

describe('a finger on the screen of an iPhone app', () => {
  it.effect('says nothing where nothing may be known, and is a tap only where it came down', () =>
    Effect.gen(function* () {
      const { problems, cases } = yield* check(Press, {
        start: { _tag: 'Up' },
        moves: {
          'what is kept back is kept back to its end': (before, after) => before._tag !== 'Hidden' || after._tag !== 'Dragged',
        },
      })
      assert.deepStrictEqual(problems, [])
      for (const { state, told } of cases) {
        const said = Array.map(told, ({ _tag }) => _tag)
        if (state._tag === 'Up' || state._tag === 'Hidden') assert.notInclude(said, 'End')
        if (said.includes('Tap')) assert.deepStrictEqual([state._tag, said], ['Down', ['End', 'Tap']])
      }
    }),
  )
})
