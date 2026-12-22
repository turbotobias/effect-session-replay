/**
 * The DOM recorder: a page that is not an Effect UI app recorded as it was
 * drawn (`./capture.ts`, on rrweb's wire), on the core's gate, visit,
 * transport and head.
 *
 * Its own chunk, which a product's page loads only for a tab that records
 * (`../gate`, and the product's own `ReplayShare`): a tab that is not
 * recorded fetches none of it. It carries Effect's core and nothing more of
 * it — no Schema, no `HttpClient`: it sends with the browser's `fetch`, each
 * send its own span.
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
 * - a chunk every {@link FLUSH_MS} while something happens, or at
 *   {@link FLUSH_EVENTS} events, gzipped, to `ReplayTransport`'s base, the head
 *   in its header, the product's tags on it (`ReplayTags`);
 * - a mark every {@link ALIVE_MS} while the page is in view, so a reader who is
 *   only reading still shows as there;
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
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Scope from 'effect/Scope'

import { ALIVE_TAG, STORY_TAG, left_out, type TDomEvent } from '../domain/dom'
import {
  BUILD_KEPT,
  HEAD_HEADER,
  PAGES_NAMED,
  PATH_KEPT,
  REPLAY_ID,
  RRWEB_FORMAT,
  VISIT_GAP_MS,
  clip,
  head_header,
  head_opened,
  referrer_of,
  tags_of,
} from '../domain/plain'
import { choice_in } from '../gate'
import {
  ReplayGate,
  ReplayMask,
  ReplayPages,
  ReplayShare,
  ReplayStory,
  ReplayTags,
  ReplayTransport,
  chunk_path,
  type TShareNow,
} from '../seams'
import { collecting_story } from '../story/collect'
import { STORY_NONE, story_counted, summary_of, type TStoryMark } from '../story/mark'
import { capture, type TCustomPayload } from './capture'
import type { DomChunk, DomOptions, DomVisit } from './shapes'
import { every, from_page, gzipped, hearing, kept_in, new_id, selectors, store_in } from './tab'

/** How often what the page did is sent, while it does something. */
export const FLUSH_MS = 2_500

/** How many events go in one chunk at most: a busy page sends sooner. */
export const FLUSH_EVENTS = 400

/** How often a still page in view says it is still there. */
export const ALIVE_MS = 15_000

/** How long a visit is recorded at most, from its start. */
export const MAX_MS = 2 * 60 * 60 * 1000

/** Events held while no person has been seen; past it, the recording stops, nothing sent. */
export const HOLD_EVENTS = 4_000

/** A last chunk sent as it is, ungzipped, when it is this many characters or fewer. */
export const BEACON_CHARS = 60_000

/** A body the browser still sends while the page is going away (`keepalive`). */
const KEEPALIVE_BYTES = 60 * 1024

/** Where the tab keeps the visit it records between pages (`sessionStorage`), unless the product names another key. */
export const DOM_VISIT_KEY = 'effect-session-replay-dom-visit'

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

/* ── The visit ───────────────────────────────────────────────────────────── */

/** The visit the tab records, as it keeps it between pages (`DomVisit`). */
export type TDomVisit = typeof DomVisit.Type

/** One chunk ready to go: where, its head's header, its events as JSON (`DomChunk`). */
type TDomChunk = typeof DomChunk.Type

/**
 * What the tab keeps, and what it sends, as JSON; and what it kept, read back field by field
 * ({@link visit_kept}), as a Schema would.
 */
const as_json = (value: TDomVisit | ReadonlyArray<TDomEvent>): string =>
  // @effect-diagnostics-next-line globalJson:off Schema.fromJsonString is 14.9 kB gzipped of a guest's page; this chunk carries no Schema (test/browser.test.ts)
  JSON.stringify(value)
// @effect-diagnostics-next-line globalJson:off as above; every field read of it is checked
const parsed = Option.liftThrowable((json: string) => JSON.parse(json))

