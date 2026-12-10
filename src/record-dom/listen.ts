/**
 * The recorders' one way to hear the page: a listener added in a Scope and
 * taken off as it closes (`Effect.acquireRelease`). Every recorder hears
 * through it — the DOM recorder, the marks recorder and Effect UI's — so the
 * package adds a listener in this one place.
 *
 * Not a `Stream` of events (`Stream.fromEventListener`): a stream hands an
 * event on a task later, and a page going away (`pagehide`, a tab hidden) is
 * gone by then, its last chunk with it. A listener here runs as the browser
 * tells it, inside the event.
 */
import * as Effect from 'effect/Effect'
import * as Predicate from 'effect/Predicate'
import type * as Scope from 'effect/Scope'

/**
 * Hear `type` on `target` while the Scope lives — or each of `types`, with the one handler: the
 * window's events, the document's, or any target's.
 */
export function listen<K extends keyof WindowEventMap>(
  target: Window,
  type: K | ReadonlyArray<K>,
  heard: (event: WindowEventMap[K]) => void,
  options?: AddEventListenerOptions,
): Effect.Effect<void, never, Scope.Scope>
export function listen<K extends keyof DocumentEventMap>(
  target: Document,
  type: K | ReadonlyArray<K>,
  heard: (event: DocumentEventMap[K]) => void,
  options?: AddEventListenerOptions,
): Effect.Effect<void, never, Scope.Scope>
export function listen(
  target: EventTarget,
  type: string | ReadonlyArray<string>,
  heard: (event: Event) => void,
  options?: AddEventListenerOptions,
): Effect.Effect<void, never, Scope.Scope>
export function listen(
  target: EventTarget,
  type: string | ReadonlyArray<string>,
  heard: (event: Event) => void,
  options?: AddEventListenerOptions,
): Effect.Effect<void, never, Scope.Scope> {
  const types: ReadonlyArray<string> = Predicate.isString(type) ? [type] : type
  return Effect.acquireRelease(
    // effect-allow(no-listener): the package's one listener, added and taken off by acquireRelease in the caller's Scope
    Effect.sync(() => types.forEach((each) => target.addEventListener(each, heard, options))),
    () => Effect.sync(() => types.forEach((each) => target.removeEventListener(each, heard, options))),
  )
}
