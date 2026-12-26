/**
 * An iPhone app's visit, from its first look to its last chunk, and to being forgotten: what the next look does, the one
 * thing that is on its way, and when something is due. Written out as `../Sources/SessionReplay/Visit.swift`, which `Reel.swift` steps.
 *
 * What it says beside this, the looks, the events and the chunks themselves, the reel holds: they are put there and let go
 * of by the commands here.
 */
import { add, all, EpochMs, eq, gt, gte, if_else, is_none, lt, Machine, max, none, not, some, sub, type Arg, type Expr, type Ref } from '@turbotobias/interlock'
import * as Schema from 'effect/Schema'

const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
const Wait = Schema.Int.check(Schema.isGreaterThan(0))
/** A moment on the phone's own clock, as the wire says it. A deadline here is on the reel's, which nobody can set. */
const Said = Schema.Int

/** How far a visit has come. */
const Far = Schema.Struct({
  /** What the next look does: it goes on with the visit, is not wanted, for the visit is over, or begins another. */
  next: Schema.Literals(['on', 'over', 'new']),
  /** How many chunks were made of it: the next one's number, and whether there is anything to forget. */
  made: Count,
  /** How often on end a chunk of it was refused. */
  refused: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 2 })),
  /** When the app was left, while it is. */
  left: Schema.Option(Said),
  /** When what is gathered goes, once something is. */
  flush: Schema.Option(EpochMs),
}).annotate({ identifier: 'Far' })

type TFar = Ref<typeof Far.Type>
type TFarSaid = Arg<typeof Far.Type>

const BEGUN: TFarSaid = { next: 'on', made: 0, refused: 0, left: none, flush: none }
const goes_on = (far: TFar) => eq(far.next, 'on')
const gathers = (far: TFar) => all(goes_on(far), is_none(far.flush))
const gathered = (far: TFar, flush: Expr<number>): TFarSaid => ({ ...far, flush: some(flush) })
const packed = (far: TFar, last: Expr<number>): TFarSaid => ({
  ...far,
  next: if_else(lt(far.made, last), far.next, 'over'),
  made: add(far.made, 1),
  flush: none,
})
const given_up = (far: TFar, most: Expr<number>) => gte(add(far.refused, 1), most)
const refused = (far: TFar): TFarSaid => ({ ...far, refused: add(far.refused, 1), flush: none })
const over = (far: TFar): TFarSaid => ({ ...far, next: 'over', flush: none })
const left = (far: TFar, at: Expr<number>): TFarSaid => ({ ...far, left: some(at) })
const here = (far: TFar): TFarSaid => ({ ...far, left: none })
/** Left for so long that the next look begins another. It can still be forgotten. */
const past = (far: TFar): TFarSaid => ({ next: 'new', made: far.made, refused: 0, left: none, flush: none })

interface TScope<O> {
  readonly state: { readonly far: TFar }
  readonly stay: O
  readonly when: (test: Expr<boolean>, then: O, otherwise: O) => O
}

/** More was gathered than a chunk may be. `goes` lets go of it. */
const heavy = <O extends { readonly tell: { readonly Whole: () => O } }>(
  { state: { far }, k, stay, when }: TScope<O> & { readonly k: { readonly REFUSALS: Expr<number> } },
  goes: (far: TFarSaid) => O,
): O => when(goes_on(far), when(given_up(far, k.REFUSALS), goes(over(far)), goes(refused(far)).tell.Whole()), stay)

interface TBack<O> extends TScope<O> {
  readonly event: { readonly at: Expr<number> }
  readonly k: { readonly GAP_MS: Expr<number> }
  readonly when_some: (of: TFar['left'], some: (at: Ref<number>) => O, none: O) => O
}

/** Come back to: after `long` it is another visit, and before that this one `goes` on where it was. */
const back = <O extends { readonly tell: { readonly Returned: (said: { readonly at: Arg<number>; readonly away: Arg<number> }) => O } }>(
  { state: { far }, event: { at }, k, stay, when, when_some }: TBack<O>,
  long: O,
  goes: (far: TFarSaid) => O,
): O =>
  when_some(
    far.left,
    (left) =>
      when(
        gt(sub(at, left), k.GAP_MS),
        long,
        when(goes_on(far), goes(here(far)).tell.Returned({ at, away: max(0, sub(at, left)) }), goes(here(far))),
      ),
    stay,
  )

