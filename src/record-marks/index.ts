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
 *   moves, sends a chunk five seconds after its first mark (sooner if it
 *   grows), gzipped, and a closing page's last small chunk as it is, by
 *   beacon; a page where nothing happens runs nothing. It records at most
 *   30 minutes and `MARKS_MAX_CHUNKS` chunks.
 *
 * The recorder itself is `./engine.ts`, with no Effect in it: a page with no
 * Effect of its own runs it with `record_marks()` of `effect-session-replay`
 * (`../browser`), a sixth of the bytes. This is its Effect: Effect's clock, a
 * span for each chunk sent, the product's `HttpClient`.
 *
 * The seams it reads: `ReplayTransport` (where it sends), `ReplayPages` (where
 * the tab is, the pages it keeps nothing on), `ReplayMarksBlocks` and `ReplayMarksTags`
 * (what the product says of its pages and its reader), and the product's
 * `HttpClient`.
 *
 * @see ../marks — what it writes
 * @see ../server-marks — where it goes
 */
import * as Clock from 'effect/Clock'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
import * as Scope from 'effect/Scope'
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http'

import { browser_tab, from_page, gzipped, hearing, idle_moment, is_tab, type TTab } from '../record-dom/tab'
import { ReplayMarksBlocks, ReplayMarksTags, ReplayPages, ReplayStory, ReplayTransport } from '../seams'
import { BEACON_CHARS, IDLE_MS, MARKS_VISIT_KEY, mark_page, type TMarksChunk, type TMarksRecording } from './engine'

export { describe_client } from './client'
export { MARKS_FLUSH_MS, MARKS_VISIT_KEY, NEW_VISIT_MS, type TMarksRecording } from './engine'
export type { TMarksVisit } from './kept'
export { MarksVisit } from './shapes'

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

const NOT_RECORDING: TMarksRecording = { id: () => null, pending: () => 0, flush: () => {}, stop: () => {} }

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
  function* (tab: TMarksTab, { visit, seq, url, json, leaving }: TMarksChunk) {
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
  /** The recording's own Scope: what waits in it, until `stop`. */
  const scope = yield* Scope.make()
  const { run, later } = yield* Scope.provide(scope)(from_page<HttpClient.HttpClient>())
  const recording = yield* Effect.sync(() =>
    mark_page({
      win: tab.window,
      doc: tab.document,
      now: tab.now,
      here: tab.path,
      private: pages.private,
      base,
      visit_key: options.visit_key ?? MARKS_VISIT_KEY,
      blocks,
      tags,
      story,
      later,
      // Started at once, so a closing page's beacon goes before the page does, and a chunk goes on after `stop`.
      send: (chunk) => run(send(tab, chunk)),
      stopped: () => run(Scope.close(scope, Exit.void)),
    }),
  )
  if (Predicate.isString(recording)) {
    yield* Effect.annotateCurrentSpan({ [`replay.${recording}`]: true })
    return NOT_RECORDING
  }
  yield* Effect.annotateCurrentSpan({ 'replay.visit': recording.id() ?? '' })
  return recording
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
