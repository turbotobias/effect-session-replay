/**
 * Does this tab record its visit? Decided by the product's client before the
 * page mounts, so a tab that is not recorded pays nothing: it never fetches
 * the recorder (`../record`), and Effect UI's message log stays its no-op,
 * whose `enabled` the runtime reads before it builds an entry.
 *
 * This module is in every page's first load, so it holds the rules and
 * nothing else — no Schema, no Effect — and is held to a few hundred bytes.
 *
 * ## Who is never recorded
 *
 * - **The owner.** A browser the owner chose `off` for, in the product's
 *   cookie (`TGateRules.cookie`). A tab that finds it is the owner's after it
 *   started stops, marks the browser and deletes what it sent (`../record`).
 * - **Machines.** A browser driven by automation (`navigator.webdriver`: a
 *   perf lab, Playwright), one that says it is a crawler or Lighthouse, and
 *   Lighthouse as PageSpeed Insights drives it, which says neither: its phone
 *   is one no Chrome names any more, and its desktop is every Mac's Chrome,
 *   told its brands by the tool (`brands_told`, Pace's D502).
 * - **A reader who asked not to be followed**: Global Privacy Control, or Do
 *   Not Track.
 * - **A tab that cannot** gzip (`CompressionStream`) or keep its visit
 *   (`sessionStorage`).
 * - **The product's private pages** (`TGateRules.private`): a tab that opens
 *   on one is not recorded, and a recorded tab keeps nothing while it is on one.
 */

/**
 * The page's own, as much of each as the gate reads: said here, not taken from
 * the DOM's types, so a product's Worker, whose types have none, reads this
 * file too (the door's `choice_in` is here; `tsconfig.worker.json`). In a
 * browser they are the page's; on a Worker nothing reads them.
 */
declare const document: { readonly cookie: string }
declare const location: { readonly pathname: string }

/**
 * What a product says to the gate: the cookie a browser's choice is kept in —
 * `off`, never recorded, `on`, recorded all the same — and the pages nothing
 * is recorded on. Its `ReplayGate` and `ReplayPages`, as plain values, because
 * the first load holds no Effect.
 */
export type TGateRules = {
  readonly cookie: string
  readonly private: RegExp
}

/**
 * `off` and `on` are the owner's. `probe` is the nightly probe's
 * (`scripts/probe.mjs`, v0.5.0): a machine, recorded all the same, whose visit
 * the Worker keeps apart from every reader's — listed nowhere, told to nothing
 * of the product's, read back once by the probe and gone (`../server`,
 * `../server-marks`). A browser that sets it only hides its own visit.
 */
export type TRecordingChoice = 'off' | 'on' | 'probe'

/** What a `Cookie` header says the owner chose for this browser in `name`, or null for nothing. */
export const choice_in = (cookie: string, name: string): TRecordingChoice | null => {
  for (const part of cookie.split(';')) {
    const [key, value] = part.trim().split('=')
    if (key === name && (value === 'off' || value === 'on' || value === 'probe')) return value
  }
  return null
}

/**
 * How long a choice is kept: 400 days, the most a browser keeps any cookie.
 * A console writes `off` again whenever it is opened in a browser that has
 * lost it.
 */
export const CHOICE_SECONDS = 34_560_000

/** The cookie line that marks this browser with the owner's choice, in `name`. */
export const choice_cookie = (name: string, choice: TRecordingChoice, secure: boolean): string =>
  `${name}=${choice}; Path=/; Max-Age=${CHOICE_SECONDS}; SameSite=Lax${secure ? '; Secure' : ''}`

/** Is this browser recorded, as its cookie `name` says? For a console; false where there is no document. */
export const recorded_here = (name: string): boolean =>
  typeof document === 'undefined' ? false : choice_in(document.cookie, name) !== 'off'
/**
 * A browser that says it is a machine — in its user agent, or in a brand.
 *
 * `moto g power (2022))` is Lighthouse's phone, as PageSpeed Insights sends it
 * (`Linux; Android 11; moto g power (2022)) AppleWebKit/…`, read off its runs
 * of 2026-10-30). Chrome has named no phone's model in its user agent since
 * 110 (`Android 10; K`), and a WebView names it before ` Build/`, so a model
 * followed by the bracket's close is the tool's.
 */
const MACHINE =
  /bot|crawl|spider|slurp|lighthouse|headless|preview|facebookexternalhit|embedly|happydom|jsdom|moto g power \(2022\)\)/i

/**
 * Whether a browser's brands (`navigator.userAgentData.brands`) say it is a
 * machine: one names it (`HeadlessChrome`), or a tool set them.
 *
 * Chrome names itself, Chromium, and one brand made up afresh (`Not)A;Brand`,
 * its GREASE), always, so that no site can match its list whole. Lighthouse's
 * emulation tells it the first two and nothing else (`emulation.js`,
 * Lighthouse 13) — and on the desktop, where its user agent is every Mac's
 * Chrome, that is the one thing that says it is Lighthouse. Safari and
 * Firefox have no brands, and are read by their user agent alone.
 */
export const brands_told = (brands: ReadonlyArray<string> | undefined): boolean =>
  brands !== undefined &&
  brands.length > 0 &&
  (brands.some((brand) => MACHINE.test(brand)) ||
    brands.every((brand) => brand === 'Chromium' || brand === 'Google Chrome'))

/** Why a tab does not record — or null, when it does. */
export type TNotRecorded = 'owner' | 'machine' | 'asked' | 'unable' | 'private'

/** What the tab is, as the rules read it. */
export type TTab = {
  readonly cookie: string
  readonly agent: string
  /** The brands a Chromium browser names itself by; nothing in one that has none. */
  readonly brands: ReadonlyArray<string> | undefined
  readonly automated: boolean
  /** Global Privacy Control, or Do Not Track. */
  readonly asked_not: boolean
  /** Can the tab gzip (`CompressionStream`) and keep a visit (`sessionStorage`)? */
  readonly able: boolean
  /** The page it opened on. */
  readonly path: string
}

/** Does this tab record, by the product's rules? The rules above, in order; the probe's choice before a machine's. */
export const not_recorded = (tab: TTab, rules: TGateRules): TNotRecorded | null => {
  const choice = choice_in(tab.cookie, rules.cookie)
  if (choice === 'off') return 'owner'
  const probe = choice === 'probe'
  if (!probe && (tab.automated || MACHINE.test(tab.agent) || brands_told(tab.brands))) return 'machine'
  if (!probe && tab.asked_not) return 'asked'
  if (!tab.able) return 'unable'
  if (rules.private.test(tab.path)) return 'private'
  return null
}

/**
 * This tab, read once, on the page the product says it is on (its
 * `ReplayPages.here`; the address's path by default) — never a throw: a browser's `navigator` is not always
 * what its types say, and a private window may refuse its storage.
 */
export const tab_now = (path: string = location.pathname): TTab => {
  const nav: Record<string, unknown> = Object(navigator)
  const said = Object(nav['userAgentData'])['brands']
  let able = typeof CompressionStream === 'function'
  try {
    able &&= Reflect.get(globalThis, 'sessionStorage') !== undefined
  } catch {
    able = false
  }
  return {
    cookie: document.cookie,
    agent: navigator.userAgent,
    brands: Array.isArray(said)
      ? said.map((entry: unknown) => String(Object(entry)['brand']))
      : undefined,
    automated: nav['webdriver'] === true,
    asked_not: nav['globalPrivacyControl'] === true || nav['doNotTrack'] === '1',
    able,
    path,
  }
}
