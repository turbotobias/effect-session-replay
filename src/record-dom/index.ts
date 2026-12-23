/**
 * The DOM recorder: a page that is not an Effect UI app recorded as it was
 * drawn (`./capture.ts`, on rrweb's wire), on the core's gate, visit,
 * transport and head.
 *
 * Its own chunk, which a product's page loads only for a tab that records
 * (`../gate`, and the product's own `ReplayShare`): a tab that is not
 * recorded fetches none of it. The recorder itself is plain code
 * (`./engine.ts`), which `record()` runs as it is; here it stands on Effect:
 * its clock, its Scope, the product's seams, each send its own span. No Schema,
 * no `HttpClient`: it sends with the browser's `fetch`.
 *
 * ## When it records
 *
 * The product's `ReplayShare` says which visit, if any: by default the
 * recorder's own, kept across the tab's pages (`sessionStorage`) and begun
 * again after half an hour away; or the product's own visit by its id (a
 * reader who ticked "share my visit"); or none, and what the tab holds is
 * dropped. It hears the product change its mind (`heard`). A tab the owner's
 * cookie marks `off`, and a page the product calls private, are not recorded.
 *
 * ## What it never sends
 *
 * - **What a reader types**: every field's value is stars (`./capture.ts`).
 * - **A reader's details**: inside the product's `personal` elements every
 *   letter is masked; anywhere else every email and every run of nine digits
 *   or more (`../domain/mask.ts`).
 * - **What the product leaves out**: its `blocked` elements and every frame
 *   are sent as their size alone, and a player draws them as hidden
 *   (`../player-dom`), a frame's page never (`left_out`).
 * - **What is drawn on a canvas**, unless the product names it (`canvas`): it
 *   cannot be masked. One inside a personal or a blocked element is never sent.
 * - **A key in a link**: the product's `cut` runs over each chunk's JSON as it
 *   is sent.
 * - **Of its story** (`../story`) only marks: our own script's error,
 *   a request's method, path with keys cut, status and time, a tap's place and
 *   the page's words of what was tapped — each a custom event (`story`), and
 *   counted on the head (`story`).
 * - **Anything, until a person's own touch** proves one is here — a press, a
 *   key, a wheel, a touch, a mouse moving, each `isTrusted`, which a script's
 *   events never are. Until then the page's events are held in the tab; past
 *   {@link HOLD_EVENTS} unproved, the recording stops and nothing was sent. A
 *   visit once proved stays so on its later pages.
 *
 * ## How it sends
 *
 * - a chunk {@link FLUSH_MS} after its first event, or at {@link FLUSH_EVENTS}
 *   events, gzipped, to `ReplayTransport`'s base, the head in its header, the
 *   product's tags on it (`ReplayTags`). Where nothing happens, nothing is timed;
 * - a mark every {@link ALIVE_MS} while the page is in view, so a reader who is
 *   only reading still shows as there;
 * - a chunk of a few words as it is, and one past {@link WORKER_CHARS} gzipped in a
 *   worker, where the product lets it (`worker`; `./pack.ts`);
 * - as the page is hidden or closed, what is left: as it is, when small (a
 *   closing page may not live to gzip it) — the Worker gzips it — else gzipped;
 *   either way a `keepalive` request, which the browser sends after the page
 *   is gone;
 * - a chunk's number is never used twice: a send that fails is not tried
 *   again, and the next chunk goes on.
 *
 * It stops at {@link MAX_MS} from the visit's start, and when the Worker
 * answers 410 (`ReplayOver`: the product says the visit is over).
 *
 * @see ../domain/mask.ts — what is masked
 * @see ../player-dom — how a console reads what it sent
 */
import * as Clock from 'effect/Clock'
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'

import { ReplayGate, ReplayMask, ReplayPages, ReplayShare, ReplayStory, ReplayTags, ReplayTransport } from '../seams'
import type { TShareNow } from '../seams/defaults'
import { ErrorReplayCapture } from './capture'
import { DOM_VISIT_KEY, record_dom, visit_next, visit_read, type TDomVisit, type TEngine, type TSent } from './engine'
import type { DomOptions } from './shapes'
import { from_page } from './tab'

export {
  ALIVE_MS,
  BEACON_CHARS,
  DOM_VISIT_KEY,
  FLUSH_EVENTS,
  FLUSH_MS,
  HOLD_EVENTS,
  MAX_MS,
  type TDomVisit,
} from './engine'

/**
 * A chunk that did not land: it could not be gzipped, nothing answered, or the Worker refused it. Its
 * address holds the visit's id and the chunk's number.
 */
