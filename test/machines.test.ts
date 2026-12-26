/** The files written from the core's machines are what the machines say today. After a change to one: `pnpm machines`. */
import { assert, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'

import { machines_stale } from '../scripts/machines.mjs'

describe('a machine written out', () => {
  it.live('is the file kept beside it', () =>
    Effect.gen(function* () {
      const stale = yield* Effect.promise(machines_stale)
      assert.deepStrictEqual(stale, [], 'run `pnpm machines`')
    }),
  )
})
