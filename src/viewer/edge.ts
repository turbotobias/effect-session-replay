/**
 * Where the page calls into the viewer (a listener, a caller outside Effect), and what it starts:
 * all of it in one Scope, whose closing ends it. And where the viewer's machines (`./stage.machine.ts` and those beside
 * it, run by `../host.ts`) have their work done, on this Clock and in this Scope.
 */
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Fiber from 'effect/Fiber'
import * as Option from 'effect/Option'
import * as Ref from 'effect/Ref'
import * as Scope from 'effect/Scope'

/** The page's way in, to this fiber's services and Scope. */
export const edge = Effect.gen(function* () {
  const services = yield* Effect.context<Scope.Scope>()
  const scope = yield* Effect.scope
  const time = yield* Clock.clockWith(Effect.succeed)
  // effect-allow(no-run): the edge: what the page's listeners and callers outside Effect start (no FiberSet: 1 kB gzipped more for the viewer, scripts/cost.mjs)
  const run = Effect.runForkWith(services)
  // effect-allow(no-run): the edge: a caller outside Effect waits on the viewer
  const wait = Effect.runPromiseWith(services)
  /** An effect started in the Scope, and nobody waits: nothing of it, once that is closed. */
  const start = (effect: Effect.Effect<void>) => run(Effect.suspend(() => (scope.state._tag === 'Closed' ? Effect.void : effect))).pipe(Fiber.runIn(scope))
  return {
    run,
    start,
    /** An effect started in the Scope, and a promise that settles as it ends, however it ends. */
    settled: (effect: Effect.Effect<void>): Promise<void> => start(effect).pipe(Fiber.await, Effect.asVoid, wait),
    /** A listener on one of the viewer's elements while the Scope is open. */
    listening: <K extends keyof HTMLElementEventMap>(
      target: Pick<HTMLElement, 'addEventListener' | 'removeEventListener'>,
      type: K,
      heard: (event: HTMLElementEventMap[K]) => Effect.Effect<void>,
    ) => {
      const listener = (event: HTMLElementEventMap[K]) => void start(heard(event))
      return Effect.acquireRelease(
        // effect-allow(no-listener): added in an acquireRelease, so the Scope takes it off; Stream.fromEventListener would cost the viewer 3 kB gzipped (scripts/cost.mjs)
        Effect.sync(() => target.addEventListener(type, listener)),
        () => Effect.sync(() => target.removeEventListener(type, listener)),
      )
    },
    /** The time and the timer of a machine with a deadline: this Clock's, and no longer than the Scope. */
    timing: {
      now: () => time.currentTimeMillisUnsafe(),
      later: (ms: number, then: () => void) => {
        const fiber = start(Effect.sleep(ms).pipe(Effect.andThen(Effect.sync(then))))
        return () => fiber.interruptUnsafe()
      },
    },
  }
})
export type TEdge = Effect.Success<typeof edge>

/** An element said busy for as long as an effect runs, however it ends. */
export const busy_while =
  (element: Element) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> => {
    const say = (is: boolean) => Effect.sync(() => element.setAttribute('aria-busy', String(is)))
    return Effect.andThen(say(true), Effect.ensuring(effect, say(false)))
  }

/** The element an event was heard on, or the nearest around it, that `selector` names. */
export const heard_on = (event: Event, selector: string): Option.Option<HTMLElement> =>
  Option.flatMap(
    Option.liftPredicate(event.target, (target) => target instanceof Element),
    (target) => Option.liftPredicate(target.closest(selector), (one) => one instanceof HTMLElement),
  )

/** What threw, said in the page's console; and what is answered for it. */
export const broken =
  <A>(broke: () => A) =>
  // effect-allow(no-unknown): whatever was thrown, carried to the log and never read
  (defect: unknown): Effect.Effect<A> =>
    Effect.logError('The viewer broke', defect).pipe(Effect.andThen(Effect.sync(broke)))

/**
 * A place in this Scope for a machine's work, one at a time: an effect in a Scope of its own, which closes as the machine
 * leaves the state that asked for the work, and ends all that started in it. What the effect succeeds with is the
 * work's answer; one that throws is said in the page's console, and answered by its `broke`, so no state waits for ever.
 * What is ended is interrupted, so an answer nobody waits for any more is one that never comes: nothing else has to ask
 * whether it is still wanted. The next begins once the one before has ended.
 */
export const place = Effect.gen(function* () {
  const services = yield* Effect.context<Scope.Scope>()
  const around = yield* Effect.scope
  // effect-allow(no-run): the edge: a machine's host begins and stops its work by plain calls
  const run = Effect.runForkWith(services)
  /** Until what was there has ended. */
  const left = yield* Ref.make<Effect.Effect<void>>(Effect.void)
  /** Until what is there has answered, or was ended. */
  const there = yield* Ref.make<Effect.Effect<void>>(Effect.void)
  return {
    begin: <A>(what: Effect.Effect<A, never, Scope.Scope>, answer: (came: A) => void, broke: () => NoInfer<A>): (() => void) => {
      const here = Scope.forkUnsafe(around)
      const fiber = run(left.pipe(Ref.get, Effect.flatten, Effect.andThen(Effect.catchDefect(what, broken(broke))), Scope.provide(here))).pipe(Fiber.runIn(here))
      run(there.pipe(Ref.set(fiber.pipe(Fiber.await, Effect.asVoid))))
      // In a fiber of its own: the machine may close this one's Scope as it hears.
      fiber.addObserver((exit) => {
        if (Exit.isSuccess(exit)) run(Effect.sync(() => answer(exit.value)))
      })
      return () => {
        const closed = run(Scope.close(here, Exit.void))
        run(left.pipe(Ref.set(closed.pipe(Fiber.await, Effect.asVoid))))
      }
    },
    answered: there.pipe(Ref.get, Effect.flatten),
  }
})
