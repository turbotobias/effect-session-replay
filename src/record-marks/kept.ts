/**
 * The visit a tab keeps between its pages (`MarksVisit`), read back field by field as its Schema would,
 * without one: a visitor's page loads this with its recorder. What another script left there is no visit.
 */
// effect-allow-file(no-try, no-nullish-compare): a visitor's page loads it with its recorder, with no Effect in it (scripts/cost.mjs --payload; docs/effect-rules.md, hot paths)
// @effect-diagnostics preferEffectArray:off the same
import * as Predicate from 'effect/Predicate'

import { MAX_LEFT_FOR, MAX_MOMENTS, MAX_PAGES, MAX_RECENT, NEVER } from '../marks/count'
import { MARKS_MAX_CHUNKS, MAX_MS } from '../marks/plain'
import type { TMarksMoment, TMarksPage, TMarksTallyState } from '../marks/tally'
import { summary_of, type TTap } from '../story/mark'
import type { MarksVisit } from './shapes'

/** The visit as the tab keeps it (`MarksVisit`). */
export type TMarksVisit = typeof MarksVisit.Type

/** What the kept JSON says of a field, before it is read. */
const said = <A>(value: A, key: string) => (Predicate.hasProperty(value, key) ? value[key] : undefined)
/** A UUID, or the one of all noughts or all fs, as `Schema.isUUID` has it. */
const UUID = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|0{8}-0{4}-0{4}-0{4}-0{12}|f{8}-f{4}-f{4}-f{4}-f{12})$/i
/** A whole number from `least` to `most`. */
const whole = <A>(value: A, most: number, least = 0): value is A & number =>
  Predicate.isNumber(value) && Number.isInteger(value) && value >= least && value <= most
const finite = <A>(value: A): value is A & number => Predicate.isNumber(value) && Number.isFinite(value)
const text = <A>(value: A, most: number): value is A & string => Predicate.isString(value) && value.length <= most
const maybe_text = <A>(value: A, most: number): value is A & (string | undefined) => value === undefined || text(value, most)
const COUNT = 100_000

// effect-allow(no-unknown): what the tab's storage held, read field by field: a guest's page carries no Schema
type TReads<B> = (item: unknown) => B | undefined

/** A list each of whose items `read` reads, `most` at most: one that does not read, and there is none. */
const list = <A, B>(value: A, most: number, read: TReads<B>): ReadonlyArray<B> | undefined => {
  if (!Array.isArray(value) || value.length > most) return undefined
  const items = value.map(read).filter((item) => item !== undefined)
  return items.length === value.length ? items : undefined
}

const tap_of: TReads<TTap> = (value) => {
  if (!Array.isArray(value) || value.length !== 3) return undefined
  const [at, x, y] = value
  return finite(at) && finite(x) && finite(y) ? [at, x, y] : undefined
}
const page_of: TReads<TMarksPage> = (value) => {
  const path = said(value, 'path')
  const at = said(value, 'at')
  const ms = said(value, 'ms')
  const depth = said(value, 'depth')
  return text(path, 300) && whole(at, MAX_MS) && whole(ms, MAX_MS) && (depth === null || whole(depth, 100)) ? { path, at, ms, depth } : undefined
}
const KINDS = ['link', 'chat', 'wrote', 'copy', 'hidden', 'back', 'rage'] as const satisfies ReadonlyArray<TMarksMoment['kind']>
const moment_of: TReads<TMarksMoment> = (value) => {
  const at = said(value, 'at')
  const kind = KINDS.find((one) => one === said(value, 'kind'))
  const words = said(value, 'text')
  const href = said(value, 'href')
  return whole(at, MAX_MS) && kind !== undefined && maybe_text(words, 80) && maybe_text(href, 300)
    ? { at, kind, ...(words === undefined ? {} : { text: words }), ...(href === undefined ? {} : { href }) }
    : undefined
}
const words_of =
  (most: number): TReads<string> =>
  (value) =>
    text(value, most) ? value : undefined

/** The count so far (`MarksTallyState`). */
const tally_of = <A>(value: A): TMarksTallyState | undefined => {
  const last = said(value, 'last')
  const lastActive = said(value, 'lastActive')
  const clicks = said(value, 'clicks')
  const rage = said(value, 'rage')
  const activeMs = said(value, 'activeMs')
  const copies = said(value, 'copies')
  const hidden = said(value, 'hidden')
  const mouse = said(value, 'mouse')
  const touch = said(value, 'touch')
  const chat = said(value, 'chat')
  const recent = list(said(value, 'recent'), MAX_RECENT, tap_of)
  const pages = list(said(value, 'pages'), MAX_PAGES, page_of)
  const moments = list(said(value, 'moments'), MAX_MOMENTS, moment_of)
  const leftFor = list(said(value, 'leftFor'), MAX_LEFT_FOR, words_of(100))
  if (recent === undefined || pages === undefined || moments === undefined || leftFor === undefined) return undefined
  if (!whole(last, MAX_MS) || !whole(lastActive, MAX_MS, NEVER) || !whole(activeMs, MAX_MS)) return undefined
  if (!whole(clicks, COUNT) || !whole(rage, COUNT) || !whole(copies, COUNT) || !whole(hidden, COUNT)) return undefined
  if (!Predicate.isBoolean(mouse) || !Predicate.isBoolean(touch) || (chat !== 0 && chat !== 1 && chat !== 2)) return undefined
  return { last, lastActive, clicks, rage, activeMs, copies, hidden, mouse, touch, chat, recent, pages, moments, leftFor }
}

/** The visit in what the tab kept, or none. */
export const marks_visit_in = <A>(kept: A): TMarksVisit | undefined => {
  const id = said(kept, 'id')
  const seq = said(kept, 'seq')
  const startedAt = said(kept, 'startedAt')
  const at = said(kept, 'at')
  const paths = list(said(kept, 'paths'), MAX_PAGES, words_of(300))
  const tally = tally_of(said(kept, 'tally'))
  const chattedBefore = said(kept, 'chattedBefore')
  const openedChat = said(kept, 'openedChat')
  const wrote = said(kept, 'wrote')
  const stopped = said(kept, 'stopped')
  if (!Predicate.isString(id) || !UUID.test(id) || !whole(seq, MARKS_MAX_CHUNKS) || !finite(startedAt) || !finite(at)) return undefined
  if (paths === undefined || tally === undefined) return undefined
  if (!Predicate.isBoolean(chattedBefore) || !Predicate.isBoolean(openedChat) || !Predicate.isBoolean(wrote) || !Predicate.isBoolean(stopped))
    return undefined
  const story = summary_of(said(kept, 'story'))
  return { id, seq, startedAt, at, paths, tally, chattedBefore, openedChat, wrote, stopped, ...(story === undefined ? {} : { story }) }
}

/** The visit a tab kept as text: none for nothing, and for what is not JSON. */
export const marks_visit_read = (kept: string | null): TMarksVisit | undefined => {
  if (kept === null) return undefined
  try {
    // @effect-diagnostics-next-line globalJson:off Schema is 14.9 kB gzipped of a guest's page; every field read of it is checked
    return marks_visit_in(JSON.parse(kept))
  } catch {
    return undefined
  }
}
