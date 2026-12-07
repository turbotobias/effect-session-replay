/**
 * A visit's story (v0.4.0): what happened in it that says how it went, beside what the format
 * records of the page itself — our own script errors, a request that failed or was slow, taps on
 * one spot over and over (rage), a tap on something that looked as if it would do something and
 * did not (dead), each page's load time, and the product's own steps (`effect-session-replay/say`).
 *
 * One mark is the same in every format; each format keeps it its own way (`./format.ts`): an rrweb
 * custom event (`story`), a `Story` sample beside Effect UI's log, the `tt1` marks' own kinds. A
 * visit's marks are counted as they come into a small summary (`TStorySummary`), sent with every
 * chunk on the head (`story`) or in a marks chunk's address, which a product keeps for its list.
 *
 * Nothing a guest typed is ever in a mark: an error is our script's own message, emails and long
 * numbers in it masked; a request is its method, its path with keys cut (never its query, never a
 * body), its status and how long it took; a tap names what was tapped only as the format would
 * (never a field, nor what the product masks).
 *
 * Plain values and functions (R1), and no Schema: a guest's page pays for every kilobyte.
 *
 * @see ../say — what a product's page says of itself
 * @see ./collect.ts — how the tab collects them
 * @see ./model.ts — what a player and a list make of them
 */
import { contacts_masked } from '../domain/mask'

/** A request this long or longer is slow: the guest waited for it. */
export const SLOW_MS = 3_000

/** A page that took this long or longer to load is slow. */
export const SLOW_LOAD_MS = 5_000

/** After a tap, how long the page has to react before the tap is dead. */
export const DEAD_MS = 1_000

/** Taps on one spot within a second, this many or more, are rage. */
export const RAGE_TAPS = 3
export const RAGE_MS = 1_000
export const RAGE_PX = 30

/** The most marks one page of a visit makes: past it, the summary still counts. */
export const MARKS_A_PAGE = 120

/** The steps a summary names: the first reached, in order. */
export const STEPS_KEPT = 12

/** The status a request has that no server answered: offline, refused, cut off. */
export const NO_ANSWER = 0

/**
 * One thing that happened, by its kind (`k`), at `at` — ms since 1970, as the tab's clock said:
 *
 * - `error` — a script of ours threw (`what`: its message, `where`: `path:line:column`), or the
 *   product said it caught a failure (`say_problem`);
 * - `request` — a request to our own site failed (`status` ≥ 400, or {@link NO_ANSWER}) or took
 *   {@link SLOW_MS} or more (`ms`);
 * - `rage` — {@link RAGE_TAPS} taps or more on one spot within {@link RAGE_MS};
 * - `dead` — a tap on something that looks tappable (a link, a button, a pointer cursor) after
 *   which nothing changed for {@link DEAD_MS}: no change to the page, no new page, no request,
 *   no scroll, no focus moved. `tag` and a few words (`text`) of what was tapped;
 * - `load` — the page loaded, `ms` from the start of its navigation to its load event;
 * - `step` — the product's own step reached (`say_step`): its `name`, never a guest's words.
 */
export type TStoryMark =
  | { readonly k: 'error'; readonly at: number; readonly what: string; readonly where: string }
  | {
      readonly k: 'request'
      readonly at: number
      readonly method: string
      readonly path: string
      readonly status: number
      readonly ms: number
    }
  | { readonly k: 'rage'; readonly at: number; readonly x: number; readonly y: number }
  | {
      readonly k: 'dead'
      readonly at: number
      readonly x: number
      readonly y: number
      readonly tag: string
      readonly text: string
    }
  | { readonly k: 'load'; readonly at: number; readonly path: string; readonly ms: number }
  | { readonly k: 'step'; readonly at: number; readonly name: string }
export type TStoryKind = TStoryMark['k']
export type TStoryOf<K extends TStoryKind> = Extract<TStoryMark, { readonly k: K }>

export const STORY_KINDS: ReadonlyArray<TStoryKind> = ['error', 'request', 'rage', 'dead', 'load', 'step']

/** A request that no server answered well: refused, failed, or never answered. */
export const request_failed = (mark: TStoryOf<'request'>): boolean => mark.status === NO_ANSWER || mark.status >= 400

/**
 * A mark that says something went wrong for the guest: an error, a request failed or slow, rage,
 * a dead tap, a slow page. What "skip to the first problem" jumps to.
 */
export const is_problem = (mark: TStoryMark): boolean => {
  switch (mark.k) {
    case 'error':
    case 'rage':
    case 'dead':
      return true
    case 'request':
      return request_failed(mark) || mark.ms >= SLOW_MS
    case 'load':
      return mark.ms >= SLOW_LOAD_MS
    case 'step':
      return false
  }
}

/* ── What a mark may say ─────────────────────────────────────────────────── */

/** Words of the page, as a mark keeps them: one line, emails and long numbers masked, at most `most`. */
export const words_kept = (text: string, most: number): string =>
  contacts_masked(text.replace(/\s+/g, ' ').trim()).slice(0, most)

/**
 * A path as a mark keeps it: no query, no hash, and every part of it that looks like a key cut to
 * `:key` — a long run of hex or digits, a token of letters and digits, an email, a uuid. What a
 * product's own `cut_path` does when it gives none.
 */
