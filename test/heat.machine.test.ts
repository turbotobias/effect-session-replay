import { apart, check } from '@turbotobias/interlock'
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'

import { Heat } from '../src/viewer/heat.machine'
import { Heat as Written, type State } from '../src/viewer/heat.written'
import { answered_by } from './recorders'

/** The page beneath the map, where there is one. */
const beneath = (state: State): string | false => {
  const lay = Arr.findFirst(Written.work(state), (one) => one._tag === 'lay')
  return Option.isSome(lay) && `${lay.value.path} on a ${lay.value.device}`
}

describe('the viewer’s heatmap', () => {
  it.effect('is of the page and the device chosen, over that page alone, and keeps a device picked by hand', () =>
    Effect.gen(function* () {
      const { problems, cases } = yield* check(Heat, {
        start: { _tag: 'Bare', aim: { device: 'phone', picked: false }, why: 'unasked' },
        ends: answered_by({ pages: ['Listed', 'NoPages', 'Broke'], sum: ['All', 'Broke'] }),
        always: {
          'a page lies beneath only where something was read of it': (state) =>
            (beneath(state) !== false) === (state._tag === 'Filling' || state._tag === 'Whole' || state._tag === 'Short'),
          'the page beneath is the one chosen': (state) => beneath(state) === false || !('path' in state) || beneath(state) === `${state.path} on a ${state.aim.device}`,
        },
        moves: {
          'a device picked by hand is kept': (before, after) => !before.aim.picked || after.aim.picked,
          'the device changes by hand, or by the first answer of a page': (before, after) =>
            before.aim.device === after.aim.device || after.aim.picked || before._tag === 'Reading',
          'what could not be read stays said until something else is asked for': (before, after) =>
            (before._tag !== 'Short' && before._tag !== 'Unread') || after._tag === before._tag || after._tag === 'Reading' || after._tag === 'Listing',
          'asked for again, the ask before is ended': (before, after) =>
            before._tag !== 'Listing' || after._tag !== 'Listing' || after.aim !== before.aim || before === after || before.turn !== after.turn,
        },
      })
      assert.deepStrictEqual(problems, [])
      assert.deepStrictEqual(apart(cases, Written), [])
    }),
  )
})
