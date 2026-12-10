/**
 * What a recording says the reader did, counted as it goes: clicks and the
 * bursts that say something did not work, the time they were active, each
 * page and how far down it, and the moments worth a line (a link to another
 * site, the chat, a copy, the tab left and come back to).
 *
 * The recorder counts as it records and sends the summary with every chunk,
 * for a product's list; it keeps the count itself in the tab between pages
 * (`MarksTallyState`). A player counts the whole recording again.
 *
 * A recording turbotobias.com made with rrweb before December 2026 is counted
 * too (`tally_rrweb`), from rrweb's own events and the marks its recorder
 * added then.
 *
 * Total and synchronous, so plain functions (R1).
 *
 * @see ./format.ts — the events
 */
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
import type * as Types from 'effect/Types'

import { MAX_MS, Text, type TMarkEvent } from './format'
import type { TMarksSummary } from './visit'

/** Longer than this without a move, a scroll, a click or a key is idle. */
export const IDLE_MS = 10_000
const RAGE_CLICKS = 3
const RAGE_MS = 1000
const RAGE_PX = 30
const MAX_MOMENTS = 200
const MAX_PAGES = 50
const MAX_LEFT_FOR = 20

const Int = (minimum: number, maximum: number) =>
  Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum, maximum }))

/** A page of the visit: when it opened, how long they were on it, and how far down they got, in %, when said. */
export const MarksPage = Schema.Struct({ path: Text(300), at: Int(0, MAX_MS), ms: Int(0, MAX_MS), depth: Schema.NullOr(Int(0, 100)) })
export type TMarksPage = typeof MarksPage.Type

/** A moment worth a line on the visit's timeline. */
export const MarksMoment = Schema.Struct({
  at: Int(0, MAX_MS),
  kind: Schema.Literals(['link', 'chat', 'wrote', 'copy', 'hidden', 'back', 'rage']),
  text: Schema.optional(Text(80)),
  href: Schema.optional(Text(300)),
})
export type TMarksMoment = typeof MarksMoment.Type

/** The tally so far, as plain data: the recorder keeps it in the tab while the visit goes from page to page. */
export const MarksTallyState = Schema.Struct({
  last: Int(0, MAX_MS),
  lastActive: Int(-1, MAX_MS),
  clicks: Int(0, 100_000),
  rage: Int(0, 100_000),
  activeMs: Int(0, MAX_MS),
  copies: Int(0, 100_000),
  hidden: Int(0, 100_000),
  mouse: Schema.Boolean,
  touch: Schema.Boolean,
  chat: Schema.Literals([0, 1, 2]),
  recent: Schema.Array(Schema.Tuple([Schema.Number, Schema.Number, Schema.Number])).check(Schema.isMaxLength(10)),
  pages: Schema.Array(MarksPage).check(Schema.isMaxLength(MAX_PAGES)),
  moments: Schema.Array(MarksMoment).check(Schema.isMaxLength(MAX_MOMENTS)),
  leftFor: Schema.Array(Text(100)).check(Schema.isMaxLength(MAX_LEFT_FOR)),
})
export type TMarksTallyState = typeof MarksTallyState.Type

/** The count as it is kept while it is counted: the state, each field set anew as it changes. */
type TCounting = Types.Mutable<TMarksTallyState>

/** A tally that has counted nothing. */
const TALLY_NONE: TMarksTallyState = {
  last: 0,
  lastActive: -1,
  clicks: 0,
  rage: 0,
  activeMs: 0,
  copies: 0,
  hidden: 0,
  mouse: false,
  touch: false,
  chat: 0,
  recent: [],
  pages: [],
  moments: [],
  leftFor: [],
}

const url_of = Option.liftThrowable((href: string) => new URL(href))

/** Where a link went, as a word: its host, `email` or `phone`. */
const hostname = (href: string): Option.Option<string> =>
  Option.flatMap(url_of(href), (url) =>
    url.protocol === 'mailto:'
      ? Option.some('email')
      : url.protocol === 'tel:'
        ? Option.some('phone')
        : Option.liftPredicate(url.hostname.replace(/^www\./, ''), (host) => host !== ''),
  )

