/** How the log's chunks go (`src/record/sends.machine.ts`): every order the page's end, an answer and the owner's sign-in may come in. */
import { apart, check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'

import { Sends } from '../src/record/sends.machine'
import { Sends as Written } from '../src/record/sends.written'

const GATHERS = ['Open', 'Sending']
const UNDER_WAY = ['Sending', 'Leaving', 'Forgetting']
const OWNERS = ['Forgetting', 'Forgotten']

describe('how what a tab gathers goes', () => {
  it.effect('is one chunk at a time, never the owner’s, and deleted once nothing of it is on its way', () =>
    Effect.gen(function* () {
      const { problems, cases, complete } = yield* check(Sends, {
        start: { _tag: 'Open', failures: 0 },
        moves: {
          'what has ended never gathers again': (before, after) => GATHERS.includes(before._tag) || !GATHERS.includes(after._tag),
          'the owner’s stays the owner’s': (before, after) => !OWNERS.includes(before._tag) || OWNERS.includes(after._tag),
        },
      })
      assert.deepStrictEqual(problems, [])
      assert.isTrue(complete)
      assert.deepStrictEqual(apart(cases, Written), [])

      const answered = (event: Option.Option<{ readonly _tag: string }>) => Option.exists(event, ({ _tag }) => _tag === 'Landed' || _tag === 'Failed')
      for (const { state, event, after, told } of cases) {
        const count = (tag: string) => Arr.filter(told, ({ _tag }) => _tag === tag).length
        const free = !UNDER_WAY.includes(state._tag) || answered(event)
        assert.isAtMost(count('Send'), free ? 1 : 0, 'a chunk goes only when none is under way')
        assert.isAtMost(count('Forget'), free ? 1 : 0, 'and is deleted only then')
        if (OWNERS.includes(after._tag)) assert.strictEqual(count('Send') + count('Keep'), 0, 'nothing of the owner’s is sent or kept')
        if (count('Send') > 0) assert.include(UNDER_WAY, after._tag)
      }
    }),
  )
})