/** A field of what the tab kept, whatever it is: nothing where it is no object, or has no such field. */
const field_in = <A>(value: A, key: string) =>
  Predicate.hasProperty(value, key) ? Option.some(value[key]) : Option.none()

/** A number a stored visit says, if it is a count: whole, and not below nought. */
const count_in = <A>(value: A, key: string): Option.Option<number> =>
  field_in(value, key).pipe(
    Option.filter(Predicate.isNumber),
    Option.filter((said) => Number.isInteger(said) && said >= 0),
  )

const text_in = <A>(value: A, key: string): Option.Option<string> => Option.filter(field_in(value, key), Predicate.isString)

/** The visit in what the tab kept: an id, a count of chunks, a start and an end, in the DOM recorder's format. */
const visit_in = <A>(kept: A): Option.Option<TDomVisit> => {
  const head = Option.getOrUndefined(field_in(kept, 'head'))
  const count = (key: string) => Option.getOrElse(count_in(head, key), () => 0)
  const text = (key: string, most: number) => clip(Option.getOrElse(text_in(head, key), () => ''), most)
  const pages = Option.getOrUndefined(field_in(head, 'pages'))
  const story = field_in(head, 'story').pipe(Option.getOrUndefined, summary_of)
  return Option.all({
    id: Option.filter(text_in(kept, 'id'), (id) => REPLAY_ID.test(id)),
    seq: count_in(kept, 'seq'),
    started: count_in(head, 'started'),
    last: count_in(head, 'last'),
    format: Option.filter(text_in(head, 'format'), (format) => format === RRWEB_FORMAT),
  }).pipe(
    Option.map(({ id, seq, started, last }) => ({
      id,
      seq,
      proved: Option.exists(field_in(kept, 'proved'), (proved) => proved === true),
      head: {
        started,
        last,
        pages: Arr.isArray(pages) ? Arr.take(Arr.filter(pages, Predicate.isString), PAGES_NAMED) : [],
        opened: count('opened'),
        events: count('events'),
        bytes: count('bytes'),
        width: count('width'),
        height: count('height'),
        signed_in: false,
        referrer: text('referrer', PATH_KEPT),
        format: RRWEB_FORMAT,
        build: text('build', BUILD_KEPT),
        ...(Predicate.isUndefined(story) ? {} : { story }),
      },
    })),
  )
}

/**
 * The visit a tab kept, read back: only what the recorder itself wrote, and a
 * head rebuilt from it field by field, so what another script left in the
 * tab's storage never reaches a head.
 */
export const visit_kept = (text: string | null): Option.Option<TDomVisit> =>
  Option.fromNullOr(text).pipe(Option.flatMap(parsed), Option.flatMap(visit_in))

/**
 * The visit to record, by what the product says now and what the tab kept:
 * its own, kept unless half an hour has passed; the product's, kept while it
 * is the same; none past {@link MAX_MS} from its start, or for an id that is
 * not one.
 */
export const visit_for = (
  said: Exclude<TShareNow, { readonly _tag: 'Off' }>,
  kept: Option.Option<TDomVisit>,
  now: number,
  fresh: (id: string, started: number) => TDomVisit,
): Option.Option<TDomVisit> => {
  const visit =
    said._tag === 'Own'
      ? Option.filter(kept, (one) => now - one.head.last < VISIT_GAP_MS).pipe(Option.orElseSome(() => fresh(new_id(), now)))
      : REPLAY_ID.test(said.id)
        ? Option.filter(kept, (one) => one.id === said.id).pipe(Option.orElseSome(() => fresh(said.id, said.started)))
        : Option.none()
  return Option.filter(visit, (one) => now - one.head.started <= MAX_MS)
}

/** Does what the product says now still name this visit? */
const names = (said: TShareNow, visit: TDomVisit): boolean => {
  switch (said._tag) {
    case 'Off':
      return false
    case 'Own':
      return true
    case 'Shared':
      return said.id === visit.id
  }
}

/* ── The recorder ────────────────────────────────────────────────────────── */