export const cut_path = (path: string): string =>
  (path.split(/[?#]/)[0] ?? '')
    .split('/')
    .map((part) =>
      part.length === 0
        ? part
        : /^[0-9a-f-]{12,}$/i.test(part) ||
            /^\d{5,}$/.test(part) ||
            part.includes('@') ||
            (/^[A-Za-z0-9_.~-]{16,}$/.test(part) && /\d/.test(part) && /[A-Za-z]/.test(part))
          ? ':key'
          : part.slice(0, 60),
    )
    .join('/')
    .slice(0, 200)

/* ── A mark read back ────────────────────────────────────────────────────── */

const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? Reflect.get(value, key) : undefined
const number_in = (value: unknown, key: string): number | undefined => {
  const said = field(value, key)
  return typeof said === 'number' && Number.isFinite(said) ? said : undefined
}
const text_in = (value: unknown, key: string, most: number): string | undefined => {
  const said = field(value, key)
  return typeof said === 'string' ? said.slice(0, most) : undefined
}
const whole = (value: number | undefined, at_most = 1e9) =>
  value === undefined ? undefined : Math.max(0, Math.min(at_most, Math.round(value)))

/**
 * A mark, from what a recording says: only what a mark is, each field read and cut, so what a
 * player draws is always one. Anything else is none.
 */
export const mark_of = (value: unknown): TStoryMark | undefined => {
  const k = field(value, 'k')
  const at = number_in(value, 'at')
  if (at === undefined) return undefined
  switch (k) {
    case 'error': {
      const what = text_in(value, 'what', 300)
      return what === undefined ? undefined : { k, at, what, where: text_in(value, 'where', 200) ?? '' }
    }
    case 'request': {
      const path = text_in(value, 'path', 200)
      const status = whole(number_in(value, 'status'), 999)
      const ms = whole(number_in(value, 'ms'))
      if (path === undefined || status === undefined || ms === undefined) return undefined
      return { k, at, method: text_in(value, 'method', 10) ?? 'GET', path, status, ms }
    }
    case 'rage':
      return { k, at, x: Math.round(number_in(value, 'x') ?? 0), y: Math.round(number_in(value, 'y') ?? 0) }
    case 'dead':
      return {
        k,
        at,
        x: Math.round(number_in(value, 'x') ?? 0),
        y: Math.round(number_in(value, 'y') ?? 0),
        tag: text_in(value, 'tag', 20) ?? '',
        text: text_in(value, 'text', 60) ?? '',
      }
    case 'load': {
      const ms = whole(number_in(value, 'ms'))
      return ms === undefined ? undefined : { k, at, path: text_in(value, 'path', 200) ?? '', ms }
    }
    case 'step': {
      const name = text_in(value, 'name', 40)
      return name === undefined || !/^[a-z][a-z0-9-]{0,39}$/.test(name) ? undefined : { k, at, name }
    }
    default:
      return undefined
  }
}

/* ── A visit's summary ───────────────────────────────────────────────────── */

/**
 * What a visit's marks say, counted: what a product's list filters by. Sent with every chunk (the
 * head's `story`, a marks chunk's `s.story`), so the newest chunk kept says all of it so far.
 *
 * - `errors`, `failed` (requests), `slow` (requests), `rage`, `dead`: how many;
 * - `steps`: the product's steps reached, each once, in the order first reached;
 * - `load`: the slowest page's load, in ms; 0 when none was said.
 */
export type TStorySummary = {
  readonly errors: number
  readonly failed: number
  readonly slow: number
  readonly rage: number
  readonly dead: number
  readonly steps: ReadonlyArray<string>
  readonly load: number
}

export const STORY_NONE: TStorySummary = { errors: 0, failed: 0, slow: 0, rage: 0, dead: 0, steps: [], load: 0 }

/** The most a summary counts of one kind, and the slowest load it says: what its Schema takes. */
export const COUNT_MOST = 100_000
export const LOAD_MOST = 600_000

const more = (count: number) => Math.min(COUNT_MOST, count + 1)

/** The summary with one mark more. */
export const story_counted = (summary: TStorySummary, mark: TStoryMark): TStorySummary => {
  switch (mark.k) {
    case 'error':
      return { ...summary, errors: more(summary.errors) }
    case 'request':
      return request_failed(mark)
        ? { ...summary, failed: more(summary.failed) }
        : mark.ms >= SLOW_MS
          ? { ...summary, slow: more(summary.slow) }
          : summary
    case 'rage':
      return { ...summary, rage: more(summary.rage) }
    case 'dead':
      return { ...summary, dead: more(summary.dead) }
    case 'load':
      return mark.ms > summary.load ? { ...summary, load: Math.min(LOAD_MOST, mark.ms) } : summary
    case 'step':
      return summary.steps.includes(mark.name) || summary.steps.length >= STEPS_KEPT
        ? summary
        : { ...summary, steps: [...summary.steps, mark.name] }
  }
}

/** A summary, as a tab kept it or a store read it back: each count a count, each step a step. None for nothing. */
export const summary_of = (value: unknown): TStorySummary | undefined => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const count = (key: string) => whole(number_in(value, key), COUNT_MOST) ?? 0
  const steps = field(value, 'steps')
  return {
    errors: count('errors'),
    failed: count('failed'),
    slow: count('slow'),
    rage: count('rage'),
    dead: count('dead'),
    steps: Array.isArray(steps)
      ? steps.filter((step): step is string => typeof step === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(step)).slice(0, STEPS_KEPT)
      : [],
    load: whole(number_in(value, 'load'), LOAD_MOST) ?? 0,
  }
}

/** Did anything go wrong in the visit, by its summary? */
export const had_problem = (summary: TStorySummary | undefined): boolean =>
  summary !== undefined &&
  (summary.errors > 0 || summary.failed > 0 || summary.slow > 0 || summary.rage > 0 || summary.dead > 0 || summary.load >= SLOW_LOAD_MS)
