/**
 * The tab's half of a session replay of an Effect UI app: Effect UI's message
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
 * - What is drawn on a canvas, unless the product names it (`canvas`).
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
 * {@link FLUSH_MS} and when the tab is hidden.
 *
 * A visit is one tab for as long as it is used — reloads and pages within it
 * are one replay — and starts again after half an hour away, or where the
 * tab kept a visit recorded in another format.
 *
 * @see ./sends.machine.ts — when a chunk goes, and when recording ends
 * @see ../domain/log.ts — a chunk's shape
 * @see ../domain/shape.ts — the head
 * @see ../server/ingest.ts — where the chunks go
 */
import { MessageLog } from '@effect/ui'
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Result from 'effect/Result'
import * as Schema from 'effect/Schema'
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http'

import { POINTER_MS, SCROLL_MS, type TLogChunk, type TSide } from '../domain/log'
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
import { choice_cookie, choice_in } from '../gate'
import { start } from '../host'
import {
  browser_tab,
  every,
  from_page,
  gzipped,
  hearing,
  idle_moment,
  is_tab,
  kept_in,
  new_id,
  rested,
  selectors,
  store_in,
  throttled,
  time_zone,
  type TTab,
} from '../record-dom/tab'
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
import { collecting_story } from '../story/collect'
import { STORY_NONE, story_counted, type TStoryMark } from '../story/mark'
import { canvases } from './canvases'
import { framing } from './frames'
import { Sends } from './sends.written'

/** How often what the tab has gathered is sent. */
export const FLUSH_MS = 10_000

/** How soon a canvas's frames are: they are large, and a closing page sends only a small chunk ({@link KEEPALIVE_BYTES}). */
const CANVAS_FLUSH_MS = 2_500

/** Frames and samples gathered and not sent past which the tab gives up recording. */
export const MAX_PENDING = 20_000

/** A body the browser will still send while the page is going away. */
const KEEPALIVE_BYTES = 60 * 1024

/** How long one turn of encoding may hold the tab, where the browser cannot say how long it has. */
const TURN_MS = 8

/** How long the tab waits for a moment to spare before it takes one. */
const IDLE_MS = 2_000

/** How long the window must keep a size before it is said again. */
const VIEWPORT_MS = 250

/** Why a chunk was not sent: it could not be put into words or gzipped, the Worker did not answer, or it refused. */
export const SendFailure = Schema.Union([
  Schema.Literals(['gzip', 'head', 'encode', 'unreachable']),
  Schema.TemplateLiteral(['status ', Schema.Finite]),
])

/** A chunk not sent, or a visit not deleted: which, and why. */
export class ErrorReplaySend extends Schema.TaggedError<ErrorReplaySend, { readonly brand: unique symbol }>()(
  'ErrorReplaySend',
  {
    reason: SendFailure,
    /** The visit, and its chunk. */
    visit: Schema.optionalKey(ReplayId),
    seq: Schema.optionalKey(Schema.Int),
    cause: Schema.optionalKey(Schema.Defect()),
  },
) {}

