/**
 * The tab's half of the marks format (`tt1`, `effect-session-replay/marks`): records a
 * visit for the product's owner to replay — not the page itself, but where
 * the pointer went, what was clicked and scrolled, which pages, and the marks
 * that tell what the reader did (a link to another site, the product's chat,
 * copying, leaving the tab, how far down each page). turbotobias.com made it
 * for pages that are its own HTML (2026-12-03); the core took it whole
 * (v0.3.0), its parts that are the product's turned into seams.
 *
 * - **Nothing typed is in it**: a key press is only that, and a click names
 *   what was clicked, never a field's value. What the product marks
 *   (`ReplayMarksBlocks.unnamed`) names nothing either, and a click in its chat
 *   (`ReplayMarksBlocks.chat`) is the chat opened, not a click.
 * - **A visit goes from page to page as page loads**, so where the recording
 *   is (its id, the next chunk, the tally so far) is kept in the tab's
 *   `sessionStorage`, which goes when the tab does. No cookie, nothing kept
 *   longer. Half an hour away starts a new visit.
 * - **Who is never recorded** is the gate's (`effect-session-replay/gate`), decided by
 *   the product's first load before it loads this chunk; a private page
 *   (`ReplayPages.private`) records nothing here either.
 * - **It costs little**: it starts once the page is idle, throttles what
 *   moves, sends a chunk every five seconds (sooner if it grows), gzipped, and
 *   a closing page's last small chunk as it is, by beacon. It records at most
 *   30 minutes and `MARKS_MAX_CHUNKS` chunks.
 *
 * The seams it reads: `ReplayTransport` (where it sends), `ReplayPages` (where
 * the tab is, the pages it keeps nothing on), `ReplayMarksBlocks` and `ReplayMarksTags`
 * (what the product says of its pages and its reader), and the product's
 * `HttpClient`.
 *
 * @see ../marks — what it writes
 * @see ../server-marks — where it goes
 */
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as FiberSet from 'effect/FiberSet'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Result from 'effect/Result'
import * as Schedule from 'effect/Schedule'
import * as Schema from 'effect/Schema'
import * as Scope from 'effect/Scope'
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http'

import { MARKS_FORMAT, MARKS_MAX_CHUNKS, MAX_RECORDING_MS, MarkEvent, type TMarkEvent } from '../marks/format'
import { MarksTallyState, new_tally } from '../marks/tally'
import { MarksClient, MarksSummary, marks_path } from '../marks/visit'
import { StorySummary } from '../domain/story'
import { ReplayMarksBlocks, ReplayPages, ReplayMarksTags, ReplayStory, ReplayTransport } from '../seams'
import { collect_story, spaced_text } from '../story/collect'
import { STORY_NONE, story_counted, type TStoryMark } from '../story/mark'

/** A chunk goes up every 5 seconds, or sooner if it grows. */
export const MARKS_FLUSH_MS = 5000
const FLUSH_EVENTS = 500
/** About what `sendBeacon()` and `fetch(…, { keepalive })` can carry, in characters (some are 2 bytes). */
const BEACON_CHARS = 30_000
/** A tab quiet this long starts a new visit when it comes back. */
export const NEW_VISIT_MS = 30 * 60 * 1000
const MOVE_MS = 100
const SCROLL_MS = 150
const KEY_MS = 1000
const RESIZE_MS = 250
/** How long a page that has loaded waits for the browser's moment to spare, at most; where it cannot say, a short wait. */
const IDLE_MS = 3000
const IDLE_FALLBACK_MS = 200
const UTM = ['source', 'medium', 'campaign', 'term', 'content'] as const
/** The click ids ad networks add to their links: the name is kept, never the id. */
const AD_IDS = ['gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid', 'li_fat_id', 'ttclid', 'twclid', 'rdt_cid', 'yclid']
/** A field: what is clicked in it names nothing, whatever the product says. */
const FIELDS = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]'

/** Where the tab keeps its visit, when the product names nowhere else (turbotobias: `tt-replay`). */
export const MARKS_VISIT_KEY = 'effect-session-replay-marks'

