/**
 * The tab's half of the marks format (`tt1`, `effect-session-replay/marks`): records a
 * visit for the product's owner to replay — not the page itself, but where
 * the pointer went, what was clicked and scrolled, which pages, and the marks
 * that tell what the reader did (a link to another site, the product's chat,
 * copying, leaving the tab, how far down each page).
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
import { uuidV4Unsafe } from 'effect/crypto/SecureRandom'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import { pipe } from 'effect/Function'
import * as Num from 'effect/Number'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'
import * as Scope from 'effect/Scope'
import * as Str from 'effect/String'
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http'

import { StorySummary } from '../domain/story'
import { MARKS_FORMAT, MARKS_MAX_CHUNKS, MAX_RECORDING_MS, type TMarkEvent, type TMarkOf } from '../marks/format'
import { MarksTallyState, new_tally } from '../marks/tally'
import { marks_path, type MarksClient, type TMarksSummary } from '../marks/visit'
import {
  browser_tab,
  every,
  from_page,
  gzipped,
  hearing,
  idle_moment,
  is_tab,
  kept_in,
  selectors,
  store_in,
  throttled,
  time_zone,
  type TTab,
} from '../record-dom/tab'
import { ReplayMarksBlocks, ReplayMarksTags, ReplayPages, ReplayStory, ReplayTransport } from '../seams'
import { collecting_story, spaced_text } from '../story/collect'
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
/** How long a page that has loaded waits for the browser's moment to spare, at most. */
const IDLE_MS = 3000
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
  seq: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: MARKS_MAX_CHUNKS })),
  startedAt: Schema.Finite,
  /** When the tab last wrote it. */
  at: Schema.Finite,
  paths: Schema.Array(Schema.String.check(Schema.isMaxLength(300))).check(Schema.isMaxLength(50)),
  tally: MarksTallyState,
  chattedBefore: Schema.Boolean,
  openedChat: Schema.Boolean,
  wrote: Schema.Boolean,
  stopped: Schema.Boolean,
  /** What the visit's story says so far: none before its first mark. */
  story: Schema.optionalKey(StorySummary),
})
export type TMarksVisit = typeof MarksVisit.Type

const decode_visit = Schema.decodeUnknownOption(Schema.fromJsonString(MarksVisit))

/**
 * What the tab writes, as JSON: the visit, a chunk's events, its summary (`s`) and what the device is
 * (`e`). As they are, unchecked: a value past what a Schema allows is left out by whoever reads it
 * (the next page, the Worker, a player), never the chunk it came in.
 */
const as_json = (
  value: TMarksVisit | ReadonlyArray<TMarkEvent> | TMarksSummary | typeof MarksClient.Encoded,
): string =>
  // @effect-diagnostics-next-line globalJson:off Schema's encoders say the same, for a tenth more script of a recorded visit (scripts/bench.mjs)
  JSON.stringify(value)

/** What the recorder needs of the tab: the browser's, or a test's. */
export type TMarksTab = TTab & {
  /** Send a small body as the page goes (`navigator.sendBeacon`): whether the browser took it. */
  readonly beacon: (url: string, body: Blob) => boolean
}

/** Is this a tab the recorder can read, with a beacon to send by? */
const is_marks_tab = <A>(value: A): value is A & TMarksTab =>
  is_tab(value) && Predicate.hasProperty(value, 'beacon') && Predicate.isFunction(value.beacon)

/** The browser's own tab, where the product's pages say it is. */
export const marks_tab = (here: () => string, clock?: Clock.Clock): TMarksTab => ({
  ...browser_tab(here, clock),
  beacon: (url, body) => Predicate.hasProperty(navigator, 'sendBeacon') && navigator.sendBeacon(url, body),
})

