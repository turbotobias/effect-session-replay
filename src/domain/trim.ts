/**
 * What the session replay's recorder leaves out of an entry before it is
 * encoded (Pace's D598), and what it says in its place.
 *
 * Effect UI's log hands over every value as the runtime holds it: an `update`
 * carries the props it saw and the query results it read, whether or not they
 * moved. Most are small. A few are whole lists — the atlas's map and filters
 * are given every race on it as props, 29 MB of JSON at production's size,
 * and the map updates a dozen times as it settles: 380 MB in the first ten
 * seconds, measured, before this. Encoding that would hold the reader's tab
 * for seconds, so what is left out is left out before the encoder sees it:
 *
 * - an `update`'s props, when they are the very value the instance was last
 *   given (`Mounted`, `PropsChanged`): sent as {@link SAME};
 * - its query results, when they are the very value it last sent: left out,
 *   which a player reads as unmoved;
 * - any value — props, a Model, a message, query results, a mount's args —
 *   whose JSON passes {@link MAX_VALUE_BYTES}: counted only until it does, and
 *   sent as `{ "~truncated": n }`, the size it had reached. A player keeps the
 *   state it had.
 *
 * Total and synchronous, so plain functions (R1). Generic over what it reads
 * of an entry, so a test hands it plain objects.
 *
 * `size_past` is the one loop kept: it runs over every value of every entry
 * the recorder sees, and it walks with a stack of its own, so a value that
 * holds itself, or a list nested ten thousand deep, stops at the budget
 * instead of at the engine's call stack.
 *
 * @see ../record — where entries are trimmed, encoded and sent
 * @see ../player — what a player makes of the marks
 */
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'

/**
 * The most one value is sent at, in bytes of JSON. The event page's opening is
 * ~40 kB; a value five times that is a list nobody watches row by row.
 */
export const MAX_VALUE_BYTES = 200_000

/** What an `update`'s props are sent as when they are the props the instance already had: `{ "~same": true }`. */
export const SameMark = Schema.Struct({ '~same': Schema.Literal(true) })

/** What a value too large to send is sent as: `{ "~truncated": n }`, the size it had reached, in bytes of JSON. */
export const TruncatedMark = Schema.Struct({ '~truncated': Schema.Number })

/** What an `update`'s props are sent as when they are the props the instance already had. */
export const SAME = { '~same': true } as const satisfies typeof SameMark.Type

/** What a value too large to send is sent as: the size it had reached, in bytes of JSON. */
export const truncated = (bytes: number): typeof TruncatedMark.Type => ({ '~truncated': bytes })

/**
 * What `trimmed` reads of an entry (`MessageLog.Entry`): its tag, its instance, and the values it
 * may leave out, as the runtime holds them — read here only for their size and their identity.
 */
const Trimmable = Schema.Struct({
  _tag: Schema.String,
  instance: Schema.optional(Schema.Number),
  props: Schema.optionalKey(Schema.Unknown),
  model: Schema.optionalKey(Schema.Unknown),
  message: Schema.optionalKey(Schema.Unknown),
  queries: Schema.optionalKey(Schema.Unknown),
  result: Schema.optionalKey(Schema.Unknown),
  args: Schema.optionalKey(Schema.Unknown),
  source: Schema.optionalKey(Schema.Unknown),
})
type TTrimmable = typeof Trimmable.Type

/** A value an entry holds, as the runtime holds it: what `size_past` counts. */
type TValue = TTrimmable['props']

/**
 * How large `value` is as JSON, counted until it passes `most`: the count
 * where it stopped, or `null` for a value within it. A function or a symbol
 * counts nothing, as JSON keeps nothing of them. Every value counts at least
 * a byte, so a value that holds itself stops too.
 */
export const size_past = (value: TValue, most: number): number | null => {
  // effect-allow(no-let): the count of the one loop the recorder runs over every value it sees (see above)
  let total = 0
  const stack: Array<TValue> = [value]
  // effect-allow(no-loop): a stack of its own, so a value that holds itself stops at the budget, not the call stack
  while (stack.length > 0) {
    const next = stack.pop()
    if (Predicate.isString(next)) total += next.length + 2
    else if (Predicate.isNumber(next) || Predicate.isBigInt(next)) total += 8
    else if (Predicate.isBoolean(next) || Predicate.isNullish(next)) total += 5
    else if (Arr.isArray(next)) {
      total += 2
      // effect-allow(no-loop): stops inside a list as soon as the budget is passed, not after it
      for (const item of next) {
        total += 1
        if (total > most) return total
        stack.push(item)
      }
    } else if (Predicate.isObject(next)) {
      total += 2
      // effect-allow(no-loop): stops inside an object as soon as the budget is passed, not after it
      for (const key of Object.keys(next)) {
        total += key.length + 4
        if (total > most) return total
        stack.push(next[key])
      }
    }
    if (total > most) return total
  }
  return null
}

