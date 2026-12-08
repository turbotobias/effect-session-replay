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
 * @see ../story — the recorder's half: what it collects, and how each format keeps it
 */

/** A step's name: lowercase words joined by `-`, at most 40 characters. A product's, never a guest's words. */
export const STEP_NAME = /^[a-z][a-z0-9-]{0,39}$/

/** What waits in the tab before the recorder hears it. */
export const SAID_MOST = 50

/** Something the page said, as it waits: ms since 1970. */
export type TSaid =
  | { readonly k: 'step'; readonly at: number; readonly name: string }
  | { readonly k: 'error'; readonly at: number; readonly what: string; readonly where: string }

/** Where what was said waits in the tab, and the recorder's ear once it listens. */
const QUEUE = '__effect_session_replay_said'
const EAR = '__effect_session_replay_ear'

type THolder = { [QUEUE]?: Array<TSaid>; [EAR]?: (said: TSaid) => void }
const holder = (): THolder => globalThis as THolder

const said = (item: TSaid): void => {
  const ear = holder()[EAR]
  if (ear !== undefined) return ear(item)
  const queue = (holder()[QUEUE] ??= [])
  if (queue.length < SAID_MOST) queue.push(item)
}

/** A step of the product's own, reached: `booking-opened`, `deposit-asked`, `booked`. A name that is not one is not said. */
export const say_step = (name: string): void => {
  if (STEP_NAME.test(name)) said({ k: 'step', at: Date.now(), name })
}

/** A failure the product caught itself, in its own words (never a guest's: what is said is shown to its staff). */
export const say_problem = (what: string, where = ''): void =>
  said({ k: 'error', at: Date.now(), what: what.slice(0, 300), where: where.slice(0, 200) })

/**
 * The recorder listens: what waited is handed over, in order (`waited`: its `at` is when it was
 * said), and what is said from now on goes straight to `ear`, which stamps it with its own clock.
 * What `stop` gives back: nothing is heard after it.
 */
export const listen_said = (ear: (said: TSaid, waited: boolean) => void): (() => void) => {
  const waiting = holder()[QUEUE] ?? []
  delete holder()[QUEUE]
  const now = (said: TSaid) => ear(said, false)
  holder()[EAR] = now
  for (const item of waiting) ear(item, true)
  return () => {
    if (holder()[EAR] === now) delete holder()[EAR]
  }
}

/* ── Our own script errors ───────────────────────────────────────────────── */

/** What an error event and a promise nobody caught say: read as plain values. */
type TErrorEvent = { readonly message?: unknown; readonly filename?: unknown; readonly lineno?: unknown; readonly colno?: unknown; readonly error?: unknown }
type TRejection = { readonly reason: unknown }

/** An address's path on `origin`, or nothing when it is another site's (or no address). */
const ours = (address: string, origin: string): string | null => {
  if (!address.startsWith(`${origin}/`)) return null
  return address.slice(origin.length).split(/[?#]/)[0] ?? null
}

/**
 * What a browser says of itself, never of a script (v0.8.3): `ResizeObserver loop completed with
 * undelivered notifications` is a layout that settled a frame late, nothing a visitor sees.
 */
const BROWSER_SAYS = /^(?:Uncaught )?(?:Error: )?ResizeObserver loop/i

/** An address without its query and fragment. */
const bare = (address: string): string => address.split(/[?#]/)[0] ?? address

/** The first line of a stack that names a script of ours, as `path:line:column`. */
const stack_where = (stack: string, origin: string): string | null => {
  for (const line of stack.split('\n')) {
    const at = line.indexOf(`${origin}/`)
    if (at === -1) continue
    const found = /^([^\s?#)]+)(?:[?#][^\s:)]*)?:(\d+):(\d+)/.exec(line.slice(at + origin.length))
    if (found !== null) return `${found[1]}:${found[2]}:${found[3]}`
  }
  return null
}

const text_of = (value: unknown): string => (typeof value === 'string' ? value : '')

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
  if ('reason' in event) {
    const reason = event.reason
    if (!(reason instanceof Error) || typeof reason.stack !== 'string') return null
    if (reason.name === 'AbortError') return null
    if (BROWSER_SAYS.test(reason.message)) return null
    const where = stack_where(reason.stack, origin)
    if (where === null || (own !== '' && where.startsWith(`${own}:`))) return null
    return { k: 'error', at, what: `${reason.name}: ${reason.message}`.slice(0, 300), where }
  }
  if (BROWSER_SAYS.test(text_of(event.message))) return null
  const file = ours(text_of(event.filename), origin)
  if (file === null || file === own) return null
  const line = typeof event.lineno === 'number' ? event.lineno : 0
  const column = typeof event.colno === 'number' ? event.colno : 0
  return { k: 'error', at, what: text_of(event.message).slice(0, 300), where: `${file}:${line}:${column}` }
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
  const here: unknown = globalThis
  return typeof here === 'object' && here !== null && 'location' in here && 'addEventListener' in here
    ? (here as TEarlyTab)
    : undefined
}

/**
 * Keep the page's own script errors from now on, until the recorder takes over (`listen_said`
 * hears what waited). What `stop` gives back. Call it once the gate lets the tab record.
 */
export const hear_early = (win: TEarlyTab | undefined = tab_here()): (() => void) => {
  if (win === undefined) return () => {}
  const heard = (event: TErrorEvent | TRejection) => {
    if (holder()[EAR] !== undefined) return
    const item = error_said(event, win.location.origin, Date.now(), win.location.href)
    if (item !== null) said(item)
  }
  win.addEventListener('error', heard)
  win.addEventListener('unhandledrejection', heard)
  return () => {
    win.removeEventListener('error', heard)
    win.removeEventListener('unhandledrejection', heard)
  }
}
