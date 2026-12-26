import { apart, check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'

import { Parts } from '../src/record-dom/parts.machine'
import { Parts as Written } from '../src/record-dom/parts.written'
import { answered_by } from './recorders'

describe('the picture of a big page, in parts', () => {
  it.effect('is of the moment it was taken until the page changes, and never again after', () =>
    Effect.gen(function* () {
      const { problems, cases } = yield* check(Parts, {
        start: { _tag: 'Whole' },
        ends: answered_by({ slices: ['Said'] }),
        moves: {
          'a page that changed is not as it was': (before, after) => before._tag !== 'Changed' || after._tag !== 'Same',
          'its moment is one': (before, after) => before._tag !== 'Same' || after._tag !== 'Same' || before.at === after.at,
        },
      })
      assert.deepStrictEqual(problems, [])
      assert.deepStrictEqual(apart(cases, Written), [])
    }),
  )
})
