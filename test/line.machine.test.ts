import { apart, check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'

import { head_of } from '../src/player-dom/line'
import { Line } from '../src/player-dom/line.machine'
import { Line as Written, type State } from '../src/player-dom/line.written'
import { answered_by } from './recorders'

const moves = (state: State): boolean => state._tag === 'Playing' || state._tag === 'Live'

describe('what a player is doing', () => {
  it.effect('is one thing at a time, and nothing moves one that was let go', () =>
    Effect.gen(function* () {
      const { problems, cases } = yield* check(Line, {
        start: { _tag: 'Still', at: 0, rate: 1 },
        ends: answered_by({ frames: ['Broke'] }),
        moves: {
          'let go is for good': (before, after) => before._tag !== 'Gone' || after === before,
          'it is let go where it was': (before, after, now) =>
            after._tag !== 'Gone' || before._tag === 'Gone' || after.at === head_of(before, now),
          'another speed leaves it where it is, doing what it did': (before, after, now) =>
            before._tag === 'Gone' ||
            after._tag === 'Gone' ||
            before.rate === after.rate ||
            (before._tag === after._tag && head_of(before, now) === head_of(after, now)),
          'only one that follows is stuck': (before, after) => after._tag !== 'Stuck' || before._tag === 'Live' || before._tag === 'Stuck',
        },
      })
      assert.deepStrictEqual(problems, [])
      assert.deepStrictEqual(apart(cases, Written), [])
      for (const { state, event, now, after, told } of cases) {
        // The end is told of one that plays, once it stands.
        assert.strictEqual(told.length, state._tag === 'Playing' && after._tag === 'Still' && event._tag === 'Some' && event.value._tag === 'End' ? 1 : 0)
        // A frame that fails moves nothing.
        if (event._tag === 'Some' && event.value._tag === 'Broke') assert.strictEqual(head_of(after, now), head_of(state, now))
        assert.strictEqual(Written.work(after).length, moves(after) ? 1 : 0, 'frames are drawn while it moves, and only then')
      }
    }),
  )
})
