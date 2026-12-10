/**
 * The tab's half of a visit's story (v0.4.0): what every recorder collects beside its own format —
 * our own script errors, a request to our site that failed or was slow, rage taps, dead taps, the
 * page's load time, and the product's own steps (`effect-session-replay/say`) — and counts as it goes.
 *
 * It costs a recorded tab little, and nothing it would not pay otherwise:
 *
 * - **listeners, not polling**: one `click`, `error` and `unhandledrejection` listener each, and
 *   `fetch` wrapped so the page gets the very promise it would have (requests to the recorder's
 *   own ingest are not looked at);
 * - **a dead tap is watched for one second, only after a tap on something that looks tappable**:
 *   a `MutationObserver` that lives that second, three at most at once;
 * - **at most {@link MARKS_A_PAGE} marks a page**, and the same error three times: past either, a
 *   mark is only counted.
 *
 * Browser only, and no Schema. `collecting_story` is the Effect: every listener, the wrapped `fetch`,
 * `share` and `print`, and the observers are taken off as its Scope closes. What happens on a tap
 * or an answer is plain code in the page's own callbacks, on the tab's own timers (`win.setTimeout`,
 * which a test's window brings its own of). `collect_story` runs it for a recorder with no Scope.
 *
 * @see ./mark.ts — the marks and their summary
 */
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Scope from 'effect/Scope'

import { error_said, listen_said, type TSaid } from '../say'
import {
  DEAD_MS,
  MARKS_A_PAGE,
  NO_ANSWER,
  RAGE_MS,
  RAGE_PX,
  RAGE_TAPS,
  SLOW_MS,
  cut_path,
  words_kept,
  type TStoryMark,
} from './mark'

/** A field: what is tapped in it names nothing, and a tap there is never dead (it may open what a page cannot see). */
const FIELDS = 'input, textarea, select, option, label, [contenteditable=""], [contenteditable="true"]'

/** What looks as if a tap on it would do something, beside anything drawn with a pointer cursor. */
const TAPPABLE =
  'a[href], button, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="switch"], [role="checkbox"], [onclick]'

/** Taps that go where the page cannot see them react: never dead. */
const ELSEWHERE = 'a[href^="tel:"], a[href^="mailto:"], a[href^="sms:"], a[download], a[target="_blank"], video, audio'

/** The same error, marked at most this many times a page. */
const SAME_ERROR = 3

/** Dead taps watched at once, at most. */
const WATCHING_MOST = 3

/**
 * How long a request that got no answer waits before it is a mark (v0.8.3): a page that is left or
 * reloaded cuts its requests off, and the browser calls each a network failure. Keawloon's pay page
 * reloaded on "paid" while one more ask was out (2026-12-08): marked "got no answer", though the
 * server had answered. A page still here a second later, and not left meanwhile, had a real one.
 */
export const NO_ANSWER_WAIT_MS = 1_000

/** A download, as a page starts one: a link that saves, or a file it made. Never a dead tap. */
const SAVES = 'a[download], a[href^="blob:"], a[href^="data:"]'

/** What a recorder tells its story's collector. */
export type TStoryCollect = {
  readonly win: Window
  readonly now: () => number
  /** Where the tab is: the product's `ReplayPages.here`. */
  readonly path: () => string
  /** Paths the recorder itself sends to (its ingest): requests there are never marks. */
  readonly own: ReadonlyArray<string>
  /** Where a tap's words are never read from, beside fields: the product's masked and left-out parts. */
  readonly unnamed: string
  /** A request's path, as a mark keeps it: the core's {@link cut_path} unless the product gives its own. */
  readonly cut?: (path: string) => string
  /** Rage counted here: a format that counts it its own way (`tt1`'s tally) says no. */
  readonly rage?: boolean
  /** Is this tap a person's own? The browser's `isTrusted`, which a script's taps never are; a test says so for its own. */
  readonly trusted?: (event: Event) => boolean
  /**
   * A mark, as it happens: the recorder counts every one into its visit's summary
   * (`story_counted`), and keeps in its format those `kept` — past {@link MARKS_A_PAGE} a page,
   * or the same error a fourth time, one is only counted.
   */
  readonly emit: (mark: TStoryMark, kept: boolean) => void
}

