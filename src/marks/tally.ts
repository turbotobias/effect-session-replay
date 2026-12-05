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
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

import { MAX_MS, Text, type TMarkEvent } from './format'
import type { TMarksSummary } from './visit'

/** A page of the visit: when it opened, how long they were on it, and how far down they got, in %, when said. */
export type TMarksPage = {
  readonly path: string
  readonly at: number
  readonly ms: number
  readonly depth: number | null
}

/** A moment worth a line on the visit's timeline. */
export type TMarksMoment = {
  readonly at: number
  readonly kind: 'link' | 'chat' | 'wrote' | 'copy' | 'hidden' | 'back' | 'rage'
  readonly text?: string | undefined
  readonly href?: string | undefined
}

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
  pages: Schema.Array(
    Schema.Struct({ path: Text(300), at: Int(0, MAX_MS), ms: Int(0, MAX_MS), depth: Schema.NullOr(Int(0, 100)) }),
  ).check(Schema.isMaxLength(MAX_PAGES)),
  moments: Schema.Array(
    Schema.Struct({
      at: Int(0, MAX_MS),
      kind: Schema.Literals(['link', 'chat', 'wrote', 'copy', 'hidden', 'back', 'rage']),
      text: Schema.optional(Text(80)),
      href: Schema.optional(Text(300)),
    }),
  ).check(Schema.isMaxLength(MAX_MOMENTS)),
  leftFor: Schema.Array(Text(100)).check(Schema.isMaxLength(MAX_LEFT_FOR)),
})
export type TMarksTallyState = typeof MarksTallyState.Type

/** The count as it is kept while it is counted. */
type TCounting = {
  last: number
  lastActive: number
  clicks: number
  rage: number
  activeMs: number
  copies: number
  hidden: number
  mouse: boolean
  touch: boolean
  chat: 0 | 1 | 2
  recent: Array<readonly [number, number, number]>
  pages: Array<TMarksPage>
  moments: Array<TMarksMoment>
  leftFor: Array<string>
}

