import { apart, check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'

import { Screen } from '../src/canvas/screen.machine'
import { Screen as Written, type State } from '../src/canvas/screen.written'
import { answered_by } from './recorders'

const reads = (state: State): boolean => state._tag === 'Reading' || state._tag === 'Retrying'

describe('a film read by a browser', () => {
  it.effect('is said not to be read once, until a picture has come', () =>
    Effect.gen(function* () {
      const { problems, cases } = yield* check(Screen, {
        start: { _tag: 'Shut' },
        ends: answered_by({ decode: ['Broke'] }),
        moves: {
          'after one that could not be read, only a picture or its owner has it said again': (before, after) =>
            before._tag !== 'Failed' || after._tag !== 'Reading',
        },
      })
      assert.deepStrictEqual(problems, [])
      assert.deepStrictEqual(apart(cases, Written), [])
      for (const { state, after, told } of cases) {
        assert.strictEqual(told.length, state._tag === 'Reading' && after._tag === 'Failed' ? 1 : 0)
        assert.strictEqual(Written.work(after).length, reads(after) ? 1 : 0, 'a decoder is open while it reads, and only then')
      }
    }),
  )
})
