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
 * Browser only, plain (R1), and no Schema.
 *
 * @see ./mark.ts — the marks and their summary
 */
import * as Option from 'effect/Option'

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
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url

/** Collect this page's story until `stop`. */
/**
 * An element's words as they read: each child element's apart. `textContent` runs them together, so a
 * button of `<b>Yearly</b><span>2 months free</span>` said "Yearly2 months free"; this says "Yearly 2 months
 * free" (spaces are squeezed by whoever keeps it). Walks no further than `most` characters, so a big
 * tappable card costs no more than its first words. Layout-free, unlike `innerText`: a tap forces no reflow.
 */
export const spaced_text = (node: Node, most = 200): string => {
  let text = ''
  const walk = (at: Node): void => {
    for (let i = 0; i < at.childNodes.length && text.length < most; i++) {
      const child = at.childNodes[i]
      if (child === undefined) continue
      if (child.nodeType === TEXT_NODE) text += child.nodeValue ?? ''
      else if (child.nodeType === ELEMENT_NODE) {
        text += ' '
        walk(child)
        text += ' '
      }
    }
  }
  walk(node)
  return text
}

/** Node types by number, so this reads the same in a tab and in a test's window. */
const TEXT_NODE = 3
const ELEMENT_NODE = 1

export const collect_story = (options: TStoryCollect): TStoryCollector => {
  const { win, now, emit } = options
  const doc = win.document
  const cut = options.cut ?? cut_path
  const unnamed = options.unnamed === '' ? FIELDS : `${FIELDS}, ${options.unnamed}`
  const counts_rage = options.rage ?? true
  const trusted = options.trusted ?? ((event: Event) => event.isTrusted)
  let marked = 0
  let stopped = false
  const errors_seen: Record<string, number> = {}

  const add = (mark: TStoryMark) => {
    if (stopped) return
    let kept = marked < MARKS_A_PAGE
    if (mark.k === 'error') {
      const key = `${mark.what}@${mark.where}`
      errors_seen[key] = (errors_seen[key] ?? 0) + 1
      kept &&= (errors_seen[key] ?? 0) <= SAME_ERROR
    }
    if (kept) marked += 1
    emit(mark, kept)
  }

  /* What the page said, and its own errors. */
  const heard = (said: TSaid, waited = false) => {
    const at = waited ? said.at : now()
    add(said.k === 'step' ? { k: 'step', at, name: said.name } : { k: 'error', at, what: words_kept(said.what, 160), where: said.where })
  }
  const unheard = listen_said(heard)
  const on_error = (event: ErrorEvent | PromiseRejectionEvent) => {
    const said = error_said(event, win.location.origin, now(), win.location.href)
    if (said !== null) heard(said, true)
  }

  /* Requests to our own site: failed, or slow. */
  let requests = 0
  // oxlint-disable-next-line typescript/unbound-method -- the page's own fetch: called as `original.call(win, …)`, and put back as it was
  const original = win.fetch
  const wrapped = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const started = now()
    const promise = original.call(win, input, init)
    const url = Option.getOrUndefined(url_of(address_of(input), win.location.href))
    if (stopped || url === undefined || url.origin !== win.location.origin) return promise
    if (options.own.some((path) => url.pathname.startsWith(path))) return promise
    requests += 1
    const method = (init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET'))
      .toUpperCase()
      .slice(0, 10)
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
      const left = away
      win.setTimeout(() => {
        if (stopped || away !== left) return
        add({ k: 'request', at, method, path: cut(url.pathname), status: NO_ANSWER, ms })
      }, NO_ANSWER_WAIT_MS)
    }
    // The page gets the very promise `fetch` gave: this only listens beside it.
    promise.then(
      (response) => said(response.status),
      (error: unknown) => {
        if (error instanceof Error && error.name === 'AbortError') return
        if (!beacon) unanswered()
      },
    )
    return promise
  }
  win.fetch = wrapped

  /* Taps: rage, and dead. */
  let recent: Array<readonly [number, number, number]> = []
  let watching = 0
  let away = 0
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
  /** Did the page change since the burst began? What is changed but not yet told counts too. */
  const burst_changed = () => lately.reacted || Option.exists(lately.burst, (one) => one.takeRecords().length > 0)
  const tapped_words = (target: Element, control: Element): string =>
    target.closest(unnamed) !== null ? '' : words_kept(control.getAttribute('aria-label') || spaced_text(control), 40)
  const looks_tappable = (target: Element): Element | null =>
    target.closest(TAPPABLE) ?? (win.getComputedStyle(target).cursor === 'pointer' ? target : null)

  const watch_dead = (at: number, x: number, y: number, target: Element) => {
    if (watching >= WATCHING_MOST || target.closest(`${FIELDS}, ${ELSEWHERE}`) !== null) return
    const control = looks_tappable(target)
    if (control === null) return
    watching += 1
    let reacted = false
    const observer = new MutationObserver(() => {
      reacted = true
    })
    observer.observe(doc.documentElement, { subtree: true, childList: true, attributes: true, characterData: true })
    const before = { href: win.location.href, focus: doc.activeElement, x: win.scrollX, y: win.scrollY, requests, away, elsewhere: lately.elsewhere }
    win.setTimeout(() => {
      watching -= 1
      observer.disconnect()
      const same =
        win.location.href === before.href &&
        doc.activeElement === before.focus &&
        win.scrollX === before.x &&
        win.scrollY === before.y &&
        requests === before.requests &&
        away === before.away &&
        lately.elsewhere === before.elsewhere
      if (!reacted && same)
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
    recent = recent.filter(([when, rx, ry]) => at - when < RAGE_MS && Math.hypot(rx - x, ry - y) < RAGE_PX)
    if (recent.length === 0) burst_start()
    recent.push([at, x, y])
    if (counts_rage && recent.length === RAGE_TAPS && !burst_changed()) add({ k: 'rage', at, x, y })
    // One watch for a burst on one spot: its first tap's.
    if (recent.length === 1) watch_dead(at, x, y, target)
  }
  const on_away = () => {
    away += 1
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
  if (Option.isSome(shared)) nav.share = shared.value
  // oxlint-disable-next-line typescript/unbound-method -- the page's own, called as `print.call(win)` and put back as it was
  const print = win.print
  const printed = () => {
    lately.elsewhere += 1
    print.call(win)
  }
  win.print = printed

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
    const end = entry === undefined ? 0 : Reflect.get(entry, 'loadEventEnd')
    if (typeof end !== 'number' || end <= 0) return false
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
        if (!hidden_first && away === 0) load_mark(entry.startTime)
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
  win.addEventListener('error', on_error)
  win.addEventListener('unhandledrejection', on_error)
  win.addEventListener('click', on_click, passive)
  win.addEventListener('pagehide', on_away)
  doc.addEventListener('visibilitychange', on_away)
  if (!loaded) win.addEventListener('load', on_load, { once: true })

  return {
    stop: () => {
      if (stopped) return
      stopped = true
      unheard()
      if (win.fetch === wrapped) win.fetch = original
      if (Option.isSome(share) && Option.isSome(shared) && nav.share === shared.value) nav.share = share.value
      if (win.print === printed) win.print = print
      paint_unwatch()
      burst_end()
      win.removeEventListener('error', on_error)
      win.removeEventListener('unhandledrejection', on_error)
      win.removeEventListener('click', on_click, passive)
      win.removeEventListener('pagehide', on_away)
      doc.removeEventListener('visibilitychange', on_away)
      win.removeEventListener('load', on_load)
    },
  }
}
