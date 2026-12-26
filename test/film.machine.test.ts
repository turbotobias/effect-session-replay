import { apart, check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'

import { Film } from '../src/canvas/film.machine'
import { EVERY_MS, Film as Written, HELD_MS, IDLE_MS } from '../src/canvas/film.written'

describe('the film of a canvas', () => {
  it.effect('loses no drawing, goes at most so often, and keeps no encoder it has no use for', () =>
    Effect.gen(function* () {
      const { problems, cases } = yield* check(Film, {
        start: { _tag: 'Blank' },
        moves: {
          'one that may not be read is never asked again': (before, after) => before._tag !== 'Never' || after._tag === 'Never',
          'what was copied is never forgotten': (before, after) => before._tag === 'Blank' || after._tag !== 'Blank',
        },
      })
      assert.deepStrictEqual(problems, [])
      assert.deepStrictEqual(apart(cases, Written), [])
      for (const { state, event, now, after, told } of cases) {
        const gives = Arr.countBy(told, ({ _tag }) => _tag === 'Give')
        const lets_go = Arr.some(told, ({ _tag }) => _tag === 'LetGo')
        const waits = state._tag === 'Filming' && state.until > now
        if (waits) assert.strictEqual(gives, 0, 'a frame waits for its time')
        if ('until' in after) assert.isAtMost(after.until, Math.max(now + (after._tag === 'Resting' ? IDLE_MS : HELD_MS), 'until' in state ? state.until : 0))
        if (gives > 0 && after._tag === 'Filming' && event._tag === 'None') assert.strictEqual(after.until, now + EVERY_MS)
        if ((state._tag === 'Filming' || state._tag === 'Resting') && (after._tag === 'Still' || after._tag === 'Never')) assert.isTrue(lets_go)
        const drawn = event._tag === 'Some' && (event.value._tag === 'Copied' || event.value._tag === 'Anew')
        if (drawn && after._tag !== 'Never') assert.isTrue(after._tag === 'Filming' && (after.fresh || gives > 0), 'a drawing goes, or waits to')
        if (state._tag === 'Filming' && state.fresh && after._tag === 'Filming' && !after.fresh) assert.isAbove(gives, 0)
      }
    }),
  )
})
