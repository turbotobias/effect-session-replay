/**
 * A person's first touch of a page: what says that somebody is there, and that the visit held until then
 * may go. The engine hears it once it is on the page; `record()` hears it from the page's first moment
 * (`hear_touch`), for the engine is fetched, and somebody may tap a menu and leave before it has come.
 *
 * It keeps that there was one, never what: no place, no element, no key.
 *
 * With no Effect: it is in every page's first load.
 */
// effect-allow-file(no-let, no-loop, no-listener): in every page's first load, with no Effect: 24.4 kB less (scripts/cost.mjs --payload)

/** A person's own input, any of which proves one is here. */
const TOUCHES = ['pointerdown', 'pointermove', 'touchstart', 'keydown', 'wheel'] as const

const AT_ONCE = { capture: true, passive: true }

/** Hear every input that may be a person's, until the answer is called. */
export const on_touch = (hear: (event: Event) => void): (() => void) => {
  for (const type of TOUCHES) window.addEventListener(type, hear, AT_ONCE)
  return () => {
    for (const type of TOUCHES) window.removeEventListener(type, hear, AT_ONCE)
  }
}

/** Does it say a person is here: a finger's move does not, for a browser makes one of a scroll of its own. */
export const is_touch = (event: Event): boolean =>
  !(event instanceof PointerEvent && event.type === 'pointermove' && event.pointerType !== 'mouse')

/** What was heard before the recorder came. */
export type TTouched = {
  /** Has a person touched the page. */
  readonly touched: () => boolean
  /** Hear no more: `touched` still says what was heard. */
  readonly stop: () => void
}

/** Hear a person's first touch from now on: a script's own events are nobody's. */
export const hear_touch = (): TTouched => {
  let touched = false
  const stop = on_touch((event) => {
    if (!event.isTrusted || !is_touch(event)) return
    touched = true
    stop()
  })
  return { touched: () => touched, stop }
}
