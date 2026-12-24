/**
 * The DOM recorder itself: which visit, what is gathered, when it goes, and when nothing is recorded.
 * What it never sends, and how it sends: `./index.ts`, its Effect, which gives it Effect's clock, a
 * span for each send and the product's seams.
 *
 * No Effect here: `record()` (`../browser`) runs it as it is on a visitor's page, which then loads
 * neither Effect nor a Layer (scripts/cost.mjs --payload). What the outside is asked for (the clock,
 * a wait, a send, the browser's `fetch`) comes in with its options, so a test runs it on `TestClock`.
 *
 * **Nothing beats on a page where nothing happens**: a chunk's timer is started by its first event,
 * and one mark every {@link ALIVE_MS} says a still page is there.
 *
 * @see ./watch.ts — the page watched
 */
// effect-allow-file(no-loop, no-let, no-nullish-compare, no-listener, no-try, no-promise, prefer-schema): a visitor's page loads it with no Effect: 12 kB less than with it (scripts/cost.mjs --payload; docs/effect-rules.md, hot paths)
// @effect-diagnostics preferEffectArray:off preferEffectRecord:off preferEffectString:off asyncFunction:off newPromise:off the same
import * as Predicate from 'effect/Predicate'

import { ALIVE_TAG, DOM_EVENT, DOM_SOURCE, PAGE_TAG, STORY_TAG, data_field, type TDomEvent } from '../domain/dom'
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
import { chunk_path, type TDomMask, type TShareNow, type TShareSeam, type TStorySeam } from '../seams/defaults'
import { gather_story } from '../story/gather'
import { STORY_NONE, story_counted, summary_of, type TStoryMark } from '../story/mark'
import { packer } from './pack'
import { kept_text, new_id, selectors, text_kept } from './page'
import type { DomChunk, DomVisit } from './shapes'
import { is_touch, on_touch } from './touch'
import { watch, type TLater, type TWatch } from './watch'

export { cut_path } from '../story/mark'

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

/** A chunk this short goes as it is: its gzip is no smaller by much, and costs more to make than all the rest of it. */
export const PLAIN_CHARS = 1_000

/** A body the browser still sends while the page is going away (`keepalive`). */
const KEEPALIVE_BYTES = 60 * 1024

/** Where the tab keeps the visit it records between pages (`sessionStorage`), unless the product names another key. */
export const DOM_VISIT_KEY = 'effect-session-replay-dom-visit'

/* ── The visit ───────────────────────────────────────────────────────────── */

/** The visit the tab records, as it keeps it between pages (`DomVisit`). */
export type TDomVisit = typeof DomVisit.Type

/** One chunk ready to go: where, its head's header, its events as JSON (`DomChunk`). */
type TDomChunk = typeof DomChunk.Type

/**
 * What the tab keeps, and what it sends, as JSON; and what it kept, read back field by field
 * ({@link visit_read}), as a Schema would.
 */
const as_json = (value: TDomVisit | ReadonlyArray<TDomEvent>): string =>
  // @effect-diagnostics-next-line globalJson:off Schema.fromJsonString is 14.9 kB gzipped of a guest's page; this chunk carries no Schema (test/browser.test.ts)
  JSON.stringify(value)

/** A field of what the tab kept, whatever it is: nothing where it is no object, or has no such field. */
const field_in = <A>(value: A, key: string) => (Predicate.hasProperty(value, key) ? value[key] : undefined)

/** A number a stored visit says, if it is a count: whole, and not below nought. */
const count_in = <A>(value: A, key: string): number | undefined => {
  const said = field_in(value, key)
  return Predicate.isNumber(said) && Number.isInteger(said) && said >= 0 ? said : undefined
}
const text_in = <A>(value: A, key: string): string | undefined => {
  const said = field_in(value, key)
  return Predicate.isString(said) ? said : undefined
}