/** What a product says to its DOM recorder beside its seams (`DomOptions`). */
export type TDomOptions = typeof DomOptions.Type

/** What a recording gives its page: mostly a test's window on it. */
export type TDomRecording = {
  /** Send what is gathered now: what the timer and a hidden page do. */
  readonly flush: (leaving: boolean) => void
  /** Ask the product again which visit to record (`ReplayShare`): what `heard` does. */
  readonly sync: () => void
  /** The visit being recorded, or none. */
  readonly visit: () => Option.Option<TDomVisit>
  /** Events gathered and not sent. */
  readonly pending: () => number
}

/** One visit being recorded on this page. */
type TCurrent = {
  visit: TDomVisit
  events: Array<TDomEvent>
  over: boolean
  /** Its capture stopped: the capture's Scope closed. */
  readonly stop: () => void
  /** A custom event into this visit's recording: none before its picture is taken. */
  custom: (tag: string, payload: TCustomPayload) => void
}

/**
 * Record this page, until the Scope closes (the page's life). Browser only:
 * it reads the tab's `window`, `document` and storage. Needs the product's
 * `ReplayTransport`, `ReplayPages` and `ReplayGate`; `ReplayShare`,
 * `ReplayMask` and `ReplayTags` are the core's unless the product gives its own.
 */
