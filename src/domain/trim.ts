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
 * @see ../record — where entries are trimmed, encoded and sent
 * @see ../player — what a player makes of the marks
 */

/**
 * The most one value is sent at, in bytes of JSON. The event page's opening is
 * ~40 kB; a value five times that is a list nobody watches row by row.
 */
export const MAX_VALUE_BYTES = 200_000

/** What an `update`'s props are sent as when they are the props the instance already had. */
export const SAME = { '~same': true } as const

/** What a value too large to send is sent as: the size it had reached, in bytes of JSON. */
export const truncated = (bytes: number) => ({ '~truncated': bytes })

/**
 * How large `value` is as JSON, counted until it passes `most`: the count
 * where it stopped, or `null` for a value within it. A function or a symbol
 * counts nothing, as JSON keeps nothing of them. Every value counts at least
 * a byte, so a value that holds itself stops too.
 */
export const size_past = (value: unknown, most: number): number | null => {
  let total = 0
  const stack: Array<unknown> = [value]
  while (stack.length > 0) {
    const next = stack.pop()
    if (typeof next === 'string') total += next.length + 2
    else if (typeof next === 'number' || typeof next === 'bigint') total += 8
    else if (typeof next === 'boolean' || next === null || next === undefined) total += 5
    else if (Array.isArray(next)) {
      total += 2
      for (const item of next) {
        total += 1
        if (total > most) return total
        stack.push(item)
      }
    } else if (typeof next === 'object') {
      total += 2
      for (const key of Object.keys(next)) {
        total += key.length + 4
        if (total > most) return total
        stack.push(Reflect.get(next, key))
      }
    }
    if (total > most) return total
  }
  return null
}

/** What `trimmed` reads of an entry (`MessageLog.Entry`). */
type TTrimmable = {
  readonly _tag: string
  readonly instance?: number | undefined
  readonly props?: unknown
  readonly model?: unknown
  readonly message?: unknown
  readonly queries?: unknown
  readonly result?: unknown
  readonly args?: unknown
  readonly source?: unknown
}

/** An instance's last props and last query results, by its number: what `same` is judged against. */
export type THeld = {
  readonly props: Record<number, unknown>
  readonly queries: Record<number, unknown>
}

export const held_none = (): THeld => ({ props: {}, queries: {} })

/** The value put in each field `trimmed` left out, once the entry is encoded. */
export type TMarks = {
  readonly props?: typeof SAME | ReturnType<typeof truncated>
  readonly model?: ReturnType<typeof truncated>
  readonly message?: ReturnType<typeof truncated>
  readonly queries?: ReturnType<typeof truncated>
  readonly result?: ReturnType<typeof truncated>
  readonly args?: ReturnType<typeof truncated>
  readonly source_args?: ReturnType<typeof truncated>
}

const TOO_LARGE = ['model', 'message', 'queries', 'result', 'args'] as const

/** The tags whose props are what the instance was given: the ones `same` is judged against. */
const GIVEN = ['Mounted', 'PropsChanged']

/**
 * The entry as the encoder is to see it, and what each field it left out is
 * to be sent as (`marked`). `held` is the instance's last props and results;
 * an `Unmounted` lets them go.
 */
export const trimmed = <E extends TTrimmable>(
  held: THeld,
  entry: E,
  most: number = MAX_VALUE_BYTES,
): readonly [E, TMarks] => {
  const instance = entry.instance
  if (instance !== undefined && entry._tag === 'Unmounted') {
    delete held.props[instance]
    delete held.queries[instance]
    return [entry, {}]
  }
  let out: E = entry
  const marks: { -readonly [K in keyof TMarks]: TMarks[K] } = {}

  if ('props' in entry) {
    const given = GIVEN.includes(entry._tag)
    if (!given && instance !== undefined && held.props[instance] === entry.props) {
      out = { ...out, props: undefined }
      marks.props = SAME
    } else {
      if (instance !== undefined) held.props[instance] = entry.props
      const past = size_past(entry.props, most)
      if (past !== null) {
        out = { ...out, props: undefined }
        marks.props = truncated(past)
      }
    }
  }

  // An instance's results are sent again only when they are a new value; a mount always has them.
  if (instance !== undefined && entry.queries !== undefined) {
    if (entry._tag !== 'Mounted' && held.queries[instance] === entry.queries)
      out = { ...out, queries: undefined }
    else held.queries[instance] = entry.queries
  }

  for (const field of TOO_LARGE) {
    const value = out[field]
    if (value === undefined) continue
    const past = size_past(value, most)
    if (past === null) continue
    out = { ...out, [field]: undefined }
    marks[field] = truncated(past)
  }

  // A mount's args, as the `update` it sent says them: the map's are every race it draws.
  const source = entry.source
  if (typeof source === 'object' && source !== null && Reflect.get(source, '_tag') === 'Mount') {
    const past = size_past(Reflect.get(source, 'args'), most)
    if (past !== null) {
      out = { ...out, source: { ...source, args: undefined } }
      marks.source_args = truncated(past)
    }
  }
  return [out, marks]
}

/** The encoded frame with what `trimmed` left out said as its marks. */
export const marked = <F extends { readonly _tag: string }>(frame: F, marks: TMarks): F => {
  let out: F = frame
  for (const field of ['props', ...TOO_LARGE] as const) {
    const mark = marks[field]
    if (mark !== undefined) out = { ...out, [field]: mark }
  }
  const source: unknown = Reflect.get(frame, 'source')
  if (marks.source_args !== undefined && typeof source === 'object' && source !== null)
    out = { ...out, source: { ...source, args: marks.source_args } }
  return out
}

/** Did `trimmed` leave anything out of the entry. */
export const any_marks = (marks: TMarks): boolean => Object.keys(marks).length > 0