const counting_from = (initial: TMarksTallyState | undefined): TCounting =>
  initial === undefined
    ? {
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
    : {
        ...initial,
        recent: initial.recent.map(([when, x, y]) => [when, x, y] as const),
        pages: initial.pages.map((page) => ({ ...page })),
        moments: [...initial.moments],
        leftFor: [...initial.leftFor],
      }

const url_of = Option.liftThrowable((href: string) => new URL(href))

/** Where a link went, as a word: its host, `email` or `phone`. */
const hostname = (href: string): string | undefined =>
  Option.getOrUndefined(
    Option.flatMap(url_of(href), (url) =>
      url.protocol === 'mailto:'
        ? Option.some('email')
        : url.protocol === 'tel:'
          ? Option.some('phone')
          : Option.fromUndefinedOr(url.hostname.replace(/^www\./, '') || undefined),
    ),
  )

/** The counting both formats share: what happened, at what ms from the start. */
const counter = (initial?: TMarksTallyState) => {
  const s = counting_from(initial)

  const moment = (value: TMarksMoment) => {
    if (s.moments.length < MAX_MOMENTS) s.moments.push(value)
  }
  const at = (t: number) => {
    s.last = Math.max(s.last, t)
  }
  const page_at = (path: string, t: number) => {
    const previous = s.pages.at(-1)
    if (previous?.path === path) return
    if (previous !== undefined) s.pages[s.pages.length - 1] = { ...previous, ms: Math.max(0, t - previous.at) }
    if (s.pages.length < MAX_PAGES) s.pages.push({ path: path.slice(0, 300), at: t, ms: 0, depth: null })
  }
  const depth = (path: string, pct: number) => {
    const index = s.pages.findLastIndex((page) => page.path === path)
    const page = s.pages[index]
    if (page !== undefined) s.pages[index] = { ...page, depth: Math.max(page.depth ?? 0, Math.round(pct)) }
  }
  const active = (t: number) => {
    const gap = t - s.lastActive
    if (s.lastActive >= 0 && gap > 0 && gap < IDLE_MS) s.activeMs = Math.min(MAX_MS, s.activeMs + gap)
    s.lastActive = Math.max(s.lastActive, t)
  }
  const click = (x: number, y: number, t: number) => {
    s.clicks += 1
    s.recent = s.recent.filter(([when, cx, cy]) => t - when < RAGE_MS && Math.hypot(cx - x, cy - y) < RAGE_PX)
    s.recent.push([t, x, y])
    if (s.recent.length === RAGE_CLICKS) {
      s.rage += 1
      moment({ at: t, kind: 'rage' })
    }
  }
  const link = (href: string, text: string | undefined, t: number) => {
    const host = hostname(href)
    if (host !== undefined && !s.leftFor.includes(host) && s.leftFor.length < MAX_LEFT_FOR) s.leftFor.push(host)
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

  const state = (): TMarksTallyState => ({
    ...s,
    recent: s.recent.map(([when, x, y]) => [when, x, y] as const),
    pages: [...s.pages],
    moments: [...s.moments],
    leftFor: [...s.leftFor],
  })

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

const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? Reflect.get(value, key) : undefined
const number_of = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)
const text_of = (value: unknown) => (typeof value === 'string' ? value : undefined)
const is_record = (value: unknown) => typeof value === 'object' && value !== null && !Array.isArray(value)

/** When an rrweb event happened, ms since 1970; 0 for one that says nothing. */
export const rrweb_time = (event: unknown): number => number_of(field(event, 'timestamp')) ?? 0

/**
 * What an rrweb recording says the reader did: its pages, clicks, activity
 * and the marks the recorder added then (`navigate`, `link`, `chat`, `wrote`,
 * `copy`, `hidden`, `visible`, `depth`). Events in order of their time.
 */
export const tally_rrweb = (events: ReadonlyArray<unknown>) => {
  const c = counter()
  let first = 0
  for (const event of events) {
    const timestamp = number_of(field(event, 'timestamp'))
    if (!is_record(event) || timestamp === undefined) continue
    if (first === 0) first = timestamp
    const t = Math.max(0, Math.min(MAX_MS, Math.round(timestamp - first)))
    c.at(t)
    const type = field(event, 'type')
    const data = field(event, 'data')

    if (type === META && c.s.pages.length === 0) {
      // A recording without its address starts without a page.
      Option.map(url_of(text_of(field(data, 'href')) ?? ''), (url) => c.page_at(url.pathname, t))
    }
    if (type === CUSTOM) {
      const tag = text_of(field(data, 'tag'))
      const payload = field(data, 'payload')
      if (!is_record(payload)) continue
      const path = text_of(field(payload, 'path'))
      const text = text_of(field(payload, 'text'))
      const pct = number_of(field(payload, 'pct'))
      const href = text_of(field(payload, 'href'))
      if (tag === 'navigate' && path) c.page_at(path, t)
      else if (tag === 'depth' && path && pct !== undefined) c.depth(path, pct)
      else if (tag === 'link' && href) c.link(href, text, t)
      else if (tag === 'chat') c.chat(t)
      else if (tag === 'wrote') c.wrote(t)
      else if (tag === 'copy') c.copy(text, t)
      else if (tag === 'hidden') c.hidden(t)
      else if (tag === 'visible') c.visible(t)
      continue
    }
    if (type !== INCREMENTAL || !is_record(data)) continue
    const source = number_of(field(data, 'source')) ?? -1
    // Moving, clicking, scrolling, resizing, typing and touching are what rrweb counts as the reader's doing.
    if (source >= MOUSE_MOVE && source <= TOUCH_MOVE) c.active(t)
    if (source === MOUSE_MOVE) c.s.mouse = true
    if (source === TOUCH_MOVE) c.s.touch = true
    if (source !== MOUSE_INTERACTION) continue
    if (field(data, 'type') === TOUCH_START || field(data, 'pointerType') === 2) c.s.touch = true
    if (field(data, 'type') === CLICK) c.click(number_of(field(data, 'x')) ?? 0, number_of(field(data, 'y')) ?? 0, t)
  }
  return { summary: c.summary, pages: c.pages, moments: c.moments, duration: c.duration }
}
