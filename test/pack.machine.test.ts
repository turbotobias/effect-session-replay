/** Who gzips a chunk (`src/record-dom/pack.machine.ts`): a worker that answers, refuses, or is never heard of again. */
import { apart, check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'

import { Packs } from '../src/record-dom/pack.machine'
import { Packs as Written } from '../src/record-dom/pack.written'
import { answered_by } from './recorders'

describe('who gzips a chunk', () => {
  it.effect('is one of them for each, and the tab remembers a refusal, never a silence', () =>
    Effect.gen(function* () {
      const { problems, cases, complete } = yield* check(Packs, {
        start: { _tag: 'None', silent: 0 },
        ends: answered_by({ worker: ['Refused'] }),
        moves: { 'a page that gzips itself asks no worker again': (before, after) => before._tag !== 'Alone' || after._tag === 'Alone' },
      })
      assert.deepStrictEqual(problems, [])
      assert.isTrue(complete)
      assert.deepStrictEqual(apart(cases, Written), [])
      const broken = Arr.filter(cases, ({ state, event }) => state._tag === 'Resting' && Option.exists(event, ({ _tag }) => _tag === 'Refused'))
      assert.isNotEmpty(broken)
      for (const { after } of broken) assert.strictEqual(after._tag, 'None', 'one that broke while it rested is asked nothing more')

      for (const { state, event, after, told } of cases) {
        const tags = Arr.map(told, ({ _tag }) => _tag)
        const is = (tag: string) => Option.exists(event, ({ _tag }) => _tag === tag)
        assert.strictEqual(tags.includes('Remember'), state._tag === 'Working' && is('Refused') && after._tag === 'Alone')
        // A chunk at the worker is the worker's until it answers, or the page's: never nobody's, never both's.
        if (state._tag === 'Working' && after._tag !== 'Working') assert.strictEqual(tags.includes('Gzip'), after._tag !== 'Resting')
        if (is('Asked') && state._tag !== 'Working') assert.lengthOf(Arr.filter(tags, (tag) => tag === 'Ask' || tag === 'Gzip'), 1)
      }
    }),
  )
})
