/**
 * What a product's page says of its own visit, for the replay to tell (v0.4.0): a step of its own
 * reached (`say_step('deposit-asked')`), or a failure it caught itself (`say_problem(…)`). Plain
 * and a few hundred bytes, so any page can import it whether or not its tab is recorded: said
 * before the recorder has loaded, it waits in the tab (at most {@link SAID_MOST}); said in a tab
 * that never records, it is never read. Nothing here sends anything.
 *
 * `hear_early()` keeps the page's own script errors from its first moment, before the recorder's
 * chunk has loaded: a product calls it once its gate lets the tab record (`effect-session-replay/gate`).
 *
 * It carries no Effect but `Predicate` (a few hundred bytes for any page, recorded or not), so the
 * rest is plain: its clock is the page's own, its listeners its own, each given back by `stop`.
 *
 * @see ../story — the recorder's half: what it collects, and how each format keeps it
 */
import * as Predicate from 'effect/Predicate'


/** A step's name: lowercase words joined by `-`, at most 40 characters. A product's, never a guest's words. */
export const STEP_NAME = /^[a-z][a-z0-9-]{0,39}$/

/** What waits in the tab before the recorder hears it. */
export const SAID_MOST = 50

/** Something the page said, as it waits: ms since 1970. */
export type TSaid =
  | { readonly k: 'step'; readonly at: number; readonly name: string }
  | { readonly k: 'error'; readonly at: number; readonly what: string; readonly where: string }

/**
 * Where what was said waits in the tab, and the recorder's ear once it listens: on `globalThis`, so
 * a page's own copy of this module and the recorder's share them.
 */
declare global {
  // A global's type is declared with `var`: `let` and `const` are not on `globalThis`.
  var __effect_session_replay_said: Array<TSaid> | undefined
  var __effect_session_replay_ear: ((said: TSaid) => void) | undefined
}

/** The page's clock, as a plain function a page calls says it: ms since 1970. */
// effect-allow(no-date): the edge — said by a page outside any Effect, and this module carries none (its header)
const now = (): number => Date.now()

const said = (item: TSaid): void => {
  const ear = globalThis.__effect_session_replay_ear
  if (Predicate.isNotUndefined(ear)) return ear(item)
  const queue = (globalThis.__effect_session_replay_said ??= [])
  if (queue.length < SAID_MOST) queue.push(item)
}

/** A step of the product's own, reached: `booking-opened`, `deposit-asked`, `booked`. A name that is not one is not said. */
export const say_step = (name: string): void => {
  if (STEP_NAME.test(name)) said({ k: 'step', at: now(), name })
}

/** A failure the product caught itself, in its own words (never a guest's: what is said is shown to its staff). */
export const say_problem = (what: string, where = ''): void =>
  said({ k: 'error', at: now(), what: what.slice(0, 300), where: where.slice(0, 200) })

/**
 * The recorder listens: what waited is handed over, in order (`waited`: its `at` is when it was
 * said), and what is said from now on goes straight to `ear`, which stamps it with its own clock.
 * What `stop` gives back: nothing is heard after it.
 */
export const listen_said = (ear: (said: TSaid, waited: boolean) => void): (() => void) => {
  const waiting = globalThis.__effect_session_replay_said ?? []
  globalThis.__effect_session_replay_said = undefined
  const heard = (said: TSaid) => ear(said, false)
  globalThis.__effect_session_replay_ear = heard
  waiting.forEach((item) => ear(item, true))
  return () => {
    if (globalThis.__effect_session_replay_ear === heard) globalThis.__effect_session_replay_ear = undefined
  }
}

/* ── Our own script errors ───────────────────────────────────────────────── */

/**
 * What an error event says, as a browser gives it (an `ErrorEvent`): its own shape, not the DOM's,
 * so a product's Worker types a module that imports this one.
 */
// effect-allow(prefer-schema): a browser's ErrorEvent, typed with no DOM (a Worker's types have none); this module carries no Schema (its header)
type TErrorEvent = { readonly message?: string; readonly filename?: string; readonly lineno?: number; readonly colno?: number }
/** What a promise nobody caught says (a `PromiseRejectionEvent`): its reason is whatever was thrown. */
// effect-allow(prefer-schema, no-unknown): as above; a reason is anything thrown, read by `Predicate.isError` before it is used
type TRejection = { readonly reason: unknown }

const is_rejection = (event: TErrorEvent | TRejection): event is TRejection => Predicate.hasProperty(event, 'reason')

