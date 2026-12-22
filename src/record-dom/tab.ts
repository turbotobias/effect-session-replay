/**
 * What the three recorders do alike in a visitor's tab: hear the page, start an Effect from its
 * callbacks, wait, beat, gzip, name a visit. No Schema: a guest's page loads it with the recorder.
 */
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'

import { kept_text, text_kept } from './page'
import type { TLater } from './watch'

export { gzipped, new_id, selectors } from './page'

/** The listeners of {@link hearing}: each added now, and how to take it off kept in `off`. */
const listener = (off: Array<() => void>) => {
  function listen<K extends keyof WindowEventMap>(
    target: Window,
    type: K | ReadonlyArray<K>,
    heard: (event: WindowEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ): void
  function listen<K extends keyof DocumentEventMap>(
    target: Document,
    type: K | ReadonlyArray<K>,
    heard: (event: DocumentEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ): void
  function listen(
    target: EventTarget,
    type: string | ReadonlyArray<string>,
    heard: (event: Event) => void,
    options?: AddEventListenerOptions,
  ): void
  function listen(
    target: EventTarget,
    type: string | ReadonlyArray<string>,
    heard: (event: Event) => void,
    options?: AddEventListenerOptions,
  ): void {
    Arr.forEach(Predicate.isString(type) ? [type] : type, (each) => {
      // effect-allow(no-listener): the recorders' one listener, taken off by `hearing`'s release in the caller's Scope
      target.addEventListener(each, heard, options)
      off.push(() => target.removeEventListener(each, heard, options))
    })
  }
  return listen
}
type TListen = ReturnType<typeof listener>

/**
 * Hear the page while the Scope lives: every listener `add` adds, in one acquisition, all taken
 * off as the Scope closes.
 *
 * Not a `Stream` of events (`Stream.fromEventListener`): a stream hands an event on a task later,
 * and a page going away (`pagehide`, a tab hidden) is gone by then, its last chunk with it.
 */
export const hearing = Effect.fnUntraced(function* (add: (listen: TListen) => void) {
  yield* Effect.acquireRelease(
    Effect.sync(() => {
      const off = Arr.empty<() => void>()
      add(listener(off))
      return off
    }),
    (off) => Effect.sync(() => Arr.forEach(off, (take_off) => take_off())),
  )
})

/**
 * How the page's own callbacks start an Effect. `run` starts it before it returns, on its own: a
 * closing page's request is on its way before the page is gone, and goes on after the Scope closes.
 * `during` is the same, called off as the Scope closes; `later` runs `then` after `ms` of Effect's
 * clock, unless the Scope closes first.
 */
export const from_page = Effect.fnUntraced(function* <R = never>() {
  const scope = yield* Effect.scope
  const context = yield* Effect.context<R>()
  const clock = yield* Clock.Clock
  // effect-allow(no-run): the edge — the page's callbacks hold no Effect; a FiberSet's runtime does the same for 0.7 kB gzipped more of a guest's page (scripts/cost.mjs --payload)
  const run = Effect.runForkWith(context)
  const during = <A, E>(effect: Effect.Effect<A, E, R>): void => void run(effect).pipe(Fiber.runIn(scope))
  // The clock's own `sleep`, not `Effect.delay`: a wait for each scroll and each half second of moves.
  const later: TLater = (ms, then) => clock.sleep(Duration.millis(ms)).pipe(Effect.andThen(Effect.sync(then)), during)
  return { run, during, later }
})
export type { TLater } from './watch'

/** `then` at most every `ms`, and once more after the last call, for where it came to rest. */
export const throttled = (now: () => number, later: TLater, ms: number, then: () => void) => {
  const at = { last: Number.NEGATIVE_INFINITY, waiting: false }
  const go = () => {
    at.last = now()
    then()
  }
  return () => {
    const wait = at.last + ms - now()
    if (wait <= 0) return go()
    if (at.waiting) return
    at.waiting = true
    later(wait, () => {
      at.waiting = false
      go()
    })
  }
}

/** `then`, once `ms` have passed since the last call: a window still being resized is not said yet. */
export const rested = (later: TLater, ms: number, then: () => void) => {
  const calls = { count: 0 }
  return () => {
    calls.count += 1
    const this_one = calls.count
    later(ms, () => {
      if (this_one === calls.count) then()
    })
  }
}

/**
 * Every `ms` of Effect's clock, the first after `ms`, for as long as the Scope lives: the recorders'
 * beats. Without `Schedule`, which would add 0.8 kB gzipped to what a recorded page loads first
 * (scripts/cost.mjs --payload); without `forever`'s own yield, a second timer for each beat.
 */
export const every = Effect.fnUntraced(function* <R>(ms: number, beat: Effect.Effect<void, never, R>) {
  yield* beat.pipe(Effect.delay(ms), Effect.forever({ disableYield: true }), Effect.forkScoped)
})

/** What the tab keeps under `key` between its pages (`sessionStorage`): nothing where the browser refuses, as a private window can. */
export const kept_in = (win: Window, key: string): Option.Option<string> => Option.fromNullOr(kept_text(win, key))

/** Keep `text` there. Where the browser refuses, the next page starts a visit of its own: still recorded. */
export const store_in = (win: Window, key: string, text: string): Option.Option<void> =>
  text_kept(win, key, text) ? Option.some(undefined) : Option.none()

/**
 * The time zone the browser resolves (`Asia/Bangkok`): none where it throws, or says no name. Asked of
 * `Temporal` first, where there is one: a tab's first `Intl.DateTimeFormat` is 30 ms of script in the
 * bench's visit, nearly half of the marks recorder's, for the same name. `Intl` still says UTC, which
 * it may call `+00:00`.
 */
export const time_zone = (): Option.Option<string> =>
  Option.liftThrowable(() => Temporal.Now.timeZoneId())().pipe(
    Option.filter((zone) => zone !== 'UTC'),
    Option.orElse(Option.liftThrowable(() => Intl.DateTimeFormat().resolvedOptions().timeZone)),
    Option.filter(Predicate.isString),
  )

/** The tab a recorder reads: the browser's, or a test's own. */
export type TTab = {
  readonly window: Window
  readonly document: Document
  readonly now: () => number
  readonly path: () => string
}

/** Is this a tab a recorder can read: a window, a document, a clock and where it is? */
export const is_tab = <A>(value: A): value is A & TTab =>
  Predicate.hasProperty(value, 'window') &&
  Predicate.hasProperty(value, 'document') &&
  Predicate.hasProperty(value, 'now') &&
  Predicate.isFunction(value.now) &&
  Predicate.hasProperty(value, 'path') &&
  Predicate.isFunction(value.path)

/** The browser's own tab, where the product's pages say it is (`ReplayPages.here`); its clock is Effect's (`Clock`). */
export const browser_tab = (here: () => string, clock: Clock.Clock = Clock.Clock.defaultValue()): TTab => ({
  window,
  document,
  now: () => clock.currentTimeMillisUnsafe(),
  path: here,
})

/** How long a tab waits for a moment to spare where the browser cannot say when it has one. */
const IDLE_FALLBACK_MS = 200

/**
 * The browser's next moment to spare, `most` ms from now at the latest, and what it says of it: none
 * after a short wait, where it cannot say (`requestIdleCallback`: Safari).
 */
export const idle_moment = /* @__PURE__ */ Effect.fnUntraced(function* (most: number) {
  if (!Predicate.isFunction(globalThis.requestIdleCallback)) {
    yield* Effect.sleep(IDLE_FALLBACK_MS)
    return Option.none<IdleDeadline>()
  }
  const deadline = yield* Effect.callback<IdleDeadline>((resume) => {
    const handle = requestIdleCallback((said) => resume(Effect.succeed(said)), { timeout: most })
    return Effect.sync(() => cancelIdleCallback(handle))
  })
  return Option.some(deadline)
})
