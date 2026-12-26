/**
 * A board of numbers counted from the visits, by `./board.machine.ts`: counted anew when asked, the numbers before drawn
 * until then, and none once that failed. What was counted is kept beside the machine, which says whether it stands.
 */
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Ref from 'effect/Ref'

import { start } from '../host'
import { Board, type State } from './board.written'
import { place } from './edge'

/** What came of counting: the numbers with what they were counted by, a question that names nothing, or no answer. */
// effect-allow(prefer-schema): said by a board's own count and drawn at once, never data to decode; the viewer reaches no Schema
export type TCounting<A> = { readonly _tag: 'Came'; readonly counted: A } | { readonly _tag: 'Unnamed' } | { readonly _tag: 'Broke' }

/** A board in this Scope: `count` counts, and `draw` draws it as it stands, each time that changes. */
export const counting = Effect.fnUntraced(function* <A>(count: Effect.Effect<TCounting<A>>, draw: (state: State) => void) {
  const at = yield* place
  const last = yield* Ref.make(Option.none<A>())
  const kept = Effect.tap(count, (came) => (came._tag === 'Came' ? Ref.set(last, Option.some(came.counted)) : Effect.void))
  const drawn = (): void => draw(board.state)
  const board = start(Board, {
    start: { _tag: 'Unasked' },
    tell: drawn,
    work: { count: (_, answer) => at.begin(kept, ({ _tag }) => answer({ _tag }), (): TCounting<A> => ({ _tag: 'Broke' })) },
  })
  return {
    /** Counted again, until it is drawn or asked for once more. */
    recount: Effect.suspend(() => {
      board.send({ _tag: 'Count' })
      return at.answered
    }),
    /** There is something to name now: counted, when there was not before. */
    named: () => void board.send({ _tag: 'Named' }),
    /** The numbers that stand: those counted last, also while the next are counted. */
    standing: (): Option.Option<A> => {
      const { state } = board
      return state._tag === 'Counted' || (state._tag === 'Counting' && state.had) ? Ref.getUnsafe(last) : Option.none()
    },
  }
})
