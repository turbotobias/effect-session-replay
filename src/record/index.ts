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
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Schedule from 'effect/Schedule'
import * as Schema from 'effect/Schema'
import type * as Scope from 'effect/Scope'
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
import { collect_story, type TStoryCollector } from '../story/collect'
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

/** How long the window must keep a size before it is said again. */
const VIEWPORT_MS = 250

/** A chunk not sent: the Worker refused it, or did not answer. */
export class ErrorReplaySend extends Schema.TaggedError<ErrorReplaySend>()('ErrorReplaySend', {
  reason: Schema.String,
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
const field_of = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null
    ? asked((): unknown => (key in value ? Reflect.get(value, key) : undefined))
    : undefined

/** Does the browser match a media query — or nothing, where it cannot be asked. */
const matches = (query: string): boolean | undefined =>
  asked(() => (typeof matchMedia === 'function' ? matchMedia(query).matches : undefined))

/** The time zone the browser resolves (`Asia/Bangkok`) — never a throw, nor a value that is not a string. */
const time_zone = (): string =>
  asked(() => {
    const zone: unknown = Intl.DateTimeFormat().resolvedOptions().timeZone
    return typeof zone === 'string' ? zone : ''
  }) ?? ''

/**
 * What the browser says of itself as a visit starts (D433, D440): read once,
 * each alone, so one that throws or is not there takes nothing else with it.
 * `visitor_of` keeps only what is what its name says.
 */
export const browser_said = (): TBrowserSaid => {
  const nav: unknown = navigator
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

/**
 * The browser's moment to spare, and how long is left of it: an idle callback
 * where there is one, a short wait where not. One that comes late, the tab
 * never idle, is a turn of {@link TURN_MS}.
 */
const when_idle = (then: (left: () => number) => void): void => {
  const turn = () => {
    const until = performance.now() + TURN_MS
    return () => until - performance.now()
  }
  if (typeof requestIdleCallback === 'function')
    requestIdleCallback(
      (deadline) => then(deadline.didTimeout ? turn() : () => deadline.timeRemaining()),
      { timeout: 2_000 },
    )
  else setTimeout(() => then(turn()), 200)
}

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

/** The browser's own tab, where the product's pages say it is (`ReplayPages.here`). */
export const browser_tab = (here: () => string): TTabWindow => ({
  window,
  document,
  now: () => Date.now(),
  path: here,
})

/** What a product says to its recorder beside its seams. */
export type TRecordOptions = {
  /** The tab to record: the browser's by default; a test gives its own window. */
  readonly tab?: TTabWindow
  /** The build the tab runs, said on the head and every chunk: none under `vite dev`. */
  readonly build?: string
  /** Where the tab keeps its visit between pages (`sessionStorage`): {@link VISIT_KEY} by default. */
  readonly visit_key?: string
}

/**
 * Start recording this tab: the log to mount the page with, and the stream
 * beside it — until the Scope closes, which is the page's life. Browser only;
 * a test gives its own window (`tab`).
 */
export const start_recording = Effect.fn('replay.start')(function* (options: TRecordOptions = {}) {
  const context = yield* Effect.context<HttpClient.HttpClient>()
  const run = Effect.runForkWith(context)
  const { base } = yield* ReplayTransport
  const pages = yield* ReplayPages
  const gate = yield* ReplayGate
  const story = yield* ReplayStory
  const mask = yield* ReplayMask
  const tab = options.tab ?? browser_tab(pages.here)
  const BUILD = clip(options.build ?? '', BUILD_KEPT)
  const key = options.visit_key ?? VISIT_KEY
  const is_private = (path: string) => pages.private.test(path)
  const { window: win, document: doc } = tab
  const now = tab.now()
  let visit = visit_at(Option.flatMap(read_visit(key), decode_visit), now, () => ({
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
  // A tab that cannot keep its visit starts a new one on the next page: still recorded.
  const keep = () => void write_visit(key, visit)

  let frames: Array<MessageLog.WireEntry> = []
  let side: Array<TSide> = []
  let failures = 0
  let sending = false
  /** Nothing more is gathered: the page is going, or recording gave up. */
  let done = false
  /** Nothing more is sent, what was gathered included: the owner's tab, or sending gave up. */
  let dropped = false
  let forget_after = false
  let path = ''

  // The entries the runtime gave, not yet encoded: they are, in the browser's moments to spare.
  let waiting: Array<MessageLog.Entry> = []
  let asked_idle = false
  const held = held_none()
  // What failed to encode, by component and field, once each: said with the next chunk.
  const warnings: Array<string> = []
  const encoder = MessageLog.makeEncoder({
    maxEntryBytes: MAX_VALUE_BYTES,
    onWarning: (warning) => void warnings.push(warning),
  })

  const encode_one = (entry: MessageLog.Entry) => {
    const [kept, marks] = trimmed(held, entry)
    const frame = encoder.encode(kept)
    frames.push(any_marks(marks) ? marked(frame, marks) : frame)
  }

  /** Encode while the turn lasts, one entry at least; what is left waits for the next moment. */
  const encode_while = (left: () => number) => {
    asked_idle = false
    let at = 0
    while (at < waiting.length && !dropped && (at === 0 || left() > 1)) {
      const entry = waiting[at]
      at += 1
      if (entry !== undefined) encode_one(entry)
    }
    waiting = dropped ? [] : waiting.slice(at)
    if (waiting.length > 0 && !asked_idle) {
      asked_idle = true
      when_idle(encode_while)
    }
  }

  /** Encode everything waiting, now: before a send. */
  const encode_all = () => {
    const all = waiting
    waiting = []
    if (!dropped) for (const entry of all) encode_one(entry)
  }

  const sample = (item: TSide) => {
    if (!done && !is_private(tab.path())) side.push(item)
  }

  /** The page the tab is on: a new one is named on the head and said beside the log. */
  const at_page = () => {
    const here = tab.path()
    if (here === path || is_private(here)) return
    path = here
    visit = opened(visit, here)
    keep()
    side.push({ _tag: 'Page', at: tab.now(), path: here.slice(0, PATH_KEPT) })
  }

  const log: MessageLog.MessageLog = {
    enabled: true,
    record: (entry) => {
      if (done || is_private(tab.path())) return
      at_page()
      waiting.push(entry)
      if (!asked_idle) {
        asked_idle = true
        when_idle(encode_while)
      }
    },
  }

  /** Stop for good; what is gathered is sent unless `drop`. */
  const end = (drop: boolean) => {
    if (drop) {
      dropped = true
      frames = []
      side = []
      waiting = []
    } else if (!done) {
      encode_all()
      run(flush(false))
    }
    done = true
  }

  const flush = (leaving: boolean): Effect.Effect<void, never, HttpClient.HttpClient> =>
    Effect.gen(function* () {
      if (sending || dropped || (frames.length === 0 && side.length === 0)) return
      sending = true
      const sent_frames = frames
      const sent_side = side
      frames = []
      side = []
      const count = sent_frames.length + sent_side.length
      visit = {
        ...visit,
        head: {
          ...visit.head,
          last: tab.now(),
          events: visit.head.events + count,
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
        Effect.tap((body) => send(base, visit, body, leaving)),
        Effect.result,
      )
      sending = false
      if (sent._tag === 'Success') {
        failures = 0
        visit = {
          ...visit,
          seq: visit.seq + 1,
          head: { ...visit.head, bytes: visit.head.bytes + sent.success.byteLength },
        }
        if (!dropped) keep()
      } else if (!dropped) {
        // Kept for the next send, unless sending has failed too often or too much is waiting.
        failures += 1
        frames = [...sent_frames, ...frames]
        side = [...sent_side, ...side]
        visit = { ...visit, head: { ...visit.head, events: visit.head.events - count } }
        yield* Effect.logWarning('replay: a chunk was not sent', sent.failure)
        if (failures >= MAX_FAILURES || frames.length + side.length > MAX_PENDING) end(true)
      }
      // A value whose Schema could not encode it is a placeholder in the frame; said, never thrown.
      if (warnings.length > 0)
        yield* Effect.logDebug('replay: values sent as placeholders', warnings.splice(0))
      if (forget_after) {
        forget_after = false
        if (visit.seq > 0) yield* forget(base, visit)
      }
    })

  const told = (owner: boolean) => {
    if (done) return
    if (owner && choice_in(doc.cookie, gate.cookie) !== 'on') {
      // The owner, in a browser not yet marked: marked first, so the Worker keeps nothing more
      // of it; then what this tab sent of the visit is deleted, once a send in flight has landed.
      doc.cookie = choice_cookie(gate.cookie, 'off', win.location.protocol === 'https:')
      end(true)
      clear_visit(key)
      if (sending) forget_after = true
      else if (visit.seq > 0) run(forget(base, visit))
      return
    }
    if (!visit.head.signed_in) {
      visit = { ...visit, head: { ...visit.head, signed_in: true } }
      keep()
    }
  }

  /* ── The stream beside the log ─────────────────────────────────────────── */

  const rounded = (value: number) => Math.round(value)
  let scroll_at = 0
  let scroll_later: ReturnType<typeof setTimeout> | undefined
  const scrolled = () => {
    const at = tab.now()
    const take = () => {
      scroll_later = undefined
      scroll_at = tab.now()
      sample({ _tag: 'Scroll', at: scroll_at, x: rounded(win.scrollX), y: rounded(win.scrollY) })
    }
    if (at - scroll_at >= SCROLL_MS) take()
    // The last place the page came to rest at, whatever the rate let by.
    else if (scroll_later === undefined) scroll_later = setTimeout(take, SCROLL_MS)
  }
  let pointer_at = 0
  const moved = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    const at = tab.now()
    if (at - pointer_at < POINTER_MS) return
    pointer_at = at
    sample({ _tag: 'Pointer', at, x: rounded(event.clientX), y: rounded(event.clientY) })
  }
  const pressed = (event: PointerEvent) =>
    sample({ _tag: 'Press', at: tab.now(), x: rounded(event.clientX), y: rounded(event.clientY) })
  let resize_later: ReturnType<typeof setTimeout> | undefined
  const sized = () => {
    if (resize_later !== undefined) clearTimeout(resize_later)
    resize_later = setTimeout(() => {
      resize_later = undefined
      sample({
        _tag: 'Viewport',
        at: tab.now(),
        width: win.innerWidth,
        height: win.innerHeight,
      })
    }, VIEWPORT_MS)
  }
  const shown = () => {
    const visible = doc.visibilityState !== 'hidden'
    sample({ _tag: 'Visibility', at: tab.now(), visible })
    if (visible) return
    // Hidden, maybe for good: what is gathered goes now, while the page can still send.
    encode_all()
    run(flush(true))
  }

  /**
   * A mark of the visit's story (v0.4.0): counted on the head, and sampled beside the log as a
   * `Story` — on a page that records, while the tab records.
   */
  const story_mark = (mark: TStoryMark, kept: boolean) => {
    if (done || is_private(tab.path())) return
    visit = { ...visit, head: { ...visit.head, story: story_counted(visit.head.story ?? STORY_NONE, mark) } }
    keep()
    if (kept) side.push({ _tag: 'Story', at: mark.at, mark })
  }
  let collector: TStoryCollector | null = null

  const listen = { capture: true, passive: true } as const
  yield* Effect.acquireRelease(
    Effect.sync(() => {
      at_page()
      sample({ _tag: 'Viewport', at: now, width: win.innerWidth, height: win.innerHeight })
      sample({ _tag: 'Scroll', at: now, x: rounded(win.scrollX), y: rounded(win.scrollY) })
      if (story.on)
        collector = collect_story({
          win,
          now: tab.now,
          path: tab.path,
          own: [`${base}/replay/`],
          unnamed: [mask.personal, mask.blocked].filter((selector) => selector !== '').join(', '),
          cut: story.cut,
          emit: story_mark,
        })
      win.addEventListener('scroll', scrolled, listen)
      win.addEventListener('pointermove', moved, listen)
      win.addEventListener('pointerdown', pressed, listen)
      win.addEventListener('resize', sized, listen)
      doc.addEventListener('visibilitychange', shown, listen)
    }),
    () =>
      Effect.sync(() => {
        collector?.stop()
        win.removeEventListener('scroll', scrolled, listen)
        win.removeEventListener('pointermove', moved, listen)
        win.removeEventListener('pointerdown', pressed, listen)
        win.removeEventListener('resize', sized, listen)
        doc.removeEventListener('visibilitychange', shown, listen)
        if (scroll_later !== undefined) clearTimeout(scroll_later)
        if (resize_later !== undefined) clearTimeout(resize_later)
        end(false)
      }),
  )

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
    pending: () => ({ frames: frames.length + waiting.length, side: side.length }),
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
export const recorded = <A, E, R>(
  effect: Effect.Effect<A, E, R>,
  options: TRecordOptions = {},
): Effect.Effect<A, E, R | Scope.Scope | HttpClient.HttpClient | TRecordSeams> =>
  Effect.flatMap(start_recording(options), (recording) =>
    effect.pipe(
      Effect.provideService(MessageLog.MessageLog, recording.log),
      Effect.provideService(ReplayIdentity, { told: recording.told }),
    ),
  )
