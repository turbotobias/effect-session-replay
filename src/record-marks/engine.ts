/**
 * The marks recorder itself (`tt1`): what is heard, what is marked, when it goes. What it never keeps
 * and what it costs: `./index.ts`, its Effect, which gives it Effect's clock, a span for each send and
 * the product's seams.
 *
 * No Effect here: `record_marks()` (`../browser`) runs it as it is on a visitor's page, which then loads
 * neither Effect nor a Schema (scripts/cost.mjs --payload). The clock, a wait and a chunk's sending come
 * in with its options, so a test runs it on `TestClock`.
 *
 * **Nothing beats on a page where nothing happens**: the first mark after a chunk starts the wait for
 * the next, and one more look after each chunk hears whether they wrote in the chat meanwhile.
 *
 * @see ./marking.machine.ts — recording, its looks, and how it ends
 * @see ./kept.ts — the visit read back from the tab
 */
// effect-allow-file(no-listener, no-let, no-nullish-compare, no-try, prefer-schema): a visitor's page loads it with no Effect: 65 kB less than with it (scripts/cost.mjs --payload; docs/effect-rules.md, hot paths)
// @effect-diagnostics preferEffectArray:off preferEffectString:off the same
import * as Predicate from 'effect/Predicate'

import { start } from '../host'
import { new_tally } from '../marks/count'
import type { TMarkEvent, TMarkOf } from '../marks/format'
import { MARKS_FORMAT, MARKS_MAX_CHUNKS, MAX_RECORDING_MS, marks_path } from '../marks/plain'
import type { MarksClient, TMarksSummary } from '../marks/visit'
import { kept_text, new_id, selectors, text_kept } from '../record-dom/page'
import { throttled } from '../record-dom/throttle'
import type { TLater } from '../record-dom/watch'
import type { TStorySeam } from '../seams/defaults'
import type { TMarksBlocks, TMarksTags } from '../seams/marks'
import { gather_story, spaced_text } from '../story/gather'
import { STORY_NONE, story_counted, type TStoryMark } from '../story/mark'
import { describe_client } from './client'
import { marks_visit_read, type TMarksVisit } from './kept'
import { Marking, type Event as TMarkingEvent } from './marking.written'

// What the page's own half needs of the recorder's chunk (`../browser/marks.ts`): one file to fetch.
export { gzipped } from '../record-dom/page'
export { cut_path } from '../story/mark'

/** A chunk goes up 5 seconds after the first mark in it, or sooner if it grows. */
export const MARKS_FLUSH_MS = 5000
const FLUSH_EVENTS = 500
/** About what `sendBeacon()` and `fetch(…, { keepalive })` can carry, in characters (some are 2 bytes). */
export const BEACON_CHARS = 30_000
/** A tab quiet this long starts a new visit when it comes back. */
export const NEW_VISIT_MS = 30 * 60 * 1000
const MOVE_MS = 100
const SCROLL_MS = 150
const KEY_MS = 1000
const RESIZE_MS = 250
/** How long a page that has loaded waits for the browser's moment to spare, at most. */
export const IDLE_MS = 3000
/** The most pages of a visit its chunks name. */
const PATHS_MOST = 50
/** A field: what is clicked in it names nothing, whatever the product says. */
const FIELDS = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]'

/** Something waits to go: looked at in {@link MARKS_FLUSH_MS}. */
const MARKED: TMarkingEvent = { _tag: 'Marked', ms: MARKS_FLUSH_MS }

/** Where the tab keeps its visit, when the product names nowhere else (turbotobias: `tt-replay`). */
export const MARKS_VISIT_KEY = 'effect-session-replay-marks'

/** One chunk ready to go: which visit's, which of its chunks, where, and its marks as JSON. */
export type TMarksChunk = {
  readonly visit: string
  readonly seq: number
  readonly url: string
  readonly json: string
  /** The page is going away. */
  readonly leaving: boolean
}

