/**
 * The DOM recorder (v0.2.0): a page that is not an Effect UI app recorded as
 * rrweb's events (`@rrweb/record`, an exact, optional peer), on the core's
 * gate, visit, transport and head — what Keawloon's shared visits proved
 * (2026-11-06 to 2026-12-05), made every product's.
 *
 * Its own chunk, which a product's page loads only for a tab that records
 * (`../gate`, and the product's own `ReplayShare`): a tab that is not
 * recorded never fetches rrweb. It carries Effect's core and nothing more of
 * it — no Schema, no `HttpClient`: it sends with the browser's `fetch`, each
 * send its own span, so it costs a page about 14 kB gzipped beside rrweb's 23
 * (measured in Keawloon's bundle, 2026-12-05).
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
 * - **What a reader types**: every field is masked by rrweb (`maskAllInputs`).
 * - **A reader's details**: inside the product's `personal` elements every
 *   letter is masked; anywhere else every email and every run of nine digits
 *   or more (`../domain/mask.ts`).
 * - **What the product leaves out**: its `blocked` elements and every frame
 *   are sent as their size alone, and a player draws them as hidden
 *   (`../player-dom`). Nor a frame's page: rrweb records a blocked frame's
 *   document once it loads, and that is dropped here with everything after it
 *   inside the frame (`left_out`, v0.3.3).
 * - **A key in a link**: the product's `cut` runs over each chunk's JSON as it
 *   is sent.
 * - **Of its story** (v0.4.0, `../story`) only marks: our own script's error,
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
import { record } from '@rrweb/record'
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'

import { ALIVE_TAG, STORY_TAG, left_out, type TDomEvent } from '../domain/dom'
import { masked_text } from '../domain/mask'
import {
  BUILD_KEPT,
  HEAD_HEADER,
  REPLAY_ID,
  RRWEB_FORMAT,
  VISIT_GAP_MS,
  clip,
  head_header,
  head_opened,
  referrer_of,
  tags_of,
} from '../domain/plain'
import type { TReplayHead } from '../domain/shape'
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
import { collect_story } from '../story/collect'
import { STORY_NONE, story_counted, summary_of, type TStoryMark } from '../story/mark'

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
export const DOM_VISIT_KEY = 'replay-core-dom-visit'

/** How rrweb samples what moves: the mouse, the scroll, media, a field typed in. */
const SAMPLING = { mousemove: 50, scroll: 150, media: 800, input: 'last' } as const

/**
 * A send that did not land: the Worker refused it, or did not answer. A `Data` error, not a
 * Schema one: this chunk carries no Schema (a guest's page pays for every kilobyte).
 */
export class ErrorReplayDomSend extends Data.TaggedError('ErrorReplayDomSend')<{
  readonly reason: 'gzip' | 'unreachable'
}> {}

/* ── The visit ───────────────────────────────────────────────────────────── */

/** The visit the tab records, as it keeps it between pages. */
export type TDomVisit = {
  readonly id: string
  /** The next chunk's number. */
  readonly seq: number
  /** A person's own touch was seen on it. */
  readonly proved: boolean
  readonly head: TReplayHead
}

/** A number a stored visit says, if it is one. */
const count_in = (value: unknown, key: string): number | undefined => {
  const said: unknown = typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined
  return typeof said === 'number' && Number.isInteger(said) && said >= 0 ? said : undefined
}

const text_in = (value: unknown, key: string): string | undefined => {
  const said: unknown = typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined
  return typeof said === 'string' ? said : undefined
}

/**
 * The visit a tab kept, read back: only what the recorder itself wrote, and a
 * head rebuilt from it field by field, so what another script left in the
 * tab's storage never reaches a head.
 */