/** A page's story being collected. */
export type TStoryCollector = {
  /** Stop: listeners off, `fetch` given back when nobody wrapped it since. */
  readonly stop: () => void
}

const url_of = Option.liftThrowable((address: string, base: string) => new URL(address, base))

const address_of = (input: RequestInfo | URL): string =>
  Predicate.isString(input) ? input : input instanceof URL ? input.href : input.url

/** A request's method, as `fetch` was given it: `GET` when it says none. */
const method_of = (input: RequestInfo | URL, init: RequestInit | undefined): string =>
  (init?.method ?? (Predicate.hasProperty(input, 'method') && Predicate.isString(input.method) ? input.method : 'GET'))
    .toUpperCase()
    .slice(0, 10)

/**
 * An element's words as they read: each child element's apart. `textContent` runs them together, so a
 * button of `<b>Yearly</b><span>2 months free</span>` said "Yearly2 months free"; this says "Yearly 2 months
 * free" (spaces are squeezed by whoever keeps it). Walks no further than `most` characters, so a big
 * tappable card costs no more than its first words. Layout-free, unlike `innerText`: a tap forces no reflow.
 */
export const spaced_text = (node: Node, most = 200): string => {
  const walk = (at: Node, text: string): string =>
    Array.from(at.childNodes).reduce(
      (said, child) =>
        said.length >= most
          ? said
          : child.nodeType === TEXT_NODE
            ? said + (child.nodeValue ?? '')
            : child.nodeType === ELEMENT_NODE
              ? `${walk(child, `${said} `)} `
              : said,
      text,
    )
  return walk(node, '')
}

/** Node types by number, so this reads the same in a tab and in a test's window. */
const TEXT_NODE = 3
const ELEMENT_NODE = 1

/** A listener on the tab, while the collector's Scope is open: added now, taken off as it closes. */
function listening<K extends keyof WindowEventMap>(
  target: Window,
  type: K,
  heard: (event: WindowEventMap[K]) => void,
  options?: AddEventListenerOptions,
): Effect.Effect<void, never, Scope.Scope>
function listening<K extends keyof DocumentEventMap>(
  target: Document,
  type: K,
  heard: (event: DocumentEventMap[K]) => void,
  options?: AddEventListenerOptions,
): Effect.Effect<void, never, Scope.Scope>
function listening(
  target: EventTarget,
  type: string,
  heard: (event: Event) => void,
  options?: AddEventListenerOptions,
): Effect.Effect<void, never, Scope.Scope> {
  return Effect.acquireRelease(
    // effect-allow(no-listener): added in an acquireRelease, so its Scope takes it off (docs/effect-rules.md); Stream.fromEventListener would cost a guest's tab its kilobytes
    Effect.sync(() => target.addEventListener(type, heard, options)),
    () => Effect.sync(() => target.removeEventListener(type, heard, options)),
  )
}

/** Something of the page's own, put in place while the Scope is open and given back as it closes (when nobody replaced it since). */
const replacing = (put: () => void, give_back: () => void) => Effect.acquireRelease(Effect.sync(put), () => Effect.sync(give_back))

/**
 * Collect this page's story while the Scope is open: what the page said, its own errors, its
 * requests, its taps and its load, each told to `emit`. Everything it puts on the page is taken
 * off as the Scope closes, and nothing is marked after.
 */
