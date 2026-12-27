// @effect-diagnostics globalTimers:off preferEffectNumber:off preferEffectRecord:off preferEffectArray:off here there is no Effect
/**
 * Runs a machine written with `imports: false` where there is no Effect: a page, a plugin, a script.
 * It keeps the state, one timer, the commands in the order they were told, and work for as long as
 * its state asks for it. It imports nothing: a project may keep a copy.
 */
export interface Tagged {
  readonly _tag: string
}

export interface Told<in C, in R> {
  readonly tell: (command: C) => void
  readonly refuse: (refusal: R) => void
}

export interface Written<S, E, C, R, W> {
  readonly step: (state: S, event: E, now: number, sink: Told<C, R>) => S
  /** `step`, of a machine that has deadlines, without them. */
  readonly on?: (state: S, event: E, now: number, sink: Told<C, R>) => S
  readonly wake?: (state: S, now: number, sink: Told<C, R>) => S
  readonly soon?: (state: S) => number
  readonly work?: (state: S) => ReadonlyArray<W>
}

type AnyRule = (...of: never) => unknown

export interface Part {
  readonly step: AnyRule
  readonly on?: AnyRule
  readonly wake?: AnyRule
  readonly soon?: AnyRule
  readonly work?: AnyRule
}
type Parts = Readonly<Record<string, Part>>

type StateIn<M> = M extends { readonly step: (state: infer S, ...of: never) => unknown } ? S : never
type EventIn<M> = M extends {
  readonly step: (state: never, event: infer E, ...of: never) => unknown
}
  ? E
  : never
type SinkIn<M> = M extends {
  readonly step: (state: never, event: never, now: number, sink: infer T) => unknown
}
  ? T
  : never
type CommandIn<M> = SinkIn<M> extends { readonly tell: (command: infer C) => void } ? C : never
type RefusalIn<M> = SinkIn<M> extends { readonly refuse: (refusal: infer R) => void } ? R : never
type WorkIn<M> = M extends { readonly work: (state: never) => ReadonlyArray<infer W> } ? W : never

type States<P> = { readonly [K in keyof P]: StateIn<P[K]> }
type Spread<P, F extends 'event' | 'command' | 'refusal' | 'work'> = {
  readonly [K in keyof P]: {
    readonly event: EventIn<P[K]>
    readonly command: CommandIn<P[K]>
    readonly refusal: RefusalIn<P[K]>
    readonly work: WorkIn<P[K]>
  }[F]
}[keyof P]

export interface Never<L extends string> {
  readonly _tag: 'Never'
  readonly never: L | 'they never settle'
}

export interface Rules<P extends Parts, L extends string, K extends string> {
  /** What may never be: each is asked of the state a move would make, and refuses the move by its name. */
  readonly never: { readonly [N in L]: (state: States<P>) => boolean }
  /** A command of one part that is events of others, and told to nobody else. */
  readonly then?: {
    readonly [C in K]: (
      command: Extract<Spread<P, 'command'>, { readonly _tag: C }>,
    ) => ReadonlyArray<Spread<P, 'event'>>
  }
}

export interface Joining<P extends Parts> {
  readonly hold: <L extends string, K extends string = never>(
    rules: Rules<P, L, K>,
  ) => Written<
    States<P>,
    Spread<P, 'event'>,
    Exclude<Spread<P, 'command'>, { readonly _tag: K }>,
    Spread<P, 'refusal'> | Never<L>,
    Spread<P, 'work'>
  >
}

type Stop = () => void

interface Clock {
  /** The time deadlines are in: `Date.now`, unless said. */
  readonly now?: () => number
  /** Calls `then` once, after `ms`. One that cannot be stopped is not heard when it is late. */
  readonly later?: (ms: number, then: () => void) => Stop | void
}

/** Told `never` by a machine that has none, or nothing at all by one whose file does not name them. */
type None<T> = [T] extends [never] ? true : unknown extends T ? true : false

type Telling<C> = None<C> extends true ? unknown : { readonly tell: (command: C) => void }

type Working<W, E> =
  None<W> extends true
    ? unknown
    : {
        readonly work: {
          readonly [K in W extends Tagged ? W['_tag'] : never]: (
            input: Extract<W, { readonly _tag: K }>,
            /** Says what came of it. Nothing is heard of work that was stopped. */
            answer: (event: E) => void,
          ) => Stop | void
        }
      }