/** The counting both formats share: what happened, at what ms from the start. */
const counter = (initial?: TMarksTallyState) => {
  const s: TCounting = { ...(initial ?? TALLY_NONE) }

  const moment = (value: TMarksMoment) => {
    if (s.moments.length < MAX_MOMENTS) s.moments = [...s.moments, value]
  }
  const at = (t: number) => {
    s.last = Math.max(s.last, t)
  }
  const page_at = (path: string, t: number) => {
    const previous = Arr.last(s.pages)
    if (Option.exists(previous, (page) => page.path === path)) return
    const pages = Option.match(previous, {
      onNone: () => s.pages,
      onSome: (page) => [...s.pages.slice(0, -1), { ...page, ms: Math.max(0, t - page.at) }],
    })
    s.pages = pages.length < MAX_PAGES ? [...pages, { path: path.slice(0, 300), at: t, ms: 0, depth: null }] : pages
  }
  const depth = (path: string, pct: number) => {
    const index = s.pages.findLastIndex((page) => page.path === path)
    s.pages = s.pages.map((page, each) => (each === index ? { ...page, depth: Math.max(page.depth ?? 0, Math.round(pct)) } : page))
  }
  const active = (t: number) => {
    const gap = t - s.lastActive
    if (s.lastActive >= 0 && gap > 0 && gap < IDLE_MS) s.activeMs = Math.min(MAX_MS, s.activeMs + gap)
    s.lastActive = Math.max(s.lastActive, t)
  }
  const click = (x: number, y: number, t: number) => {
    s.clicks += 1
    s.recent = [...s.recent.filter(([when, cx, cy]) => t - when < RAGE_MS && Math.hypot(cx - x, cy - y) < RAGE_PX), [t, x, y]]
    if (s.recent.length === RAGE_CLICKS) {
      s.rage += 1
      moment({ at: t, kind: 'rage' })
    }
  }
  const link = (href: string, text: string | undefined, t: number) => {
    Option.map(hostname(href), (host) => {
      if (!s.leftFor.includes(host) && s.leftFor.length < MAX_LEFT_FOR) s.leftFor = [...s.leftFor, host]
    })
    moment({ at: t, kind: 'link', href: href.slice(0, 300), text: text?.slice(0, 80) })
  }
  const chat = (t: number) => {
    if (s.chat !== 0) return
    s.chat = 1
    moment({ at: t, kind: 'chat' })
  }
  const wrote = (t: number) => {
    if (s.chat === 2) return
    s.chat = 2
    moment({ at: t, kind: 'wrote' })
  }
  const copy = (text: string | undefined, t: number) => {
    s.copies += 1
    moment({ at: t, kind: 'copy', text: text?.slice(0, 80) })
  }
  const hidden = (t: number) => {
    s.hidden += 1
    moment({ at: t, kind: 'hidden' })
  }
  const visible = (t: number) => moment({ at: t, kind: 'back' })

  const duration = () => s.last

/** Every page, the last one lasting until the end. */
  const pages = (): ReadonlyArray<TMarksPage> =>
    s.pages.map((page, index) =>
      index === s.pages.length - 1 ? { ...page, ms: Math.max(0, duration() - page.at) } : page,
    )

  const summary = (): TMarksSummary => ({
    clicks: s.clicks,
    rage: s.rage,
    active_ms: s.activeMs,
    input: s.touch ? 'touch' : s.mouse ? 'mouse' : '',
    chat: s.chat,
    left_for: [...s.leftFor],
    depth: Math.max(0, ...s.pages.map((page) => page.depth ?? 0)),
    copies: s.copies,
    hidden: s.hidden,
    pages: pages()
      .slice(0, MAX_PAGES)
      .map((page) => [page.path.slice(0, 200), page.ms] as const),
  })

  /** The tally so far: its arrays are never changed in place, so they are the state's own. */
  const state = (): TMarksTallyState => ({ ...s })

  return {
    s,
    at,
    page_at,
    depth,
    active,
    click,
    link,
    chat,
    wrote,
    copy,
    hidden,
    visible,
    duration,
    pages,
    summary,
    moments: (): ReadonlyArray<TMarksMoment> => s.moments,
    state,
  }
}

/** What a recording says the reader did, counted as it goes; `state` carries it on to the next page. */
export const new_tally = (initial?: TMarksTallyState) => {
  const c = counter(initial)
  const add = (event: TMarkEvent): void => {
    const t = event.t
    c.at(t)
    switch (event.k) {
      case 'page':
        return c.page_at(event.path, t)
      case 'depth':
        return c.depth(event.path, event.pct)
      case 'move':
        c.s.mouse = true
        return c.active(t)
      case 'touch':
        c.s.touch = true
        return c.active(t)
      case 'click':
        c.active(t)
        return c.click(event.x, event.y, t)
      case 'scroll':
      case 'key':
      case 'resize':
        return c.active(t)
      case 'link':
        return c.link(event.href, event.text || undefined, t)
      case 'chat':
        return c.chat(t)
      case 'wrote':
        return c.wrote(t)
      case 'copy':
        return c.copy(event.text, t)
      case 'hidden':
        return c.hidden(t)
      case 'visible':
        return c.visible(t)
      case 'start':
        return
    }
  }
  return { add, summary: c.summary, pages: c.pages, moments: c.moments, duration: c.duration, state: c.state }
}
export type TMarksTally = ReturnType<typeof new_tally>

/* ── rrweb, before December 2026 ─────────────────────────────────────────── */