/** What the product says of the recording, and what the recorder asks of the outside. */
export type TMarksEngineOptions = {
  readonly win: Window
  readonly doc: Document
  readonly now: () => number
  /** Where the tab is, and the pages nothing is recorded on. */
  readonly here: () => string
  readonly private: RegExp
  /** Where the replay routes are mounted. */
  readonly base: string
  readonly visit_key: string
  readonly blocks: TMarksBlocks
  readonly tags: TMarksTags
  readonly story: TStorySeam
  readonly later: TLater
  /** Send this chunk: it starts before this returns, so a closing page's goes before the page does. */
  readonly send: (chunk: TMarksChunk) => void
  /** The recording is over: what the outside keeps for it can go. */
  readonly stopped?: () => void
}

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

/** Why a page records nothing: it is private, or its visit was stopped before it. */
export type TMarksRefused = 'private' | 'stopped'

/** Where the pointer is, a mouse's or a finger's: its mark, but for when. */
type TPointer = Omit<TMarkOf<'move' | 'touch'>, 't'>

/**
 * What the tab writes, as JSON: the visit, a chunk's events, its summary (`s`) and what the device is
 * (`e`). As they are, unchecked: a value past what a Schema allows is left out by whoever reads it
 * (the next page, the Worker, a player), never the chunk it came in.
 */
const as_json = (value: TMarksVisit | ReadonlyArray<TMarkEvent> | TMarksSummary | typeof MarksClient.Encoded): string =>
  // @effect-diagnostics-next-line globalJson:off Schema's encoders say the same, for 14.9 kB more of a visitor's page
  JSON.stringify(value)

