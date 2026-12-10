/**
 * The tab's half of a session replay (Pace's D400, D598): Effect UI's message
 * log — every `update`, the message, what sent it and the Model after it,
 * every mount and every query's result, each encoded through its component's
 * own Schemas — and a small stream beside it of what no Model holds, sent to
 * the product's own Worker ten seconds at a time. Nothing goes to anybody else.
 *
 * Its own chunk, loaded by the product's client before it mounts the page and
 * only for a tab that records (`../gate`): the runtime reads the log it is
 * given once, as it mounts, so a tab that is not recorded keeps the no-op log
 * and pays nothing — not this chunk, not an entry built.
 *
 * The seams it reads: `ReplayTransport` (where it sends), `ReplayPages` (where
 * the tab is, and the pages it keeps nothing on), `ReplayGate` (the cookie
 * the owner's choice is kept in), and it hands the page `ReplayIdentity` to
 * tell it who the page found signed in.
 *
 * ## What is never sent
 *
 * - A tab the gate turns away (`../gate`): the owner, machines, a reader
 *   who asked not to be followed, a tab that opens on a private page.
 * - Anything while the tab is on a private page: its entries and its samples
 *   are dropped, and recording goes on when the reader leaves it.
 * - Every `Schema.Redacted` value — who the reader is, what they type into a
 *   form: the log sends `{ "~redacted": true }` in its place. Privacy follows
 *   the types: what the product redacts in its Schemas never leaves the tab.
 *   (Pace's `test/replay-privacy.test.ts` walks its recorded pages' Schemas
 *   for a field that says who somebody is and is not redacted.)
 * - Any value past `MAX_VALUE_BYTES` (`../domain/trim.ts`) — Pace's atlas map
 *   is given every race as props — is sent as its size alone
 *   (`{ "~truncated": n }`).
 *
 * ## What it costs the reader
 *
 * `record` puts an entry on a list: what the runtime pays per `update`. The
 * list is encoded (`MessageLog.makeEncoder`) when the browser has a moment to
 * spare (never inside the first paint, never the hydration's task), a
 * few milliseconds at a time, so no task of ours holds the tab. What an entry
 * repeats is left out before it is encoded (`./trim.ts`): props and query
 * results the instance already sent, and any value too large to watch. A
 * chunk is gzipped in the tab (`CompressionStream`) and sent every
 * {@link FLUSH_MS} and when the tab is hidden. The measured cost is in Pace's
 * commit that made this (D598, e1f1a6d41).
 *
 * A visit is one tab for as long as it is used — reloads and pages within it
 * are one replay — and starts again after half an hour away, or where the
 * tab kept a visit recorded in another format.
 *
 * @see ../domain/log.ts — a chunk's shape
 * @see ../domain/shape.ts — the head
 * @see ../server/ingest.ts — where the chunks go
 */
import { MessageLog } from '@effect/ui'
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import type * as Fiber from 'effect/Fiber'
import * as FiberSet from 'effect/FiberSet'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Result from 'effect/Result'
import * as Schedule from 'effect/Schedule'
import * as Schema from 'effect/Schema'
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http'

import { LogChunkJson, POINTER_MS, SCROLL_MS, type TSide } from '../domain/log'
import {
  BUILD_KEPT,
  HEAD_HEADER,
  LOG_FORMAT,
  PATH_KEPT,
  ReplayHead,
  ReplayId,
  VISIT_GAP_MS,
  clip,
  head_header,
  head_opened,
  referrer_of,
  visitor_of,
  type TBrowserSaid,
} from '../domain/shape'
import { MAX_VALUE_BYTES, any_marks, held_none, marked, trimmed } from '../domain/trim'
import { choice_cookie, choice_in } from '../gate'
import { listen } from '../record-dom/listen'
import {
  ReplayGate,
  ReplayIdentity,
  ReplayMask,
  ReplayPages,
  ReplayStory,
  ReplayTransport,
  chunk_path,
  forget_path,
} from '../seams'
import { collect_story } from '../story/collect'
import { STORY_NONE, story_counted, type TStoryMark } from '../story/mark'

