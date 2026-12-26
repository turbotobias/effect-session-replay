import { apart, check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'

import { Styles } from '../src/record-dom/styles.machine'
import { AGAIN_MS, Styles as Written } from '../src/record-dom/styles.written'
import { answered_by } from './recorders'

describe('the styles a script adopted', () => {
  it.effect('are read again as soon as they may be others, no more than so often on a busy page, and before it goes', () =>
    Effect.gen(function* () {
      const { problems, cases } = yield* check(Styles, {
        start: { _tag: 'Read' },
        ends: answered_by({ script: ['Done'] }),
        moves: {
          'what waits is not put off': (before, after) => !('until' in before && 'until' in after) || after.until === before.until,
          'what waits ends as they are read, and in no other way': (before, after) => !('until' in before) || 'until' in after || after._tag === 'Read',
        },
      })
      assert.deepStrictEqual(problems, [])
      assert.deepStrictEqual(apart(cases, Written), [])
      for (const { state, event, now, after, told } of cases) {
        if ('until' in after) assert.isAtMost(after.until, Math.max(now + AGAIN_MS, 'until' in state ? state.until : 0))
        if (state._tag === 'Read' || after._tag !== 'Read') continue
        assert.strictEqual(told[0]?._tag, 'Look', 'nothing that waited is left unread')
        if (event._tag === 'Some' && event.value._tag === 'Leave') assert.lengthOf(told, 1)
      }
    }),
  )
})