// rrweb's numbers.
const INCREMENTAL = 3
const META = 4
const CUSTOM = 5
const MOUSE_MOVE = 1
const MOUSE_INTERACTION = 2
const TOUCH_MOVE = 6
const CLICK = 2
const TOUCH_START = 7

/** Odd values are left out, not the event: an rrweb recording says what it says. */
const maybe = <S extends Schema.Top>(schema: S) => Schema.optionalKey(Schema.catchDecoding<S>(() => Effect.succeedNone)(schema))

/** What a tally reads of an rrweb event's `data`: a page's address, a mark the recorder added (`tag`, `payload`), a pointer's doing. */
const RrwebData = Schema.Struct({
  href: maybe(Schema.String),
  tag: maybe(Schema.String),
  payload: maybe(
    Schema.Struct({ path: maybe(Schema.String), text: maybe(Schema.String), pct: maybe(Schema.Finite), href: maybe(Schema.String) }),
  ),
  source: maybe(Schema.Finite),
  type: maybe(Schema.Number),
  pointerType: maybe(Schema.Number),
  x: maybe(Schema.Finite),
  y: maybe(Schema.Finite),
})

/** What a tally reads of an rrweb event: when, which kind, and its `data`. One without a time says nothing. */
export const RrwebEvent = Schema.Struct({ timestamp: Schema.Finite, type: maybe(Schema.Number), data: maybe(RrwebData) })
export type TRrwebEvent = typeof RrwebEvent.Type

const decode_rrweb = Schema.decodeUnknownOption(RrwebEvent)

/** When an rrweb event happened, ms since 1970; 0 for one that says nothing. Cheap: it orders a visit's every event. */
// effect-allow(no-unknown): the input it reads, an rrweb event as its chunk's JSON had it
export const rrweb_time = (event: unknown): number => {
  const timestamp = Predicate.isObject(event) ? event['timestamp'] : undefined
  return Predicate.isNumber(timestamp) && Number.isFinite(timestamp) ? timestamp : 0
}

/** One rrweb event counted, at `t` ms from the recording's first. */
const count_rrweb = (c: ReturnType<typeof counter>, event: TRrwebEvent, t: number): void => {
  c.at(t)
  const data = event.data
  if (event.type === META && c.s.pages.length === 0) {
    // A recording without its address starts without a page.
    Option.map(url_of(data?.href ?? ''), (url) => c.page_at(url.pathname, t))
  }
  if (event.type === CUSTOM) {
    const payload = data?.payload
    if (Predicate.isUndefined(payload)) return
    const { path, text, pct, href } = payload
    const tag = data?.tag
    if (tag === 'navigate' && path) c.page_at(path, t)
    else if (tag === 'depth' && path && Predicate.isNotUndefined(pct)) c.depth(path, pct)
    else if (tag === 'link' && href) c.link(href, text, t)
    else if (tag === 'chat') c.chat(t)
    else if (tag === 'wrote') c.wrote(t)
    else if (tag === 'copy') c.copy(text, t)
    else if (tag === 'hidden') c.hidden(t)
    else if (tag === 'visible') c.visible(t)
    return
  }
  if (event.type !== INCREMENTAL || Predicate.isUndefined(data)) return
  const source = data.source ?? -1
  // Moving, clicking, scrolling, resizing, typing and touching are what rrweb counts as the reader's doing.
  if (source >= MOUSE_MOVE && source <= TOUCH_MOVE) c.active(t)
  if (source === MOUSE_MOVE) c.s.mouse = true
  if (source === TOUCH_MOVE) c.s.touch = true
  if (source !== MOUSE_INTERACTION) return
  if (data.type === TOUCH_START || data.pointerType === 2) c.s.touch = true
  if (data.type === CLICK) c.click(data.x ?? 0, data.y ?? 0, t)
}

/**
 * What an rrweb recording says the reader did: its pages, clicks, activity
 * and the marks the recorder added then (`navigate`, `link`, `chat`, `wrote`,
 * `copy`, `hidden`, `visible`, `depth`). Events in order of their time.
 */
// effect-allow(no-unknown): the input a Schema decodes (`RrwebEvent`): rrweb's events as their chunks' JSON had them
export const tally_rrweb = (events: ReadonlyArray<unknown>) => {
  const c = counter()
  const read = Arr.getSomes(events.map((event) => decode_rrweb(event)))
  // The first time said, not 0: what every moment counts from.
  const first = Option.getOrElse(
    Arr.findFirst(read, (event) => event.timestamp !== 0),
    () => ({ timestamp: 0 }),
  ).timestamp
  read.forEach((event) => count_rrweb(c, event, Math.max(0, Math.min(MAX_MS, Math.round(event.timestamp - first)))))
  return { summary: c.summary, pages: c.pages, moments: c.moments, duration: c.duration }
}