/** How often what the tab has gathered is sent. */
export const FLUSH_MS = 10_000

/** Frames and samples gathered and not sent past which the tab gives up recording. */
export const MAX_PENDING = 20_000

/** Failed sends in a row past which the tab gives up recording. */
const MAX_FAILURES = 3

/** A body the browser will still send while the page is going away. */
const KEEPALIVE_BYTES = 60 * 1024

/** How long one turn of encoding may hold the tab, where the browser cannot say how long it has. */
const TURN_MS = 8

/** How long the tab waits for a moment to spare before it takes one; where it cannot say, a short wait. */
const IDLE_MS = 2_000
const IDLE_FALLBACK_MS = 200

/** How long the window must keep a size before it is said again. */
const VIEWPORT_MS = 250

/** Why a chunk was not sent: it could not be put into words or gzipped, the Worker did not answer, or it refused. */
export const SendFailure = Schema.Union([
  Schema.Literals(['gzip', 'head', 'encode', 'unreachable']),
  Schema.TemplateLiteral(['status ', Schema.Number]),
])

/** A chunk not sent: the Worker refused it, or did not answer. */
export class ErrorReplaySend extends Schema.TaggedError<ErrorReplaySend>()('ErrorReplaySend', {
  reason: SendFailure,
}) {}

/* ── The visit ───────────────────────────────────────────────────────────── */

/** The visit as the tab keeps it between pages: the head, its id and the next chunk's number. */
const Visit = Schema.Struct({
  id: ReplayId,
  seq: Schema.Int,
  head: ReplayHead,
})
export type TVisit = typeof Visit.Type

/** Where the tab keeps its visit (`sessionStorage`), when the product names nowhere else. */
export const VISIT_KEY = 'effect-session-replay-visit'
const decode_visit = Schema.decodeUnknownOption(Schema.fromJsonString(Visit))
const encode_visit = Schema.encodeSync(Schema.fromJsonString(Visit))

/**
 * The visit this tab is in, or a new one — after half an hour away, the
 * first, or one the tab kept from rrweb's recorder: a replay is in one format.
 */
export const visit_at = (kept: Option.Option<TVisit>, now: number, fresh: () => TVisit): TVisit =>
  Option.isSome(kept) &&
  kept.value.head.format === LOG_FORMAT &&
  now - kept.value.head.last < VISIT_GAP_MS
    ? kept.value
    : fresh()

/** The visit with a page opened in it: named, while there is room, and counted. */
export const opened = (visit: TVisit, path: string): TVisit => {
  const head = head_opened(visit.head, path)
  return head === visit.head ? visit : { ...visit, head }
}

export { referrer_of }

/** One thing the browser says of itself, or nothing when asking throws. */
const asked = <A>(ask: () => A): A | undefined => Option.getOrUndefined(Option.liftThrowable(ask)())

/**
 * A property of something the browser handed over, whatever it is —
 * `navigator`'s are not all in its types — and nothing when its getter throws.
 */
const field_of = <A>(value: A, key: string) =>
  asked(() => (Predicate.hasProperty(value, key) ? value[key] : undefined))

/** Does the browser match a media query — or nothing, where it cannot be asked. */
const matches = (query: string): boolean | undefined =>
  asked(() => (Predicate.isFunction(globalThis.matchMedia) ? matchMedia(query).matches : undefined))

/** The time zone the browser resolves (`Asia/Bangkok`) — never a throw, nor a value that is not a string. */
const time_zone = (): string =>
  asked(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    return Predicate.isString(zone) ? zone : ''
  }) ?? ''

/**
 * What the browser says of itself as a visit starts (D433, D440): read once,
 * each alone, so one that throws or is not there takes nothing else with it.
 * `visitor_of` keeps only what is what its name says.
 */