/** What records canvases did not load: their place in the visit stays empty. */
export class ErrorReplayCanvas extends Schema.TaggedError<ErrorReplayCanvas, { readonly brand: unique symbol }>()('ErrorReplayCanvas', {
  cause: Schema.Defect(),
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
const encode_visit = Schema.encodeOption(Schema.fromJsonString(Visit))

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

export { browser_tab, referrer_of }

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

/**
 * What the browser says of itself as a visit starts: read once,
 * each alone, so one that throws or is not there takes nothing else with it.
 * `visitor_of` keeps only what is what its name says.
 */
export const browser_said = (): TBrowserSaid => {
  const nav = navigator
  const connection = field_of(nav, 'connection')
  return {
    language: asked(() => navigator.language) ?? '',
    time_zone: Option.getOrElse(time_zone(), () => ''),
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

/* ── The log ─────────────────────────────────────────────────────────────── */

/** A turn of {@link TURN_MS} from now: how long is left of it. */
const turn = () => {
  const until = performance.now() + TURN_MS
  return () => until - performance.now()
}

/** The browser's moment to spare, and how long is left of it: where it cannot say, or never had one, a {@link turn}. */
const idle_turn: Effect.Effect<() => number> = Effect.map(
  idle_moment(IDLE_MS),
  Option.match({ onNone: turn, onSome: (deadline) => (deadline.didTimeout ? turn() : () => deadline.timeRemaining()) }),
)

/** A chunk's words: its frames are JSON already, as Effect UI's encoder made them, and its samples plain numbers. */
const as_json = (chunk: TLogChunk): string =>
  // @effect-diagnostics-next-line globalJson:off LogChunkJson would walk every frame again, on the reader's own thread, to say them as they are
  JSON.stringify(chunk)

/** The Worker's answer: any but a 2xx is a failure, as no answer is. */
const answered = Effect.fnUntraced(function* (
  visit: TVisit,
  request: HttpClientRequest.HttpClientRequest,
  keepalive: boolean,
) {
  const { id, seq } = visit
  const client = yield* HttpClient.HttpClient
  const { status } = yield* client.execute(request).pipe(
    Effect.provideService(FetchHttpClient.RequestInit, { keepalive }),
    Effect.mapError((cause) => ErrorReplaySend.make({ reason: 'unreachable', visit: id, seq, cause })),
  )
  if (status < 200 || status >= 300)
    return yield* ErrorReplaySend.make({ reason: `status ${status}`, visit: id, seq })
})

/** Send one chunk, under the number `visit` has. */
const send = Effect.fn('replay.log.send')(function* (base: string, visit: TVisit, body: ArrayBuffer, leaving: boolean) {
  const { id, seq } = visit
  yield* Effect.annotateCurrentSpan({ 'replay.seq': seq, 'replay.bytes': body.byteLength })
  const head = yield* Schema.encodeEffect(ReplayHead)(visit.head).pipe(
    Effect.mapError((cause) => ErrorReplaySend.make({ reason: 'head', visit: id, seq, cause })),
  )
  const request = HttpClientRequest.post(chunk_path(base, id, seq)).pipe(
    HttpClientRequest.setHeader(HEAD_HEADER, head_header(head)),
    HttpClientRequest.bodyUint8Array(new Uint8Array(body), 'application/octet-stream'),
  )
  // A page going away still sends a small body (`keepalive`); a large one would be refused.
  yield* answered(visit, request, leaving && body.byteLength <= KEEPALIVE_BYTES)
})

/** Delete the visit's replay: the tab found it is the owner's. One that could not be is said, for the owner to delete. */
const forget = Effect.fn('replay.log.forget')(
  function* (base: string, visit: TVisit) {
    yield* answered(visit, HttpClientRequest.post(forget_path(base, visit.id, visit.head.started)), true)
  },
  Effect.catch((error) => Effect.logWarning('replay: the owner’s visit was not deleted', error)),
)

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
export type TTabWindow = TTab

/** What a product says to its recorder beside its seams. */
export const RecorderOptions = Schema.Struct({
  /** The tab to record: the browser's by default; a test gives its own window. */
  tab: Schema.declare(is_tab, { expected: 'a tab: a window, a document, a clock, a path' }).pipe(Schema.optionalKey),
  /** The build the tab runs, said on the head and every chunk: none under `vite dev`. */
  build: Schema.optionalKey(Schema.String),
  /**
   * Canvases whose drawing is recorded, a few frames a second, as a CSS selector: `#map`. None by default:
   * what is drawn cannot be redacted, so name only those that never show who a reader is or what they wrote.
   * One in a part the product's `ReplayMask` names is never recorded, nor any on a private page.
   */
  canvas: Schema.optionalKey(Schema.String),
  /** Where the tab keeps its visit between pages (`sessionStorage`): {@link VISIT_KEY} by default. */
  visit_key: Schema.optionalKey(Schema.String),
})
export type TRecordOptions = typeof RecorderOptions.Type

/**
 * Start recording this tab: the log to mount the page with, and the stream
 * beside it — until the Scope closes, which is the page's life. Browser only;
 * a test gives its own window (`tab`).
 */
export const start_recording = Effect.fn('replay.log.start')(function* (options: TRecordOptions = {}) {
  const { base } = yield* ReplayTransport
  const pages = yield* ReplayPages
  const gate = yield* ReplayGate
  const story = yield* ReplayStory
  const mask = yield* ReplayMask
  const clock = yield* Clock.Clock
  const tab = options.tab ?? browser_tab(pages.here, clock)
  const build = clip(options.build ?? '', BUILD_KEPT)
  const key = options.visit_key ?? VISIT_KEY
  const is_private = (path: string) => pages.private.test(path)
  const { window: win, document: doc } = tab
  const now = tab.now()
  const begun = visit_at(Option.flatMap(kept_in(win, key), decode_visit), now, () => ({
    id: ReplayId.make(new_id()),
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
      // The language, the time zone, the landing link's tags and its ad click's name, and the device.
      ...visitor_of(browser_said()),
      format: LOG_FORMAT,
      build,
    },
  }))
  yield* Effect.annotateCurrentSpan({ 'replay.visit': begun.id, 'replay.seq': begun.seq })

  /** What changes as the tab is used, in one place. */
  const state = {
    visit: begun,
    frames: Arr.empty<MessageLog.WireEntry>(),
    side: Arr.empty<TSide>(),
    /** The number of the chunk last sent: one that did not land goes again under it. */
    number: begun.seq,
    /** That chunk landed, or not: for who waits for it. */
    ended: Effect.void,
    /** The page last named beside the log. */
    path: Option.none<string>(),
    /** The entries the runtime gave, not yet encoded: they are, in the browser's moments to spare. */
    waiting: Arr.empty<MessageLog.Entry>(),
    asked_idle: false,
    pointer_at: Number.NEGATIVE_INFINITY,
    /** A canvas's frame was taken, and a send waits for those that follow it. */
    canvas_soon: false,
  }
  // A tab that cannot keep its visit starts a new one on the next page: still recorded.
  const keep = () => void Option.flatMap(encode_visit(state.visit), (text) => store_in(win, key, text))
  const clear = Option.liftThrowable(() => win.sessionStorage.removeItem(key))

  // As the Scope closes, last: what is gathered is sent (its listeners and its waits are gone by then).
  yield* Effect.addFinalizer(() => Effect.sync(left))
  const { run, during, later } = yield* from_page<HttpClient.HttpClient>()

  // What failed to encode, by component and field, once each: said with the next chunk.
  const warnings = Arr.empty<string>()
  const { frame, next_chunk } = framing((warning) => void warnings.push(warning))
  const encode_one = (entry: MessageLog.Entry) => void state.frames.push(frame(entry))

  /** Encode while the turn lasts, one entry at least; what is left waits for the next moment. */
  const encode_while = (left: () => number) => {
    state.asked_idle = false
    const { waiting } = state
    // The first entry whose turn is up: each before it is encoded as it is passed.
    const stopped = Arr.findFirstIndex(waiting, (entry, at) => {
      if (at > 0 && left() <= 1) return true
      encode_one(entry)
      return false
    })
    state.waiting = waiting.slice(Option.getOrElse(stopped, () => waiting.length))
    if (state.waiting.length > 0) encode_later()
    // What was mounted and drawn by now: a canvas come, or gone.
    else filmed.look()
  }

  /** Ask for the browser's next moment to spare, once, to encode what waits. */
  const encode_later = () => {
    if (state.asked_idle) return
    state.asked_idle = true
    during(Effect.map(idle_turn, encode_while))
  }

  /** Encode everything waiting, now: before a send. */
  const encode_all = () => {
    const all = state.waiting
    state.waiting = []
    Arr.forEach(all, encode_one)
  }

  /** Does the tab still gather: is its page here, and its visit one to send? */
  const gathers = () => sends.state._tag === 'Open' || sends.state._tag === 'Sending'
  /** Is there anything gathered to send? */
  const gathered = () => state.frames.length + state.side.length > 0

  const sample = (item: TSide) => {
    if (gathers() && !is_private(tab.path())) state.side.push(item)
  }

  /** The page's canvases, those the product asked for. */
  const filmed = canvases({
    select: options.canvas ?? '',
    tab,
    private: () => !gathers() || is_private(tab.path()),
    unnamed: selectors([mask.personal, mask.blocked]),
    later,
    load: (then) =>
      during(
        Effect.tryPromise({ try: () => import('../canvas/take'), catch: (cause) => ErrorReplayCanvas.make({ cause }) }).pipe(
          Effect.map(then),
          Effect.catch((error) => Effect.logWarning('replay: the canvases are not recorded', error)),
        ),
      ),
    missed: (cause) => run(Effect.logDebug('replay: a canvas was not recorded', cause)),
    say: (item) => {
      sample(item)
      if (state.canvas_soon) return
      state.canvas_soon = true
      later(CANVAS_FLUSH_MS, () => {
        state.canvas_soon = false
        flush(false)
      })
    },
  })
  yield* Effect.addFinalizer(() => Effect.sync(filmed.stop))

  /** The page the tab is on, one it records: a new one is named on the head and said beside the log. */
  const at_page = (here: string) => {
    if (Option.contains(state.path, here)) return
    state.path = Option.some(here)
    state.visit = opened(state.visit, here)
    keep()
    state.side.push({ _tag: 'Page', at: tab.now(), path: here.slice(0, PATH_KEPT) })
  }

  const log: MessageLog.MessageLog = {
    enabled: true,
    record: (entry) => {
      const here = tab.path()
      if (!gathers() || is_private(here)) return
      at_page(here)
      state.waiting.push(entry)
      encode_later()
    },
  }

  /**
   * What is gathered, sent as one chunk, and the machine told how that ended. Its number is spent as it goes, not as
   * it lands: the next page of the tab, or this one deleting the visit, must know of a chunk nothing was heard of.
   */
  const send_chunk = Effect.fn('replay.log.flush')(function* (leaving: boolean, retry: boolean) {
    const { frames, side } = state
    state.frames = []
    state.side = []
    next_chunk()
    const count = frames.length + side.length
    if (!retry) {
      state.number = state.visit.seq
      state.visit = { ...state.visit, seq: state.visit.seq + 1 }
    }
    const { id } = state.visit
    const seq = state.number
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
    keep()
    const sent = yield* Effect.try({
      try: () => as_json({ format: LOG_FORMAT, wire: MessageLog.wireVersion, build, frames, side }),
      catch: (cause) => ErrorReplaySend.make({ reason: 'encode', visit: id, seq, cause }),
    }).pipe(
      Effect.flatMap((text) =>
        Effect.tryPromise({
          try: () => gzipped(text),
          catch: (cause) => ErrorReplaySend.make({ reason: 'gzip', visit: id, seq, cause }),
        }),
      ),
      Effect.tap((body) => send(base, { ...state.visit, seq }, body, leaving)),
      Effect.result,
    )
    // A value whose Schema could not encode it is a placeholder in the frame; said, never thrown.
    if (warnings.length > 0) yield* Effect.logDebug('replay: values sent as placeholders', warnings.splice(0))
    if (Result.isSuccess(sent)) {
      state.visit = { ...state.visit, head: { ...state.visit.head, bytes: state.visit.head.bytes + sent.success.byteLength } }
      sends.send({ _tag: 'Landed', gathered: gathered() })
      return
    }
    // Kept for the next send, unless the machine lets it go: too many failed, or too much waits.
    state.frames = [...frames, ...state.frames]
    state.side = [...side, ...state.side]
    state.visit = { ...state.visit, head: { ...state.visit.head, events: state.visit.head.events - count } }
    if (sends.state._tag !== 'Forgetting') yield* Effect.logWarning('replay: a chunk was not sent', sent.failure)
    sends.send({ _tag: 'Failed', too_much: state.frames.length + state.side.length > MAX_PENDING })
  })

  const drop = () => {
    state.frames = []
    state.side = []
    state.waiting = []
  }

  const sends = start(Sends, {
    start: { _tag: 'Open', failures: 0 },
    tell: (command) => {
      switch (command._tag) {
        case 'Send':
          // On its own, not the Scope's: a page that goes still sends its last.
          state.ended = send_chunk(command.leaving, command.retry).pipe(run, Fiber.await, Effect.asVoid)
          return
        case 'Keep':
          return keep()
        case 'Drop':
          return drop()
        case 'Disown':
          // Marked first, so the Worker keeps nothing more of it; what it has is deleted after.
          doc.cookie = choice_cookie(gate.cookie, 'off', win.location.protocol === 'https:')
          drop()
          clear()
          return
        case 'Forget':
          return void run(forget(base, state.visit))
      }
    },
  })

  /** Send what is gathered, what waits encoded first, unless a chunk is on its way. */
  const flush = (leaving: boolean) => {
    encode_all()
    sends.send({ _tag: 'Flush', leaving, gathered: gathered() })
  }

  /** The page goes for good, its Scope closed: what is gathered goes, on its own. */
  const left = () => {
    encode_all()
    sends.send({ _tag: 'Left', gathered: gathered() })
  }

  const told = (owner: boolean) => {
    // The owner, in a browser not yet marked.
    if (owner && choice_in(doc.cookie, gate.cookie) !== 'on') return void sends.send({ _tag: 'Owner', sent: state.visit.seq > 0 })
    if (!gathers() || state.visit.head.signed_in) return
    state.visit = { ...state.visit, head: { ...state.visit.head, signed_in: true } }
    keep()
  }

  /* ── The stream beside the log ─────────────────────────────────────────── */

  // The last place the page came to rest at, whatever the rate let by.
  const at_scroll = () =>
    sample({
      _tag: 'Scroll',
      at: tab.now(),
      x: Math.round(win.scrollX),
      y: Math.round(win.scrollY),
      height: doc.documentElement.scrollHeight,
    })
  const scrolled = throttled(tab.now, later, SCROLL_MS, at_scroll)
  const moved = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    const at = tab.now()
    if (at - state.pointer_at < POINTER_MS) return
    state.pointer_at = at
    sample({ _tag: 'Pointer', at, x: Math.round(event.clientX), y: Math.round(event.clientY) })
  }
  const pressed = (event: PointerEvent) =>
    sample({ _tag: 'Press', at: tab.now(), x: Math.round(event.clientX), y: Math.round(event.clientY) })
  /** Does it stay in place as the page scrolls, itself or what holds it? What is sticky does once it rests where it sticks. */
  const stays = (element: Element): boolean => {
    const { position, top, bottom } = win.getComputedStyle(element)
    const box = element.getBoundingClientRect()
    const stuck = Math.abs(box.top - parseFloat(top)) <= 1 || Math.abs(win.innerHeight - box.bottom - parseFloat(bottom)) <= 1
    return position === 'fixed' || (position === 'sticky' && stuck) || Option.exists(Option.fromNullishOr(element.parentElement), stays)
  }
  /** A click or a tap: not one a key made, which is nowhere. */
  const tapped = (event: MouseEvent) => {
    if (event.detail === 0) return
    sample({
      _tag: 'Tap',
      at: tab.now(),
      x: Math.round(event.clientX),
      y: Math.round(event.clientY),
      height: doc.documentElement.scrollHeight,
      fixed: event.target instanceof Element && stays(event.target),
    })
  }
  const sized = rested(later, VIEWPORT_MS, () =>
    sample({ _tag: 'Viewport', at: tab.now(), width: win.innerWidth, height: win.innerHeight }),
  )
  const shown = () => {
    const visible = doc.visibilityState !== 'hidden'
    sample({ _tag: 'Visibility', at: tab.now(), visible })
    if (visible) return
    // Hidden, maybe for good: what is gathered goes now, while the page can still send.
    flush(true)
  }

  /**
   * A mark of the visit's story: counted on the head, and sampled beside the log as a
   * `Story` — on a page that records, while the tab records.
   */
  const story_mark = (mark: TStoryMark, kept: boolean) => {
    if (!gathers() || is_private(tab.path())) return
    state.visit = {
      ...state.visit,
      head: { ...state.visit.head, story: story_counted(state.visit.head.story ?? STORY_NONE, mark) },
    }
    keep()
    if (kept) state.side.push({ _tag: 'Story', at: mark.at, mark })
  }

  /** The page as they came to it: where it is, its window, how far down. */
  const came = (at: number) => {
    const here = tab.path()
    if (!is_private(here)) at_page(here)
    sample({ _tag: 'Viewport', at, width: win.innerWidth, height: win.innerHeight })
    at_scroll()
  }
  /** Back from the back-forward cache: where another page recorded in the visit meanwhile, it goes on from where that one left it. */
  const back = (event: PageTransitionEvent) => {
    if (!event.persisted || !gathers()) return
    const { id, seq, head } = state.visit
    const moved_on = kept_in(win, key).pipe(
      Option.flatMap(decode_visit),
      Option.filter((kept) => kept.id === id && (kept.seq !== seq || kept.head.opened !== head.opened)),
    )
    if (Option.isNone(moved_on)) return
    state.visit = moved_on.value
    state.path = Option.none()
    came(tab.now())
  }

  came(now)
  if (story.on)
    yield* collecting_story({
      win,
      now: tab.now,
      path: tab.path,
      own: [`${base}/replay/`],
      unnamed: selectors([mask.personal, mask.blocked]),
      cut: story.cut,
      emit: story_mark,
    })
  yield* hearing((listen) => {
    const at_once = { capture: true, passive: true } as const
    listen(win, 'scroll', scrolled, at_once)
    listen(win, 'pointermove', moved, at_once)
    listen(win, 'pointerdown', pressed, at_once)
    listen(win, 'click', tapped, at_once)
    listen(win, 'resize', sized, at_once)
    listen(doc, 'visibilitychange', shown, at_once)
    listen(win, 'pageshow', back)
  })

  /** The same, until the chunk it started, if it did, has landed or not. */
  const flush_all = (leaving: boolean) =>
    Effect.suspend(() => {
      const before = state.ended
      flush(leaving)
      return state.ended === before ? Effect.void : state.ended
    })
  // The first chunk goes once the page has had a moment.
  yield* every(FLUSH_MS, flush_all(false))

  return {
    log,
    told,
    pending: () => ({ frames: state.frames.length + state.waiting.length, side: state.side.length }),
    flush: flush_all,
  } satisfies TRecording
})

/** The seams the recorder reads, beside the `HttpClient` it sends with. */
export type TRecordSeams = ReplayTransport | ReplayPages | ReplayGate

/**
 * `effect` — the page's mount — recorded: the log it mounts with, and who it
 * finds signed in told to the recorder (`ReplayIdentity`). What the client
 * calls, the one name it needs of this chunk.
 */
export const recorded = Effect.fn('replay.log.record')(function* <A, E, R>(
  effect: Effect.Effect<A, E, R>,
  options: TRecordOptions = {},
) {
  const recording = yield* start_recording(options)
  return yield* effect.pipe(
    Effect.provideService(MessageLog.MessageLog, recording.log),
    Effect.provideService(ReplayIdentity, { told: recording.told }),
  )
})