/** Where the recording is, kept in the tab between its pages. */
export const MarksVisit = Schema.Struct({
  id: Schema.String.check(Schema.isUUID()),
  /** The next chunk's number. */
  seq: Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 0, maximum: MARKS_MAX_CHUNKS })),
  startedAt: Schema.Number,
  /** When the tab last wrote it. */
  at: Schema.Number,
  paths: Schema.Array(Schema.String.check(Schema.isMaxLength(300))).check(Schema.isMaxLength(50)),
  tally: MarksTallyState,
  chattedBefore: Schema.Boolean,
  openedChat: Schema.Boolean,
  wrote: Schema.Boolean,
  stopped: Schema.Boolean,
  /** What the visit's story says so far (v0.4.0): a visit kept by an older recorder has none yet. */
  story: Schema.optionalKey(StorySummary),
})
export type TMarksVisit = typeof MarksVisit.Type

/**
 * What the tab writes, as JSON: the visit, a chunk's events, a chunk's summary (`s`) and what the
 * device is (`e`). Written as they are, unchecked, as `JSON.stringify` wrote them before: a value
 * past what a Schema allows is left out by whoever reads it (the next page, the Worker, a player),
 * never the chunk it came in.
 */
const AS_THEY_ARE = { disableChecks: true } as const
const decode_visit = Schema.decodeUnknownOption(Schema.fromJsonString(MarksVisit))
const encode_visit = Schema.encodeOption(Schema.fromJsonString(MarksVisit), AS_THEY_ARE)
const encode_events = Schema.encodeEffect(Schema.fromJsonString(Schema.Array(MarkEvent)), AS_THEY_ARE)
const encode_summary = Schema.encodeOption(Schema.fromJsonString(MarksSummary), AS_THEY_ARE)
const encode_client = Schema.encodeOption(Schema.fromJsonString(MarksClient), AS_THEY_ARE)

/** What the recorder needs of the tab: the browser's, or a test's. */
export type TMarksTab = {
  readonly window: Window
  readonly document: Document
  readonly now: () => number
  /** Where the tab is: the product's `ReplayPages.here`. */
  readonly path: () => string
  /** Send a small body as the page goes (`navigator.sendBeacon`): whether the browser took it. */
  readonly beacon: (url: string, body: Blob) => boolean
}

/** Is this a tab the recorder can read: a window, a document, a clock, where it is, a beacon? */
const is_marks_tab = <A>(value: A): value is A & TMarksTab =>
  Predicate.hasProperty(value, 'window') &&
  Predicate.hasProperty(value, 'document') &&
  Predicate.hasProperty(value, 'now') &&
  Predicate.isFunction(value.now) &&
  Predicate.hasProperty(value, 'path') &&
  Predicate.isFunction(value.path) &&
  Predicate.hasProperty(value, 'beacon') &&
  Predicate.isFunction(value.beacon)

/** The browser's own tab, where the product's pages say it is; its clock is Effect's (`Clock`). */
export const marks_tab = (here: () => string, clock: Clock.Clock = Clock.Clock.defaultValue()): TMarksTab => ({
  window,
  document,
  now: () => clock.currentTimeMillisUnsafe(),
  path: here,
  beacon: (url, body) => Predicate.hasProperty(navigator, 'sendBeacon') && navigator.sendBeacon(url, body),
})

/** What a product says to the marks recorder beside its seams. */
export const MarksOptions = Schema.Struct({
  /** The tab to record: the browser's by default; a test gives its own window. */
  tab: Schema.optionalKey(Schema.declare(is_marks_tab, { expected: 'a tab: a window, a document, a clock, a path, a beacon' })),
  /** Where the tab keeps its visit between pages: {@link MARKS_VISIT_KEY} by default. */
  visit_key: Schema.optionalKey(Schema.String),
})
export type TMarksOptions = typeof MarksOptions.Type