export const browser_said = (): TBrowserSaid => {
  const nav = navigator
  const connection = field_of(nav, 'connection')
  return {
    language: asked(() => navigator.language) ?? '',
    time_zone: time_zone(),
    search: asked(() => location.search) ?? '',
    languages: asked(() => [...navigator.languages]),
    display: asked(() => ({ width: screen.width, height: screen.height })),
    pixel_ratio: asked(() => window.devicePixelRatio),
    touch_points: asked(() => navigator.maxTouchPoints),
    dark: matches('(prefers-color-scheme: dark)'),
    reduced_motion: matches('(prefers-reduced-motion: reduce)'),
    // A page added to the home screen: the manifest's `display`, or iOS's own word for it.
    standalone:
      matches('(display-mode: standalone)') === true || field_of(nav, 'standalone') === true,
    cores: asked(() => navigator.hardwareConcurrency),
    memory: field_of(nav, 'deviceMemory'),
    connection: field_of(connection, 'effectiveType'),
    save_data: field_of(connection, 'saveData'),
  }
}

/** The tab's storage, and what it keeps under `key` — never a throw: a private window can refuse. */
const read_visit = Option.liftThrowable((key: string): string | null => sessionStorage.getItem(key))
const write_visit = Option.liftThrowable((key: string, visit: TVisit): void =>
  sessionStorage.setItem(key, encode_visit(visit)),
)
const clear_visit = Option.liftThrowable((key: string): void => sessionStorage.removeItem(key))

/* ── The log ─────────────────────────────────────────────────────────────── */

/** A turn of {@link TURN_MS} from now: how long is left of it. */
const turn = () => {
  const until = performance.now() + TURN_MS
  return () => until - performance.now()
}

/**
 * The browser's moment to spare, and how long is left of it: an idle callback
 * where there is one, a short wait where not. One that comes late, the tab
 * never idle, is a turn of {@link TURN_MS}.
 */
const idle_turn: Effect.Effect<() => number> = Effect.suspend(() =>
  Predicate.isFunction(globalThis.requestIdleCallback)
    ? Effect.callback<() => number>((resume) => {
        const handle = requestIdleCallback(
          (deadline) => resume(Effect.succeed(deadline.didTimeout ? turn() : () => deadline.timeRemaining())),
          { timeout: IDLE_MS },
        )
        return Effect.sync(() => cancelIdleCallback(handle))
      })
    : Effect.sleep(IDLE_FALLBACK_MS).pipe(Effect.map(turn)),
)

const gzip = (text: string) =>
  Effect.tryPromise({
    try: () =>
      new Response(
        new Blob([text]).stream().pipeThrough(new CompressionStream('gzip')),
      ).arrayBuffer(),
    catch: () => new ErrorReplaySend({ reason: 'gzip' }),
  })

/** Send one chunk; a refusal is a failure as much as no answer is. */
const send = Effect.fn('replay.send')(function* (
  base: string,
  visit: TVisit,
  body: ArrayBuffer,
  leaving: boolean,
) {
  yield* Effect.annotateCurrentSpan({ 'replay.seq': visit.seq, 'replay.bytes': body.byteLength })
  const head = yield* Schema.encodeEffect(ReplayHead)(visit.head).pipe(
    Effect.mapError(() => new ErrorReplaySend({ reason: 'head' })),
  )
  const client = yield* HttpClient.HttpClient
  const request = HttpClientRequest.post(chunk_path(base, visit.id, visit.seq)).pipe(
    HttpClientRequest.setHeader(HEAD_HEADER, head_header(head)),
    HttpClientRequest.bodyUint8Array(new Uint8Array(body), 'application/octet-stream'),
  )
  const response = yield* client.execute(request).pipe(
    // A page going away still sends a small body (`keepalive`); a large one would be refused.
    Effect.provideService(FetchHttpClient.RequestInit, {
      keepalive: leaving && body.byteLength <= KEEPALIVE_BYTES,
    }),
    Effect.mapError(() => new ErrorReplaySend({ reason: 'unreachable' })),
  )
  if (response.status < 200 || response.status >= 300)
    return yield* new ErrorReplaySend({ reason: `status ${response.status}` })
})

/** Delete the visit's replay: the tab found it is the owner's. */
const forget = Effect.fn('replay.forget')(function* (base: string, visit: TVisit) {
  const client = yield* HttpClient.HttpClient
  yield* client
    .execute(HttpClientRequest.post(forget_path(base, visit.id, visit.head.started)))
    .pipe(Effect.provideService(FetchHttpClient.RequestInit, { keepalive: true }), Effect.ignore)
})