/** An address's path on `origin`, or nothing when it is another site's (or no address). */
const ours = (address: string, origin: string): string | null =>
  address.startsWith(`${origin}/`) ? (address.slice(origin.length).split(/[?#]/)[0] ?? null) : null

/**
 * What a browser says of itself, never of a script (v0.8.3): `ResizeObserver loop completed with
 * undelivered notifications` is a layout that settled a frame late, nothing a visitor sees.
 */
const BROWSER_SAYS = /^(?:Uncaught )?(?:Error: )?ResizeObserver loop/i

/** An address without its query and fragment. */
const bare = (address: string): string => address.split(/[?#]/)[0] ?? address

/** A line of a stack, as `path:line:column` when it names a script of ours. */
const line_where = (line: string, origin: string): string | null => {
  const at = line.indexOf(`${origin}/`)
  const found = at === -1 ? null : /^([^\s?#)]+)(?:[?#][^\s:)]*)?:(\d+):(\d+)/.exec(line.slice(at + origin.length))
  return Predicate.isNull(found) ? null : `${found[1]}:${found[2]}:${found[3]}`
}

/** The first line of a stack that names a script of ours, as `path:line:column`. */
const stack_where = (stack: string, origin: string): string | null =>
  stack.split('\n').reduce<string | null>((found, line) => found ?? line_where(line, origin), null)

/**
 * A script error, when it is ours: thrown by a script from the page's own `origin`, by its file,
 * or by its stack for a promise nobody caught. Another site's script (a browser says only "Script
 * error." of one) and an extension's are not ours, and are none.
 *
 * Nor, given the `page`'s own address (v0.8.3), what an app's own browser put into it: Instagram's
 * and LINE's inject scripts of their own, and WebKit names the page itself as where they failed
 * (`Can't find variable: _AutofillCallbackHandler`, five visits of Keawloon's in three days). A
 * product's scripts are files; the page's own address is never one of them. Nor what the browser
 * says of its layout ({@link BROWSER_SAYS}).
 */
export const error_said = (
  event: TErrorEvent | TRejection,
  origin: string,
  at: number,
  page = '',
): TSaid | null => {
  // The page's own path on `origin`, or "" where it is not given: never a script's file.
  const own = ours(bare(page), origin) ?? ''
  if (is_rejection(event)) {
    const reason = event.reason
    if (!Predicate.isError(reason) || !Predicate.isString(reason.stack)) return null
    if (reason.name === 'AbortError') return null
    if (BROWSER_SAYS.test(reason.message)) return null
    const where = stack_where(reason.stack, origin)
    if (Predicate.isNull(where) || (own !== '' && where.startsWith(`${own}:`))) return null
    return { k: 'error', at, what: `${reason.name}: ${reason.message}`.slice(0, 300), where }
  }
  const message = event.message ?? ''
  if (BROWSER_SAYS.test(message)) return null
  const file = ours(event.filename ?? '', origin)
  if (Predicate.isNull(file) || file === own) return null
  return { k: 'error', at, what: message.slice(0, 300), where: `${file}:${event.lineno ?? 0}:${event.colno ?? 0}` }
}

/**
 * What `hear_early` listens on: a browser's window, or a test's. Its own shape, not the DOM's
 * `Window`, so a product's Worker can type a module that imports this one (it says a step).
 */
export type TEarlyTab = {
  readonly location: { readonly origin: string; readonly href?: string }
  addEventListener(type: 'error' | 'unhandledrejection', heard: (event: TErrorEvent | TRejection) => void): void
  removeEventListener(type: 'error' | 'unhandledrejection', heard: (event: TErrorEvent | TRejection) => void): void
}

/** The page's own window, where there is one: a Worker has no `location`, and hears nothing. */
const tab_here = (): TEarlyTab | undefined => {
  const here: object = globalThis
  return Predicate.hasProperty(here, 'location') && Predicate.hasProperty(here, 'addEventListener')
    ? // effect-allow(no-cast): `globalThis` is a window in a tab and none in a Worker, which a build's types cannot say both of: what is there is checked above
      (here as TEarlyTab)
    : undefined
}

/** What `hear_early` hears. */
const HEARD = ['error', 'unhandledrejection'] as const

/**
 * Keep the page's own script errors from now on, until the recorder takes over (`listen_said`
 * hears what waited). What `stop` gives back. Call it once the gate lets the tab record.
 */
export const hear_early = (win: TEarlyTab | undefined = tab_here()): (() => void) => {
  if (Predicate.isUndefined(win)) return () => {}
  const heard = (event: TErrorEvent | TRejection) => {
    if (Predicate.isNotUndefined(globalThis.__effect_session_replay_ear)) return
    const item = error_said(event, win.location.origin, now(), win.location.href)
    if (Predicate.isNotNull(item)) said(item)
  }
  // effect-allow(no-listener): the edge — a page calls this before any Effect has loaded, and this module carries none; `stop` removes both
  HEARD.forEach((type) => win.addEventListener(type, heard))
  return () => HEARD.forEach((type) => win.removeEventListener(type, heard))
}