export const start_dom_recording = /* @__PURE__ */ Effect.fn('replay.dom.start')(function* (options: TDomOptions = {}) {
  const { run } = yield* from_page()
  const { base } = yield* ReplayTransport
  const pages = yield* ReplayPages
  const gate = yield* ReplayGate
  const share = yield* ReplayShare
  const mask = yield* ReplayMask
  const tags = yield* ReplayTags
  const story = yield* ReplayStory
  const clock = yield* Clock.Clock
  const now = options.now ?? (() => clock.currentTimeMillisUnsafe())
  // @effect-diagnostics-next-line globalFetch:off HttpClient is 20 kB gzipped of a guest's page (scripts/cost.mjs --payload); each send has its own span
  const send_with = options.fetch ?? ((input: string, init: RequestInit) => fetch(input, init))
  const person = options.person ?? ((event: Event) => event.isTrusted)
  const key = options.visit_key ?? DOM_VISIT_KEY
  const build = clip(options.build ?? '', BUILD_KEPT)

  const keep = (visit: TDomVisit) => store_in(window, key, as_json(visit))
  const fresh = (id: string, started: number): TDomVisit => ({
    id,
    seq: 0,
    proved: false,
    head: {
      started,
      last: started,
      pages: [],
      opened: 0,
      events: 0,
      bytes: 0,
      width: innerWidth,
      height: innerHeight,
      signed_in: false,
      referrer: referrer_of(document.referrer, location.host),
      format: RRWEB_FORMAT,
      build,
    },
  })

  /** What changes as the page is recorded, in one place. */
  const state = {
    /** The visit this page records now, if any. */
    current: Option.none<TCurrent>(),
    /** Recording has ended for this page: the Scope closed. */
    closed: false,
  }

  /** The visit with what it is now: its page named, its size, its tags. */
  const updated = (visit: TDomVisit, events: number, last: number): TDomVisit => {
    const { tags: _, ...head } = head_opened(visit.head, pages.here())
    const said = tags_of(tags.now())
    return {
      ...visit,
      head: {
        ...head,
        last: Math.max(head.last, last),
        events: head.events + events,
        width: innerWidth,
        height: innerHeight,
        ...(Predicate.isUndefined(said) ? {} : { tags: said }),
      },
    }
  }

  /** What `was` gathered, taken as one chunk to go — or nothing, and why it is kept or dropped. */
  const take = (was: TCurrent): Option.Option<TDomChunk> => {
    if (was.over || was.events.length === 0) return Option.none()
    // Unshared in this tab, or another visit began: this one is not sent to.
    if (!names(share.now(), was.visit)) {
      stop(false)
      return Option.none()
    }
    // No person seen yet: held, and dropped if none ever is.
    if (!was.visit.proved) {
      if (was.events.length > HOLD_EVENTS) stop(false)
      return Option.none()
    }
    const events = was.events
    was.events = []
    const seq = was.visit.seq
    const visit = updated(was.visit, events.length, events.at(-1)?.timestamp ?? now())
    was.visit = { ...visit, seq: seq + 1 }
    keep(was.visit)
    return Option.some({
      url: chunk_path(base, visit.id, seq),
      head: head_header(visit.head),
      body: mask.cut(as_json(events)),
    })
  }

  /**
   * A chunk as it goes: gzipped, but as it is when it is a closing page's and small (the page may not
   * live to gzip it). Small in bytes, as the browser counts a page going away's sends: a Thai letter
   * is three, so 60,000 of them were 180 KB, refused, and the visit's end lost.
   */
  const packed = Effect.fnUntraced(function* (chunk: TDomChunk, leaving: boolean) {
    if (leaving && chunk.body.length <= BEACON_CHARS) {
      const bytes = new TextEncoder().encode(chunk.body).byteLength
      if (bytes <= KEEPALIVE_BYTES) return { body: chunk.body, bytes, type: 'application/json' }
    }
    const body = yield* Effect.tryPromise({
      try: () => gzipped(chunk.body),
      catch: (cause) => new ErrorReplayDomSend({ reason: 'gzip', url: chunk.url, cause }),
    })
    return { body, bytes: body.byteLength, type: 'application/octet-stream' }
  })

  /**
   * One chunk, sent: `keepalive` when the page is going and it is small enough. A 410 is the visit
   * over, and recording it stops.
   */
  const send = Effect.fn('replay.dom.send')(
    function* (was: TCurrent, chunk: TDomChunk, leaving: boolean) {
      const { body, bytes, type } = yield* packed(chunk, leaving)
      yield* Effect.annotateCurrentSpan({ 'replay.bytes': bytes, 'replay.leaving': leaving })
      if (!Predicate.isString(body)) {
        was.visit = { ...was.visit, head: { ...was.visit.head, bytes: was.visit.head.bytes + bytes } }
        keep(was.visit)
      }
      const { status } = yield* Effect.tryPromise({
        try: () =>
          send_with(chunk.url, {
            method: 'POST',
            body,
            headers: { [HEAD_HEADER]: chunk.head, 'content-type': type },
            keepalive: leaving && bytes <= KEEPALIVE_BYTES,
          }),
        catch: (cause) => new ErrorReplayDomSend({ reason: 'unreachable', url: chunk.url, cause }),
      })
      if (status === 410) {
        was.over = true
        if (Option.exists(state.current, (one) => one === was)) stop(false)
        return
      }
      if (status < 200 || status >= 300) return yield* new ErrorReplayDomSend({ reason: 'refused', url: chunk.url, status })
    },
    Effect.catch((error) => Effect.logWarning('replay: a chunk was not sent', error)),
  )

  /** Send what is gathered: started before this returns, so a closing page's last chunk is on its way before the page is gone. */
  const flush = (leaving: boolean): void => {
    if (Option.isNone(state.current)) return
    const was = state.current.value
    const chunk = take(was)
    if (Option.isSome(chunk)) run(send(was, chunk.value, leaving))
  }

  /** Stop recording this visit; with `last`, what is unsent goes first. */
  function stop(last: boolean): void {
    if (Option.isNone(state.current)) return
    const was = state.current.value
    if (last) flush(true)
    state.current = Option.none()
    was.over = true
    was.stop()
  }

  /** Start recording `visit` on this page: its capture in a Scope of its own, which stopping it closes. */
  const begin = Effect.fnUntraced(function* (visit: TDomVisit) {
    const scope = yield* Scope.make()
    const started: TCurrent = {
      visit,
      events: [],
      over: false,
      stop: () => void run(Scope.close(scope, Exit.void)),
      custom: () => {},
    }
    state.current = Option.some(started)
    keep(visit)
    const parts = left_out()
    yield* capture({
      emit: (recorded) => {
        if (started.over) return
        const event = parts.kept(recorded)
        if (Predicate.isUndefined(event)) return
        started.events.push(event)
        if (event.timestamp - started.visit.head.started > MAX_MS) stop(true)
        else if (started.events.length >= FLUSH_EVENTS) flush(false)
      },
      personal: mask.personal,
      blocked: mask.blocked,
      now,
    }).pipe(
      Scope.provide(scope),
      Effect.map(({ custom }) => {
        started.custom = custom
      }),
      Effect.catch((error) => {
        state.current = Option.none()
        return Effect.logWarning('replay: this page is not recorded', error)
      }),
    )
  })

  /** Ask the product which visit to record, and record it: what it says now, against what is recorded. */
  const synced = Effect.suspend(() => {
    if (state.closed) return Effect.void
    const said = share.now()
    if (said._tag === 'Off' || choice_in(document.cookie, gate.cookie) === 'off' || pages.private.test(pages.here())) {
      stop(false)
      return Effect.void
    }
    if (Option.exists(state.current, (was) => names(said, was.visit))) return Effect.void
    const visit = visit_for(said, Option.flatMap(kept_in(window, key), visit_kept), now(), fresh)
    stop(false)
    return Option.isSome(visit) && Predicate.isFunction(globalThis.CompressionStream) ? begin(visit.value) : Effect.void
  })
  /** The same, asked from outside: the product changed its mind (`heard`), or a test asks. */
  const sync = () => void run(synced)

  /**
   * A mark of the visit's story: counted on the visit's head, and kept as a custom
   * event while this page records it. A mark on a page that records nothing is dropped.
   */
  const story_mark = (mark: TStoryMark, kept: boolean) => {
    if (Option.isNone(state.current) || state.current.value.over) return
    const was = state.current.value
    was.visit = {
      ...was.visit,
      head: { ...was.visit.head, story: story_counted(was.visit.head.story ?? STORY_NONE, mark) },
    }
    keep(was.visit)
    if (kept) was.custom(STORY_TAG, mark)
  }

  /** A person's own input: the visit is theirs from now on, and what was held goes. */
  const proved = (event: Event) => {
    if (Option.isNone(state.current)) return
    const was = state.current.value
    if (was.visit.proved || !person(event)) return
    if (event instanceof PointerEvent && event.type === 'pointermove' && event.pointerType !== 'mouse') return
    was.visit = { ...was.visit, proved: true }
    keep(was.visit)
    flush(false)
  }
  const hidden = () => {
    if (document.visibilityState === 'hidden') flush(true)
  }
  const leaving = () => flush(true)
  /** A still page in view says it is still there. */
  const alive = () => {
    if (Option.isSome(state.current) && document.visibilityState === 'visible') state.current.value.custom(ALIVE_TAG, {})
  }

  // As the Scope closes, last: what is unsent goes, and nothing begins after.
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      stop(true)
      state.closed = true
    }),
  )
  yield* synced
  if (story.on)
    yield* collecting_story({
      win: window,
      now,
      path: pages.here,
      own: [`${base}/replay/`],
      unnamed: selectors([mask.personal, mask.blocked]),
      cut: story.cut,
      trusted: person,
      emit: story_mark,
    })
  yield* Effect.acquireRelease(
    Effect.sync(() => share.heard(sync)),
    (unheard) => Effect.sync(unheard),
  )
  yield* every(FLUSH_MS, Effect.sync(() => flush(false)))
  yield* every(ALIVE_MS, Effect.sync(alive))
  yield* hearing((listen) => {
    listen(window, ['pointerdown', 'pointermove', 'touchstart', 'keydown', 'wheel'], proved, { capture: true, passive: true })
    listen(document, 'visibilitychange', hidden)
    listen(window, 'pagehide', leaving)
  })

  return {
    flush,
    sync,
    visit: () => Option.map(state.current, (was) => was.visit),
    pending: () => Option.match(state.current, { onNone: () => 0, onSome: (was) => was.events.length }),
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
