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
 * @see ./watched.machine.ts — which visit is recorded, and what may be sent of it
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
import { start } from '../host'
import { chunk_path, type TDomMask, type TShareNow, type TShareSeam, type TStorySeam } from '../seams/defaults'
import { gather_story } from '../story/gather'
import { STORY_NONE, story_counted, summary_of, type TStoryMark } from '../story/mark'
import { start_apart } from './apart'
import { packer } from './pack'
import { kept_text, new_id, selectors, text_kept } from './page'
import type { DomChunk, DomVisit } from './shapes'
import { is_touch, on_touch } from './touch'
import { watch, type TLater, type TWatch } from './watch'
import { Watched, type Event as TWatchedEvent } from './watched.written'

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

/** One visit recorded on this page: what it gathers, beside its machine. */
type TCurrent = {
  visit: TDomVisit
  events: Array<TDomEvent>
  /** The page its events are of, as they last said (`PAGE_TAG`): none before the first. */
  on: string
  /** Its page watched: none before its picture is taken. */
  page: TWatch | null
}

/** The first event of a chunk: the chunk goes in {@link FLUSH_MS}. */
const GATHERED: TWatchedEvent = { _tag: 'Gathered', ms: FLUSH_MS }

/** A script turned the page to a private one. */
const TURNED: TWatchedEvent = { _tag: 'Turned' }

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

  /** What the visit last named has gathered: read by {@link recorded}, which asks the machine whether it is recorded. */
  let current: TCurrent | null = null
  /** Was a person here before the recorder: asked of the first visit, which is theirs. */
  let touched = options.touched
  /** The visit recorded, as was last seen: the address may have changed since ({@link standing}). */
  const recorded = (): TCurrent | null => (watched.state._tag === 'Held' || watched.state._tag === 'Proved' ? current : null)

  /** What a private page left on the page, for as long as that stands. */
  const apart = start_apart()
  /** The address asked of last, and whether it is a private page's: asked of the product once an address. */
  let address = { here: '', is_private: false }
  const is_private = (): boolean => {
    const here = options.here()
    if (here !== address.here) address = { here, is_private: options.private.test(here) }
    return address.is_private
  }
  /** When a private page was last left: what began before then is of that page. */
  let left = Number.NEGATIVE_INFINITY
  /**
   * The visit recorded on the page they are on now, if any. A script may have turned it since: to a private page, and what
   * they did before it goes, but nothing of it does; or out of one, and the visit begins again with a picture, as what
   * changed meanwhile was not kept.
   */
  const standing = (): TCurrent | null => {
    const was = recorded()
    if (is_private()) {
      if (was !== null) {
        go(was, false)
        watched.send(TURNED)
      }
      return null
    }
    if (watched.state._tag !== 'Private') return was
    left = now()
    end()
    sync()
    return recorded()
  }

  /** The visit with what it is now: the page its events are of named, its size, its tags. Never the page they are on: that may be private. */
  const updated = (visit: TDomVisit, on: string, events: number, last: number): TDomVisit => {
    const { tags: _, ...head } = head_opened(visit.head, on)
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

  /** What `was` gathered, taken as one chunk to go; nothing before a person is seen, nor once it is no longer recorded. */
  const take = (was: TCurrent): TDomChunk | null => {
    if (watched.state._tag !== 'Proved' || recorded() !== was || was.events.length === 0) return null
    // Unshared in this tab, or another visit began: this one is not sent to.
    if (!names(share.now(), was.visit)) {
      end()
      return null
    }
    const events = was.events
    was.events = []
    const seq = was.visit.seq
    const visit = updated(was.visit, was.on, events.length, events.at(-1)?.timestamp ?? now())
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
      const now_is = recorded()
      if (now_is === null || now_is === was) keep(was.visit)
    }
    try {
      const { status } = await options.fetch(chunk.url, {
        method: 'POST',
        body,
        headers: { [HEAD_HEADER]: chunk.head, 'content-type': as_is ? 'application/json' : 'application/octet-stream' },
        keepalive: leaving && bytes <= KEEPALIVE_BYTES,
      })
      if (status === 410) {
        watched.send({ _tag: 'CalledOver', visit: was.visit.id })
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

  /** What `was` gathered goes as one chunk, if there is any. */
  const go = (was: TCurrent, leaving: boolean) => {
    const chunk = take(was)
    if (chunk !== null) options.sending(() => send(was, chunk, leaving))
  }

  /** Send what is gathered: started before this returns, so a closing page's last chunk is on its way before the page is gone. */
  const flush = (leaving: boolean): void => {
    const was = recorded()
    if (was === null || watched.state._tag !== 'Proved') return
    was.page?.settle(leaving)
    // A closing page's last chunk goes as it is when it is small: a canvas's frames, which are not, go after it.
    const frames = leaving ? was.events.filter(is_frame) : []
    if (frames.length > 0) {
      was.events = was.events.filter((event) => !is_frame(event))
      go(was, leaving)
      was.events = [...frames, ...was.events]
    }
    go(was, leaving)
  }
  /** Record this visit no more, and drop what it has not sent. */
  const end = () => void watched.send({ _tag: 'Ended' })

  /** Record the visit last named on this page, until the answer is called: its page's picture, then its changes. */
  const begin = (started: TCurrent): (() => void) => {
    keep(started.visit)
    const { personal, blocked } = mask
    try {
      const emit = (event: TDomEvent) => {
        if (current !== started || standing() !== started) return
        // As the head names it, so a list's page is found in its visits.
        const path = address.here.slice(0, PATH_KEPT)
        const first = started.events.length === 0
        // A page they came to, before anything of it: a script may turn the page with no new picture.
        if (path !== started.on) {
          started.on = path
          started.events.push({ type: DOM_EVENT.Custom, data: { tag: PAGE_TAG, payload: { path } }, timestamp: event.timestamp })
        }
        started.events.push(event)
        if (event.timestamp - started.visit.head.started > MAX_MS) {
          flush(true)
          end()
        } else if (watched.state._tag === 'Held') {
          if (started.events.length > HOLD_EVENTS) end()
        } else if (started.events.length >= FLUSH_EVENTS) flush(false)
        else if (first) watched.send(GATHERED)
      }
      const page = watch(
        {
          emit,
          personal,
          blocked,
          canvas: options.canvas,
          seen: () => watched.state._tag === 'Proved',
          now,
          missed: options.missed,
          apart,
          heard: (records) => {
            const opened = apart.read(records, is_private())
            return current === started && standing() === started ? opened : null
          },
          // A big page's rest goes at once, as its picture did: a person who leaves soon would take it along.
          whole: () => flush(false),
        },
        later,
      )
      started.page = page
      return page.stop
    } catch (cause) {
      end()
      options.not_captured({ personal, blocked, canvas: options.canvas, cause })
      return () => {}
    }
  }

  /** Ask the product which visit to record, and record it: what it says now, against what is recorded. */
  const sync = (): void => {
    if (watched.state._tag === 'Closed') return
    const said = share.now()
    if (said._tag === 'Off' || choice_in(document.cookie, options.cookie) === 'off') return end()
    // Left, it begins again.
    if (is_private()) return void standing()
    const was = recorded()
    if (was !== null && names(said, was.visit)) return
    const visit = visit_next(said, visit_read(kept_text(window, options.visit_key)), now(), fresh)
    end()
    if (visit === undefined || !Predicate.isFunction(globalThis.CompressionStream)) return
    current = { visit, events: [], on: '', page: null }
    watched.send({ _tag: 'Named', visit: visit.id, proved: visit.proved })
  }

  /**
   * A mark of the visit's story: counted on the visit's head, and kept as a custom
   * event while this page records it. A mark on a page that records nothing is dropped.
   */
  const story_mark = (mark: TStoryMark, kept: boolean) => {
    const was = standing()
    // A request a private page made, answered since.
    if (was === null || (mark.k === 'request' && mark.at - mark.ms < left)) return
    was.visit = { ...was.visit, head: { ...was.visit.head, story: story_counted(was.visit.head.story ?? STORY_NONE, mark) } }
    keep(was.visit)
    if (kept) was.page?.custom(STORY_TAG, mark)
  }

  /** A person is here: the visit is theirs from now on, and what was held goes. */
  const prove = () => {
    const was = recorded()
    if (was === null) return
    was.visit = { ...was.visit, proved: true }
    keep(was.visit)
    flush(false)
  }

  const watched = start(Watched, {
    start: { _tag: 'None' },
    now,
    later,
    work: {
      watch: () => (current === null ? undefined : begin(current)),
      // A person's own input, heard until the visit is somebody's, and no longer.
      hear: (_, answer) => {
        const before = touched()
        touched = () => false
        if (before) return answer({ _tag: 'Touched' })
        return on_touch((event) => {
          if (options.person(event) && is_touch(event)) answer({ _tag: 'Touched' })
        })
      },
    },
    tell: ({ _tag }) => {
      switch (_tag) {
        case 'Prove':
          return prove()
        case 'Flush':
          return flush(false)
      }
    },
  })

  const hidden = () => {
    if (document.visibilityState === 'hidden') flush(true)
  }
  const leaving = () => flush(true)
  /**
   * Back from the back-forward cache: where another page recorded in the visit meanwhile, this one begins again as a
   * page newly come does, from the number that one left, with a picture of its own.
   */
  const back = ({ persisted }: PageTransitionEvent) => {
    const was = recorded()
    const kept = persisted ? visit_read(kept_text(window, options.visit_key)) : undefined
    if (was === null || kept === undefined || (kept.id === was.visit.id && kept.seq === was.visit.seq)) return
    end()
    sync()
  }
  /** A still page in view says it is still there, at once; one that does something says it with the rest. */
  const alive = () => {
    if (watched.state._tag === 'Closed') return
    later(ALIVE_MS, alive)
    const was = recorded()
    if (was === null || document.visibilityState !== 'visible') return
    const still = was.events.length === 0
    was.page?.custom(ALIVE_TAG, {})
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
        unsaid: apart.near,
        cut: options.story.cut,
        trusted: options.person,
        emit: story_mark,
      })
    : null
  later(ALIVE_MS, alive)
  document.addEventListener('visibilitychange', hidden)
  window.addEventListener('pagehide', leaving)
  window.addEventListener('pageshow', back)

  return {
    flush,
    sync,
    visit: () => recorded()?.visit,
    pending: () => recorded()?.events.length ?? 0,
    stop: () => {
      if (watched.state._tag === 'Closed') return
      window.removeEventListener('pageshow', back)
      window.removeEventListener('pagehide', leaving)
      document.removeEventListener('visibilitychange', hidden)
      unheard()
      untold?.()
      flush(true)
      watched.send({ _tag: 'Close' })
    },
  }
}
