/**
 * What a browser says of itself, read for a machine: shared by the gate, in every page's first load, and by `who_of`
 * on a server. Regular expressions and nothing else.
 */

// @effect-diagnostics preferEffectArray:off preferEffectString:off every page's first load: effect/Array and effect/String add 459 bytes to the gate's 677, gzipped

/**
 * A browser that says it is a machine — in its user agent, or in a brand.
 *
 * `moto g power (2022))` is Lighthouse's phone, as PageSpeed Insights sends it
 * (`Linux; Android 11; moto g power (2022)) AppleWebKit/…`, read off its runs
 * of 2026-10-30). Chrome has named no phone's model in its user agent since
 * 110 (`Android 10; K`), and a WebView names it before ` Build/`, so a model
 * followed by the bracket's close is the tool's.
 */
export const MACHINE =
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
export const brands_told = (brands: ReadonlyArray<string> | undefined): boolean => {
  const named = brands ?? []
  return (
    named.length > 0 &&
    (named.some((brand) => MACHINE.test(brand)) ||
      named.every((brand) => brand === 'Chromium' || brand === 'Google Chrome'))
  )
}

/** The brands a `Sec-CH-UA` header names: `"Chromium";v="156", "Not:A-Brand";v="8"`. */
export const brands_in = (header: string): ReadonlyArray<string> => Array.from(header.matchAll(/"([^"]*)";v=/g), (found) => found[1] ?? '')

/**
 * The cookie a page driven by automation sets, in its own browser: a script that takes a phone's name says nothing of
 * itself to the server, and `navigator.webdriver` is only the page's to read. The gate writes it (`tab_now`), so all the
 * browser asks for from then on says it, a sign-up as well as a visit. A claim, as its name is: it hides nobody else.
 */
export const AUTOMATED_COOKIE = 'automated'

/** What scripts call themselves. A tool that says nothing is not one of them: a webhook, and an app, have names of their own. */
const SCRIPT = /^(curl|wget|python|node|undici|go-http-client|ruby|java|axios)\b/i

export const says_machine = (agent: string): boolean => MACHINE.test(agent) || SCRIPT.test(agent)

/**
 * An AI agent's own browser: Claude's, in its desktop app, says `Claude/20.3155.1` between the engine and Chrome (read off it
 * 2026-12-26), and nothing else does: `navigator.webdriver` is false, and its brands are any Chromium's. The crawlers
 * of the same makers say `bot` (`ClaudeBot`), and are robots.
 */
export const AI_AGENT = /\bClaude\/\d/
