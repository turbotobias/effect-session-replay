import { check } from '@turbotobias/nononono'
import { assert, describe, it } from '@effect/vitest'
import * as Array from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'

import { Visit } from '../swift/Machines/visit.machine'
import { answered_by } from './recorders'

type TState = typeof Visit.State.Type
const FRESH = { next: 'new', made: 0, refused: 0, left: Option.none(), flush: Option.none() } as const

/** How far it has come: none once it was stopped. */
const far = (state: TState) => ('far' in state ? Option.some(state.far) : Option.none())
const is = (state: TState, next: 'on' | 'over' | 'new') => Option.exists(far(state), (one) => one.next === next)
const stopped = (state: TState) => Option.isNone(far(state))

const LAST = 4_999
/** Chunks between the second and the last are alike, and so is every try after the second. */
const counted = (state: TState) =>
  Array.every([...('far' in state ? [state.far.made] : []), ...('seq' in state ? [state.seq] : [])], (count) => count < 2 || count >= LAST) &&
  !('tries' in state && state.tries > 1)

describe("an iPhone app's visit", () => {
  it.effect('goes one chunk at a time, and is forgotten whatever it was doing', () =>
    Effect.gen(function* () {
      const { problems, cases, complete } = yield* check(Visit, {
        start: { _tag: 'Resting', far: FRESH },
        ends: answered_by({ ask: ['Allowed', 'Denied'], send: ['Taken', 'Through', 'Gone', 'Refused', 'Unheard'], forget: ['Settled', 'Unforgotten'] }),
        also: [{ _tag: 'Resting', far: { ...FRESH, next: 'on', made: LAST } }],
        within: counted,
        limit: 60_000,
        always: {
          'only a visit that goes on is gathered': (state) => is(state, 'on') || !Option.exists(far(state), ({ flush }) => Option.isSome(flush)),
          'only what was made goes': (state) => !('seq' in state && 'far' in state) || state.far.made > 0,
          'one left for long waits for nothing but what is on its way': (state) =>
            !is(state, 'new') || state._tag === 'Resting' || state._tag === 'Sending',
        },
        moves: {
          'stopped is for good': (before, after) => !stopped(before) || stopped(after),
          'nothing comes after the end': (before, after) => before._tag !== 'Ended' || after._tag === 'Ended',
          'one that is over does not go on': (before, after) => !is(before, 'over') || !is(after, 'on'),
          'it is not asked to be forgotten while a chunk is on its way': (before, after) => before._tag !== 'Sending' || after._tag !== 'Forgetting',
        },
      })
      assert.deepStrictEqual(problems, [])
      assert.isTrue(complete)
      for (const { state, event, after, told } of cases) {
        if (Option.isNone(event)) continue
        const { value } = event
        // Whatever it was doing: what may be at the server is asked for, now or once what is on its way has come.
        if (value._tag === 'Stop' && value.forget && !stopped(state)) {
          const made = Option.exists(far(state), (one) => one.made > 0)
          assert.include(made ? ['Forgetting', 'Stopping'] : ['Ended'], after._tag)
          if (after._tag === 'Stopping') assert.isTrue(after.forget)
        }
        // A chunk stopped on its way is waited for, whatever else is said meanwhile.
        if (state._tag === 'Stopping' && value._tag === 'Stop') assert.strictEqual(after._tag, 'Stopping')
        // Only a visit that goes on gathers, and only a new one begins.
        if (Array.some(told, ({ _tag }) => _tag === 'Whole' || _tag === 'Returned')) assert.isTrue(is(after, 'on'))
        if (Array.some(told, ({ _tag }) => _tag === 'Begin')) assert.isTrue(is(state, 'new'))
      }
    }),
  )
})
