/**
 * The counting of a recording (`./tally.ts`, which gives it too, with its Schemas): clicks and bursts of
 * them, the time they were active, each page and how far down it, and the moments worth a line.
 *
 * No Effect and no Schema: a visitor's page counts as it records, and loads this with its recorder.
 */
// effect-allow-file(no-try, no-nullish-compare): a visitor's page loads it with its recorder, with no Effect in it (scripts/cost.mjs --payload; docs/effect-rules.md, hot paths)
// @effect-diagnostics preferEffectArray:off the same
import type * as Types from 'effect/Types'

import { RAGE_TAPS, burst_of } from '../story/mark'
import type { TMarkEvent } from './format'
import { MAX_MS } from './plain'
import type { TMarksMoment, TMarksPage, TMarksTallyState } from './tally'
import type { TMarksSummary } from './visit'

/** Longer than this without a move, a scroll, a click or a key is idle. */
export const IDLE_MS = 10_000
export const MAX_MOMENTS = 200
export const MAX_PAGES = 50
export const MAX_LEFT_FOR = 20
/** The most of a burst's clicks kept: past `RAGE_TAPS` it is counted already. */
export const MAX_RECENT = 10
/** What the state says in `lastActive` before they were ever active. */
export const NEVER = -1

/** The count as it is kept while it is counted: the state, each field set anew as it changes. */
type TCounting = Types.Mutable<TMarksTallyState>

/** A tally that has counted nothing. */
export const TALLY_NONE: TMarksTallyState = {
  last: 0,
  lastActive: NEVER,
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

/** Where a link went, as a word: its host, `email` or `phone`; nothing for an address that is not one. */
const went_to = (href: string): string => {
  try {
    const { protocol, hostname } = new URL(href)
    return protocol === 'mailto:' ? 'email' : protocol === 'tel:' ? 'phone' : hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** The counting both formats share: what happened, at what ms from the start. */
export const counter = (initial?: TMarksTallyState) => {
  const s: TCounting = { ...(initial ?? TALLY_NONE) }

  const moment = (value: TMarksMoment) => {
    if (s.moments.length < MAX_MOMENTS) s.moments = [...s.moments, value]
  }
  const at = (t: number) => {
    s.last = Math.max(s.last, t)
  }
  const page_at = (path: string, t: number) => {
    const previous = s.pages.at(-1)
    if (previous?.path === path) return
    const pages = previous === undefined ? s.pages : [...s.pages.slice(0, -1), { ...previous, ms: Math.max(0, t - previous.at) }]
    s.pages = pages.length < MAX_PAGES ? [...pages, { path: path.slice(0, 300), at: t, ms: 0, depth: null }] : pages
  }
  const depth = (path: string, pct: number) => {
    const seen = s.pages.findLastIndex((page) => page.path === path)
    if (seen < 0) return
    s.pages = s.pages.map((page, each) => (each === seen ? { ...page, depth: Math.max(page.depth ?? 0, Math.round(pct)) } : page))
  }
  const active = (t: number) => {
    const last = s.lastActive
    if (last !== NEVER && t > last && t - last < IDLE_MS) s.activeMs = Math.min(MAX_MS, s.activeMs + t - last)
    s.lastActive = Math.max(last, t)
  }
  const click = (x: number, y: number, t: number) => {
    s.clicks += 1
    s.recent = burst_of(s.recent, [t, x, y]).slice(-MAX_RECENT)
    if (s.recent.length === RAGE_TAPS) {
      s.rage += 1
      moment({ at: t, kind: 'rage' })
    }
  }
  const link = (href: string, text: string | undefined, t: number) => {
    const host = went_to(href)
    if (host !== '' && !s.leftFor.includes(host) && s.leftFor.length < MAX_LEFT_FOR) s.leftFor = [...s.leftFor, host]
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
    s.pages.map((page, index) => (index === s.pages.length - 1 ? { ...page, ms: Math.max(0, duration() - page.at) } : page))

  const summary = (): TMarksSummary => ({
    clicks: s.clicks,
    rage: s.rage,
    active_ms: s.activeMs,
    input: s.touch ? 'touch' : s.mouse ? 'mouse' : '',
    chat: s.chat,
    left_for: [...s.leftFor],
    depth: s.pages.reduce((deepest, page) => Math.max(deepest, page.depth ?? 0), 0),
    copies: s.copies,
    hidden: s.hidden,
    pages: pages().map((page) => [page.path.slice(0, 200), page.ms] as const),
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
