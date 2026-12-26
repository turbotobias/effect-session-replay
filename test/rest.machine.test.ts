import { apart, check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'

import { Rest } from '../src/record-dom/rest.machine'
import { Rest as Written } from '../src/record-dom/rest.written'

describe('what is said once it has rested, or once enough has gathered', () => {
  it.effect('is said once each time, and put off only by a call that puts it off', () =>
    Effect.gen(function* () {
      const { problems, cases } = yield* check(Rest, { start: { _tag: 'Quiet' } })
      assert.deepStrictEqual(problems, [])
      assert.deepStrictEqual(apart(cases, Written), [])
      for (const { state, event, now, after, told } of cases) {
        const said = state._tag === 'Waiting' && state.until <= now
        assert.lengthOf(told, said ? 1 : 0, 'said as its time comes, and at no other')
        if (event._tag === 'Some' && event.value._tag === 'Called' && state._tag === 'Waiting' && !said) assert.strictEqual(after, state)
      }
    }),
  )
})