/** The visit in what the tab kept: an id, a count of chunks, a start and an end, in the DOM recorder's format. */
const visit_in = <A>(kept: A): TDomVisit | undefined => {
  const head = field_in(kept, 'head')
  const id = text_in(kept, 'id')
  const seq = count_in(kept, 'seq')
  const started = count_in(head, 'started')
  const last = count_in(head, 'last')
  if (id === undefined || !REPLAY_ID.test(id) || seq === undefined || started === undefined || last === undefined) return undefined
  if (text_in(head, 'format') !== RRWEB_FORMAT) return undefined
  const pages = field_in(head, 'pages')
  const story = summary_of(field_in(head, 'story'))
  const count = (key: string) => count_in(head, key) ?? 0
  const text = (key: string, most: number) => clip(text_in(head, key) ?? '', most)
  return {
    id,
    seq,
    proved: field_in(kept, 'proved') === true,
    head: {
      started,
      last,
      pages: Array.isArray(pages) ? pages.filter(Predicate.isString).slice(0, PAGES_NAMED) : [],
      opened: count('opened'),
      events: count('events'),
      bytes: count('bytes'),
      width: count('width'),
      height: count('height'),
      signed_in: false,
      referrer: text('referrer', PATH_KEPT),
      format: RRWEB_FORMAT,
      build: text('build', BUILD_KEPT),
      ...(story === undefined ? {} : { story }),
    },
  }
}

/**
 * The visit a tab kept, read back: only what the recorder itself wrote, and a
 * head rebuilt from it field by field, so what another script left in the
 * tab's storage never reaches a head.
 */
export const visit_read = (text: string | null): TDomVisit | undefined => {
  if (text === null) return undefined
  try {
    // @effect-diagnostics-next-line globalJson:off as above; every field read of it is checked
    return visit_in(JSON.parse(text))
  } catch {
    return undefined
  }
}

/**
 * The visit to record, by what the product says now and what the tab kept:
 * its own, kept unless half an hour has passed; the product's, kept while it
 * is the same; none past {@link MAX_MS} from its start, or for an id that is
 * not one.
 */