export const Visit = Machine.make({
  name: 'Visit',
  constants: {
    /** Away for longer than this is another visit. */
    GAP_MS: 30 * 60 * 1_000,
    /** Refused this often on end, a visit is no longer tried. */
    REFUSALS: 3,
    /** The number of the last chunk a server takes of one visit. */
    LAST: 4_999,
  },
  states: {
    /** Nothing is on its way, and nothing waits to go. */
    Resting: { far: Far },
    /** Whether the person may still be recorded is being asked, before chunk `seq` goes. */
    Asking: { far: Far, seq: Count },
    Sending: { far: Far, seq: Count },
    /** Nobody answered chunk `seq`: it is tried again at `until`, or sooner when more is to go. */
    Waiting: { far: Far, seq: Count, until: EpochMs },
    /** Stopped while chunk `seq` was on its way: forgotten now, it would arrive after, and be kept. */
    Stopping: { seq: Count, forget: Schema.Boolean },
    /** Stopped, and some of it may be at the server: it can still be forgotten. */
    Stopped: {},
    Forgetting: { tries: Count },
    Pausing: { tries: Count, until: EpochMs },
    /** Stopped, and nothing more is to be done: forgotten, given up on, or none of it ever made. */
    Ended: {},
  },
  events: {
    Looked: { at: Said },
    /** The first event of a chunk: it goes after `wait`. */
    Gathered: { wait: Wait },
    /** Chunk `made` was put in line. `much`: more waits there now than may. */
    Packed: { much: Schema.Boolean },
    /** What was gathered is more than one chunk may be, and was let go of. */
    Heavy: {},
    /** No visit is longer than this one is. */
    Full: {},
    Away: { at: Said },
    Back: { at: Said },
    Stop: { forget: Schema.Boolean },
    Allowed: {},
    Denied: {},
    /** The server has the chunk, and `next` is the one behind it. */
    Taken: { next: Count },
    /** The server has the chunk, and none is behind it. */
    Through: {},
    /** The server wants no more of this visit. */
    Gone: {},
    /** The server would not have it, and never will. */
    Refused: {},
    /** Nobody answered, or not yes or no. */
    Unheard: { wait: Wait },
    /** The server let go of the visit, or said it never will, or it was asked as often as it may be. */
    Settled: {},
    /** Nobody answered whether the visit is forgotten: it is asked again after `wait`. */
    Unforgotten: { wait: Wait },
  },
  commands: {
    Begin: { at: Said },
    /** What was gathered, made a chunk of. */
    Pack: {},
    /** The server has chunk `seq`: it waits no more. */
    Sent: { seq: Count },
    /** What waits, let go of, but for the chunk that may be on its way: the next look is said whole. */
    Drop: { but: Schema.Option(Count) },
    /** The page as it was last seen, said whole: what the server has of it is broken off. */
    Whole: {},
    /** The app is back, `away` milliseconds after it was left, and the visit goes on. */
    Returned: { at: Said, away: Count },
    /** All of it, let go of. */
    Clear: {},
  },
  work: { ask: { seq: Count }, send: { seq: Count }, forget: { tries: Count } },
}).handle({
  Resting: {
    Looked: ({ state, event, to, when, stay }) => when(eq(state.far.next, 'new'), to.Resting({ far: BEGUN }).tell.Begin({ at: event.at }), stay),
    Gathered: ({ state, event, now, to, when, stay }) => when(gathers(state.far), to.Resting({ far: gathered(state.far, add(now, event.wait)) }), stay),
    Packed: ({ state, k, to, when, stay }) => when(goes_on(state.far), to.Asking({ far: packed(state.far, k.LAST), seq: state.far.made }), stay),
    Heavy: (scope) => heavy(scope, (far) => scope.to.Resting({ far }).tell.Drop({ but: none })),
    Full: ({ state, to, when, stay }) => when(goes_on(state.far), to.Resting({ far: over(state.far) }), stay),
    Away: ({ state, event, to }) => to.Resting({ far: left(state.far, event.at) }),
    Back: (scope) => back(scope, scope.to.Resting({ far: past(scope.state.far) }).tell.Drop({ but: none }), (far) => scope.to.Resting({ far })),
    Stop: ({ state, event, to, when }) =>
      when(eq(state.far.made, 0), to.Ended(), when(event.forget, to.Forgetting({ tries: 0 }), to.Stopped())).tell.Clear(),
    due: ({ state, at, to }) => at(state.far.flush, to.Resting({ far: { ...state.far, flush: none } }).tell.Pack()),
    else: 'ignore',
  },
  Asking: {
    Gathered: ({ state, event, now, to, when, stay }) =>
      when(gathers(state.far), to.Asking({ ...state, far: gathered(state.far, add(now, event.wait)) }), stay),
    Packed: ({ state, event, k, to, when, stay }) =>
      when(
        goes_on(state.far),
        when(
          event.much,
          to.Asking({ ...state, far: packed(state.far, k.LAST) }).tell.Drop({ but: some(state.seq) }),
          to.Asking({ ...state, far: packed(state.far, k.LAST) }),
        ),
        stay,
      ),
    Heavy: (scope) => heavy(scope, (far) => scope.to.Asking({ ...scope.state, far }).tell.Drop({ but: some(scope.state.seq) })),
    Full: ({ state, to, when, stay }) => when(goes_on(state.far), to.Asking({ ...state, far: over(state.far) }), stay),
    Away: ({ state, event, to }) => to.Asking({ ...state, far: left(state.far, event.at) }),
    Back: (scope) => back(scope, scope.to.Resting({ far: past(scope.state.far) }).tell.Drop({ but: none }), (far) => scope.to.Asking({ ...scope.state, far })),
    Stop: ({ event, to, when }) => when(event.forget, to.Forgetting({ tries: 0 }), to.Stopped()).tell.Clear(),
    Allowed: ({ state, to }) => to.Sending({ ...state }),
    Denied: ({ state, to }) => to.Resting({ far: { ...state.far, flush: none } }).tell.Drop({ but: none }),
    due: ({ state, at, to }) => at(state.far.flush, to.Asking({ ...state, far: { ...state.far, flush: none } }).tell.Pack()),
    run: ({ state, run }) => run.ask({ seq: state.seq }),
    else: 'ignore',
  },
  Sending: {
    // The last of the visit before is let go of where it is: nobody hears what is said to it.
    Looked: ({ state, event, to, when, stay }) => when(eq(state.far.next, 'new'), to.Resting({ far: BEGUN }).tell.Begin({ at: event.at }), stay),
    Gathered: ({ state, event, now, to, when, stay }) =>
      when(gathers(state.far), to.Sending({ ...state, far: gathered(state.far, add(now, event.wait)) }), stay),
    Packed: ({ state, event, k, to, when, stay }) =>
      when(
        goes_on(state.far),
        when(
          event.much,
          to.Sending({ ...state, far: packed(state.far, k.LAST) }).tell.Drop({ but: some(state.seq) }),
          to.Sending({ ...state, far: packed(state.far, k.LAST) }),
        ),
        stay,
      ),
    Heavy: (scope) => heavy(scope, (far) => scope.to.Sending({ ...scope.state, far }).tell.Drop({ but: some(scope.state.seq) })),
    Full: ({ state, to, when, stay }) => when(goes_on(state.far), to.Sending({ ...state, far: over(state.far) }), stay),
    Away: ({ state, event, to }) => to.Sending({ ...state, far: left(state.far, event.at) }),
    Back: (scope) => back(scope, scope.to.Sending({ ...scope.state, far: past(scope.state.far) }).tell.Drop({ but: none }), (far) => scope.to.Sending({ ...scope.state, far })),
    Stop: ({ state, event, to }) => to.Stopping({ seq: state.seq, forget: event.forget }).tell.Clear(),
    Taken: ({ state, event, to, when }) =>
      when(eq(state.far.next, 'new'), to.Resting({ far: state.far }), to.Asking({ far: { ...state.far, refused: 0 }, seq: event.next }).tell.Sent({ seq: state.seq })),
    Through: ({ state, to }) => to.Resting({ far: { ...state.far, refused: 0 } }).tell.Sent({ seq: state.seq }),
    Gone: ({ state, to, when }) =>
      when(eq(state.far.next, 'new'), to.Resting({ far: state.far }), to.Resting({ far: over(state.far) }).tell.Drop({ but: none })),
    // What came after it is built on it: all of it goes, and the page is said whole again.
    Refused: ({ state, k, to, when }) =>
      when(
        all(goes_on(state.far), not(given_up(state.far, k.REFUSALS))),
        to.Resting({ far: refused(state.far) }).tell.Drop({ but: none }).tell.Whole(),
        when(eq(state.far.next, 'new'), to.Resting({ far: state.far }), to.Resting({ far: over(state.far) }).tell.Drop({ but: none })),
      ),
    Unheard: ({ state, event, now, to, when }) =>
      when(eq(state.far.next, 'new'), to.Resting({ far: state.far }), to.Waiting({ ...state, until: add(now, event.wait) })),
    due: ({ state, at, to }) => at(state.far.flush, to.Sending({ ...state, far: { ...state.far, flush: none } }).tell.Pack()),
    run: ({ state, run }) => run.send({ seq: state.seq }),
    else: 'ignore',
  },
  Waiting: {
    Gathered: ({ state, event, now, to, when, stay }) =>
      when(gathers(state.far), to.Waiting({ ...state, far: gathered(state.far, add(now, event.wait)) }), stay),
    Packed: ({ state, event, k, to, when, stay }) =>
      when(
        goes_on(state.far),
        when(
          event.much,
          to.Resting({ far: packed(state.far, k.LAST) }).tell.Drop({ but: none }),
          to.Asking({ far: packed(state.far, k.LAST), seq: state.seq }),
        ),
        stay,
      ),
    Heavy: (scope) => heavy(scope, (far) => scope.to.Resting({ far }).tell.Drop({ but: none })),
    Full: ({ state, to, when, stay }) => when(goes_on(state.far), to.Waiting({ ...state, far: over(state.far) }), stay),
    // All that waits is tried now: there may be no later.
    Away: ({ state, event, to }) => to.Asking({ far: left(state.far, event.at), seq: state.seq }),
    Back: (scope) => back(scope, scope.to.Resting({ far: past(scope.state.far) }).tell.Drop({ but: none }), (far) => scope.to.Waiting({ ...scope.state, far })),
    Stop: ({ event, to, when }) => when(event.forget, to.Forgetting({ tries: 0 }), to.Stopped()).tell.Clear(),
    due: ({ state, at, to }) => [
      at(state.far.flush, to.Waiting({ ...state, far: { ...state.far, flush: none } }).tell.Pack()),
      at(state.until, to.Asking({ far: state.far, seq: state.seq })),
    ],
    else: 'ignore',
  },
  Stopping: {
    Stop: ({ state, event, to, when, stay }) => when(event.forget, to.Stopping({ ...state, forget: true }), stay),
    Taken: ({ state, to, when }) => when(state.forget, to.Forgetting({ tries: 0 }), to.Stopped()),
    Through: ({ state, to, when }) => when(state.forget, to.Forgetting({ tries: 0 }), to.Stopped()),
    Gone: ({ state, to, when }) => when(state.forget, to.Forgetting({ tries: 0 }), to.Stopped()),
    Refused: ({ state, to, when }) => when(state.forget, to.Forgetting({ tries: 0 }), to.Stopped()),
    Unheard: ({ state, to, when }) => when(state.forget, to.Forgetting({ tries: 0 }), to.Stopped()),
    run: ({ state, run }) => run.send({ seq: state.seq }),
    else: 'ignore',
  },
  Stopped: { Stop: ({ event, to, when, stay }) => when(event.forget, to.Forgetting({ tries: 0 }), stay), else: 'ignore' },
  Forgetting: {
    Settled: ({ to }) => to.Ended(),
    Unforgotten: ({ state, event, now, to }) => to.Pausing({ tries: add(state.tries, 1), until: add(now, event.wait) }),
    run: ({ state, run }) => run.forget({ tries: state.tries }),
    else: 'ignore',
  },
  Pausing: { due: ({ state, at, to }) => at(state.until, to.Forgetting({ tries: state.tries })), else: 'ignore' },
  Ended: { else: 'ignore' },
})