/** A recording, as the page that started it holds it. */
export type TMarksRecording = {
  /** The visit's id, or nothing when this page records nothing. */
  readonly id: () => string | null
  /** Events gathered and not yet sent (a test's window on it). */
  readonly pending: () => number
  /** Send what is gathered now: what the timer and a hidden tab do. */
  readonly flush: (leaving: boolean) => void
  /** Stop for good: what is gathered goes, and nothing after. */
  readonly stop: () => void
}

const NOT_RECORDING: TMarksRecording = { id: () => null, pending: () => 0, flush: () => {}, stop: () => {} }

/** The tab's storage, and what it keeps under `key`: never a throw, for a private window can refuse. */
const read_storage = Option.liftThrowable((storage: Storage, key: string): string | null => storage.getItem(key))
const write_storage = Option.liftThrowable((storage: Storage, key: string, value: string): void =>
  storage.setItem(key, value),
)

const words = (text: string | null | undefined, max: number) =>
  (text ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

const host_of = Option.liftThrowable((address: string) => new URL(address))

/** A UUID for a new visit: the browser's, or one made of its random numbers where it has none (an address not https). */
const uuid = (win: Window): string =>
  // Not there, it throws: the browser keeps `randomUUID` for an address that is https.
  Option.getOrElse(Option.liftThrowable(() => win.crypto.randomUUID())(), () => {
    const bytes = win.crypto.getRandomValues(new Uint8Array(16))
    bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40
    bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  })

/** Run `then` after `ms`, on Effect's clock, in the recording's Scope: stopping it stops what waits. */
type TLater = (ms: number, then: () => void) => void

/** A function that runs at most every `ms`, and once more after the last call. */
const throttle = (now: () => number, later: TLater, ms: number, run: () => void) => {
  const at = { last: 0, waiting: false }
  const go = () => {
    at.last = now()
    run()
  }
  return () => {
    const wait = at.last + ms - now()
    if (wait <= 0) return go()
    if (at.waiting) return
    at.waiting = true
    later(wait, () => {
      at.waiting = false
      go()
    })
  }
}

/**
 * Hear `type` on `target` for as long as the Scope lives. The one place the marks recorder adds a
 * listener: heard at once, as the browser tells it (a page going away is gone a task later, so a
 * `Stream` of events would hear `pagehide` too late), and taken off as the Scope closes.
 */
function listen<K extends keyof WindowEventMap>(
  target: Window,
  type: K,
  heard: (event: WindowEventMap[K]) => void,
  options?: AddEventListenerOptions,
): Effect.Effect<void, never, Scope.Scope>
function listen<K extends keyof DocumentEventMap>(
  target: Document,
  type: K,
  heard: (event: DocumentEventMap[K]) => void,
  options?: AddEventListenerOptions,
): Effect.Effect<void, never, Scope.Scope>
function listen(target: EventTarget, type: string, heard: () => void, options?: AddEventListenerOptions): Effect.Effect<void, never, Scope.Scope>
function listen(target: EventTarget, type: string, heard: (event: Event) => void, options?: AddEventListenerOptions) {
  return Effect.acquireRelease(
    // effect-allow(no-listener): the file's one listener, added and taken off by acquireRelease in the recording's Scope
    Effect.sync(() => target.addEventListener(type, heard, options)),
    () => Effect.sync(() => target.removeEventListener(type, heard, options)),
  )
}

/** What the device is, and how they came: the first chunk's `e`. */
export const describe_client = (win: Window, chatted_before: boolean): typeof MarksClient.Encoded => {
  const nav = win.navigator
  const connection = Predicate.hasProperty(nav, 'connection') ? nav.connection : undefined
  const memory = Predicate.hasProperty(nav, 'deviceMemory') ? nav.deviceMemory : undefined
  const effective = Predicate.hasProperty(connection, 'effectiveType') ? connection.effectiveType : undefined
  const save_data = Predicate.hasProperty(connection, 'saveData') ? connection.saveData : undefined
  const matches = (query: string) => Predicate.hasProperty(win, 'matchMedia') && win.matchMedia(query).matches
  const query = new URLSearchParams(win.location.search)
  const utm = Object.fromEntries(
    Arr.filterMap(UTM, (key) =>
      Option.match(Option.filter(Option.fromNullishOr(query.get(`utm_${key}`)), (value) => value !== ''), {
        onNone: () => Result.failVoid,
        onSome: (value) => Result.succeed([key, value.slice(0, 100)] as const),
      }),
    ),
  )
  const ad = Arr.findFirst(AD_IDS, (id) => query.has(id))
  const referrer = win.document.referrer
  return {
    time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    languages: [...win.navigator.languages].slice(0, 5),
    screen: [win.screen.width, win.screen.height],
    pixel_ratio: Math.round(win.devicePixelRatio * 100) / 100,
    touch_points: win.navigator.maxTouchPoints,
    dark: matches('(prefers-color-scheme: dark)'),
    reduced_motion: matches('(prefers-reduced-motion: reduce)'),
    standalone: matches('(display-mode: standalone)'),
    cores: win.navigator.hardwareConcurrency,
    ...(Predicate.isNumber(memory) ? { memory } : {}),
    ...(Predicate.isString(effective) && effective !== '' ? { connection: effective } : {}),
    ...(Predicate.isBoolean(save_data) ? { save_data } : {}),
    landing: win.location.pathname,
    ...(referrer ? { referrer: referrer.slice(0, 300) } : {}),
    ...(Object.keys(utm).length > 0 ? { utm } : {}),
    ...Option.match(ad, { onNone: () => ({}), onSome: (id) => ({ ad: id }) }),
    chatted_before,
  }
}

const gzip = (text: string) =>
  Effect.tryPromise(() =>
    new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(),
  )

/** One chunk, sent: by beacon as the page goes when it is small, else gzipped. Never a failure: a chunk lost is a gap. */
const send = Effect.fn('replay.marks.send')(function* (
  tab: TMarksTab,
  url: string,
  events: ReadonlyArray<TMarkEvent>,
  leaving: boolean,
) {
  const json = yield* encode_events(events)
  yield* Effect.annotateCurrentSpan({ 'replay.chars': json.length, 'replay.leaving': leaving })
  // A closing page may not live long enough to compress, so a small last chunk goes as it is.
  const beaconed =
    leaving &&
    json.length < BEACON_CHARS &&
    (yield* Effect.try(() => tab.beacon(url, new Blob([json], { type: 'application/json' }))).pipe(
      Effect.orElseSucceed(() => false),
    ))
  if (beaconed) return
  const body = yield* gzip(json)
  const client = yield* HttpClient.HttpClient
  yield* client
    .execute(
      HttpClientRequest.post(url).pipe(HttpClientRequest.bodyUint8Array(new Uint8Array(body), 'application/octet-stream')),
    )
    .pipe(Effect.provideService(FetchHttpClient.RequestInit, { keepalive: body.byteLength < BEACON_CHARS }))
}, (effect) => Effect.ignore(effect))

/**
 * Start recording this page, as a new visit or the next page of one — now.
 * A product calls {@link record_marks}, which waits for the page's first
 * idle moment; a test calls this with its own tab. It records until `stop`,
 * in a Scope of its own: the page's life, not the caller's.
 */
export const start_marks = Effect.fn('replay.marks.start')(function* (options: TMarksOptions = {}) {
  const context = yield* Effect.context<HttpClient.HttpClient>()
  const run = Effect.runForkWith(context)
  const { base } = yield* ReplayTransport
  const pages = yield* ReplayPages
  const blocks = yield* ReplayMarksBlocks
  const tags = yield* ReplayMarksTags
  const story = yield* ReplayStory
  const tab = options.tab ?? marks_tab(pages.here, yield* Clock.Clock)
  const key = options.visit_key ?? MARKS_VISIT_KEY
  const { window: win, document: doc } = tab
  const storage = Option.liftThrowable(() => win.sessionStorage)()
  if (pages.private.test(tab.path())) {
    yield* Effect.annotateCurrentSpan({ 'replay.private': true })
    return NOT_RECORDING
  }

  const read_visit = (): Option.Option<TMarksVisit> =>
    Option.flatMap(storage, (here) => Option.flatMap(read_storage(here, key), decode_visit))
  const write_visit = (value: TMarksVisit) =>
    // Full, or not allowed: the next page starts a recording of its own.
    Option.map(Option.all([storage, encode_visit(value)]), ([here, json]) => write_storage(here, key, json))

  const kept = Option.filter(read_visit(), (visit) => tab.now() - visit.at < NEW_VISIT_MS)
  if (Option.exists(kept, (visit) => visit.stopped || tab.now() - visit.startedAt > MAX_RECORDING_MS)) {
    yield* Effect.annotateCurrentSpan({ 'replay.stopped': true })
    return NOT_RECORDING
  }

  const begun = Option.getOrElse(
    kept,
    (): TMarksVisit => ({
      id: uuid(win),
      seq: 0,
      startedAt: tab.now(),
      at: tab.now(),
      paths: [],
      tally: new_tally().state(),
      chattedBefore: tags.wrote(),
      openedChat: false,
      wrote: false,
      stopped: false,
    }),
  )
  yield* Effect.annotateCurrentSpan({ 'replay.visit': begun.id, 'replay.seq': begun.seq })
  /** What changes as the page is used, in one place. */
  const state = {
    visit: begun,
    tally: new_tally(begun.tally),
    paths: [...begun.paths],
    events: Arr.empty<TMarkEvent>(),
    recording: true,
    pointer: { x: 0, y: 0, touch: false },
  }
  const now = () => Math.max(0, tab.now() - state.visit.startedAt)

  /** The recording's own Scope: its listeners, its beat and what waits, until `stop`. */
  const scope = yield* Scope.make()
  const in_scope = Scope.provide(scope)
  const run_later = yield* in_scope(FiberSet.makeRuntime())
  const later: TLater = (ms, then) => void run_later(Effect.sync(then).pipe(Effect.delay(ms)))

  const save = () =>
    void write_visit({
      ...state.visit,
      at: tab.now(),
      paths: state.paths,
      tally: state.tally.state(),
      stopped: state.visit.stopped || !state.recording,
    })

  const push = (event: TMarkEvent) => {
    if (!state.recording) return
    state.events.push(event)
    state.tally.add(event)
    if (event.t > MAX_RECORDING_MS) return stop()
    if (state.events.length >= FLUSH_EVENTS) flush(false)
  }

  /** How far down the page the bottom of the window is, in %. */
  const seen_pct = (): number => {
    const height = doc.documentElement.scrollHeight
    return height ? Math.min(100, Math.round(((win.scrollY + win.innerHeight) / height) * 100)) : 100
  }

  // How far down this page they got: marked when it grows, before they leave it, and before a chunk goes.
  const depth = { pct: 0, marked: 0 }
  const mark_depth = () => {
    depth.pct = Math.max(depth.pct, seen_pct())
    if (depth.pct <= depth.marked) return
    depth.marked = depth.pct
    push({ k: 'depth', t: now(), path: tab.path().slice(0, 300), pct: depth.pct })
  }

  const mark_chat = () => {
    if (state.visit.openedChat) return
    state.visit = { ...state.visit, openedChat: true }
    push({ k: 'chat', t: now() })
  }
  const check_wrote = () => {
    if (state.visit.wrote || state.visit.chattedBefore || !tags.wrote()) return
    state.visit = { ...state.visit, wrote: true }
    push({ k: 'wrote', t: now() })
  }
  /** Before a chunk goes: how far down they got, and whether they wrote in the chat. */
  const before_sending = () => {
    mark_depth()
    check_wrote()
  }

  /** What they did so far, with the story's summary: its rage is the tally's, counted from the clicks. */
  const summary_now = () => {
    const said = state.tally.summary()
    return { ...said, story: { ...(state.visit.story ?? STORY_NONE), rage: Math.min(100_000, said.rage) } }
  }

  /** A mark of the visit's story (v0.4.0): counted, and kept as the marks' own kind. */
  const story_mark = (mark: TStoryMark, kept_mark: boolean) => {
    if (!state.recording) return
    state.visit = { ...state.visit, story: story_counted(state.visit.story ?? STORY_NONE, mark) }
    if (!kept_mark) return
    const t = Math.max(0, mark.at - state.visit.startedAt)
    switch (mark.k) {
      case 'error':
        return push({ k: 'error', t, what: mark.what, where: mark.where })
      case 'request':
        return push({ k: 'request', t, method: mark.method, path: mark.path, status: mark.status, ms: mark.ms })
      case 'dead':
        return push({ k: 'dead', t, x: mark.x, y: mark.y, tag: mark.tag, text: mark.text })
      case 'load':
        return push({ k: 'load', t, path: mark.path, ms: mark.ms })
      case 'step':
        return push({ k: 'step', t, name: mark.name })
      case 'rage':
        return
    }
  }

  const chunk_url = () => {
    const last = Option.match(Arr.last(state.events), { onNone: now, onSome: (event) => event.t })
    const query = new URLSearchParams({
      id: state.visit.id,
      seq: String(state.visit.seq),
      d: String(Math.round(last)),
      paths: state.paths.join(','),
      ...Option.match(encode_summary(summary_now()), { onNone: () => ({}), onSome: (s) => ({ s }) }),
      f: MARKS_FORMAT,
    })
    if (state.visit.seq === 0) {
      const language = tags.language()
      if (language) query.set('lang', language)
      if (win.innerWidth && win.innerHeight) {
        query.set('w', String(win.innerWidth))
        query.set('h', String(win.innerHeight))
      }
      Option.map(host_of(doc.referrer), (referrer) => {
        if (referrer.origin !== win.location.origin) query.set('ref', referrer.hostname)
      })
      Option.map(encode_client(describe_client(win, state.visit.chattedBefore)), (client) => query.set('e', client))
    }
    state.visit = { ...state.visit, seq: state.visit.seq + 1 }
    return `${marks_path(base)}?${query}`
  }

  const flush = (leaving: boolean) => {
    if (state.events.length === 0) return save()
    if (state.visit.seq >= MARKS_MAX_CHUNKS) return stop()
    const url = chunk_url()
    const events = state.events
    state.events = []
    save()
    // Its own fiber, outside the recording's Scope: a chunk on its way goes on after `stop`.
    run(send(tab, url, events, leaving))
  }

  /** The page they are on, as it opens or comes back from the back-forward cache. */
  const opened = () => {
    const path = tab.path()
    if (state.paths.at(-1) !== path && state.paths.length < 50) state.paths.push(path.slice(0, 300))
    depth.pct = 0
    depth.marked = 0
    if (state.visit.seq === 0 && state.events.length === 0 && state.tally.duration() === 0)
      push({ k: 'start', t: 0, format: MARKS_FORMAT })
    push({
      k: 'page',
      t: now(),
      path: path.slice(0, 300),
      title: doc.title.slice(0, 200),
      w: win.innerWidth,
      h: win.innerHeight,
      dh: doc.documentElement.scrollHeight,
    })
    if (win.scrollX || win.scrollY) push({ k: 'scroll', t: now(), x: Math.round(win.scrollX), y: Math.round(win.scrollY) })
    depth.pct = seen_pct()
  }

  const send_pointer = throttle(tab.now, later, MOVE_MS, () =>
    push({ k: state.pointer.touch ? 'touch' : 'move', t: now(), x: state.pointer.x, y: state.pointer.y }),
  )
  const on_pointer = (event: PointerEvent) => {
    state.pointer = { x: Math.round(event.clientX), y: Math.round(event.clientY), touch: event.pointerType === 'touch' }
    send_pointer()
  }
  const on_touch = (event: TouchEvent) =>
    Option.map(Option.fromNullishOr(event.touches[0]), (touch) => {
      state.pointer = { x: Math.round(touch.clientX), y: Math.round(touch.clientY), touch: true }
      send_pointer()
    })
  const on_scroll = throttle(tab.now, later, SCROLL_MS, () => {
    depth.pct = Math.max(depth.pct, seen_pct())
    push({ k: 'scroll', t: now(), x: Math.round(win.scrollX), y: Math.round(win.scrollY) })
  })
  const on_key = throttle(tab.now, later, KEY_MS, () => push({ k: 'key', t: now() }))
  const on_resize = throttle(tab.now, later, RESIZE_MS, () =>
    push({ k: 'resize', t: now(), w: win.innerWidth, h: win.innerHeight, dh: doc.documentElement.scrollHeight }),
  )

  /** A few words of what was clicked, never what a field holds, nor what the product marks. */
  const clicked_text = (target: Element): string => {
    if (target.closest(`${FIELDS}, ${blocks.unnamed}`)) return ''
    const control = target.closest('a, button, [role="button"], label, summary') ?? target
    return words(control.getAttribute('aria-label') || spaced_text(control), 60)
  }

  const chat = Option.fromNullishOr(blocks.chat)
  /** Is it inside what the selector names? */
  const inside = (target: Option.Option<Element>, selector: string) =>
    Option.exists(target, (element) => Predicate.isNotNull(element.closest(selector)))

  // The product's chat, whose clicks come from inside its own root; links to other sites.
  const on_click = (event: MouseEvent) => {
    const target = event.target instanceof Element ? Option.some(event.target) : Option.none<Element>()
    if (Option.exists(chat, ({ within }) => inside(target, within))) return mark_chat()
    push({
      k: 'click',
      t: now(),
      x: Math.round(event.clientX),
      y: Math.round(event.clientY),
      tag: Option.match(target, { onNone: () => '', onSome: (element) => element.tagName.toLowerCase() }).slice(0, 20),
      text: Option.match(target, { onNone: () => '', onSome: clicked_text }),
    })
    const link = Option.getOrNull(Option.flatMapNullishOr(target, (element) => element.closest('a[href]')))
    if (!(link instanceof HTMLAnchorElement) || link.origin === win.location.origin) return
    push({
      k: 'link',
      t: now(),
      href: link.href.slice(0, 300),
      text: words(spaced_text(link).trim() || link.getAttribute('aria-label'), 60),
    })
  }
  // What they copied, unless it was out of a field, which is theirs, or out of what names nothing: the product's
  // marked parts and its chat (v0.3.2), where a reader's own words or details are shown outside any field.
  const unnamed = Option.match(chat, {
    onNone: () => `${FIELDS}, ${blocks.unnamed}`,
    onSome: ({ within }) => `${FIELDS}, ${blocks.unnamed}, ${within}`,
  })
  const element_of = (node: Node | null): Option.Option<Element> =>
    Option.map(Option.fromNullishOr(node), (one) => (one instanceof Element ? Option.some(one) : Option.fromNullishOr(one.parentElement))).pipe(
      Option.flatten,
    )
  const on_copy = () => {
    const active = doc.activeElement
    const field = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement
    const selection = Option.fromNullishOr(win.getSelection())
    const kept_back = Option.exists(selection, (said) =>
      [said.anchorNode, said.focusNode].some((node) => inside(element_of(node), unnamed)),
    )
    const text = field || kept_back ? '' : words(Option.getOrUndefined(Option.map(selection, String)), 80)
    push(text ? { k: 'copy', t: now(), text } : { k: 'copy', t: now() })
  }
  const on_visibility = () => {
    if (doc.visibilityState === 'hidden') {
      before_sending()
      push({ k: 'hidden', t: now() })
      flush(true)
    } else push({ k: 'visible', t: now() })
  }
  const on_page_hide = () => {
    before_sending()
    flush(true)
  }
  // Back from the back-forward cache: another page of the visit may have recorded since, so take up where it is.
  const on_page_show = (event: PageTransitionEvent) => {
    if (!event.persisted) return
    const latest = Option.filter(read_visit(), (visit) => visit.id === state.visit.id && !visit.stopped)
    if (Option.isNone(latest)) return stop()
    state.visit = latest.value
    state.tally = new_tally(latest.value.tally)
    state.paths = [...latest.value.paths]
    state.events = []
    opened()
  }

  /** At 30 minutes, or as many chunks as the Worker takes: the rest of the visit is not recorded. */
  const stop = () => {
    if (!state.recording) return
    mark_depth()
    state.recording = false
    // Its listeners, its beat, what waits and the story's collector, off: what comes after is not heard.
    run(Scope.close(scope, Exit.void))
    state.visit = { ...state.visit, stopped: true }
    // What was gathered goes; nothing after.
    flush(true)
    save()
  }

  const passive = { passive: true } as const
  const unnamed_story = Option.match(chat, {
    onNone: () => blocks.unnamed,
    onSome: ({ within }) => `${blocks.unnamed}, ${within}`,
  })
  yield* in_scope(
    Effect.gen(function* () {
      yield* listen(win, 'pointermove', on_pointer, passive)
      yield* listen(win, 'pointerdown', on_pointer, passive)
      yield* listen(win, 'touchmove', on_touch, passive)
      yield* listen(win, 'scroll', on_scroll, passive)
      yield* listen(win, 'keydown', on_key, passive)
      yield* listen(win, 'resize', on_resize, passive)
      yield* listen(win, 'click', on_click, { capture: true, passive: true })
      yield* listen(win, 'copy', on_copy)
      yield* listen(win, 'pagehide', on_page_hide)
      yield* listen(win, 'pageshow', on_page_show)
      yield* listen(doc, 'visibilitychange', on_visibility)
      if (Option.isSome(chat)) yield* listen(win, chat.value.opened, mark_chat)
      // Every five seconds, what is gathered goes, what they did before it marked.
      yield* Effect.sync(() => {
        before_sending()
        flush(false)
      }).pipe(Effect.delay(MARKS_FLUSH_MS), Effect.repeat(Schedule.spaced(MARKS_FLUSH_MS)), Effect.forkScoped)
    }),
  )

  opened()
  // After the page's first events: what the page said and its load come after `start` and `page`.
  if (story.on)
    yield* in_scope(
      Effect.acquireRelease(
        Effect.sync(() =>
          collect_story({
            win,
            now: tab.now,
            path: tab.path,
            own: [marks_path(base)],
            unnamed: unnamed_story,
            cut: story.cut,
            rage: false,
            emit: story_mark,
          }),
        ),
        (collector) => Effect.sync(collector.stop),
      ),
    )
  return {
    id: () => state.visit.id,
    pending: () => state.events.length,
    flush,
    stop,
  } satisfies TMarksRecording
})

/** The browser's next moment to spare: an idle callback where there is one, a short wait where not. */
const idle_moment: Effect.Effect<void> = Effect.suspend(() =>
  Predicate.hasProperty(globalThis, 'requestIdleCallback')
    ? Effect.callback<void>((resume) => {
        const handle = requestIdleCallback(() => resume(Effect.void), { timeout: IDLE_MS })
        return Effect.sync(() => cancelIdleCallback(handle))
      })
    : Effect.sleep(IDLE_FALLBACK_MS),
)

/** The window's `load`, once: heard, and the listener taken off. */
const loaded = Effect.fnUntraced(function* (win: Window) {
  const heard = yield* Deferred.make<void>()
  yield* listen(win, 'load', () => Deferred.doneUnsafe(heard, Effect.void))
  yield* Deferred.await(heard)
}, Effect.scoped)

/** Once the page has loaded and the browser has a moment. */
export const page_idle: Effect.Effect<void> = Effect.suspend(() =>
  document.readyState === 'complete' ? idle_moment : loaded(window).pipe(Effect.andThen(idle_moment)),
)

/**
 * Record this page, once it is idle: what a product's client calls after its
 * gate let the tab record (`effect-session-replay/gate`), with its seams and its
 * `HttpClient` provided.
 */
export const record_marks = Effect.fn('replay.marks.record')(function* (options: TMarksOptions = {}) {
  yield* page_idle
  return yield* start_marks(options)
})
