/**
 * A mark read back from a recording, field by field: what a player draws. Its own module, on
 * `effect/Option`: a tab that records only makes marks (`./mark.ts`), and loads none of this.
 */
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Record from 'effect/Record'

import { STEP, said_in, type TStoryKind, type TStoryMark, type TStoryOf } from './mark'

/** A finite number it says. */
const number_in = (value: object, key: string): Option.Option<number> =>
  Option.filter(Option.liftPredicate(said_in(value, key), Predicate.isNumber), Number.isFinite)
/** Words it says, at most `most`. */
const text_in = (value: object, key: string, most: number): Option.Option<string> =>
  Option.map(Option.liftPredicate(said_in(value, key), Predicate.isString), (said) => said.slice(0, most))
/** A count it says: whole, at least 0, at most `at_most`. */
const whole = (value: Option.Option<number>, at_most = 1e9): Option.Option<number> =>
  Option.map(value, (said) => (said <= 0 ? 0 : Math.min(at_most, Math.round(said))))
/** A place it says, rounded: 0 when it says none. */
const place_in = (value: object, key: string): number => Math.round(Option.getOrElse(number_in(value, key), () => 0))
const or_empty = (said: Option.Option<string>): string => Option.getOrElse(said, () => '')

/** How each kind of mark is read from a recorded object, at `at`: each field read and cut. A kind with no reader does not compile. */
const READ: { readonly [K in TStoryKind]: (value: object, at: number) => Option.Option<TStoryOf<K>> } = {
  error: (value, at) =>
    Option.map(text_in(value, 'what', 300), (what) => ({ k: 'error', at, what, where: or_empty(text_in(value, 'where', 200)) })),
  request: (value, at) =>
    Option.map(
      Option.all({ path: text_in(value, 'path', 200), status: whole(number_in(value, 'status'), 999), ms: whole(number_in(value, 'ms')) }),
      ({ path, status, ms }) => ({ k: 'request', at, method: Option.getOrElse(text_in(value, 'method', 10), () => 'GET'), path, status, ms }),
    ),
  rage: (value, at) => Option.some({ k: 'rage', at, x: place_in(value, 'x'), y: place_in(value, 'y') }),
  dead: (value, at) =>
    Option.some({
      k: 'dead',
      at,
      x: place_in(value, 'x'),
      y: place_in(value, 'y'),
      tag: or_empty(text_in(value, 'tag', 20)),
      text: or_empty(text_in(value, 'text', 60)),
    }),
  load: (value, at) =>
    number_in(value, 'ms').pipe(
      whole,
      Option.map((ms) => ({ k: 'load', at, path: or_empty(text_in(value, 'path', 200)), ms })),
    ),
  step: (value, at) =>
    text_in(value, 'name', 40).pipe(
      Option.filter((name) => STEP.test(name)),
      Option.map((name) => ({ k: 'step', at, name })),
    ),
  away: (value, at) =>
    number_in(value, 'ms').pipe(
      whole,
      Option.map((ms) => ({ k: 'away', at, ms })),
    ),
}

export const STORY_KINDS: ReadonlyArray<TStoryKind> = /* @__PURE__ */ Record.keys(READ)

/**
 * A mark, from what a recording says: only what a mark is, each field read and cut, so what a
 * player draws is always one. Anything else is none.
 */
// effect-allow(no-unknown): the input this reads (a recording's own), field by field: no Schema here, a guest's tab pays for it (this file's header)
export const mark_of = (value: unknown): TStoryMark | undefined => {
  if (!Predicate.isObject(value)) return undefined
  const kind = Arr.findFirst(STORY_KINDS, (each) => each === said_in(value, 'k'))
  return Option.all([kind, number_in(value, 'at')]).pipe(
    Option.flatMap(([k, at]): Option.Option<TStoryMark> => READ[k](value, at)),
    Option.getOrUndefined,
  )
}