export const visit_kept = (text: string | null): Option.Option<TDomVisit> => {
  if (text === null) return Option.none()
  const parsed = Option.liftThrowable((json: string): unknown => JSON.parse(json))(text)
  if (Option.isNone(parsed)) return Option.none()
  const kept = parsed.value
  const head: unknown = typeof kept === 'object' && kept !== null ? Reflect.get(kept, 'head') : undefined
  const id = text_in(kept, 'id')
  const seq = count_in(kept, 'seq')
  const started = count_in(head, 'started')
  const last = count_in(head, 'last')
  const pages: unknown = typeof head === 'object' && head !== null ? Reflect.get(head, 'pages') : undefined
  if (id === undefined || !REPLAY_ID.test(id) || seq === undefined || started === undefined || last === undefined)
    return Option.none()
  if (text_in(head, 'format') !== RRWEB_FORMAT) return Option.none()
  const story = summary_of(typeof head === 'object' && head !== null ? Reflect.get(head, 'story') : undefined)
  return Option.some({
    id,
    seq,
    proved: typeof kept === 'object' && kept !== null && Reflect.get(kept, 'proved') === true,
    head: {
      started,
      last,
      pages: Array.isArray(pages) ? pages.filter((page): page is string => typeof page === 'string').slice(0, 12) : [],
      opened: count_in(head, 'opened') ?? 0,
      events: count_in(head, 'events') ?? 0,
      bytes: count_in(head, 'bytes') ?? 0,
      width: count_in(head, 'width') ?? 0,
      height: count_in(head, 'height') ?? 0,
      signed_in: false,
      referrer: clip(text_in(head, 'referrer') ?? '', 80),
      format: RRWEB_FORMAT,
      build: clip(text_in(head, 'build') ?? '', BUILD_KEPT),
      ...(story === undefined ? {} : { story }),
    },
  })
}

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
      ? Option.isSome(kept) && now - kept.value.head.last < VISIT_GAP_MS
        ? kept.value
        : fresh(crypto.randomUUID().replaceAll('-', ''), now)
      : !REPLAY_ID.test(said.id)
        ? undefined
        : Option.isSome(kept) && kept.value.id === said.id
          ? kept.value
          : fresh(said.id, said.started)
  return visit === undefined || now - visit.head.started > MAX_MS ? Option.none() : Option.some(visit)
}

/* ── The recorder ────────────────────────────────────────────────────────── */

/** What a product says to its DOM recorder beside its seams. */
export type TDomOptions = {
  /** The build the page runs, said on the head. */
  readonly build?: string
  /** Where the tab keeps its visit between pages: {@link DOM_VISIT_KEY} by default. */
  readonly visit_key?: string
  /** What the tab sends with: the browser's `fetch`; a test's own. */
  readonly fetch?: (input: string, init: RequestInit) => Promise<Response>
  /** Is this input a person's own? The browser's `isTrusted`; a test says so for its own. */
  readonly person?: (event: Event) => boolean
  /** The clock: `Date.now`; a test's own. */
  readonly now?: () => number
}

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

/** The events rrweb hands over, as the recorder holds them: what the core reads of one. */
type TEvent = TDomEvent

/** One visit being recorded on this page. */
type TCurrent = {
  visit: TDomVisit
  events: Array<TEvent>
  over: boolean
  stop: () => void
}

/** One chunk ready to go: its number, its head and its body as JSON. */
type TOutgoing = {
  readonly current: TCurrent
  readonly url: string
  readonly head: string
  readonly body: string
}

/**
 * Record this page, until the Scope closes (the page's life). Browser only:
 * it reads the tab's `window`, `document` and storage. Needs the product's
 * `ReplayTransport`, `ReplayPages` and `ReplayGate`; `ReplayShare`,
 * `ReplayMask` and `ReplayTags` are the core's unless the product gives its own.
 */