// @effect-diagnostics-next-line preferSchemaTaggedError:off Schema is 14.9 kB gzipped of a guest's page; this chunk carries none (test/browser.test.ts)
export class ErrorReplayDomSend extends Data.TaggedError('ErrorReplayDomSend')<{
  readonly reason: 'gzip' | 'unreachable' | 'refused'
  readonly url: string
  /** What the Worker answered, refusing it. */
  readonly status?: number
  // effect-allow(no-unknown): whatever the browser threw, carried to the log and never read
  readonly cause?: unknown
}> {}

/** The visit a tab kept, read back: only what the recorder itself wrote ({@link visit_read}). */
export const visit_kept = (text: string | null): Option.Option<TDomVisit> => Option.fromUndefinedOr(visit_read(text))

/** The visit to record, by what the product says now and what the tab kept ({@link visit_next}). */
export const visit_for = (
  said: Exclude<TShareNow, { readonly _tag: 'Off' }>,
  kept: Option.Option<TDomVisit>,
  now: number,
  fresh: (id: string, started: number) => TDomVisit,
): Option.Option<TDomVisit> => Option.fromUndefinedOr(visit_next(said, Option.getOrUndefined(kept), now, fresh))

/** What a product says to its DOM recorder beside its seams (`DomOptions`). */
export type TDomOptions = typeof DomOptions.Type

/** What a recording gives its page: mostly a test's window on it. */
export type TDomRecording = Pick<TEngine, 'flush' | 'sync' | 'pending'> & {
  /** The visit being recorded, or none. */
  readonly visit: () => Option.Option<TDomVisit>
}

/** One chunk's send, its own span: what it carried, and what went wrong with it, said and no more. */
const sending = Effect.fn('replay.dom.send')(
  function* (send: () => Promise<TSent>) {
    const { url, bytes, leaving, failed } = yield* Effect.promise(send)
    yield* Effect.annotateCurrentSpan({ 'replay.bytes': bytes, 'replay.leaving': leaving })
    if (Predicate.isNotUndefined(failed)) return yield* new ErrorReplayDomSend({ url, ...failed })
  },
  Effect.catch((error) => Effect.logWarning('replay: a chunk was not sent', error)),
)

/**
 * Record this page, until the Scope closes (the page's life). Browser only:
 * it reads the tab's `window`, `document` and storage. Needs the product's
 * `ReplayTransport`, `ReplayPages` and `ReplayGate`; `ReplayShare`,
 * `ReplayMask` and `ReplayTags` are the core's unless the product gives its own.
 */
export const start_dom_recording = /* @__PURE__ */ Effect.fn('replay.dom.start')(function* (options: TDomOptions = {}) {
  const { run, later } = yield* from_page()
  const { base } = yield* ReplayTransport
  const pages = yield* ReplayPages
  const gate = yield* ReplayGate
  const share = yield* ReplayShare
  const mask = yield* ReplayMask
  const tags = yield* ReplayTags
  const story = yield* ReplayStory
  const clock = yield* Clock.Clock
  const recorder = yield* Effect.acquireRelease(
    Effect.sync(() =>
      record_dom({
        base,
        here: pages.here,
        private: pages.private,
        cookie: gate.cookie,
        share,
        mask,
        canvas: options.canvas ?? '',
        tags: tags.now,
        story,
        build: options.build ?? '',
        visit_key: options.visit_key ?? DOM_VISIT_KEY,
        now: options.now ?? (() => clock.currentTimeMillisUnsafe()),
        later,
        worker: options.worker ?? false,
        // @effect-diagnostics-next-line globalFetch:off HttpClient is 20 kB gzipped of a guest's page (scripts/cost.mjs --payload); each send has its own span
        fetch: options.fetch ?? ((input, init) => fetch(input, init)),
        person: options.person ?? ((event) => event.isTrusted),
        touched: options.touched ?? (() => false),
        sending: (send) => void run(sending(send)),
        not_captured: (why) => void run(Effect.logWarning('replay: this page is not recorded', new ErrorReplayCapture(why))),
        missed: (cause) => void run(Effect.logWarning('replay: a change was not recorded', cause)),
      }),
    ),
    // What is unsent goes, and nothing begins after.
    ({ stop }) => Effect.sync(stop),
  )
  return {
    flush: recorder.flush,
    sync: recorder.sync,
    visit: () => Option.fromUndefinedOr(recorder.visit()),
    pending: recorder.pending,
  } satisfies TDomRecording
})

/** The seams the DOM recorder needs a product to give. */
export type TDomSeams = ReplayTransport | ReplayPages | ReplayGate

/**
 * Record this page for as long as it lives: what a product's recorder chunk
 * runs, its seams provided. Never fails; a page that cannot be recorded is not.
 */
export const record_page = /* @__PURE__ */ Effect.fn('replay.dom.page')(function* (options: TDomOptions = {}) {
  return yield* start_dom_recording(options).pipe(Effect.andThen(Effect.never), Effect.scoped)
})