export type Host<S, E, C, W> = Clock & { readonly start: S } & Telling<C> & Working<W, E>

export interface Hosted<S, E, R> {
  readonly state: S
  /** The state is the next one before any command is run. Answers with the refusal, or `null`. */
  readonly send: (event: E) => R | null
}

interface AnyHost extends Clock {
  readonly start: unknown
  readonly tell?: (command: unknown) => void
  readonly work?: Readonly<
    Record<string, (input: Tagged, answer: (event: unknown) => void) => Stop | void>
  >
}

interface Running {
  readonly work: Tagged
  stop: Stop | void
}

/** The longest a browser's timer takes. */
const FARTHEST = 2 ** 31 - 1

const timer = (ms: number, then: () => void): Stop => {
  const id = setTimeout(then, ms)
  return () => clearTimeout(id)
}

type Any = Written<unknown, unknown, unknown, unknown, unknown>
type Whole = Readonly<Record<string, unknown>>

interface AnyRules {
  readonly never: Readonly<Record<string, (state: Whole) => boolean>>
  readonly then?: Readonly<Record<string, (command: unknown) => ReadonlyArray<unknown>>>
}

/** Deadlines in a row, and events the parts send each other, that one move may take. */
const TURNS = 64

const tag_of = (of: unknown): string =>
  typeof of === 'object' && of !== null && '_tag' in of && typeof of._tag === 'string'
    ? of._tag
    : ''

const hold = (
  parts: Readonly<Record<string, Any>>,
  { never, then = {} }: AnyRules,
): Written<Whole, unknown, unknown, unknown, unknown> => {
  const each = Object.entries(parts)
  const laws = Object.entries(never)
  const quiet: Told<unknown, unknown> = { tell: () => {}, refuse: () => {} }

  const put = (state: Whole, key: string, next: unknown): Whole =>
    next === state[key] ? state : { ...state, [key]: next }

  const settle = (
    from: Whole,
    begin: (sink: Told<unknown, unknown>) => Whole,
    now: number,
    sink: Told<unknown, unknown>,
  ): Whole => {
    const told: Array<unknown> = []
    const heard: Array<unknown> = []
    let refusals: ReadonlyArray<unknown> = []
    const inner: Told<unknown, unknown> = {
      tell: (command) => {
        const link = then[tag_of(command)]
        if (link === undefined) told.push(command)
        else heard.push(...link(command))
      },
      refuse: (refusal) => {
        refusals = [...refusals, refusal]
      },
    }
    let state = begin(inner)
    for (let turn = 0; turn < heard.length && refusals.length === 0; turn++)
      if (turn === TURNS) inner.refuse({ _tag: 'Never', never: 'they never settle' })
      else state = hear(state, heard[turn], now, inner)
    if (refusals.length === 0 && state !== from) {
      const law = laws.find(([, broken]) => broken(state))
      if (law !== undefined) inner.refuse({ _tag: 'Never', never: law[0] })
    }
    if (refusals.length > 0) {
      sink.refuse(refusals[0])
      return from
    }
    for (const command of told) sink.tell(command)
    return state
  }

  const hear = (from: Whole, event: unknown, now: number, sink: Told<unknown, unknown>): Whole => {
    let state = from
    for (const [key, part] of each)
      state = put(state, key, (part.on ?? part.step)(state[key], event, now, sink))
    return state
  }

  const lapse = (state: Whole, key: string, part: Any, now: number, sink: Told<unknown, unknown>) =>
    settle(
      state,
      (inner) => put(state, key, part.wake?.(state[key], now, inner) ?? state[key]),
      now,
      { tell: sink.tell, refuse: quiet.refuse },
    )

  /** The first deadline that may come: one that a law holds back waits until it lets it. */
  const next = (state: Whole) => {
    let at = Number.POSITIVE_INFINITY
    let come: (sink: Told<unknown, unknown>) => Whole = () => state
    for (const [key, part] of each) {
      const due = part.soon?.(state[key]) ?? Number.POSITIVE_INFINITY
      if (due >= at || lapse(state, key, part, due, quiet) === state) continue
      at = due
      come = (sink) => lapse(state, key, part, due, sink)
    }
    return { at, come }
  }

  const wake = (from: Whole, now: number, sink: Told<unknown, unknown>): Whole => {
    let state = from
    for (let turn = 0; turn < TURNS; turn++) {
      const { at, come } = next(state)
      if (at > now || at === Number.POSITIVE_INFINITY) return state
      state = come(sink)
    }
    return state
  }

  const on = (state: Whole, event: unknown, now: number, sink: Told<unknown, unknown>): Whole =>
    settle(state, (inner) => hear(state, event, now, inner), now, sink)

  return {
    step: (state, event, now, sink) => on(wake(state, now, sink), event, now, sink),
    on,
    wake,
    soon: (state) => next(state).at,
    work: (state) => each.flatMap(([key, part]) => part.work?.(state[key]) ?? []),
  }
}