export const start_dom_recording = /* @__PURE__ */ Effect.fn('replay.dom.start')(function* (options: TDomOptions = {}) {
  const context = yield* Effect.context<never>()
  const run = Effect.runForkWith(context)
  const run_now = Effect.runSyncWith(context)
  const { base } = yield* ReplayTransport
  const pages = yield* ReplayPages
  const gate = yield* ReplayGate
  const share = yield* ReplayShare
  const mask = yield* ReplayMask
  const tags = yield* ReplayTags
  const story = yield* ReplayStory
  const now = options.now ?? (() => Date.now())
  const send_with = options.fetch ?? ((input: string, init: RequestInit) => fetch(input, init))
  const person = options.person ?? ((event: Event) => event.isTrusted)
  const key = options.visit_key ?? DOM_VISIT_KEY
  const build = clip(options.build ?? '', BUILD_KEPT)

  const read_kept = () => Option.flatMap(Option.liftThrowable(() => sessionStorage.getItem(key))(), visit_kept)
  const keep = (visit: TDomVisit) => void Option.liftThrowable(() => sessionStorage.setItem(key, JSON.stringify(visit)))()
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

  let current: TCurrent | null = null
  /** Recording has ended for this page: the Scope closed. */
  let closed = false

  /** The visit the product names now, by id; none when it says none. */
  const named = (): string | null => {
    const said = share.now()
    return said._tag === 'Off' ? null : said._tag === 'Shared' ? said.id : (current?.visit.id ?? null)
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
        ...(said === undefined ? {} : { tags: said }),
      },
    }
  }

  /** What is gathered, taken as one chunk to go — or nothing, and why it is kept or dropped. */
  const take = (): TOutgoing | null => {
    const was = current
    if (was === null || was.over || was.events.length === 0) return null
    // Unshared in this tab, or another visit began: this one is not sent to.
    if (named() !== was.visit.id) {
      stop(false)
      return null
    }
    // No person seen yet: held, and dropped if none ever is.
    if (!was.visit.proved) {
      if (was.events.length > HOLD_EVENTS) stop(false)
      return null
    }
    const events = was.events
    was.events = []
    const seq = was.visit.seq
    const visit = updated(was.visit, events.length, events.at(-1)?.timestamp ?? now())
    was.visit = { ...visit, seq: seq + 1 }
    keep(was.visit)
    return {
      current: was,
      url: chunk_path(base, visit.id, seq),
      head: head_header(visit.head),
      body: mask.cut(JSON.stringify(events)),
    }
  }

  /** The Worker's answer: 410 is the visit over, and recording it stops. */
  const answered = (out: TOutgoing, status: number) => {
    if (status === 410) {
      out.current.over = true
      if (current === out.current) stop(false)
    }
    return status >= 200 && status < 300 ? Effect.void : Effect.logWarning(`replay: a chunk was answered ${status}`)
  }

  /** A last chunk as it is, now, before the page goes: the request starts before this returns. */
  const beacon = Effect.fn('replay.dom.beacon')(function* (out: TOutgoing) {
    yield* Effect.annotateCurrentSpan({ 'replay.chars': out.body.length })
    return yield* Effect.sync(() =>
      send_with(out.url, {
        method: 'POST',
        body: out.body,
        headers: { [HEAD_HEADER]: out.head, 'content-type': 'application/json' },
        keepalive: true,
      }),
    )
  })

  /** What a request started now answers, once it does. */
  const heard_back = Effect.fn('replay.dom.answer')(function* (out: TOutgoing, request: Promise<Response>) {
    const response = yield* Effect.tryPromise({
      try: () => request,
      catch: () => new ErrorReplayDomSend({ reason: 'unreachable' }),
    })
    yield* answered(out, response.status)
  }, Effect.catch((error) => Effect.logWarning('replay: a chunk was not sent', error)))

  /** A chunk gzipped and sent: `keepalive` when the page is going and it is small enough. */
  const send = Effect.fn('replay.dom.send')(
    function* (out: TOutgoing, leaving: boolean) {
      const zipped = yield* Effect.tryPromise({
        try: () => new Response(new Blob([out.body]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(),
        catch: () => new ErrorReplayDomSend({ reason: 'gzip' }),
      })
      yield* Effect.annotateCurrentSpan({ 'replay.bytes': zipped.byteLength })
      const sent = out.current.visit
      out.current.visit = { ...sent, head: { ...sent.head, bytes: sent.head.bytes + zipped.byteLength } }
      keep(out.current.visit)
      const response = yield* Effect.tryPromise({
        try: () =>
          send_with(out.url, {
            method: 'POST',
            body: zipped,
            headers: { [HEAD_HEADER]: out.head, 'content-type': 'application/octet-stream' },
            keepalive: leaving && zipped.byteLength <= KEEPALIVE_BYTES,
          }),
        catch: () => new ErrorReplayDomSend({ reason: 'unreachable' }),
      })
      yield* answered(out, response.status)
    },
    Effect.catch((error) => Effect.logWarning('replay: a chunk was not sent', error)),
  )

  /** Send what is gathered: a closing page's small last chunk at once, as it is; the rest gzipped. */
  const flush = (leaving: boolean): void => {
    const out = take()
    if (out === null) return
    if (leaving && out.body.length <= BEACON_CHARS) run(heard_back(out, run_now(beacon(out))))
    else run(send(out, leaving))
  }

  /** Stop recording this visit; with `last`, what is unsent goes first. */
  function stop(last: boolean): void {
    const was = current
    if (was === null) return
    if (last) flush(true)
    current = null
    was.over = true
    was.stop()
  }

  /** Start recording `visit` on this page. */
  const begin = (visit: TDomVisit): void => {
    const started: TCurrent = { visit, events: [], over: false, stop: () => {} }
    current = started
    keep(visit)
    const parts = left_out()
    const stop_rrweb = Option.liftThrowable(() =>
      record<TEvent>({
        emit: (recorded) => {
          if (started.over) return
          const event = parts.kept(recorded)
          if (event === undefined) return
          started.events.push(event)
          if (event.timestamp - started.visit.head.started > MAX_MS) stop(true)
          else if (started.events.length >= FLUSH_EVENTS) flush(false)
        },
        maskAllInputs: true,
        maskTextSelector: '*',
        maskTextFn: masked_text(mask.personal),
        blockSelector: mask.blocked === '' ? 'iframe' : `iframe, ${mask.blocked}`,
        slimDOMOptions: 'all',
        recordCanvas: false,
        collectFonts: false,
        inlineImages: false,
        sampling: SAMPLING,
      }),
    )()
    const stopper = Option.getOrUndefined(stop_rrweb)
    if (stopper === undefined) {
      current = null
      return
    }
    started.stop = stopper
  }

  /** Ask the product which visit to record, and record it: what it says now, against what is recorded. */
  const sync = (): void => {
    if (closed) return
    const said = share.now()
    if (said._tag === 'Off' || choice_in(document.cookie, gate.cookie) === 'off' || pages.private.test(pages.here())) {
      stop(false)
      return
    }
    if (current !== null && (said._tag === 'Own' || said.id === current.visit.id)) return
    const visit = visit_for(said, read_kept(), now(), fresh)
    stop(false)
    if (Option.isSome(visit) && typeof CompressionStream === 'function') begin(visit.value)
  }

  /**
   * A mark of the visit's story (v0.4.0): counted on the visit's head, and kept as rrweb's custom
   * event while this page records it. A mark on a page that records nothing is dropped.
   */
  const story_mark = (mark: TStoryMark, kept: boolean) => {
    const was = current
    if (was === null || was.over) return
    was.visit = {
      ...was.visit,
      head: { ...was.visit.head, story: story_counted(was.visit.head.story ?? STORY_NONE, mark) },
    }
    keep(was.visit)
    if (kept) Option.liftThrowable(() => record.addCustomEvent(STORY_TAG, mark))()
  }

  /** A person's own input: the visit is theirs from now on, and what was held goes. */
  const proved = (event: Event) => {
    const was = current
    if (was === null || was.visit.proved || !person(event)) return
    if (event instanceof PointerEvent && event.type === 'pointermove' && event.pointerType !== 'mouse') return
    was.visit = { ...was.visit, proved: true }
    keep(was.visit)
    flush(false)
  }
  const hidden = () => {
    if (document.visibilityState === 'hidden') flush(true)
  }
  const leaving = () => flush(true)
  const listen = { capture: true, passive: true } as const
  const PROOF = ['pointerdown', 'pointermove', 'touchstart', 'keydown', 'wheel'] as const

  yield* Effect.acquireRelease(
    Effect.sync(() => {
      sync()
      const told = story.on
        ? collect_story({
            win: window,
            now,
            path: pages.here,
            own: [`${base}/replay/`],
            unnamed: [mask.personal, mask.blocked].filter((selector) => selector !== '').join(', '),
            cut: story.cut,
            trusted: person,
            emit: story_mark,
          })
        : null
      const unheard = share.heard(sync)
      const timer = setInterval(() => flush(false), FLUSH_MS)
      const alive = setInterval(() => {
        if (current !== null && document.visibilityState === 'visible') record.addCustomEvent(ALIVE_TAG, {})
      }, ALIVE_MS)
      for (const type of PROOF) addEventListener(type, proved, listen)
      document.addEventListener('visibilitychange', hidden)
      addEventListener('pagehide', leaving)
      return { unheard, timer, alive, told }
    }),
    ({ unheard, timer, alive, told }) =>
      Effect.sync(() => {
        told?.stop()
        unheard()
        clearInterval(timer)
        clearInterval(alive)
        for (const type of PROOF) removeEventListener(type, proved, listen)
        document.removeEventListener('visibilitychange', hidden)
        removeEventListener('pagehide', leaving)
        stop(true)
        closed = true
      }),
  )

  return {
    flush,
    sync,
    visit: () => (current === null ? Option.none() : Option.some(current.visit)),
    pending: () => current?.events.length ?? 0,
  } satisfies TDomRecording
})

/** The seams the DOM recorder needs a product to give. */
export type TDomSeams = ReplayTransport | ReplayPages | ReplayGate

/**
 * Record this page for as long as it lives: what a product's recorder chunk
 * runs, its seams provided. Never fails; a page that cannot be recorded is not.
 */
export const record_page = (options: TDomOptions = {}) =>
  Effect.scoped(Effect.andThen(start_dom_recording(options), Effect.never))