/** A UUID of version 4, on a page that is not https too, where `randomUUID` is not. */
const new_uuid = (): string => {
  const hex = new_id()
  const variant = ((Number.parseInt(hex.slice(16, 17), 16) & 3) | 8).toString(16)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20)}`
}

const words = (text: string, max: number) => text.replace(/\s+/g, ' ').trim().slice(0, max)
/** What the page calls an element, where it does. */
const label_of = (element: Element): string => element.getAttribute('aria-label') ?? ''
/** Is it inside what the selector names? An empty selector names nothing. */
const inside = (element: Element, selector: string): boolean => selector !== '' && element.closest(selector) !== null
const element_of = (node: Node | null): Element | null => (node instanceof Element ? node : (node?.parentElement ?? null))

/**
 * Record this page, as a new visit or the next page of one, until `stop`: or say why nothing is
 * recorded on it.
 */
export const mark_page = (options: TMarksEngineOptions): TMarksRecording | TMarksRefused => {
  const { win, doc, here, tags, visit_key: key, later } = options
  /** Is nothing recorded where they are? A script may turn to a private page, too. */
  const is_private = () => options.private.test(here())
  if (is_private()) return 'private'

  const read_visit = () => marks_visit_read(kept_text(win, key))
  const begins = options.now()
  const kept = read_visit()
  const goes_on = kept !== undefined && begins - kept.at < NEW_VISIT_MS
  if (goes_on && (kept.stopped || begins - kept.startedAt > MAX_RECORDING_MS)) return 'stopped'

  let visit: TMarksVisit = goes_on
    ? kept
    : {
        id: new_uuid(),
        seq: 0,
        startedAt: begins,
        at: begins,
        paths: [],
        tally: new_tally().state(),
        chattedBefore: tags.wrote(),
        openedChat: false,
        wrote: false,
        stopped: false,
      }
  let tally = new_tally(visit.tally)
  let paths = [...visit.paths]
  let events: Array<TMarkEvent> = []
  /** The pointer's last mark, and where it went since: marked once its time is up. */
  let pointer_at = Number.NEGATIVE_INFINITY
  let pointer: TPointer | null = null
  const now = () => Math.max(0, options.now() - visit.startedAt)

  const save = () =>
    void text_kept(
      win,
      key,
      as_json({ ...visit, at: options.now(), paths, tally: tally.state(), stopped: marking.state._tag !== 'Recording' }),
    )

  const keep = (event: TMarkEvent) => {
    if (marking.state._tag === 'Stopped' || is_private()) return
    events.push(event)
    tally.add(event)
    if (event.t > MAX_RECORDING_MS) return stop()
    if (events.length >= FLUSH_EVENTS) return flush(false)
    go_soon()
  }
  /** Where the pointer was at `at`, by the tab's clock, marked. */
  const mark_pointer = ({ k, x, y }: TPointer, at: number) => {
    pointer_at = at
    pointer = null
    keep({ k, t: Math.max(0, at - visit.startedAt), x, y })
  }
  /**
   * The pointer's last place marked, once the time of its mark is up, as of that moment: before
   * anything after it is. No wait of its own: the chunk's marks it before it goes.
   */
  const settle_pointer = () => {
    if (pointer !== null && options.now() - pointer_at >= MOVE_MS) mark_pointer(pointer, pointer_at + MOVE_MS)
  }
  const push = (event: TMarkEvent) => {
    settle_pointer()
    keep(event)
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
    push({ k: 'depth', t: now(), path: here().slice(0, 300), pct: depth.pct })
  }

  const mark_chat = () => {
    if (visit.openedChat || is_private()) return
    visit = { ...visit, openedChat: true }
    push({ k: 'chat', t: now() })
  }
  /** Before a chunk goes: how far down they got, and whether they wrote in the chat. */
  const before_sending = () => {
    if (is_private()) return
    mark_depth()
    if (visit.wrote || visit.chattedBefore || !tags.wrote()) return
    visit = { ...visit, wrote: true }
    push({ k: 'wrote', t: now() })
  }

  /** What they did so far, with the story's summary: its rage is the tally's, counted from the clicks. */
  const summary_now = (): TMarksSummary => {
    const said = tally.summary()
    return { ...said, story: { ...(visit.story ?? STORY_NONE), rage: Math.min(100_000, said.rage) } }
  }

  /** A mark of the visit's story: counted, and kept as the marks' own kind. */
  const story_mark = (mark: TStoryMark, kept_mark: boolean) => {
    if (marking.state._tag !== 'Recording' || is_private()) return
    visit = { ...visit, story: story_counted(visit.story ?? STORY_NONE, mark) }
    if (!kept_mark) return
    const t = Math.max(0, mark.at - visit.startedAt)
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
    const query = new URLSearchParams({
      id: visit.id,
      seq: String(visit.seq),
      d: String(Math.round(events.at(-1)?.t ?? now())),
      paths: paths.join(','),
      s: as_json(summary_now()),
      f: MARKS_FORMAT,
    })
    if (visit.seq === 0) {
      const language = tags.language()
      if (language !== '') query.set('lang', language)
      if (win.innerWidth > 0 && win.innerHeight > 0) {
        query.set('w', String(win.innerWidth))
        query.set('h', String(win.innerHeight))
      }
      const from = came_from()
      if (from !== null) query.set('ref', from)
      query.set('e', as_json(describe_client(win, visit.chattedBefore)))
    }
    return `${marks_path(options.base)}?${query}`
  }
  /** The other site they came from, by its host. */
  const came_from = (): string | null => {
    try {
      const { origin, hostname } = new URL(doc.referrer)
      return origin === win.location.origin ? null : hostname
    } catch {
      return null
    }
  }

  function flush(leaving: boolean): void {
    if (marking.state._tag === 'Stopped') return
    settle_pointer()
    if (events.length === 0) return save()
    if (visit.seq >= MARKS_MAX_CHUNKS) return stop()
    const chunk = { visit: visit.id, seq: visit.seq, url: chunk_url(), json: as_json(events), leaving }
    visit = { ...visit, seq: visit.seq + 1 }
    events = []
    save()
    options.send(chunk)
  }
  /** What is gathered goes in {@link MARKS_FLUSH_MS}: asked at each mark, so the machine is only where nothing waits yet. */
  function go_soon(): void {
    if (marking.state._tag === 'Recording' && marking.state.looks === null) marking.send(MARKED)
  }
  /**
   * What they did meanwhile marked, and the chunk sent. A look that found something is followed by one more; one that
   * found nothing is the last, until the next mark.
   */
  const look = () => {
    before_sending()
    settle_pointer()
    // Marking it can be what ended the recording, which sends the rest itself.
    if (events.length === 0 || marking.state._tag !== 'Recording') return
    flush(false)
    go_soon()
  }
  /** The last of it marked, and what was gathered goes; nothing after. */
  const end = () => {
    mark_depth()
    settle_pointer()
    flush(true)
    save()
    marking.send({ _tag: 'Ended' })
  }
  /** Everything put on the page taken off. */
  const off = () => {
    undo
      .splice(0)
      .toReversed()
      .forEach((take_off) => take_off())
    options.stopped?.()
  }

  const marking = start(Marking, {
    start: { _tag: 'Recording', looks: null },
    now: options.now,
    later,
    tell: ({ _tag }) => {
      switch (_tag) {
        case 'Look':
          return look()
        case 'End':
          return end()
        case 'Off':
          return off()
      }
    },
  })
  /** At 30 minutes, or as many chunks as the Worker takes: the rest of the visit is not recorded. */
  function stop(): void {
    marking.send({ _tag: 'Stop' })
  }

  /** The page they are on, as it opens or comes back from the back-forward cache. */
  const opened = () => {
    depth.pct = 0
    depth.marked = 0
    // A script may have turned to a private page before they left it: its path is not said either.
    if (is_private()) return
    const path = here()
    if (paths.at(-1) !== path && paths.length < PATHS_MOST) paths.push(path.slice(0, 300))
    if (visit.seq === 0 && events.length === 0 && tally.duration() === 0) push({ k: 'start', t: 0, format: MARKS_FORMAT })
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

  const pointed = (k: TPointer['k'], at: { readonly clientX: number; readonly clientY: number }) => {
    settle_pointer()
    const place = { k, x: Math.round(at.clientX), y: Math.round(at.clientY) }
    const now_at = options.now()
    if (now_at - pointer_at >= MOVE_MS) return mark_pointer(place, now_at)
    pointer = place
    go_soon()
  }
  const on_pointer = (event: PointerEvent) => pointed(event.pointerType === 'touch' ? 'touch' : 'move', event)
  const on_touch = (event: TouchEvent) => {
    const touch = event.touches[0]
    if (Predicate.isNotNullish(touch)) pointed('touch', touch)
  }
  const on_scroll = throttled(options.now, later, SCROLL_MS, () => {
    if (marking.state._tag !== 'Recording') return
    depth.pct = Math.max(depth.pct, seen_pct())
    push({ k: 'scroll', t: now(), x: Math.round(win.scrollX), y: Math.round(win.scrollY) })
  })
  const on_key = throttled(options.now, later, KEY_MS, () => push({ k: 'key', t: now() }))
  const on_resize = throttled(options.now, later, RESIZE_MS, () => {
    if (marking.state._tag === 'Recording') push({ k: 'resize', t: now(), w: win.innerWidth, h: win.innerHeight, dh: doc.documentElement.scrollHeight })
  })

  const { chat } = options.blocks
  /** What names nothing: a field, which is theirs, and what the product marks; */
  const unnamed = selectors([FIELDS, options.blocks.unnamed])
  /** and its chat, where a reader's own words are shown outside any field. */
  const chat_within = chat?.within ?? ''

  /** A few words of what was clicked, those of what names nothing inside it left out. */
  const clicked_text = (target: Element): string => {
    const control = target.closest('a, button, [role="button"], label, summary') ?? target
    return words(label_of(control) || spaced_text(control, unnamed), 60)
  }

  // The product's chat, whose clicks come from inside its own root; links to other sites.
  const on_click = (event: MouseEvent) => {
    const { target } = event
    const at = { t: now(), x: Math.round(event.clientX), y: Math.round(event.clientY) }
    if (!(target instanceof Element)) return push({ k: 'click', ...at, tag: '', text: '' })
    if (inside(target, chat_within)) return mark_chat()
    // What names nothing says neither its words nor where its link goes.
    const named = !inside(target, unnamed)
    push({ k: 'click', ...at, tag: target.tagName.toLowerCase().slice(0, 20), text: named ? clicked_text(target) : '' })
    const link = target.closest('a[href]')
    if (!named || !(link instanceof HTMLAnchorElement) || link.origin === win.location.origin) return
    push({
      k: 'link',
      t: now(),
      href: link.href.slice(0, 300),
      text: words(spaced_text(link, unnamed), 60) || words(label_of(link), 60),
    })
  }
  // What they copied, unless it was out of a field, of what names nothing or of the chat.
  const uncopied = selectors([unnamed, chat_within])
  const copied = (): string => {
    const active = doc.activeElement
    const said = win.getSelection()
    if (said === null || active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return ''
    const kept_out = [said.anchorNode, said.focusNode].some((node) => {
      const element = element_of(node)
      return element !== null && inside(element, uncopied)
    })
    return kept_out ? '' : words(String(said), 80)
  }
  const on_copy = () => {
    const text = copied()
    push(text === '' ? { k: 'copy', t: now() } : { k: 'copy', t: now(), text })
  }
  const on_visibility = () => {
    if (doc.visibilityState !== 'hidden') return push({ k: 'visible', t: now() })
    before_sending()
    push({ k: 'hidden', t: now() })
    flush(true)
  }
  const on_page_hide = () => {
    before_sending()
    flush(true)
  }
  // Back from the back-forward cache: another page of the visit may have recorded since, so take up where it is.
  const on_page_show = (event: PageTransitionEvent) => {
    if (!event.persisted) return
    pointer = null
    const latest = read_visit()
    if (latest === undefined || latest.id !== visit.id || latest.stopped) return void marking.send({ _tag: 'Taken' })
    visit = latest
    tally = new_tally(latest.tally)
    paths = [...latest.paths]
    events = []
    opened()
  }

  /* What is put on the page, and what takes each off. */
  const undo: Array<() => void> = []
  function listen<K extends keyof WindowEventMap>(target: Window, type: K, heard: (event: WindowEventMap[K]) => void, how?: AddEventListenerOptions): void
  function listen<K extends keyof DocumentEventMap>(target: Document, type: K, heard: (event: DocumentEventMap[K]) => void): void
  function listen(target: EventTarget, type: string, heard: (event: Event) => void, how?: AddEventListenerOptions): void
  function listen(target: EventTarget, type: string, heard: (event: Event) => void, how?: AddEventListenerOptions): void {
    target.addEventListener(type, heard, how)
    undo.push(() => target.removeEventListener(type, heard, how))
  }

  const passive = { passive: true } as const
  listen(win, 'pointermove', on_pointer, passive)
  listen(win, 'pointerdown', on_pointer, passive)
  listen(win, 'touchmove', on_touch, passive)
  listen(win, 'scroll', on_scroll, passive)
  listen(win, 'keydown', on_key, passive)
  listen(win, 'resize', on_resize, passive)
  listen(win, 'click', on_click, { capture: true, passive: true })
  listen(win, 'copy', on_copy)
  listen(win, 'pagehide', on_page_hide)
  listen(win, 'pageshow', on_page_show)
  listen(doc, 'visibilitychange', on_visibility)
  if (chat !== null) listen(win, chat.opened, mark_chat)

  opened()
  // After the page's first events: what the page said and its load come after `start` and `page`.
  if (options.story.on)
    undo.push(
      gather_story({
        win,
        now: options.now,
        path: here,
        own: [marks_path(options.base)],
        unnamed: selectors([options.blocks.unnamed, chat_within]),
        cut: options.story.cut,
        rage: false,
        emit: story_mark,
      }),
    )
  return {
    id: () => visit.id,
    pending: () => {
      settle_pointer()
      return events.length
    },
    flush,
    stop,
  }
}
