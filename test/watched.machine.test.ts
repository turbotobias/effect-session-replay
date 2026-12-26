/** Which visit a page records (`src/record-dom/watched.machine.ts`): held until a person is seen, over once the Worker says so. */
import { apart, check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'

import { Watched } from '../src/record-dom/watched.machine'
import { Watched as Written } from '../src/record-dom/watched.written'

const RECORDED = ['Held', 'Proved']
/** What a page does for each: watched for one visit, and a person listened for until one is seen. */
const WORK: Record<string, ReadonlyArray<string>> = { Held: ['watch', 'hear'], Proved: ['watch'], Private: ['watch'] }

describe('which visit a page records', () => {
  it.effect('sends nothing before a person is seen, and nothing of a visit called over', () =>
    Effect.gen(function* () {
      const { problems, cases, complete } = yield* check(Watched, {
        start: { _tag: 'None' },
        moves: {
          'a visit called over is not begun again': (before, after) =>
            before._tag !== 'Over' || !('visit' in after) || after._tag === 'Over' || after.visit !== before.visit,
          'closed is for good': (before, after) => before._tag !== 'Closed' || after._tag === 'Closed',
          'one visit ends before another begins': (before, after) =>
            !RECORDED.includes(before._tag) || !RECORDED.includes(after._tag) || !('visit' in before && 'visit' in after) || before.visit === after.visit,
          'a private page is left for a page that begins again': (before, after) => before._tag !== 'Private' || !RECORDED.includes(after._tag),
          'a person seen is not forgotten': (before, after) => before._tag !== 'Proved' || after._tag !== 'Held',
        },
      })
      assert.deepStrictEqual(problems, [])
      assert.isTrue(complete)
      assert.deepStrictEqual(apart(cases, Written), [])

      for (const { state, after, told } of cases) {
        // What is due as another event comes is told before it: from a visit that was a person's too.
        if (told.length > 0) assert.isTrue(after._tag === 'Proved' || state._tag === 'Proved', 'nothing goes but a person’s')
        const work = Arr.map(Watched.work(after), ({ _tag }) => _tag)
        assert.deepStrictEqual(work, WORK[after._tag] ?? [])
      }
    }),
  )
})
