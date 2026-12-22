/**
 * What the session replay's recorder leaves out of an entry before it is
 * encoded, and what it says in its place.
 *
 * Effect UI's log hands over every value as the runtime holds it: an `update`
 * carries the props it saw and the query results it read, whether or not they
 * moved. Most are small. A few are whole lists: a map given every race as
 * props was 380 MB of JSON in a visit's first ten seconds (measured, Pace).
 * Encoding that would hold the reader's tab for seconds, so what is left out
 * is left out before the encoder sees it:
 *
 * - an `update`'s props, when they are the very value the instance was last
 *   given (`Mounted`, `PropsChanged`): sent as {@link SAME}, and so is a Model
 *   it did not move;
 * - of a Model, props or results with a few fields moved, the rest: the moved
 *   ones are sent alone, as {@link moved} (`../record/frames.ts`);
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
import * as Predicate from 'effect/Predicate'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'

/**
 * The most one value is sent at, in bytes of JSON. The event page's opening is
 * ~40 kB; a value five times that is a list nobody watches row by row.
 */
export const MAX_VALUE_BYTES = 200_000

/** What an `update`'s props are sent as when they are the props the instance already had: `{ "~same": true }`. */
export const SameMark = Schema.Struct({ '~same': Schema.Literal(true) })

/**
 * What a Model, props or results are sent as when a few of their fields moved since the instance last sent
 * them: `{ "~moved": { … } }`, those fields alone. The rest are as they were.
 */
export const MovedMark = Schema.Struct({ '~moved': Schema.Record(Schema.String, Schema.Unknown) })

/** What a value too large to send is sent as: `{ "~truncated": n }`, the size it had reached, in bytes of JSON. */
export const TruncatedMark = Schema.Struct({ '~truncated': Schema.Finite })

/** What an `update`'s props are sent as when they are the props the instance already had. */
export const SAME = { '~same': true } as const satisfies typeof SameMark.Type

/** What a value with only `fields` moved is sent as. */
export const moved = <F>(fields: F) => ({ '~moved': fields })

/** What a value too large to send is sent as: the size it had reached, in bytes of JSON. */
export const truncated = (bytes: number): typeof TruncatedMark.Type => ({ '~truncated': bytes })

/**
 * What `trimmed` reads of an entry (`MessageLog.Entry`): its tag, its instance, and the values it
 * may leave out, as the runtime holds them — read here only for their size and their identity.
 */
const Trimmable = Schema.Struct({
  _tag: Schema.String,
  instance: Schema.optional(Schema.Finite),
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
 * How large `value` is as JSON, counted until it passes `most`: the count it reached. A function or a
 * symbol counts nothing, as JSON keeps nothing of them. Every value counts at least a byte, so a value
 * that holds itself stops too.
 */
const counted = (value: TValue, most: number): number => {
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
      for (const key of Record.keys(next)) {
        total += key.length + 4
        if (total > most) return total
        stack.push(next[key])
      }
    }
    if (total > most) return total
  }
  return total
}

/** How large `value` is as JSON, counted until it passes `most`: the count where it stopped, or `null` for a value within it. */
export const size_past = (value: TValue, most: number): number | null => {
  const total = counted(value, most)
  return total > most ? total : null
}

/**
 * How large each list and object the recorder saw is, so that one it sees again is not counted again: a
 * runtime's values never change in place, and an `update` that moved one field hands over the rest as they
 * were. The counts are of one budget.
 */
export type TSizes = WeakMap<object, number>

/** {@link counted}, a value seen before not counted again. */
export const size_of = (sizes: TSizes, value: TValue, most: number): number => {
  if (!Predicate.isObjectOrArray(value)) return counted(value, most)
  const known = sizes.get(value)
  if (Predicate.isNotUndefined(known)) return known
  const total = counted(value, most)
  sizes.set(value, total)
  return total
}

/** The size of a value whose own fields may have been seen before: a Model, a component's props, its results. */
const size_by_field = (sizes: TSizes, value: TValue, most: number): number => {
  if (!Predicate.isObject(value)) return size_of(sizes, value, most)
  const known = sizes.get(value)
  if (Predicate.isNotUndefined(known)) return known
  // effect-allow(no-let): as `counted`'s
  let total = 2
  // effect-allow(no-loop): stops as soon as the budget is passed
  for (const key of Record.keys(value)) {
    // Each field against the whole budget: a count that stopped short of it would be kept as the field's own.
    total += key.length + 4 + size_of(sizes, value[key], most)
    if (total > most) break
  }
  sizes.set(value, total)
  return total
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
  model: Schema.optionalKey(Schema.Union([SameMark, TruncatedMark])),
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
  sizes: TSizes = new WeakMap(),
): TTrimmed<E> => {
  /** The size of one of the entry's values, when it is past the most. */
  const past_most = (value: TValue): number | null => {
    const size = size_by_field(sizes, value, most)
    return size > most ? size : null
  }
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
    const past = past_most(entry.props)
    return Predicate.isNull(past) ? [entry, {}] : [{ ...entry, props: undefined }, { props: truncated(past) }]
  })()

  // An instance's results are sent again only when they are a new value; a mount always has them.
  const queries = ((): TTrimmed<E> => {
    const [out, marks] = props
    if (Predicate.isUndefined(instance) || Predicate.isUndefined(entry.queries)) return props
    if (entry._tag !== 'Mounted' && held.queries[instance] === entry.queries) return [{ ...out, queries: undefined }, marks]
    held.queries[instance] = entry.queries
    return props
  })()

  const large = Arr.reduce(TOO_LARGE, queries, (said, field): TTrimmed<E> => {
    const [out, marks] = said
    const past = Predicate.isUndefined(out[field]) ? null : past_most(out[field])
    return Predicate.isNull(past) ? said : [{ ...out, [field]: undefined }, { ...marks, [field]: truncated(past) }]
  })

  // A mount's args, as the `update` it sent says them: the map's are every race it draws.
  const source = entry.source
  if (!Predicate.isObject(source) || source['_tag'] !== 'Mount') return large
  const past = past_most(source['args'])
  if (Predicate.isNull(past)) return large
  const [out, marks] = large
  return [
    { ...out, source: { ...source, args: undefined } },
    { ...marks, source_args: truncated(past) },
  ]
}

/** The fields a mark stands in for, but a mount's args. */
const MARKED = ['props', ...TOO_LARGE] as const

/** The encoded frame with what `trimmed` left out said as its marks. */
export const marked = <F extends { readonly _tag: string }>(frame: F, marks: TMarks): F => {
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
export const any_marks = (marks: TMarks): boolean => !Record.isEmptyReadonlyRecord<string, TMarks[keyof TMarks]>(marks)
