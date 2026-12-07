/**
 * The head's rules that need no Schema: its limits, its names, the tags a
 * product puts on a visit, and the header it travels in.
 *
 * Their own module so that the DOM recorder (`../record-dom`), which a page
 * that is not an Effect UI app loads beside rrweb, carries no Schema: what it
 * builds is checked here as the Worker's Schemas will check it
 * (`./shape.ts`, which re-exports all of this under the names it always had).
 *
 * Total and synchronous, so plain functions (R1).
 */
import * as Option from 'effect/Option'

import type { TReplayHead, TUtm } from './shape'

/** A replay's id: 32 hex digits, made by the tab (a UUID without its dashes). */
export const REPLAY_ID = /^[0-9a-f]{32}$/

/**
 * A visit away for longer than this is over: the next page starts another —
 * and a replay whose last event is older will gain no chunk (the tab's
 * `visit_at`).
 */
export const VISIT_GAP_MS = 30 * 60 * 1000

/** How many pages a head names; a visit to more counts the rest. */
export const PAGES_NAMED = 12

/** How much of a page's path a head keeps. */
export const PATH_KEPT = 80

/** The newest a chunk's number may be: a tab past it is not reading, it is stuck. */
export const MAX_SEQ = 4_999

/** The most one chunk may weigh, gzipped. A full picture of the atlas is a few hundred kB. */
export const MAX_CHUNK_BYTES = 2 * 1024 * 1024

/** The most the head's header may weigh. */
export const MAX_HEAD_CHARS = 2_048

/**
 * A replay recorded as Effect UI's message log: the head says so (`format`),
 * and every chunk does too (`./log.ts`).
 */
export const LOG_FORMAT = 'eui-log'

/**
 * A replay recorded as rrweb's events, by a page that is not an Effect UI app
 * (`../record-dom`, effect-session-replay v0.2.0): each chunk is a JSON array of them.
 * A head without a format is one too: Pace's recorder before 2026-12-05.
 */
export const RRWEB_FORMAT = 'rrweb'

/** Every format a head may say, in the order they came. A format is only ever added. */
export const FORMATS = [LOG_FORMAT, RRWEB_FORMAT] as const
export type TReplayFormat = (typeof FORMATS)[number]

/** How much of a build's name a head keeps: `Date.now().toString(36)` is eight. */
export const BUILD_KEPT = 40

/**
 * The header the head travels in: the core's, whatever the product. Pace's
 * tabs sent `x-pace-replay` until effect-session-replay v0.1.0.
 */
export const HEAD_HEADER = 'x-replay-head'

/** How much of one `utm_*` value a head keeps. */
export const UTM_KEPT = 100

/** The campaign tags a head keeps, in the order a head too heavy lets them go — last first. */
export const UTM_KEYS = ['source', 'medium', 'campaign', 'term', 'content'] as const

/* ── Tags: whose visit, as the product names it ──────────────────────────── */

/** A tag's name: a short word of the product's (`device`, `lang`). */
export const TAG_NAME = /^[a-z][a-z0-9_]{0,23}$/

/** How much of a tag's value a head keeps. */
export const TAG_KEPT = 120

/** How many tags one head carries. */
export const TAGS_MOST = 8

/** A visit's tags: the product's words for whose visit it is (`ReplayTags`). */
export type TReplayTags = Readonly<Record<string, string>>

/**
 * The tags a head may carry, from what a product's page said: names that are
 * names, values cut to {@link TAG_KEPT}, empty ones left out, at most
 * {@link TAGS_MOST}, in the order said. None, nothing — so a head the tab
 * makes always decodes at the Worker.
 */
export const tags_of = (said: Readonly<Record<string, unknown>>): TReplayTags | undefined => {
  const kept: Record<string, string> = {}
  let count = 0
  for (const [name, value] of Object.entries(said)) {
    if (count >= TAGS_MOST) break
    if (!TAG_NAME.test(name) || typeof value !== 'string') continue
    const cut = clip(value, TAG_KEPT)
    if (cut === '') continue
    kept[name] = cut
    count += 1
  }
  return count === 0 ? undefined : kept
}

/* ── A visit's pages and where it came from ──────────────────────────────── */

