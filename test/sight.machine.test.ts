import { apart, check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'

import { Sight } from '../src/canvas/sight.machine'
import { BLANK_MOST_MS, Sight as Written, STILL_MS } from '../src/canvas/sight.written'

describe('how a canvas comes to be seen', () => {
  it.effect('is heard, or looked at, from when it is found: a worker’s for as long as it is on the page', () =>
    Effect.gen(function* () {
      const by_worker = ['Afar', 'AfarAway']
      const { problems, cases } = yield* check(Sight, {
        start: { _tag: 'Away' },
        moves: {
          'one handed to a worker stays the worker’s': (before, after) => !by_worker.includes(before._tag) || by_worker.includes(after._tag),
          'one that was drawn on is never asked for as a blank one': (before, after) => before._tag !== 'Heard' || !(after._tag === 'Blank' || after._tag === 'Away'),
        },
      })
      assert.deepStrictEqual(problems, [])
      assert.deepStrictEqual(apart(cases, Written), [])
      for (const { state, event, now, after, told } of cases) {
        if ('until' in after) assert.isAtMost(after.until, Math.max(now + (after._tag === 'Afar' ? STILL_MS : BLANK_MOST_MS), 'until' in state ? state.until : 0))
        if (event._tag === 'Some' && event.value._tag === 'Found') {
          assert.include(['Look', 'Again'], told.at(-1)?._tag, 'one found is looked at, whatever was known of it')
          assert.notInclude(['Away', 'AfarAway'], after._tag)
        }
      }
    }),
  )
})
