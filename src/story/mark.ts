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
 * Plain values and functions (R1), and no Schema at run time: a guest's page pays for every kilobyte.
 * Their types are the Schemas' (`../domain/story.ts`: `StoryMark`, `StorySummary`), imported as
 * types only, so the tab carries none of them; a mark read back is read here, field by field,
 * with `Option` and `Predicate`.
 *
 * @see ../say — what a product's page says of itself
 * @see ./collect.ts — how the tab collects them
 * @see ./model.ts — what a player and a list make of them
 */
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Record from 'effect/Record'

import { contacts_masked } from '../domain/mask'
import type { StoryMark, StorySummary } from '../domain/story'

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

/** A tap, as a burst remembers it: when, and where in the window. */
export type TTap = readonly [at: number, x: number, y: number]

/** The burst `tap` belongs to, with it: the taps before it on its spot within {@link RAGE_MS}. */
export const burst_of = (recent: ReadonlyArray<TTap>, tap: TTap): ReadonlyArray<TTap> => [
  ...Arr.filter(recent, ([at, x, y]) => tap[0] - at < RAGE_MS && Math.hypot(x - tap[1], y - tap[2]) < RAGE_PX),
  tap,
]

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
export type TStoryMark = typeof StoryMark.Type
export type TStoryKind = TStoryMark['k']
export type TStoryOf<K extends TStoryKind> = Extract<TStoryMark, { readonly k: K }>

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
  contacts_masked(text.replace(/\s+/g, ' ').replace(/^ | $/g, '')).slice(0, most)

/** Does this part of a path look like a key: a long run of hex or digits, a token of letters and digits, an email, a uuid? */
const is_key = (part: string): boolean =>
  /^[0-9a-f-]{12,}$/i.test(part) ||
  /^\d{5,}$/.test(part) ||
  part.includes('@') ||
  (/^[\w.~-]{16,}$/.test(part) && /\d/.test(part) && /[A-Za-z]/.test(part))

/**
 * A path as a mark keeps it: no query, no hash, and every part of it that looks like a key cut to
 * `:key`. What a product's own `cut_path` does when it gives none.
 */
export const cut_path = (path: string): string =>
  path
    .replace(/[?#].*$/s, '')
    .replace(/[^/]+/g, (part) => (is_key(part) ? ':key' : part.slice(0, 60)))
    .slice(0, 200)

/* ── A mark read back ────────────────────────────────────────────────────── */

/** `STEP_NAME` of `../say`, written again: imported, all of `say` would load with every page, before its tab records. */
const STEP = /^[a-z][a-z0-9-]{0,39}$/

/** What a recorded object says under `key`, before it is read. */
const said_in = (value: object, key: string) => (Predicate.hasProperty(value, key) ? value[key] : undefined)
/** A finite number it says. */
const number_in = (value: object, key: string): Option.Option<number> =>
  Option.filter(Option.liftPredicate(said_in(value, key), Predicate.isNumber), Number.isFinite)
/** Words it says, at most `most`. */
const text_in = (value: object, key: string, most: number): Option.Option<string> =>
  Option.map(Option.liftPredicate(said_in(value, key), Predicate.isString), (said) => said.slice(0, most))
/** A count it says: whole, at least 0, at most `at_most`. */
const whole = (value: Option.Option<number>, at_most = 1e9): Option.Option<number> =>
  Option.map(value, (said) => (said <= 0 ? 0 : Math.min(at_most, Math.round(said))))
/** A place it says, rounded: 0 when it says none. */
const place_in = (value: object, key: string): number => Math.round(Option.getOrElse(number_in(value, key), () => 0))
const or_empty = (said: Option.Option<string>): string => Option.getOrElse(said, () => '')

/** How each kind of mark is read from a recorded object, at `at`: each field read and cut. A kind with no reader does not compile. */
const READ: { readonly [K in TStoryKind]: (value: object, at: number) => Option.Option<TStoryOf<K>> } = {
  error: (value, at) =>
    Option.map(text_in(value, 'what', 300), (what) => ({ k: 'error', at, what, where: or_empty(text_in(value, 'where', 200)) })),
  request: (value, at) =>
    Option.map(
      Option.all({ path: text_in(value, 'path', 200), status: whole(number_in(value, 'status'), 999), ms: whole(number_in(value, 'ms')) }),
      ({ path, status, ms }) => ({ k: 'request', at, method: Option.getOrElse(text_in(value, 'method', 10), () => 'GET'), path, status, ms }),
    ),
  rage: (value, at) => Option.some({ k: 'rage', at, x: place_in(value, 'x'), y: place_in(value, 'y') }),
  dead: (value, at) =>
    Option.some({
      k: 'dead',
      at,
      x: place_in(value, 'x'),
      y: place_in(value, 'y'),
      tag: or_empty(text_in(value, 'tag', 20)),
      text: or_empty(text_in(value, 'text', 60)),
    }),
  load: (value, at) =>
    number_in(value, 'ms').pipe(
      whole,
      Option.map((ms) => ({ k: 'load', at, path: or_empty(text_in(value, 'path', 200)), ms })),
    ),
  step: (value, at) =>
    text_in(value, 'name', 40).pipe(
      Option.filter((name) => STEP.test(name)),
      Option.map((name) => ({ k: 'step', at, name })),
    ),
}

export const STORY_KINDS: ReadonlyArray<TStoryKind> = /* @__PURE__ */ Record.keys(READ)

/**
 * A mark, from what a recording says: only what a mark is, each field read and cut, so what a
 * player draws is always one. Anything else is none.
 */
// effect-allow(no-unknown): the input this reads (a recording's own), field by field: no Schema here, a guest's tab pays for it (this file's header)
export const mark_of = (value: unknown): TStoryMark | undefined => {
  if (!Predicate.isObject(value)) return undefined
  const kind = Arr.findFirst(STORY_KINDS, (each) => each === said_in(value, 'k'))
  return Option.all([kind, number_in(value, 'at')]).pipe(
    Option.flatMap(([k, at]): Option.Option<TStoryMark> => READ[k](value, at)),
    Option.getOrUndefined,
  )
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
export type TStorySummary = typeof StorySummary.Type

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

// effect-allow(no-unknown): as `mark_of`'s input
const is_step = (step: unknown): step is string => Predicate.isString(step) && STEP.test(step)

/** A summary, as a tab kept it or a store read it back: each count a count, each step a step. None for nothing. */
// effect-allow(no-unknown): the input this reads (a tab's or a store's own), field by field: no Schema here, a guest's tab pays for it (this file's header)
export const summary_of = (value: unknown): TStorySummary | undefined => {
  if (!Predicate.isObject(value)) return undefined
  const count = (key: string) => Option.getOrElse(whole(number_in(value, key), COUNT_MOST), () => 0)
  const steps = said_in(value, 'steps')
  return {
    errors: count('errors'),
    failed: count('failed'),
    slow: count('slow'),
    rage: count('rage'),
    dead: count('dead'),
    steps: Arr.isArray(steps) ? Arr.filter(steps, is_step).slice(0, STEPS_KEPT) : [],
    load: Option.getOrElse(whole(number_in(value, 'load'), LOAD_MOST), () => 0),
  }
}

/** Did anything go wrong in the visit, by its summary? */
export const had_problem = (summary: TStorySummary | undefined): boolean =>
  Option.exists(
    Option.fromUndefinedOr(summary),
    (said) => said.errors > 0 || said.failed > 0 || said.slow > 0 || said.rage > 0 || said.dead > 0 || said.load >= SLOW_LOAD_MS,
  )
