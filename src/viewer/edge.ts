/**
 * Where the page calls into the viewer (a listener, a caller outside Effect), and what it starts:
 * all of it in one Scope, whose closing ends it.
 */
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
  // effect-allow(no-run): the edge: what the page's listeners and callers outside Effect start (no FiberSet: 1 kB gzipped more for the viewer, scripts/cost.mjs)
  const run = Effect.runForkWith(services)
  // effect-allow(no-run): the edge: a caller outside Effect waits on the viewer
  const wait = Effect.runPromiseWith(services)
  /** An effect started in the Scope, and nobody waits. */
  const start = (effect: Effect.Effect<void>) => run(effect).pipe(Fiber.runIn(scope))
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

/**
 * A place in this Scope for one thing at a time: filled by an effect, in a Scope of its own, it ends
 * what was there, all that started with it, and waits for the new one.
 */
export const place = Effect.gen(function* () {
  const around = yield* Effect.scope
  /** How what is there ends. */
  const end = yield* Ref.make<Effect.Effect<void>>(Effect.void)
  return Effect.fnUntraced(function* (what: Effect.Effect<void, never, Scope.Scope>) {
    const here = yield* Scope.fork(around)
    const before = yield* Ref.getAndSet(end, Scope.close(here, Exit.void))
    yield* before
    const fiber = yield* what.pipe(Scope.provide(here), Effect.forkIn(here))
    yield* Fiber.await(fiber)
  })
})