/** The head with a page opened in it: named, while there is room, and counted. */
export const head_opened = (head: TReplayHead, path: string): TReplayHead => {
  const page = path.slice(0, PATH_KEPT)
  if (head.pages.at(-1) === page) return head
  return {
    ...head,
    pages: head.pages.length >= PAGES_NAMED ? head.pages : [...head.pages, page],
    opened: head.opened + 1,
  }
}

/** The host an address is on, or nothing for one that is not an address (`URL.canParse` is too new). */
const host_of = Option.liftThrowable((address: string): string => new URL(address).host)

/** The host a visit came from, when it came from somewhere else: empty for none, or our own. */
export const referrer_of = (referrer: string, here: string): string =>
  Option.match(host_of(referrer), {
    onNone: () => '',
    onSome: (host) => (host === here ? '' : host.slice(0, PATH_KEPT)),
  })

/* ── The header ──────────────────────────────────────────────────────────── */

/** A value cut to `most` code units, never leaving half of a character that takes two. */
export const clip = (value: string, most: number): string => {
  const cut = value.slice(0, most)
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut
}

/** What the browser's details are called on a head (D440): what a head too heavy lets go first. */
export const DETAILS = [
  'save_data',
  'connection',
  'memory',
  'cores',
  'touch_points',
  'pixel_ratio',
  'standalone',
  'reduced_motion',
  'dark',
  'display',
  'languages',
] as const satisfies ReadonlyArray<keyof TReplayHead>
export type TDetail = (typeof DETAILS)[number]

/**
 * The head as its header says it: JSON, every character past ASCII written
 * `\uXXXX` — a header carries Latin-1 at most, and `fetch` throws on Thai —
 * and, while it weighs more than the Worker takes (`MAX_HEAD_CHARS`), the
 * least of what it says let go: the browser's details first (`DETAILS`, D440),
 * then the campaign tags, last first (D433), then the product's own tags,
 * last first. A visit is never refused for what it says of the visitor.
 */
export const head_header = (head: TReplayHead): string => {
  let kept = head
  let text = ascii_json(kept)
  for (const let_go of LET_GO) {
    if (text.length <= MAX_HEAD_CHARS) break
    kept = let_go(kept)
    text = ascii_json(kept)
  }
  return text
}

/** A head without one of the browser's details. */
const without = (head: TReplayHead, detail: TDetail): TReplayHead => {
  const less = { ...head }
  delete less[detail]
  return less
}

/** A head with only the first `keep` campaign tags it had, and none when that is none. */
const utm_kept = (head: TReplayHead, keep: number): TReplayHead => {
  const { utm, ...bare } = head
  const kept = utm === undefined ? undefined : utm_with(utm, UTM_KEYS.slice(0, keep))
  return kept === undefined ? bare : { ...bare, utm: kept }
}

/** A head with only the first `keep` of the product's tags, and none when that is none. */
const tags_kept = (head: TReplayHead, keep: number): TReplayHead => {
  const { tags, ...bare } = head
  if (tags === undefined) return bare
  const kept = Object.fromEntries(Object.entries(tags).slice(0, keep))
  return Object.keys(kept).length === 0 ? bare : { ...bare, tags: kept }
}

/**
 * What a head too heavy lets go, one at a time, in order: the details, then
 * the campaign tags, last first, then the product's tags, last first.
 */
const LET_GO: ReadonlyArray<(head: TReplayHead) => TReplayHead> = [
  ...DETAILS.map((detail) => (head: TReplayHead) => without(head, detail)),
  ...UTM_KEYS.map((_, at) => (head: TReplayHead) => utm_kept(head, UTM_KEYS.length - 1 - at)),
  ...Array.from({ length: TAGS_MOST }, (_, at) => (head: TReplayHead) => tags_kept(head, TAGS_MOST - 1 - at)),
]

/** JSON with every character past ASCII escaped: what `JSON.parse` reads back as it was. */
const ascii_json = (value: TReplayHead): string =>
  // Past `~`: JSON has already escaped everything below a space.
  JSON.stringify(value).replace(
    /[^ -~]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  )

/** The tags of `utm` named in `keys`: none, nothing. */
const utm_with = (utm: TUtm, keys: ReadonlyArray<(typeof UTM_KEYS)[number]>): TUtm | undefined => {
  const kept: Partial<Record<(typeof UTM_KEYS)[number], string>> = {}
  for (const key of keys) {
    const value = utm[key]
    if (value !== undefined) kept[key] = value
  }
  return Object.keys(kept).length === 0 ? undefined : kept
}
