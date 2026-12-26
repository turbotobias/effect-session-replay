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
 *   a `MutationObserver` that lives until the page changes, a second at most, three at most at once;
 * - **at most {@link MARKS_A_PAGE} marks a page**, and the same error three times: past either, a
 *   mark is only counted.
 *
 * Browser only, plain code in the page's own callbacks, on the tab's own timers (`win.setTimeout`,
 * which a test's window brings its own of): no Schema and no Effect, as a page loads it with its
 * recorder. `./collect.ts` is its Effect.
 *
 * @see ./mark.ts — the marks and their summary
 */
// effect-allow-file(no-listener, no-try, no-nullish-compare, no-let): a visitor's page loads it with its recorder, with no Effect in it: 9 kB less (scripts/cost.mjs --payload; docs/effect-rules.md, hot paths)
// @effect-diagnostics preferEffectArray:off preferEffectString:off the same
import * as Predicate from 'effect/Predicate'

import { start } from '../host'
import { error_said, listen_said, type TSaid } from '../say'
import {
  DEAD_MS,
  MARKS_A_PAGE,
  NO_ANSWER,
  RAGE_MS,
  RAGE_TAPS,
  SLOW_MS,
  burst_of,
  cut_path,
  words_kept,
  type TStoryMark,
  type TTap,
} from './mark'
import { Reaction } from './reaction.written'

/** A field: what is tapped in it names nothing, and a tap there is never dead (it may open what a page cannot see). */
const FIELDS = 'input, textarea, select, option, label, [contenteditable=""], [contenteditable="true"]'

/** What looks as if a tap on it would do something, beside anything drawn with a pointer cursor. */
const TAPPABLE =
  'a[href], button, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="switch"], [role="checkbox"], [onclick]'

/** What draws its own answer to a tap, and leaves the page as it was (v0.13.1): a map, a game, an app on WebAssembly. */
const DRAWN = 'canvas'

/** Taps that go where the page cannot see them react: never dead. */
const ELSEWHERE = `a[href^="tel:"], a[href^="mailto:"], a[href^="sms:"], a[download], a[target="_blank"], video, audio, ${DRAWN}`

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
  /** May a tapped control's words not be said, whatever it is: a private page put them there? */
  readonly unsaid?: (control: Element) => boolean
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

const url_of = (address: string, base: string): URL | null => {
  try {
    return new URL(address, base)
  } catch {
    return null
  }
}

const address_of = (input: RequestInfo | URL): string =>
  Predicate.isString(input) ? input : input instanceof URL ? input.href : input.url

/** A request's method, as `fetch` was given it: `GET` when it says none. */
const method_of = (input: RequestInfo | URL, init: RequestInit | undefined): string =>
  (init?.method ?? (Predicate.hasProperty(input, 'method') && Predicate.isString(input.method) ? input.method : 'GET')).toUpperCase().slice(0, 10)

/**
 * An element's words as they read: each child element's apart. `textContent` runs them together, so a
 * button of `<b>Yearly</b><span>2 months free</span>` said "Yearly2 months free"; this says "Yearly 2 months
 * free" (spaces are squeezed by whoever keeps it), without the words of any part `left_out` selects.
 * Walks no further than {@link WORDS_WALKED} characters, so a big tappable card costs no more than its
 * first words. Layout-free, unlike `innerText`: a tap forces no reflow.
 */
export const spaced_text = (node: Node, left_out: string): string => {
  const said = { text: '' }
  // The browser's own `forEach`: an array of each element's children is twice the script, for every tap.
  const walk = (at: Node): void =>
    at.childNodes.forEach((child) => {
      if (said.text.length >= WORDS_WALKED) return
      if (child.nodeType === TEXT_NODE) said.text += child.nodeValue ?? ''
      else if (is_element(child) && !child.matches(left_out)) {
        said.text += ' '
        walk(child)
        said.text += ' '
      }
    })
  walk(node)
  return said.text
}

/** How many characters of an element's words are read, at most. */
const WORDS_WALKED = 200
/** Node types by number, so this reads the same in a tab and in a test's window. */
const TEXT_NODE = 3
const ELEMENT_NODE = 1
const is_element = (node: Node): node is Element => node.nodeType === ELEMENT_NODE

/**
 * Collect this page's story: what the page said, its own errors, its requests, its taps and its
 * load, each told to `emit`, until what it gives back is called: everything it put on the page is
 * then taken off, and nothing is marked after.
 */
export const gather_story = (options: TStoryCollect): (() => void) => {
  const { win, now, emit } = options
  /** What takes each part off the page, the last put on first. */
  const undo: Array<() => void> = []
  /** Something of the page's own put in place, and given back at the end (when nobody replaced it since). */
  const replacing = (put: () => void, give_back: () => void) => {
    put()
    undo.push(give_back)
  }
  function listen<K extends keyof WindowEventMap>(target: Window, type: K, heard: (event: WindowEventMap[K]) => void, how?: AddEventListenerOptions): void
  function listen<K extends keyof DocumentEventMap>(target: Document, type: K, heard: (event: DocumentEventMap[K]) => void, how?: AddEventListenerOptions): void
  function listen(target: EventTarget, type: string, heard: (event: Event) => void, how?: AddEventListenerOptions): void {
    target.addEventListener(type, heard, how)
    undo.push(() => target.removeEventListener(type, heard, how))
  }
  const doc = win.document
  const cut = options.cut ?? cut_path
  const unnamed = options.unnamed === '' ? FIELDS : `${FIELDS}, ${options.unnamed}`
  const counts_rage = options.rage ?? true
  const trusted = options.trusted ?? ((event: Event) => event.isTrusted)
  /** The taps of a burst on one spot. */
  const no_taps: ReadonlyArray<TTap> = []
  /** What the collector counts as the page goes: marks kept, requests seen, taps, the tab left. */
  const state = { marked: 0, stopped: false, requests: 0, recent: no_taps, away: 0 }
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
  undo.push(listen_said(heard))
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
    const url = url_of(address_of(input), win.location.href)
    if (url === null || state.stopped || url.origin !== win.location.origin || options.own.some((path) => url.pathname.startsWith(path))) return promise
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
  replacing(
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
  const lately = { elsewhere: 0 }
  /**
   * The page watched after a tap, until it changes or its time is up: `unanswered` is told then. Any change is told once,
   * and it is no longer watched: a page that changes a lot is not heard doing it.
   */
  const reaction = (unanswered: () => void) => {
    const observer = new MutationObserver(() => answered())
    const hosted = start(Reaction, {
      start: { _tag: 'Still' },
      now: () => win.performance.now(),
      later: (ms, then) => {
        const waits = win.setTimeout(then, ms)
        return () => win.clearTimeout(waits)
      },
      tell: unanswered,
      work: {
        watch: () => {
          observer.observe(doc.documentElement, { subtree: true, childList: true, attributes: true, characterData: true })
          return () => observer.disconnect()
        },
      },
    })
    const answered = () => hosted.send({ _tag: 'Changed' })
    return {
      watched: () => hosted.state._tag === 'Watched',
      tapped: (ms: number) => hosted.send({ _tag: 'Tapped', ms }),
      /** Did the page change since? What is changed but not yet told counts too. */
      changed: () => {
        if (observer.takeRecords().length > 0) answered()
        return hosted.state._tag === 'Changed'
      },
      stop: () => hosted.send({ _tag: 'Stop' }),
    }
  }
  /**
   * A burst of taps on one spot, and whether the page changed in it (v0.8.3): a stepper's "+"
   * tapped four times, each time the count went up, is quick tapping, not rage.
   */
  const burst = reaction(() => {})
  /** Each tap that may be dead, while the page has not answered it. */
  const tapped = new Set<ReturnType<typeof reaction>>()
  undo.push(() => [burst, ...tapped].forEach(({ stop }) => stop()))
  const tapped_words = (target: Element, control: Element): string =>
    target.closest(unnamed) !== null || options.unsaid?.(control) === true ? '' : words_kept(control.getAttribute('aria-label') || spaced_text(control, unnamed), 40)
  const looks_tappable = (target: Element): Element | null =>
    target.closest(TAPPABLE) ?? (win.getComputedStyle(target).cursor === 'pointer' ? target : null)

  const watch_dead = (at: number, x: number, y: number, target: Element) => {
    tapped.forEach((one) => {
      if (!one.watched()) tapped.delete(one)
    })
    if (tapped.size >= WATCHING_MOST || target.closest(`${FIELDS}, ${ELSEWHERE}`) !== null) return
    const control = looks_tappable(target)
    if (control === null) return
    const before = {
      href: win.location.href,
      focus: doc.activeElement,
      x: win.scrollX,
      y: win.scrollY,
      requests: state.requests,
      away: state.away,
      elsewhere: lately.elsewhere,
    }
    const tap = reaction(() => {
      const same =
        win.location.href === before.href &&
        doc.activeElement === before.focus &&
        win.scrollX === before.x &&
        win.scrollY === before.y &&
        state.requests === before.requests &&
        state.away === before.away &&
        lately.elsewhere === before.elsewhere
      if (same) add({ k: 'dead', at, x, y, tag: control.tagName.toLowerCase().slice(0, 20), text: tapped_words(target, control) })
    })
    tapped.add(tap)
    tap.tapped(DEAD_MS)
  }

  const on_click = (event: MouseEvent) => {
    const target = event.target
    // A download a script starts clicks a link it made: not a person's tap, but the page doing something.
    if (target instanceof Element && target.closest(SAVES) !== null) lately.elsewhere += 1
    if (!trusted(event) || !(target instanceof Element)) return
    const at = now()
    const x = Math.round(event.clientX)
    const y = Math.round(event.clientY)
    state.recent = burst_of(state.recent, [at, x, y])
    const first = state.recent.length === 1
    if (first) burst.tapped(RAGE_MS * RAGE_TAPS)
    if (counts_rage && state.recent.length === RAGE_TAPS && target.closest(DRAWN) === null && !burst.changed()) add({ k: 'rage', at, x, y })
    // One watch for a burst on one spot: its first tap's.
    if (first) watch_dead(at, x, y, target)
  }
  const on_away = () => {
    state.away += 1
  }

  /* A share sheet, a print: what the page did that it cannot see. */
  const nav = win.navigator
  // oxlint-disable-next-line typescript/unbound-method -- the page's own, called as `share.call(nav, …)` and put back as it was
  const share = nav.share
  // A browser without a share sheet has none.
  if (Predicate.isNotNullish(share)) {
    const shared = (data?: ShareData) => {
      lately.elsewhere += 1
      return share.call(nav, data)
    }
    replacing(
      () => {
        nav.share = shared
      },
      () => {
        if (nav.share === shared) nav.share = share
      },
    )
  }
  // oxlint-disable-next-line typescript/unbound-method -- the page's own, called as `print.call(win)` and put back as it was
  const print = win.print
  const printed = () => {
    lately.elsewhere += 1
    print.call(win)
  }
  replacing(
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
    // 0 is the browser's own: not yet.
    if (!Predicate.hasProperty(entry, 'loadEventEnd') || !Predicate.isNumber(entry.loadEventEnd) || entry.loadEventEnd <= 0) return false
    load_mark(entry.loadEventEnd)
    return true
  }
  const on_load = () => win.setTimeout(load_said, 0)
  // The tab's own: a test's window brings its own, and a browser too old has none.
  const observer_type: typeof PerformanceObserver | undefined = Reflect.get(win, 'PerformanceObserver')
  const paints = observer_type?.supportedEntryTypes?.includes('paint') === true ? observer_type : undefined
  const first_paint = (entries: ReadonlyArray<PerformanceEntry>): boolean => {
    const entry = entries.find((one) => one.name === 'first-contentful-paint')
    if (Predicate.isUndefined(entry)) return false
    if (!hidden_first && state.away === 0) load_mark(entry.startTime)
    return true
  }
  if (paints !== undefined && !first_paint(win.performance.getEntriesByType('paint'))) {
    const painted = new paints((list: PerformanceObserverEntryList) => {
      if (first_paint(list.getEntries())) painted.disconnect()
    })
    painted.observe({ type: 'paint', buffered: true })
    undo.push(() => painted.disconnect())
  }
  const loaded = paints !== undefined || load_said()

  const passive = { capture: true, passive: true } as const
  listen(win, 'error', on_error)
  listen(win, 'unhandledrejection', on_error)
  listen(win, 'click', on_click, passive)
  listen(win, 'pagehide', on_away)
  listen(doc, 'visibilitychange', on_away)
  if (!loaded) listen(win, 'load', on_load, { once: true })
  return () => {
    // Closing, nothing more is marked: the first thing done.
    state.stopped = true
    undo.toReversed().forEach((take_off) => take_off())
  }
}
