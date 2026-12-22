/**
 * What the recorders ask of a visitor's tab that needs no Effect: gzip, a visit's name, what the tab
 * keeps between its pages. `./tab.ts` is the rest, on Effect's clock and in its Scope.
 */
// effect-allow-file(no-try, no-nullish-compare, no-promise): the recorder a page loads carries no Effect (scripts/cost.mjs --payload; docs/effect-rules.md, hot paths)
// @effect-diagnostics preferEffectArray:off preferEffectString:off the same
import * as Predicate from 'effect/Predicate'

/** Text longer than this is gzipped as a `Blob`'s stream: 64 kB a task, so a big chunk never holds the page. */
const ONE_PIECE = 64_000

/**
 * Text gzipped by the browser: what every recorder sends. A short text, as most chunks are, is written
 * to the stream whole: half the time of a `Blob`'s own stream, all of it plumbing (0.35 ms, not 0.7).
 */
export const gzipped = (text: string): Promise<ArrayBuffer> => {
  const zip = new CompressionStream('gzip')
  if (text.length > ONE_PIECE) return new Response(new Blob([text]).stream().pipeThrough(zip)).arrayBuffer()
  const into = zip.writable.getWriter()
  const failed = () => {} // Said by the reading below, which fails with it.
  into.write(new TextEncoder().encode(text)).catch(failed)
  into.close().catch(failed)
  return new Response(zip.readable).arrayBuffer()
}

/** Selectors as one, the empty ones left out: a browser refuses `''`, and `a, `. */
export const selectors = (each: ReadonlyArray<string>): string => each.filter((one) => one !== '').join(', ')

/** A new visit's id: 32 hex digits of the browser's own randomness, on a page that is not https too, where `randomUUID` is not. */
export const new_id = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('')

/** What the tab keeps under `key` between its pages (`sessionStorage`): nothing where the browser refuses, as a private window can. */
export const kept_text = (win: Window, key: string): string | null => {
  try {
    return win.sessionStorage.getItem(key)
  } catch {
    return null
  }
}

/** Keep `text` there; false where the browser refuses, and the next page starts a visit of its own: still recorded. */
export const text_kept = (win: Window, key: string, text: string): boolean => {
  try {
    win.sessionStorage.setItem(key, text)
    return true
  } catch {
    return false
  }
}

/**
 * The time zone the browser resolves (`Asia/Bangkok`): none where it throws, or says no name. Asked of
 * `Temporal` first, where there is one: a tab's first `Intl.DateTimeFormat` is 30 ms of script in the
 * bench's visit, nearly half of the marks recorder's, for the same name. `Intl` still says UTC, which
 * it may call `+00:00`.
 */
export const zone_now = (): string | undefined => {
  const zone = asked(() => Temporal.Now.timeZoneId())
  const said = zone === undefined || zone === 'UTC' ? asked(() => Intl.DateTimeFormat().resolvedOptions().timeZone) : zone
  return Predicate.isString(said) ? said : undefined
}
/** What the browser answers, or nothing where asking throws. */
const asked = <A>(ask: () => A): A | undefined => {
  try {
    return ask()
  } catch {
    return undefined
  }
}