/** What a product says to the marks recorder beside its seams. */
export const MarksOptions = Schema.Struct({
  /** The tab to record: the browser's by default; a test gives its own window. */
  tab: Schema.declare(is_marks_tab, { expected: 'a tab: a window, a document, a clock, a path, a beacon' }).pipe(Schema.optionalKey),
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

/** Where the pointer is, a mouse's or a finger's: its mark, but for when. */
type TPointer = Omit<TMarkOf<'move' | 'touch'>, 't'>

const words = (text: string, max: number) => Str.trim(text.replace(/\s+/g, ' ')).slice(0, max)
/** What the page calls an element, where it does. */
const label_of = (element: Element) =>
  Option.fromNullOr(element.getAttribute('aria-label')).pipe(Option.filter(Str.isNonEmpty))

const host_of = Option.liftThrowable((address: string) => new URL(address))

/** What the device is, and how they came: the first chunk's `e`. */
export const describe_client = (win: Window, chatted_before: boolean): typeof MarksClient.Encoded => {
  const nav = win.navigator
  const connection = Predicate.hasProperty(nav, 'connection') ? nav.connection : undefined
  const memory = Predicate.hasProperty(nav, 'deviceMemory') ? nav.deviceMemory : undefined
  const effective = Predicate.hasProperty(connection, 'effectiveType') ? connection.effectiveType : undefined
  const save_data = Predicate.hasProperty(connection, 'saveData') ? connection.saveData : undefined
  const matches = (query: string) => Predicate.hasProperty(win, 'matchMedia') && win.matchMedia(query).matches
  const query = new URLSearchParams(win.location.search)
  const utm = pipe(
    Record.fromIterableWith(UTM, (key) => [key, Option.fromNullOr(query.get(`utm_${key}`))]),
    Record.getSomes,
    Record.filter(Str.isNonEmpty),
    Record.map((value) => value.slice(0, 100)),
  )
  const ad = Arr.findFirst(AD_IDS, (id) => query.has(id))
  const referrer = win.document.referrer
  return {
    ...Option.match(time_zone(), { onNone: () => ({}), onSome: (zone) => ({ time_zone: zone }) }),
    languages: Arr.take(win.navigator.languages, 5),
    screen: [win.screen.width, win.screen.height],
    pixel_ratio: Num.round(win.devicePixelRatio, 2),
    touch_points: win.navigator.maxTouchPoints,
    dark: matches('(prefers-color-scheme: dark)'),
    reduced_motion: matches('(prefers-reduced-motion: reduce)'),
    standalone: matches('(display-mode: standalone)'),
    cores: win.navigator.hardwareConcurrency,
    ...(Predicate.isNumber(memory) ? { memory } : {}),
    ...(Predicate.isString(effective) && effective !== '' ? { connection: effective } : {}),
    ...(Predicate.isBoolean(save_data) ? { save_data } : {}),
    landing: win.location.pathname,
    ...(referrer === '' ? {} : { referrer: referrer.slice(0, 300) }),
    ...(Record.isEmptyRecord(utm) ? {} : { utm }),
    ...Option.match(ad, { onNone: () => ({}), onSome: (id) => ({ ad: id }) }),
    chatted_before,
  }
}

/** A chunk that did not land, and is not tried again: a gap in the recording. */
export class ErrorReplayMarksSend extends Schema.TaggedError<ErrorReplayMarksSend, { readonly brand: unique symbol }>()('ErrorReplayMarksSend', {
  reason: Schema.Literals(['gzip', 'unreachable', 'refused']),
  visit: Schema.String,
  seq: Schema.Int,
  /** What the Worker answered, refusing it. */
  status: Schema.optionalKey(Schema.Int),
  cause: Schema.optionalKey(Schema.Defect()),
}) {}

/** One chunk, sent: by beacon as the page goes when it is small, else gzipped. */
const send = Effect.fn('replay.marks.send')(
  function* (tab: TMarksTab, { id: visit, seq }: TMarksVisit, url: string, json: string, leaving: boolean) {
    yield* Effect.annotateCurrentSpan({ 'replay.seq': seq, 'replay.chars': json.length, 'replay.leaving': leaving })
    // A closing page may not live long enough to compress, so a small last chunk goes as it is; one the
    // browser does not take, or throws on, goes as any other.
    const beaconed = Option.liftThrowable(() => tab.beacon(url, new Blob([json], { type: 'application/json' })))
    if (leaving && json.length < BEACON_CHARS && Option.exists(beaconed(), (taken) => taken)) return
    const body = yield* Effect.tryPromise({
      try: () => gzipped(json),
      catch: (cause) => ErrorReplayMarksSend.make({ reason: 'gzip', visit, seq, cause }),
    })
    const client = yield* HttpClient.HttpClient
    const request = HttpClientRequest.post(url).pipe(
      HttpClientRequest.bodyUint8Array(new Uint8Array(body), 'application/octet-stream'),
    )
    const { status } = yield* client.execute(request).pipe(
      Effect.provideService(FetchHttpClient.RequestInit, { keepalive: body.byteLength < BEACON_CHARS }),
      Effect.mapError((cause) => ErrorReplayMarksSend.make({ reason: 'unreachable', visit, seq, cause })),
    )
    if (status < 200 || status >= 300) return yield* ErrorReplayMarksSend.make({ reason: 'refused', visit, seq, status })
  },
  Effect.catch((error) => Effect.logWarning('replay: a chunk was not sent', error)),
)

/**
 * Start recording this page, as a new visit or the next page of one — now.
 * A product calls {@link record_marks}, which waits for the page's first
 * idle moment; a test calls this with its own tab. It records until `stop`,
 * in a Scope of its own: the page's life, not the caller's.
 */
export const start_marks = Effect.fn('replay.marks.start')(function* (options: TMarksOptions = {}) {
  const { base } = yield* ReplayTransport
  const pages = yield* ReplayPages
  const blocks = yield* ReplayMarksBlocks
  const tags = yield* ReplayMarksTags
  const story = yield* ReplayStory
  const clock = yield* Clock.Clock
  const tab = options.tab ?? marks_tab(pages.here, clock)
  const key = options.visit_key ?? MARKS_VISIT_KEY
  const { window: win, document: doc } = tab
  if (pages.private.test(tab.path())) {
    yield* Effect.annotateCurrentSpan({ 'replay.private': true })
    return NOT_RECORDING
  }

  const read_visit = () => Option.flatMap(kept_in(win, key), decode_visit)
  const kept = Option.filter(read_visit(), (visit) => tab.now() - visit.at < NEW_VISIT_MS)
  if (Option.exists(kept, (visit) => visit.stopped || tab.now() - visit.startedAt > MAX_RECORDING_MS)) {
    yield* Effect.annotateCurrentSpan({ 'replay.stopped': true })
    return NOT_RECORDING
  }

  const begun = Option.getOrElse(
    kept,
    (): TMarksVisit => ({
      id: uuidV4Unsafe(),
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
    /** The pointer's last mark, and where it went since: marked once its time is up. */
    pointer_at: Number.NEGATIVE_INFINITY,
    pointer: Option.none<TPointer>(),
  }
  const now = () => Math.max(0, tab.now() - state.visit.startedAt)

  /** The recording's own Scope: its listeners, its beat and what waits, until `stop`. */
  const scope = yield* Scope.make()
  const in_scope = Scope.provide(scope)
  const { run, later } = yield* in_scope(from_page<HttpClient.HttpClient>())

  const save = () =>
    store_in(
      win,
      key,
      as_json({
        ...state.visit,
        at: tab.now(),
        paths: state.paths,
        tally: state.tally.state(),
        stopped: state.visit.stopped || !state.recording,
      }),
    )

  /** Where the pointer was at `at`, by the tab's clock, marked. */
  const mark_pointer = ({ k, x, y }: TPointer, at: number) => {
    state.pointer_at = at
    state.pointer = Option.none()
    keep({ k, t: Math.max(0, at - state.visit.startedAt), x, y })
  }
  /**
   * The pointer's last place marked, once the time of its mark is up, as of that moment: before
   * anything after it is. No wait of its own: a fibre for each is script the tab pays for
   * (scripts/bench.mjs).
   */
  const settle_pointer = () => {
    if (Option.isSome(state.pointer) && tab.now() - state.pointer_at >= MOVE_MS)
      mark_pointer(state.pointer.value, state.pointer_at + MOVE_MS)
  }

  const push = (event: TMarkEvent) => {
    settle_pointer()
    keep(event)
  }
  const keep = (event: TMarkEvent) => {
    if (!state.recording) return
    state.events.push(event)
    state.tally.add(event)
    if (event.t > MAX_RECORDING_MS) return stop()
    if (state.events.length >= FLUSH_EVENTS) flush(false)
  }

  /** How far down the page the bottom of the window is, in %. */
  const seen_pct = (): number => {
    const height = doc.documentElement.scrollHeight
    return height > 0 ? Math.min(100, Math.round(((win.scrollY + win.innerHeight) / height) * 100)) : 100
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

  /** A mark of the visit's story: counted, and kept as the marks' own kind. */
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
      paths: Arr.join(state.paths, ','),
      s: as_json(summary_now()),
      f: MARKS_FORMAT,
    })
    if (state.visit.seq === 0) {
      const language = tags.language()
      if (language !== '') query.set('lang', language)
      if (win.innerWidth > 0 && win.innerHeight > 0) {
        query.set('w', String(win.innerWidth))
        query.set('h', String(win.innerHeight))
      }
      Option.map(host_of(doc.referrer), (referrer) => {
        if (referrer.origin !== win.location.origin) query.set('ref', referrer.hostname)
      })
      query.set('e', as_json(describe_client(win, state.visit.chattedBefore)))
    }
    return `${marks_path(base)}?${query}`
  }

  const flush = (leaving: boolean) => {
    settle_pointer()
    if (state.events.length === 0) return save()
    if (state.visit.seq >= MARKS_MAX_CHUNKS) return stop()
    const { visit } = state
    const url = chunk_url()
    const json = as_json(state.events)
    state.visit = { ...visit, seq: visit.seq + 1 }
    state.events = []
    save()
    // Started at once, so a closing page's beacon goes before the page does, and a chunk goes on after `stop`.
    run(send(tab, visit, url, json, leaving))
  }

  /** The page they are on, as it opens or comes back from the back-forward cache. */
  const opened = () => {
    const path = tab.path()
    if (!Option.contains(Arr.last(state.paths), path) && state.paths.length < 50) state.paths.push(path.slice(0, 300))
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
    if (win.scrollX !== 0 || win.scrollY !== 0) push({ k: 'scroll', t: now(), x: Math.round(win.scrollX), y: Math.round(win.scrollY) })
    depth.pct = seen_pct()
  }

  const pointed = (at: TPointer) => {
    settle_pointer()
    const now_at = tab.now()
    if (now_at - state.pointer_at >= MOVE_MS) mark_pointer(at, now_at)
    else state.pointer = Option.some(at)
  }
  const on_pointer = (event: PointerEvent) =>
    pointed({
      k: event.pointerType === 'touch' ? 'touch' : 'move',
      x: Math.round(event.clientX),
      y: Math.round(event.clientY),
    })
  const on_touch = (event: TouchEvent) => {
    const touch = event.touches[0]
    if (Predicate.isNotNullish(touch)) pointed({ k: 'touch', x: Math.round(touch.clientX), y: Math.round(touch.clientY) })
  }
  const on_scroll = throttled(tab.now, later, SCROLL_MS, () => {
    depth.pct = Math.max(depth.pct, seen_pct())
    push({ k: 'scroll', t: now(), x: Math.round(win.scrollX), y: Math.round(win.scrollY) })
  })
  const on_key = throttled(tab.now, later, KEY_MS, () => push({ k: 'key', t: now() }))
  const on_resize = throttled(tab.now, later, RESIZE_MS, () =>
    push({ k: 'resize', t: now(), w: win.innerWidth, h: win.innerHeight, dh: doc.documentElement.scrollHeight }),
  )

  const chat = Option.fromNullishOr(blocks.chat)
  /** What names nothing: a field, which is theirs, and what the product marks; */
  const unnamed = selectors([FIELDS, blocks.unnamed])
  /** and its chat, where a reader's own words are shown outside any field. */
  const chat_within = Option.match(chat, { onNone: () => '', onSome: ({ within }) => within })

  /** A few words of what was clicked, those of what names nothing inside it left out. */
  const clicked_text = (target: Element): string => {
    const control = target.closest('a, button, [role="button"], label, summary') ?? target
    return words(Option.getOrElse(label_of(control), () => spaced_text(control, unnamed)), 60)
  }

  /** Is it inside what the selector names? */
  const inside = (target: Option.Option<Element>, selector: string) =>
    Option.exists(target, (element) => Predicate.isNotNull(element.closest(selector)))

  // The product's chat, whose clicks come from inside its own root; links to other sites.
  const on_click = (event: MouseEvent) => {
    const target = event.target instanceof Element ? Option.some(event.target) : Option.none<Element>()
    if (Option.exists(chat, ({ within }) => inside(target, within))) return mark_chat()
    // What names nothing says neither its words nor where its link goes.
    const named = Option.filter(target, (element) => Predicate.isNull(element.closest(unnamed)))
    push({
      k: 'click',
      t: now(),
      x: Math.round(event.clientX),
      y: Math.round(event.clientY),
      tag: Option.match(target, { onNone: () => '', onSome: (element) => Str.toLowerCase(element.tagName).slice(0, 20) }),
      text: Option.match(named, { onNone: () => '', onSome: clicked_text }),
    })
    const link = Option.flatMapNullishOr(named, (element) => element.closest('a[href]')).pipe(
      Option.filter((element) => element instanceof HTMLAnchorElement),
    )
    if (Option.isNone(link) || link.value.origin === win.location.origin) return
    const text = words(spaced_text(link.value, unnamed), 60)
    push({
      k: 'link',
      t: now(),
      href: link.value.href.slice(0, 300),
      text: text === '' ? words(Option.getOrElse(label_of(link.value), () => ''), 60) : text,
    })
  }
  const element_of = (node: Node | null) => Option.fromNullishOr(node instanceof Element ? node : node?.parentElement)
  // What they copied, unless it was out of a field, of what names nothing or of the chat.
  const uncopied = selectors([unnamed, chat_within])
  const on_copy = () => {
    const active = doc.activeElement
    const field = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement
    const text = Option.fromNullishOr(win.getSelection()).pipe(
      Option.filter((said) => !field && !Arr.some([said.anchorNode, said.focusNode], (node) => inside(element_of(node), uncopied))),
      Option.match({ onNone: () => '', onSome: (said) => words(String(said), 80) }),
    )
    push(text === '' ? { k: 'copy', t: now() } : { k: 'copy', t: now(), text })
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
    state.pointer = Option.none()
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
    settle_pointer()
    state.recording = false
    state.visit = { ...state.visit, stopped: true }
    // What was gathered goes; nothing after.
    flush(true)
    save()
    // Its listeners, its beat, what waits and the story's collector, off: what comes after is not heard.
    run(Scope.close(scope, Exit.void))
  }

  yield* in_scope(
    hearing((listen) => {
      const passive = { passive: true } as const
      listen(win, ['pointermove', 'pointerdown'], on_pointer, passive)
      listen(win, 'touchmove', on_touch, passive)
      listen(win, 'scroll', on_scroll, passive)
      listen(win, 'keydown', on_key, passive)
      listen(win, 'resize', on_resize, passive)
      listen(win, 'click', on_click, { capture: true, passive: true })
      listen(win, 'copy', on_copy)
      listen(win, 'pagehide', on_page_hide)
      listen(win, 'pageshow', on_page_show)
      listen(doc, 'visibilitychange', on_visibility)
      if (Option.isSome(chat)) listen(win, chat.value.opened, mark_chat)
    }),
  )
  // What is gathered goes, what they did before it marked.
  const beat = Effect.sync(() => {
    before_sending()
    flush(false)
  })
  yield* in_scope(every(MARKS_FLUSH_MS, beat))

  opened()
  // After the page's first events: what the page said and its load come after `start` and `page`.
  if (story.on)
    yield* in_scope(
      collecting_story({
        win,
        now: tab.now,
        path: tab.path,
        own: [marks_path(base)],
        unnamed: selectors([blocks.unnamed, chat_within]),
        cut: story.cut,
        rage: false,
        emit: story_mark,
      }),
    )
  return {
    id: () => state.visit.id,
    pending: () => {
      settle_pointer()
      return state.events.length
    },
    flush,
    stop,
  } satisfies TMarksRecording
})

/** The window's `load`, once. */
const loaded = Effect.gen(function* () {
  const heard = yield* Deferred.make<void>()
  yield* hearing((listen) => listen(window, 'load', () => Deferred.doneUnsafe(heard, Effect.void)))
  yield* Deferred.await(heard)
}).pipe(Effect.scoped)

/** Once the page has loaded and the browser has a moment. */
export const page_idle: Effect.Effect<void> = Effect.suspend(() => (document.readyState === 'complete' ? Effect.void : loaded)).pipe(
  Effect.andThen(idle_moment(IDLE_MS)),
  Effect.asVoid,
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
