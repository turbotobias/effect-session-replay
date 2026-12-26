/** A page's marks, first to last (`src/record-marks/marking.machine.ts`): ended once, by whichever of the ways comes first. */
import { apart, check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'

import { Marking } from '../src/record-marks/marking.machine'
import { Marking as Written } from '../src/record-marks/marking.written'

describe('a page’s marks', () => {
  it.effect('end once, are looked at only while they are recorded, and leave the page as it was', () =>
    Effect.gen(function* () {
      const { problems, cases, complete } = yield* check(Marking, {
        start: { _tag: 'Recording', looks: Option.none() },
        moves: {
          'what has ended never records again': (before, after) => before._tag === 'Recording' || after._tag !== 'Recording',
          'stopped is for good': (before, after) => before._tag !== 'Stopped' || after._tag === 'Stopped',
        },
      })
      assert.deepStrictEqual(problems, [])
      assert.isTrue(complete)
      assert.deepStrictEqual(apart(cases, Written), [])

      for (const { state, after, told } of cases) {
        const has = (tag: string) => Arr.some(told, ({ _tag }) => _tag === tag)
        assert.strictEqual(has('End'), state._tag === 'Recording' && after._tag === 'Ending')
        assert.strictEqual(has('Off'), state._tag !== 'Stopped' && after._tag === 'Stopped')
        if (has('Look') && !has('End')) assert.strictEqual(state._tag, 'Recording')
      }
    }),
  )
})