/** What a recording gives the page it records. */
export type TRecording = {
  /** The log the runtime records to: an entry on a list, and nothing on a private page. */
  readonly log: MessageLog.MessageLog
  /** The reader is signed in, as the owner or not (`ReplayIdentity`). */
  readonly told: (owner: boolean) => void
  /** What the tab has gathered and not yet sent: frames and samples (a test's window on it). */
  readonly pending: () => { readonly frames: number; readonly side: number }
  /** Send what is gathered now: what the timer and a hidden tab do. */
  readonly flush: (leaving: boolean) => Effect.Effect<void, never, HttpClient.HttpClient>
}

/** What the recorder needs of the tab: the browser's, or a test's. */
export type TTabWindow = {
  readonly window: Window
  readonly document: Document
  readonly now: () => number
  readonly path: () => string
}

/** Is this a tab the recorder can read: a window, a document, a clock and where it is? */
const is_tab_window = <A>(value: A): value is A & TTabWindow =>
  Predicate.hasProperty(value, 'window') &&
  Predicate.hasProperty(value, 'document') &&
  Predicate.hasProperty(value, 'now') &&
  Predicate.isFunction(value.now) &&
  Predicate.hasProperty(value, 'path') &&
  Predicate.isFunction(value.path)

/** The browser's own tab, where the product's pages say it is (`ReplayPages.here`); its clock is Effect's (`Clock`). */
export const browser_tab = (here: () => string, clock: Clock.Clock = Clock.Clock.defaultValue()): TTabWindow => ({
  window,
  document,
  now: () => clock.currentTimeMillisUnsafe(),
  path: here,
})

/** What a product says to its recorder beside its seams. */
export const RecorderOptions = Schema.Struct({
  /** The tab to record: the browser's by default; a test gives its own window. */
  tab: Schema.optionalKey(Schema.declare(is_tab_window, { expected: 'a tab: a window, a document, a clock, a path' })),
  /** The build the tab runs, said on the head and every chunk: none under `vite dev`. */
  build: Schema.optionalKey(Schema.String),
  /** Where the tab keeps its visit between pages (`sessionStorage`): {@link VISIT_KEY} by default. */
  visit_key: Schema.optionalKey(Schema.String),
})
export type TRecordOptions = typeof RecorderOptions.Type

/**
 * Start recording this tab: the log to mount the page with, and the stream
 * beside it — until the Scope closes, which is the page's life. Browser only;
 * a test gives its own window (`tab`).
 */