export const collecting_story = Effect.fn('replay.story.collect')(function* (options: TStoryCollect) {
  const { win, now, emit } = options
  const doc = win.document
  const cut = options.cut ?? cut_path
  const unnamed = options.unnamed === '' ? FIELDS : `${FIELDS}, ${options.unnamed}`
  const counts_rage = options.rage ?? true
  const trusted = options.trusted ?? ((event: Event) => event.isTrusted)
  /** The taps of a burst on one spot: when, and where. */
  const no_taps: ReadonlyArray<readonly [number, number, number]> = []
  /** What the collector counts as the page goes: marks kept, requests seen, taps, the tab left. */
  const state = { marked: 0, stopped: false, requests: 0, recent: no_taps, watching: 0, away: 0 }
  const errors_seen: Record<string, number> = {}
  /** How many times this page made this error, with this one: none for a mark that is not one. */
  const seen = (mark: TStoryMark): number => {
    if (mark.k !== 'error') return 0
    const key = `${mark.what}@${mark.where}`
    const times = (errors_seen[key] ?? 0) + 1
    errors_seen[key] = times
    return times
  }

  const add = (mark: TStoryMark) => {
    if (state.stopped) return
    const times = seen(mark)
    const kept = state.marked < MARKS_A_PAGE && times <= SAME_ERROR
    if (kept) state.marked += 1
    emit(mark, kept)
  }

  /* What the page said, and its own errors. */
  const heard = (said: TSaid, waited = false) => {
    const at = waited ? said.at : now()
    add(said.k === 'step' ? { k: 'step', at, name: said.name } : { k: 'error', at, what: words_kept(said.what, 160), where: said.where })
  }
  yield* Effect.acquireRelease(
    Effect.sync(() => listen_said(heard)),
    (unheard) => Effect.sync(unheard),
  )
  const on_error = (event: ErrorEvent | PromiseRejectionEvent) => {
    const said = error_said(event, win.location.origin, now(), win.location.href)
    if (Predicate.isNotNull(said)) heard(said, true)
  }

  /* Requests to our own site: failed, or slow. */
  // oxlint-disable-next-line typescript/unbound-method -- the page's own fetch: called as `original.call(win, …)`, and put back as it was
  const original = win.fetch
  const wrapped = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const started = now()
    const promise = original.call(win, input, init)
    const ours = Option.filter(
      url_of(address_of(input), win.location.href),
      (url) => !state.stopped && url.origin === win.location.origin && !options.own.some((path) => url.pathname.startsWith(path)),
    )
    if (Option.isNone(ours)) return promise
    const url = ours.value
    state.requests += 1
    const method = method_of(input, init)
    const said = (status: number) => {
      const ms = Math.max(0, now() - started)
      if (status === NO_ANSWER || status >= 400 || ms >= SLOW_MS)
        add({ k: 'request', at: now(), method, path: cut(url.pathname), status, ms })
    }
    // A request sent to outlive its page (`keepalive`: a beacon of the product's own) is not the
    // page waiting on an answer: one cut off as the page closes is nothing a visitor met.
    const beacon = init?.keepalive === true || (input instanceof Request && input.keepalive)
    const unanswered = () => {
      const at = now()
      const ms = Math.max(0, at - started)
      const left = state.away
      win.setTimeout(() => {
        if (state.stopped || state.away !== left) return
        add({ k: 'request', at, method, path: cut(url.pathname), status: NO_ANSWER, ms })
      }, NO_ANSWER_WAIT_MS)
    }
    // The page gets the very promise `fetch` gave: this only listens beside it.
    promise.then(
      (response) => said(response.status),
      // effect-allow(no-unknown): a rejection is whatever was thrown, read by `Predicate.isError` before it is used
      (error: unknown) => {
        if (Predicate.isError(error) && error.name === 'AbortError') return
        if (!beacon) unanswered()
      },
    )
    return promise
  }
  yield* replacing(
    () => {
      win.fetch = wrapped
    },
    () => {
      if (win.fetch === wrapped) win.fetch = original
    },
  )

  /* Taps: rage, and dead. */
  /**
   * What a page does that the page cannot see (v0.8.3): a share sheet, a print, a download. A tap
   * that did one is not dead: Keawloon's "Save receipt" tapped in Safari shares the file, and was
   * marked dead for it.
   */
  const lately = {
    elsewhere: 0,
    /**
     * A burst of taps on one spot, and whether the page changed in it (v0.8.3): a stepper's "+"
     * tapped four times, each time the count went up, is quick tapping, not rage.
     */
    burst: Option.none<MutationObserver>(),
    reacted: false,
    /** Watching for the page's first paint, until it comes. */
    painted: Option.none<PerformanceObserver>(),
  }
  const burst_end = () => {
    if (Option.isSome(lately.burst)) lately.burst.value.disconnect()
    lately.burst = Option.none()
  }
  const burst_start = () => {
    burst_end()
    lately.reacted = false
    const observer = new MutationObserver(() => {
      lately.reacted = true
    })
    observer.observe(doc.documentElement, { subtree: true, childList: true, attributes: true, characterData: true })
    lately.burst = Option.some(observer)
    win.setTimeout(() => {
      if (Option.exists(lately.burst, (one) => one === observer)) burst_end()
    }, RAGE_MS * RAGE_TAPS)
  }
  /** No more watching for the first paint. */
  const paint_unwatch = () => {
    if (Option.isSome(lately.painted)) lately.painted.value.disconnect()
    lately.painted = Option.none()
  }
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    paint_unwatch()
    burst_end()
  }))
  /** Did the page change since the burst began? What is changed but not yet told counts too. */
  const burst_changed = () => lately.reacted || Option.exists(lately.burst, (one) => one.takeRecords().length > 0)
  const tapped_words = (target: Element, control: Element): string =>
    Predicate.isNotNull(target.closest(unnamed)) ? '' : words_kept(control.getAttribute('aria-label') || spaced_text(control), 40)
  const looks_tappable = (target: Element): Option.Option<Element> =>
    Option.orElse(Option.fromNullishOr(target.closest(TAPPABLE)), () =>
      Option.liftPredicate(target, (one) => win.getComputedStyle(one).cursor === 'pointer'),
    )

  const watch_dead = (at: number, x: number, y: number, target: Element) => {
    if (state.watching >= WATCHING_MOST || Predicate.isNotNull(target.closest(`${FIELDS}, ${ELSEWHERE}`))) return
    const tappable = looks_tappable(target)
    if (Option.isNone(tappable)) return
    const control = tappable.value
    state.watching += 1
    const watched = { reacted: false }
    const observer = new MutationObserver(() => {
      watched.reacted = true
    })
    observer.observe(doc.documentElement, { subtree: true, childList: true, attributes: true, characterData: true })
    const before = {
      href: win.location.href,
      focus: doc.activeElement,
      x: win.scrollX,
      y: win.scrollY,
      requests: state.requests,
      away: state.away,
      elsewhere: lately.elsewhere,
    }
    win.setTimeout(() => {
      state.watching -= 1
      observer.disconnect()
      const same =
        win.location.href === before.href &&
        doc.activeElement === before.focus &&
        win.scrollX === before.x &&
        win.scrollY === before.y &&
        state.requests === before.requests &&
        state.away === before.away &&
        lately.elsewhere === before.elsewhere
      if (!watched.reacted && same)
        add({ k: 'dead', at, x, y, tag: control.tagName.toLowerCase().slice(0, 20), text: tapped_words(target, control) })
    }, DEAD_MS)
  }

  const on_click = (event: MouseEvent) => {
    const target = event.target
    // A download a script starts clicks a link it made: not a person's tap, but the page doing something.
    if (target instanceof Element && Option.isSome(Option.fromNullishOr(target.closest(SAVES)))) lately.elsewhere += 1
    if (!trusted(event) || !(target instanceof Element)) return
    const at = now()
    const x = Math.round(event.clientX)
    const y = Math.round(event.clientY)
    const recent = state.recent.filter(([when, rx, ry]) => at - when < RAGE_MS && Math.hypot(rx - x, ry - y) < RAGE_PX)
    if (recent.length === 0) burst_start()
    state.recent = [...recent, [at, x, y]]
    if (counts_rage && state.recent.length === RAGE_TAPS && !burst_changed()) add({ k: 'rage', at, x, y })
    // One watch for a burst on one spot: its first tap's.
    if (state.recent.length === 1) watch_dead(at, x, y, target)
  }
  const on_away = () => {
    state.away += 1
  }

  /* A share sheet, a print: what the page did that it cannot see. */
  const nav = win.navigator
  // A browser without a share sheet has none: `fromNullishOr` reads it so.
  // oxlint-disable-next-line typescript/unbound-method -- the page's own, called as `own.call(nav, …)` and put back as it was
  const share = Option.fromNullishOr(nav.share)
  const shared = Option.map(share, (own) => (data?: ShareData) => {
    lately.elsewhere += 1
    return own.call(nav, data)
  })
  if (Option.isSome(share) && Option.isSome(shared))
    yield* replacing(
      () => {
        nav.share = shared.value
      },
      () => {
        if (nav.share === shared.value) nav.share = share.value
      },
    )
  // oxlint-disable-next-line typescript/unbound-method -- the page's own, called as `print.call(win)` and put back as it was
  const print = win.print
  const printed = () => {
    lately.elsewhere += 1
    print.call(win)
  }
  yield* replacing(
    () => {
      win.print = printed
    },
    () => {
      if (win.print === printed) win.print = print
    },
  )

  /*
   * The page's load: how long until it showed (v0.8.3), its first words or picture on the screen
   * (`first-contentful-paint`), where a browser tells it; its load event's end where not. The load
   * event waits on every frame a page adds before it: Keawloon's pay page was read and tapped at
   * five seconds, and its card form's frames held the load event to sixteen. Not when the page was
   * hidden before it showed: a tab opened behind another paints when it is looked at.
   */
  const hidden_first = doc.visibilityState === 'hidden'
  const load_mark = (ms: number) => add({ k: 'load', at: now(), path: cut(options.path()), ms: Math.round(ms) })
  const load_said = (): boolean => {
    const entry = win.performance.getEntriesByType?.('navigation')[0]
    const end = Predicate.hasProperty(entry, 'loadEventEnd') ? entry.loadEventEnd : 0
    if (!Predicate.isNumber(end) || end <= 0) return false
    load_mark(end)
    return true
  }
  const on_load = () => win.setTimeout(load_said, 0)
  // The tab's own: a test's window brings its own, and a browser too old has none.
  const observer_type: typeof PerformanceObserver | undefined = Reflect.get(win, 'PerformanceObserver')
  const paints = Option.filter(Option.fromNullishOr(observer_type), (type) => type.supportedEntryTypes?.includes('paint') === true)
  const first_paint = (entries: ReadonlyArray<PerformanceEntry>): boolean =>
    Option.match(Option.fromNullishOr(entries.find((one) => one.name === 'first-contentful-paint')), {
      onNone: () => false,
      onSome: (entry) => {
        if (!hidden_first && state.away === 0) load_mark(entry.startTime)
        return true
      },
    })
  if (Option.isSome(paints) && !first_paint(win.performance.getEntriesByType('paint'))) {
    const observer = new paints.value((list: PerformanceObserverEntryList) => {
      if (first_paint(list.getEntries())) paint_unwatch()
    })
    observer.observe({ type: 'paint', buffered: true })
    lately.painted = Option.some(observer)
  }
  const loaded = Option.isSome(paints) || load_said()

  const passive = { capture: true, passive: true } as const
  yield* listening(win, 'error', on_error)
  yield* listening(win, 'unhandledrejection', on_error)
  yield* listening(win, 'click', on_click, passive)
  yield* listening(win, 'pagehide', on_away)
  yield* listening(doc, 'visibilitychange', on_away)
  if (!loaded) yield* listening(win, 'load', on_load, { once: true })
  // Closing, nothing more is marked: the first thing done as the Scope closes, so added last.
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      state.stopped = true
    }),
  )
})

/**
 * Collect this page's story until `stop`: {@link collecting_story}, for a recorder with no Scope
 * of its own to run it in.
 */
export const collect_story = (options: TStoryCollect): TStoryCollector => {
  const scope = Scope.makeUnsafe()
  // effect-allow(no-run): the edge — a recorder with no Scope starts its page's story here; everything it sets up is synchronous
  Effect.runSync(Scope.provide(collecting_story(options), scope))
  return {
    // effect-allow(no-run): the edge — `stop` is the plain function a recorder calls; every finalizer is synchronous
    stop: () => Effect.runSync(Scope.close(scope, Exit.void)),
  }
}