/**
 * An instance's last props and last query results, by its number: what `same` is judged against.
 * The recorder's memory, written as it goes: each a plain object (`Predicate.isObject`).
 */
export const Held = Schema.Struct({
  props: Schema.declare(Predicate.isObject),
  queries: Schema.declare(Predicate.isObject),
})
export type THeld = typeof Held.Type

export const held_none = (): THeld => ({ props: {}, queries: {} })

const TOO_LARGE = ['model', 'message', 'queries', 'result', 'args'] as const

/** The value put in each field `trimmed` left out, once the entry is encoded. */
export const TrimMarks = Schema.Struct({
  props: Schema.optionalKey(Schema.Union([SameMark, TruncatedMark])),
  model: Schema.optionalKey(TruncatedMark),
  message: Schema.optionalKey(TruncatedMark),
  queries: Schema.optionalKey(TruncatedMark),
  result: Schema.optionalKey(TruncatedMark),
  args: Schema.optionalKey(TruncatedMark),
  source_args: Schema.optionalKey(TruncatedMark),
})
export type TMarks = typeof TrimMarks.Type

/** The tags whose props are what the instance was given: the ones `same` is judged against. */
const GIVEN = ['Mounted', 'PropsChanged']

/** An entry trimmed so far, and what each field it left out is to be sent as. */
type TTrimmed<E> = readonly [E, TMarks]

/**
 * The entry as the encoder is to see it, and what each field it left out is
 * to be sent as (`marked`). `held` is the instance's last props and results;
 * an `Unmounted` lets them go.
 */
export const trimmed = <E extends TTrimmable>(
  held: THeld,
  entry: E,
  most: number = MAX_VALUE_BYTES,
): TTrimmed<E> => {
  const instance = entry.instance
  if (Predicate.isNotUndefined(instance) && entry._tag === 'Unmounted') {
    delete held.props[instance]
    delete held.queries[instance]
    return [entry, {}]
  }

  // The props: sent as `~same` when they are the very value the instance was last given.
  const props = ((): TTrimmed<E> => {
    if (!Predicate.hasProperty(entry, 'props')) return [entry, {}]
    const given = GIVEN.includes(entry._tag)
    if (!given && Predicate.isNotUndefined(instance) && held.props[instance] === entry.props)
      return [{ ...entry, props: undefined }, { props: SAME }]
    if (Predicate.isNotUndefined(instance)) held.props[instance] = entry.props
    return Option.match(Option.fromNullOr(size_past(entry.props, most)), {
      onNone: (): TTrimmed<E> => [entry, {}],
      onSome: (past): TTrimmed<E> => [{ ...entry, props: undefined }, { props: truncated(past) }],
    })
  })()

  // An instance's results are sent again only when they are a new value; a mount always has them.
  const queries = ((): TTrimmed<E> => {
    const [out, marks] = props
    if (Predicate.isUndefined(instance) || Predicate.isUndefined(entry.queries)) return props
    if (entry._tag !== 'Mounted' && held.queries[instance] === entry.queries) return [{ ...out, queries: undefined }, marks]
    held.queries[instance] = entry.queries
    return props
  })()

  const large = Arr.reduce(TOO_LARGE, queries, ([out, marks], field): TTrimmed<E> => {
    const value = out[field]
    if (Predicate.isUndefined(value)) return [out, marks]
    return Option.match(Option.fromNullOr(size_past(value, most)), {
      onNone: (): TTrimmed<E> => [out, marks],
      onSome: (past): TTrimmed<E> => [{ ...out, [field]: undefined }, { ...marks, [field]: truncated(past) }],
    })
  })

  // A mount's args, as the `update` it sent says them: the map's are every race it draws.
  const source = entry.source
  if (!Predicate.isObject(source) || source['_tag'] !== 'Mount') return large
  const [out, marks] = large
  return Option.match(Option.fromNullOr(size_past(source['args'], most)), {
    onNone: (): TTrimmed<E> => large,
    onSome: (past): TTrimmed<E> => [
      { ...out, source: { ...source, args: undefined } },
      { ...marks, source_args: truncated(past) },
    ],
  })
}

/** The fields a mark stands in for, but a mount's args. */
const MARKED = ['props', ...TOO_LARGE] as const

/** The encoded frame with what `trimmed` left out said as its marks. */
export const marked = <F extends { readonly _tag: string }>(frame: F, marks: TMarks): F => {
  // Read, not wrapped in an Option: this runs for every frame the recorder sends with a mark.
  const out = Arr.reduce(MARKED, frame, (said, field): F => {
    const mark = marks[field]
    return Predicate.isUndefined(mark) ? said : { ...said, [field]: mark }
  })
  const source = Predicate.hasProperty(frame, 'source') ? frame.source : undefined
  return Predicate.isNotUndefined(marks.source_args) && Predicate.isObject(source)
    ? { ...out, source: { ...source, args: marks.source_args } }
    : out
}

/** Did `trimmed` leave anything out of the entry. */
export const any_marks = (marks: TMarks): boolean => Object.keys(marks).length > 0
