import { apart, check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'

import { Showing } from '../src/player-dom/film.machine'
import { Showing as Written } from '../src/player-dom/film.written'

describe('the pictures of a film', () => {
  it.effect('are made one at a time, and each is shown or let go', () =>
    Effect.gen(function* () {
      const { problems, cases } = yield* check(Showing, {
        start: { _tag: 'Idle' },
        moves: { 'closed is for good': (before, after) => before._tag !== 'Closed' || after._tag === 'Closed' },
      })
      assert.deepStrictEqual(problems, [])
      assert.deepStrictEqual(apart(cases, Written), [])
      for (const { state, event, after, told } of cases) {
        const said = Arr.map(told, ({ _tag }) => _tag)
        const heard = event._tag === 'Some' ? event.value._tag : undefined
        // Closed, nothing is shown, said or made any more.
        const kept = state._tag === 'Closed' || state._tag === 'Idle' ? 'Drop' : 'Show'
        assert.deepStrictEqual(Arr.filter(said, (tag) => tag === 'Show' || tag === 'Drop'), heard === 'Ready' ? [kept] : [])
        // One is begun only where none is being made: from rest, or as the last is done.
        if (said.includes('Make')) assert.isTrue(after._tag === 'Making' && (state._tag === 'Idle' || heard === 'Ready' || heard === 'Broke'))
        assert.strictEqual(said.includes('End'), state._tag !== 'Closed' && after._tag === 'Closed')
      }
    }),
  )
})