export const visit_next = (
  said: Exclude<TShareNow, { readonly _tag: 'Off' }>,
  kept: TDomVisit | undefined,
  now: number,
  fresh: (id: string, started: number) => TDomVisit,
): TDomVisit | undefined => {
  if (said._tag === 'Shared' && !REPLAY_ID.test(said.id)) return undefined
  const still = kept !== undefined && (said._tag === 'Own' ? now - kept.head.last < VISIT_GAP_MS : kept.id === said.id)
  const visit = still ? kept : said._tag === 'Own' ? fresh(new_id(), now) : fresh(said.id, said.started)
  return now - visit.head.started <= MAX_MS ? visit : undefined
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

/** Why a chunk did not land: it could not be gzipped, nothing answered, or the Worker refused it (`status`). */
export type TSendFailed = {
  readonly reason: 'gzip' | 'unreachable' | 'refused'
  readonly status?: number
  // effect-allow(no-unknown): whatever the browser threw, carried to the log and never read
  readonly cause?: unknown
}

/** What came of sending one chunk. Its address holds the visit's id and the chunk's number. */
export type TSent = {
  readonly url: string
  readonly bytes: number
  /** The page was going away. */
  readonly leaving: boolean
  readonly failed?: TSendFailed
}

/** The page could not be captured, and nothing of it was: a selector the browser cannot read, most likely. */
export type TNotCaptured = {
  readonly personal: string
  readonly blocked: string
  readonly canvas: string
  // effect-allow(no-unknown): whatever the browser threw, carried to the log and never read
  readonly cause: unknown
}

/** What the product says of the recording, and what the recorder asks of the outside. */
export type TEngineOptions = {
  /** Where the replay routes are mounted. */
  readonly base: string
  /** Where the tab is, and the pages nothing is recorded on. */
  readonly here: () => string
  readonly private: RegExp
  /** The cookie a browser's own choice is kept in. */
  readonly cookie: string
  readonly share: TShareSeam
  readonly mask: TDomMask
  /** Canvases whose drawing is recorded; none for an empty one. */
  readonly canvas: string
  readonly tags: () => Readonly<Record<string, string>>
  readonly story: TStorySeam
  readonly build: string
  readonly visit_key: string
  readonly now: () => number
  readonly later: TLater
  readonly fetch: (input: string, init: RequestInit) => Promise<Response>
  /** May a big chunk be gzipped in a worker (`./pack.ts`)? */
  readonly worker: boolean
  /** Is this input a person's own? */
  readonly person: (event: Event) => boolean
  /** Had a person touched the page before this came (`./touch.ts`)? */
  readonly touched: () => boolean
  /** Do this send, and say what came of it: it starts before this returns, and never rejects. */
  readonly sending: (send: () => Promise<TSent>) => void
  readonly not_captured: (why: TNotCaptured) => void
  /** A change of the page was not recorded: what was thrown. */
  // effect-allow(no-unknown): as above
  readonly missed: (cause: unknown) => void
}

/** A recording: what its page, or a test, can do with it. */
export type TEngine = {
  /** Send what is gathered now: what the timer and a hidden page do. */
  readonly flush: (leaving: boolean) => void
  /** Ask the product again which visit to record. */
  readonly sync: () => void
  /** The visit being recorded, or none. */
  readonly visit: () => TDomVisit | undefined
  /** Events gathered and not sent. */
  readonly pending: () => number
  /** Record no more: what is unsent goes, and everything put on the page is taken off. */
  readonly stop: () => void
}

/** One visit being recorded on this page. */
type TCurrent = {
  visit: TDomVisit
  events: Array<TDomEvent>
  /** The page its events are of, as they last said (`PAGE_TAG`): none before the first. */
  on: string
  over: boolean
  /** Its page watched: none before its picture is taken. */
  page: TWatch | null
}

/** A frame of what was drawn on a canvas. */
const is_frame = (event: TDomEvent): boolean => event.type === DOM_EVENT.IncrementalSnapshot && data_field(event, 'source') === DOM_SOURCE.Canvas

/** Record this page, until `stop`. Browser only: it reads the tab's `window`, `document` and storage. */
export const record_dom = (options: TEngineOptions): TEngine => {
  const { mask, now, later, share } = options
  const pack = packer(options.worker)

  const keep = (visit: TDomVisit) => text_kept(window, options.visit_key, as_json(visit))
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
      build: clip(options.build, BUILD_KEPT),
    },
  })

  /** The visit this page records now, if any. */
  let current: TCurrent | null = null
  /** Recording has ended for this page. */
  let closed = false
  /** A chunk's timer runs. */
  let going = false
  /** Was a person here before the recorder: asked of the first visit, which is theirs. */
  let touched = options.touched
  /** What takes the ear for a person's touch off the page. */
  let unhear = () => {}

  /** The visit with what it is now: its page named, its size, its tags. */
  const updated = (visit: TDomVisit, events: number, last: number): TDomVisit => {
    const { tags: _, ...head } = head_opened(visit.head, options.here())
    const said = tags_of(options.tags())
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

  /**
   * A chunk's text, the product's `cut` over all of it but a canvas's frames: those are a film's bytes, with
   * no words in them, and a key found in them by chance would leave a film nothing can read.
   */
  const worded = (events: ReadonlyArray<TDomEvent>): string => {
    const frames = events.filter(is_frame)
    if (frames.length === 0) return mask.cut(as_json(events))
    if (frames.length === events.length) return as_json(frames)
    return `${mask.cut(as_json(events.filter((event) => !is_frame(event)))).slice(0, -1)},${as_json(frames).slice(1)}`
  }

  /** What `was` gathered, taken as one chunk to go — or nothing, and why it is kept or dropped. */
  const take = (was: TCurrent): TDomChunk | null => {
    if (was.over || was.events.length === 0) return null
    // Unshared in this tab, or another visit began: this one is not sent to.
    if (!names(share.now(), was.visit)) {
      end(false)
      return null
    }
    // No person seen yet: held, and dropped if none ever is.
    if (!was.visit.proved) {
      if (was.events.length > HOLD_EVENTS) end(false)
      return null
    }
    const events = was.events
    was.events = []
    const seq = was.visit.seq
    const visit = updated(was.visit, events.length, events.at(-1)?.timestamp ?? now())
    was.visit = { ...visit, seq: seq + 1 }
    keep(was.visit)
    return { url: chunk_path(options.base, visit.id, seq), head: head_header(visit.head), body: worded(events) }
  }

  /** One chunk on its way: `keepalive` when the page is going and it is small enough. A 410 is the visit over, and recording it stops. */
  const post = async (was: TCurrent, chunk: TDomChunk, leaving: boolean, body: string | ArrayBuffer, bytes: number): Promise<TSent> => {
    const sent = { url: chunk.url, bytes, leaving }
    const as_is = Predicate.isString(body)
    if (!as_is) {
      was.visit = { ...was.visit, head: { ...was.visit.head, bytes: was.visit.head.bytes + bytes } }
      // Another visit may have begun while this was gzipped: the tab keeps that one.
      if (current === null || current === was) keep(was.visit)
    }
    try {
      const { status } = await options.fetch(chunk.url, {
        method: 'POST',
        body,
        headers: { [HEAD_HEADER]: chunk.head, 'content-type': as_is ? 'application/json' : 'application/octet-stream' },
        keepalive: leaving && bytes <= KEEPALIVE_BYTES,
      })
      if (status === 410) {
        was.over = true
        if (current === was) end(false)
        return sent
      }
      return status >= 200 && status < 300 ? sent : { ...sent, failed: { reason: 'refused', status } }
    } catch (cause) {
      return { ...sent, failed: { reason: 'unreachable', cause } }
    }
  }

  /**
   * A chunk sent: gzipped, but as it is when it is a few words long (a still page's mark), or a closing
   * page's and small (the page may not live to gzip it). Small in bytes, as the browser counts a page going away's sends: a Thai letter
   * is three, so 60,000 of them were 180 KB, refused, and the visit's end lost.
   */
  const send = (was: TCurrent, chunk: TDomChunk, leaving: boolean): Promise<TSent> => {
    if (chunk.body.length <= (leaving ? BEACON_CHARS : PLAIN_CHARS)) {
      const bytes = new TextEncoder().encode(chunk.body).byteLength
      if (bytes <= KEEPALIVE_BYTES) return post(was, chunk, leaving, chunk.body, bytes)
    }
    return pack(chunk.body).then(
      (body) => post(was, chunk, leaving, body, body.byteLength),
      (cause) => ({ url: chunk.url, bytes: 0, leaving, failed: { reason: 'gzip', cause } }),
    )
  }

  /** Send what is gathered: started before this returns, so a closing page's last chunk is on its way before the page is gone. */
  const flush = (leaving: boolean): void => {
    const was = current
    if (was === null) return
    was.page?.settle(leaving)
    const go = () => {
      const chunk = take(was)
      if (chunk !== null) options.sending(() => send(was, chunk, leaving))
    }
    // A closing page's last chunk goes as it is when it is small: a canvas's frames, which are not, go after it.
    const frames = leaving && was.visit.proved ? was.events.filter(is_frame) : []
    if (frames.length > 0) {
      was.events = was.events.filter((event) => !is_frame(event))
      go()
      was.events.push(...frames)
    }
    go()
  }
  /** The chunk that gathers from now on goes in {@link FLUSH_MS}. */
  const go_soon = () => {
    if (going) return
    going = true
    later(FLUSH_MS, () => {
      going = false
      flush(false)
    })
  }

  /** Stop recording this visit; with `last`, what is unsent goes first. */
  function end(last: boolean): void {
    if (current === null) return
    const was = current
    if (last) flush(true)
    current = null
    was.over = true
    was.page?.stop()
  }

  /** Start recording `visit` on this page. */
  const begin = (visit: TDomVisit): void => {
    const started: TCurrent = { visit, events: [], on: '', over: false, page: null }
    current = started
    keep(visit)
    const { personal, blocked } = mask
    try {
      const emit = (event: TDomEvent) => {
        if (started.over) return
        // A page they came to, before anything of it: a script may turn the page with no new picture.
        // As the head names it, so a list's page is found in its visits.
        const path = options.here().slice(0, PATH_KEPT)
        if (path !== started.on) {
          started.on = path
          started.events.push({ type: DOM_EVENT.Custom, data: { tag: PAGE_TAG, payload: { path } }, timestamp: event.timestamp })
        }
        started.events.push(event)
        if (event.timestamp - started.visit.head.started > MAX_MS) end(true)
        else if (started.events.length >= FLUSH_EVENTS) flush(false)
        else go_soon()
      }
      // A big page's rest goes at once, as its picture did: a person who leaves soon would take it along.
      const whole = () => {
        if (started.visit.proved) flush(false)
      }
      started.page = watch(
        { emit, personal, blocked, canvas: options.canvas, seen: () => started.visit.proved, now, missed: options.missed, whole },
        later,
      )
    } catch (cause) {
      current = null
      started.over = true
      return options.not_captured({ personal, blocked, canvas: options.canvas, cause })
    }
    // Ended while its picture was taken: too long a visit.
    if (started.over) return started.page.stop()
    if (started.visit.proved) return
    if (touched()) prove(started)
    else unhear = on_touch(heard)
    touched = () => false
  }

  /** Ask the product which visit to record, and record it: what it says now, against what is recorded. */
  const sync = (): void => {
    if (closed) return
    const said = share.now()
    if (said._tag === 'Off' || choice_in(document.cookie, options.cookie) === 'off' || options.private.test(options.here())) return end(false)
    if (current !== null && names(said, current.visit)) return
    const visit = visit_next(said, visit_read(kept_text(window, options.visit_key)), now(), fresh)
    end(false)
    if (visit !== undefined && Predicate.isFunction(globalThis.CompressionStream)) begin(visit)
  }

  /**
   * A mark of the visit's story: counted on the visit's head, and kept as a custom
   * event while this page records it. A mark on a page that records nothing is dropped.
   */
  const story_mark = (mark: TStoryMark, kept: boolean) => {
    const was = current
    if (was === null || was.over) return
    was.visit = { ...was.visit, head: { ...was.visit.head, story: story_counted(was.visit.head.story ?? STORY_NONE, mark) } }
    keep(was.visit)
    if (kept) was.page?.custom(STORY_TAG, mark)
  }

  /** A person is here: the visit is theirs from now on, and what was held goes. */
  function prove(was: TCurrent): void {
    was.visit = { ...was.visit, proved: true }
    keep(was.visit)
    flush(false)
  }
  /** A person's own input, heard until the visit is somebody's, and no longer. */
  function heard(event: Event): void {
    if (current !== null && !current.visit.proved) {
      if (!options.person(event) || !is_touch(event)) return
      prove(current)
    }
    unhear()
  }

  const hidden = () => {
    if (document.visibilityState === 'hidden') flush(true)
  }
  const leaving = () => flush(true)
  /** A still page in view says it is still there, at once; one that does something says it with the rest. */
  const alive = () => {
    if (closed) return
    later(ALIVE_MS, alive)
    if (current === null || current.page === null || document.visibilityState !== 'visible') return
    const still = current.events.length === 0
    current.page.custom(ALIVE_TAG, {})
    if (still) flush(false)
  }

  sync()
  const unheard = share.heard(sync)
  const untold = options.story.on
    ? gather_story({
        win: window,
        now,
        path: options.here,
        own: [`${options.base}/replay/`],
        unnamed: selectors([mask.personal, mask.blocked]),
        cut: options.story.cut,
        trusted: options.person,
        emit: story_mark,
      })
    : null
  later(ALIVE_MS, alive)
  document.addEventListener('visibilitychange', hidden)
  window.addEventListener('pagehide', leaving)

  return {
    flush,
    sync,
    visit: () => current?.visit,
    pending: () => current?.events.length ?? 0,
    stop: () => {
      if (closed) return
      window.removeEventListener('pagehide', leaving)
      document.removeEventListener('visibilitychange', hidden)
      unhear()
      unheard()
      untold?.()
      end(true)
      closed = true
    },
  }
}