/** Written machines as one, whose state has theirs by name: `Join.make`, where nothing is imported. */
export function join<const P extends Parts>(parts: P): Joining<P>
export function join(parts: Readonly<Record<string, Any>>): object {
  return { hold: (rules: AnyRules) => hold(parts, rules) }
}

const same = (left: Tagged, right: Tagged): boolean => {
  const a = Object.entries(left)
  const b = new Map(Object.entries(right))
  return a.length === b.size && a.every(([key, value]) => b.get(key) === value)
}

export function start<S, E, C, R, W>(
  machine: Written<S, E, C, R, W>,
  host: Host<NoInfer<S>, NoInfer<E>, NoInfer<C>, W>,
): Hosted<S, E, R>
export function start(
  machine: Written<unknown, unknown, unknown, unknown, Tagged>,
  { start: from, tell, work = {}, now = Date.now, later = timer }: AnyHost,
): Hosted<unknown, unknown, unknown> {
  const told: Array<unknown> = []
  let state: unknown
  let refused: unknown = null
  let telling = false
  let running: ReadonlyArray<Running> = []
  let rings = Number.POSITIVE_INFINITY
  let unset: Stop | void
  let latest = Number.NEGATIVE_INFINITY

  /** Never earlier than it was: a clock that is set back holds no deadline up. */
  const clock = () => (latest = Math.max(latest, now()))

  const sink: Told<unknown, unknown> = {
    tell: (command) => void told.push(command),
    refuse: (refusal) => {
      refused = refusal
    },
  }

  const arm = () => {
    const at = machine.soon?.(state) ?? Number.POSITIVE_INFINITY
    // One that rings too early asks again; moving it at every event would cost more.
    if (at >= rings && at !== Number.POSITIVE_INFINITY) return
    unset?.()
    unset = undefined
    rings = at
    if (at === Number.POSITIVE_INFINITY) return
    const wait = Math.max(0, at - clock())
    unset = later(Math.min(wait, FARTHEST), () => ring(at, wait <= FARTHEST))
  }

  /** `whole`: all of the wait is over, whatever the clock says. */
  const ring = (set: number, whole: boolean) => {
    if (set !== rings) return
    if (whole) latest = Math.max(latest, set)
    rings = Number.POSITIVE_INFINITY
    unset = undefined
    const next = machine.wake?.(state, clock(), sink) ?? state
    if (next === state) arm()
    go(next)
  }

  const begin = (wanted: Tagged) => {
    const one: Running = { work: wanted, stop: undefined }
    running = [...running, one]
    one.stop = work[wanted._tag]?.(wanted, (event) => {
      if (running.includes(one)) send(event)
    })
    if (!running.includes(one)) one.stop?.()
  }

  const settle = (next: unknown) => {
    const wanted = machine.work?.(next) ?? []
    const left = running.filter((one) => !wanted.some((work) => same(work, one.work)))
    running = running.filter((one) => !left.includes(one))
    for (const one of left) one.stop?.()
    for (const work of wanted) {
      if (state !== next) return
      if (!running.some((one) => same(work, one.work))) begin(work)
    }
  }

  const go = (next: unknown) => {
    if (next !== state) {
      state = next
      arm()
      if (machine.work !== undefined) settle(next)
    }
    if (telling) return
    telling = true
    try {
      while (told.length > 0) tell?.(told.shift())
    } finally {
      telling = false
    }
  }

  const send = (event: unknown) => {
    // What was due by now first, and all it tells, in the state it left: the event only came late to it.
    go(machine.wake?.(state, clock(), sink) ?? state)
    refused = null
    const next = machine.step(state, event, clock(), sink)
    const refusal = refused
    go(next)
    return refusal
  }

  go(machine.wake?.(from, clock(), sink) ?? from)
  return {
    get state() {
      return state
    },
    send,
  }
}