export const start_recording = Effect.fn('replay.start')(function* (options: TRecordOptions = {}) {
  const { base } = yield* ReplayTransport
  const pages = yield* ReplayPages
  const gate = yield* ReplayGate
  const story = yield* ReplayStory
  const mask = yield* ReplayMask
  const tab = options.tab ?? browser_tab(pages.here, yield* Clock.Clock)
  const BUILD = clip(options.build ?? '', BUILD_KEPT)
  const key = options.visit_key ?? VISIT_KEY
  const is_private = (path: string) => pages.private.test(path)
  const { window: win, document: doc } = tab
  const now = tab.now()
  const begun = visit_at(Option.flatMap(read_visit(key), decode_visit), now, () => ({
    id: ReplayId.make(crypto.randomUUID().replaceAll('-', '')),
    seq: 0,
    head: {
      started: now,
      last: now,
      pages: [],
      opened: 0,
      events: 0,
      bytes: 0,
      width: win.innerWidth,
      height: win.innerHeight,
      signed_in: false,
      referrer: referrer_of(doc.referrer, win.location.host),
      // Read once, as the visit starts (D433, D440): the language, the time zone, the landing
      // link's tags and its ad click's name, and what the browser says of the device under it.
      ...visitor_of(browser_said()),
      format: LOG_FORMAT,
      build: BUILD,
    },
  }))
  yield* Effect.annotateCurrentSpan({ 'replay.visit': begun.id, 'replay.seq': begun.seq })

  /** What changes as the tab is used, in one place. */
  const state = {
    visit: begun,
    frames: Arr.empty<MessageLog.WireEntry>(),
    side: Arr.empty<TSide>(),
    failures: 0,
    sending: false,
    /** Nothing more is gathered: the page is going, or recording gave up. */
    done: false,
    /** Nothing more is sent, what was gathered included: the owner's tab, or sending gave up. */
    dropped: false,
    forget_after: false,
    path: '',
    /** The entries the runtime gave, not yet encoded: they are, in the browser's moments to spare. */
    waiting: Arr.empty<MessageLog.Entry>(),
    asked_idle: false,
    scroll_at: 0,
    scroll_later: Option.none<Fiber.Fiber<void>>(),
    pointer_at: 0,
    resize_later: Option.none<Fiber.Fiber<void>>(),
  }
  // A tab that cannot keep its visit starts a new one on the next page: still recorded.
  const keep = () => void write_visit(key, state.visit)

  // As the Scope closes, last: what is gathered is sent (its listeners and its waits are gone by then).
  yield* Effect.addFinalizer(() => Effect.suspend(() => finish))
  /**
   * What the page starts — a moment to spare, the page at rest, a chunk as the tab is hidden, the
   * owner's visit deleted — runs here, in the recording's Scope.
   */
  const run_scoped = yield* FiberSet.makeRuntime<HttpClient.HttpClient>()
  const later = (ms: number, then: () => void) => run_scoped(Effect.sync(then).pipe(Effect.delay(ms)))
  /** A send on its own, outside the recording's Scope: once on its way, it goes on as the page ends. */
  const send_on_its_own = <E>(sending: Effect.Effect<void, E, HttpClient.HttpClient>) =>
    run_scoped(Effect.forkDetach(sending, { startImmediately: true }))

  const held = held_none()
  // What failed to encode, by component and field, once each: said with the next chunk.
  const warnings = Arr.empty<string>()
  const encoder = MessageLog.makeEncoder({
    maxEntryBytes: MAX_VALUE_BYTES,
    onWarning: (warning) => void warnings.push(warning),
  })

  const encode_one = (entry: MessageLog.Entry) => {
    const [kept, marks] = trimmed(held, entry)
    const frame = encoder.encode(kept)
    state.frames.push(any_marks(marks) ? marked(frame, marks) : frame)
  }

  /** Encode while the turn lasts, one entry at least; what is left waits for the next moment. */
  const encode_while = (left: () => number) => {
    state.asked_idle = false
    const waiting = state.dropped ? [] : state.waiting
    // The first entry whose turn is up: each before it is encoded as it is passed.
    const stopped = Arr.findFirstIndex(waiting, (entry, at) => {
      if (at > 0 && left() <= 1) return true
      encode_one(entry)
      return false
    })
    state.waiting = state.dropped ? [] : waiting.slice(Option.getOrElse(stopped, () => waiting.length))
    if (state.waiting.length > 0) encode_later()
  }

  /** Ask for the browser's next moment to spare, once, to encode what waits. */
  const encode_later = () => {
    if (state.asked_idle) return
    state.asked_idle = true
    run_scoped(Effect.map(idle_turn, encode_while))
  }

  /** Encode everything waiting, now: before a send. */
  const encode_all = () => {
    const all = state.waiting
    state.waiting = []
    if (!state.dropped) all.forEach(encode_one)
  }

  const sample = (item: TSide) => {
    if (!state.done && !is_private(tab.path())) state.side.push(item)
  }

  /** The page the tab is on: a new one is named on the head and said beside the log. */
  const at_page = () => {
    const here = tab.path()
    if (here === state.path || is_private(here)) return
    state.path = here
    state.visit = opened(state.visit, here)
    keep()
    state.side.push({ _tag: 'Page', at: tab.now(), path: here.slice(0, PATH_KEPT) })
  }

  const log: MessageLog.MessageLog = {
    enabled: true,
    record: (entry) => {
      if (state.done || is_private(tab.path())) return
      at_page()
      state.waiting.push(entry)
      encode_later()
    },
  }

  /** Stop for good, and send nothing more: what is gathered is dropped. */
  const drop = () => {
    state.dropped = true
    state.frames = []
    state.side = []
    state.waiting = []
    state.done = true
  }

  /** Stop for good as the Scope closes: what is gathered goes, on its own. */
  const finish = Effect.suspend(() => {
    if (state.done) return Effect.void
    state.done = true
    encode_all()
    return Effect.asVoid(Effect.forkDetach(flush(false), { startImmediately: true }))
  })

  const flush = Effect.fn('replay.flush')(function* (leaving: boolean) {
    if (state.sending || state.dropped || (state.frames.length === 0 && state.side.length === 0)) return
    state.sending = true
    const sent_frames = state.frames
    const sent_side = state.side
    state.frames = []
    state.side = []
    const count = sent_frames.length + sent_side.length
    state.visit = {
      ...state.visit,
      head: {
        ...state.visit.head,
        last: tab.now(),
        events: state.visit.head.events + count,
        width: win.innerWidth,
        height: win.innerHeight,
      },
    }
    const sent = yield* Schema.encodeEffect(LogChunkJson)({
      format: LOG_FORMAT,
      wire: MessageLog.wireVersion,
      build: BUILD,
      frames: sent_frames,
      side: sent_side,
    }).pipe(
      Effect.mapError(() => new ErrorReplaySend({ reason: 'encode' })),
      Effect.flatMap(gzip),
      Effect.tap((body) => send(base, state.visit, body, leaving)),
      Effect.result,
    )
    state.sending = false
    if (Result.isSuccess(sent)) {
      state.failures = 0
      state.visit = {
        ...state.visit,
        seq: state.visit.seq + 1,
        head: { ...state.visit.head, bytes: state.visit.head.bytes + sent.success.byteLength },
      }
      if (!state.dropped) keep()
    } else if (!state.dropped) {
      // Kept for the next send, unless sending has failed too often or too much is waiting.
      state.failures += 1
      state.frames = [...sent_frames, ...state.frames]
      state.side = [...sent_side, ...state.side]
      state.visit = { ...state.visit, head: { ...state.visit.head, events: state.visit.head.events - count } }
      yield* Effect.logWarning('replay: a chunk was not sent', sent.failure)
      if (state.failures >= MAX_FAILURES || state.frames.length + state.side.length > MAX_PENDING) drop()
    }
    // A value whose Schema could not encode it is a placeholder in the frame; said, never thrown.
    if (warnings.length > 0) yield* Effect.logDebug('replay: values sent as placeholders', warnings.splice(0))
    if (state.forget_after) {
      state.forget_after = false
      if (state.visit.seq > 0) yield* forget(base, state.visit)
    }
  })

  const told = (owner: boolean) => {
    if (state.done) return
    if (owner && choice_in(doc.cookie, gate.cookie) !== 'on') {
      // The owner, in a browser not yet marked: marked first, so the Worker keeps nothing more
      // of it; then what this tab sent of the visit is deleted, once a send in flight has landed.
      doc.cookie = choice_cookie(gate.cookie, 'off', win.location.protocol === 'https:')
      drop()
      clear_visit(key)
      if (state.sending) state.forget_after = true
      else if (state.visit.seq > 0) send_on_its_own(forget(base, state.visit))
      return
    }
    if (!state.visit.head.signed_in) {
      state.visit = { ...state.visit, head: { ...state.visit.head, signed_in: true } }
      keep()
    }
  }

  /* ── The stream beside the log ─────────────────────────────────────────── */

  const rounded = (value: number) => Math.round(value)
  const take_scroll = () => {
    state.scroll_later = Option.none()
    state.scroll_at = tab.now()
    sample({ _tag: 'Scroll', at: state.scroll_at, x: rounded(win.scrollX), y: rounded(win.scrollY) })
  }
  const scrolled = () => {
    if (tab.now() - state.scroll_at >= SCROLL_MS) take_scroll()
    // The last place the page came to rest at, whatever the rate let by.
    else if (Option.isNone(state.scroll_later)) state.scroll_later = Option.some(later(SCROLL_MS, take_scroll))
  }
  const moved = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    const at = tab.now()
    if (at - state.pointer_at < POINTER_MS) return
    state.pointer_at = at
    sample({ _tag: 'Pointer', at, x: rounded(event.clientX), y: rounded(event.clientY) })
  }
  const pressed = (event: PointerEvent) =>
    sample({ _tag: 'Press', at: tab.now(), x: rounded(event.clientX), y: rounded(event.clientY) })
  const sized = () => {
    // Said once the window has kept its size a moment: a resize that goes on waits again.
    Option.map(state.resize_later, (waiting) => waiting.interruptUnsafe())
    state.resize_later = Option.some(
      later(VIEWPORT_MS, () => {
        state.resize_later = Option.none()
        sample({ _tag: 'Viewport', at: tab.now(), width: win.innerWidth, height: win.innerHeight })
      }),
    )
  }
  const shown = () => {
    const visible = doc.visibilityState !== 'hidden'
    sample({ _tag: 'Visibility', at: tab.now(), visible })
    if (visible) return
    // Hidden, maybe for good: what is gathered goes now, while the page can still send.
    encode_all()
    send_on_its_own(flush(true))
  }

  /**
   * A mark of the visit's story (v0.4.0): counted on the head, and sampled beside the log as a
   * `Story` — on a page that records, while the tab records.
   */
  const story_mark = (mark: TStoryMark, kept: boolean) => {
    if (state.done || is_private(tab.path())) return
    state.visit = {
      ...state.visit,
      head: { ...state.visit.head, story: story_counted(state.visit.head.story ?? STORY_NONE, mark) },
    }
    keep()
    if (kept) state.side.push({ _tag: 'Story', at: mark.at, mark })
  }

  at_page()
  sample({ _tag: 'Viewport', at: now, width: win.innerWidth, height: win.innerHeight })
  sample({ _tag: 'Scroll', at: now, x: rounded(win.scrollX), y: rounded(win.scrollY) })
  if (story.on)
    yield* Effect.acquireRelease(
      Effect.sync(() =>
        collect_story({
          win,
          now: tab.now,
          path: tab.path,
          own: [`${base}/replay/`],
          unnamed: [mask.personal, mask.blocked].filter((selector) => selector !== '').join(', '),
          cut: story.cut,
          emit: story_mark,
        }),
      ),
      (collector) => Effect.sync(collector.stop),
    )
  const heard = { capture: true, passive: true } as const
  yield* listen(win, 'scroll', scrolled, heard)
  yield* listen(win, 'pointermove', moved, heard)
  yield* listen(win, 'pointerdown', pressed, heard)
  yield* listen(win, 'resize', sized, heard)
  yield* listen(doc, 'visibilitychange', shown, heard)

  // Every ten seconds, what is gathered goes; the first chunk once the page has had a moment.
  yield* Effect.sync(encode_all).pipe(
    Effect.andThen(flush(false)),
    Effect.repeat(Schedule.spaced(`${FLUSH_MS} millis`)),
    Effect.delay(`${FLUSH_MS} millis`),
    Effect.forkScoped,
  )

  return {
    log,
    told,
    pending: () => ({ frames: state.frames.length + state.waiting.length, side: state.side.length }),
    flush: (leaving: boolean) => Effect.sync(encode_all).pipe(Effect.andThen(flush(leaving))),
  } satisfies TRecording
})

/** The seams the recorder reads, beside the `HttpClient` it sends with. */
export type TRecordSeams = ReplayTransport | ReplayPages | ReplayGate

/**
 * `effect` — the page's mount — recorded: the log it mounts with, and who it
 * finds signed in told to the recorder (`ReplayIdentity`). What the client
 * calls, the one name it needs of this chunk.
 */
export const recorded = Effect.fn('replay.recorded')(function* <A, E, R>(
  effect: Effect.Effect<A, E, R>,
  options: TRecordOptions = {},
) {
  const recording = yield* start_recording(options)
  return yield* effect.pipe(
    Effect.provideService(MessageLog.MessageLog, recording.log),
    Effect.provideService(ReplayIdentity, { told: recording.told }),
  )
})
