/**
 * A session replay, as the tab sends it, the product's Worker keeps it and its
 * console reads it.
 *
 * A replay is one tab's visit: what the page's parts held and what the reader
 * did in it, recorded in the tab and kept in the product's own bucket — no
 * third party sees any of it.
 *
 * ## The two halves in the bucket
 *
 * - **Chunks**, `chunks/<id>/<seq>`: the events of ten seconds or so, gzipped
 *   by the tab, kept as sent. The console fetches them and plays them.
 * - **A head**, `heads/<newest-first>-<id>`: no body, and in its metadata what
 *   the console's list shows — when, how long, which pages, on what. The tab
 *   sends it whole with every chunk, so the Worker writes it over and never
 *   reads it first. Its key leads with the start counted down from the end of
 *   time, so R2's own order (by key) is newest first, and a page of the list
 *   is one listing.
 *
 * The part of the key after `heads/` is the replay's **name** in the console's
 * addresses: it says both where the head is and which chunks are its own.
 *
 * Total and synchronous, so plain functions (R1); the IO is `../server/store.ts`
 * and `../record`.
 *
 * @see ../server/store.ts — the bucket
 * @see ../record — the tab's half
 */
import * as Arr from 'effect/Array'
import * as Num from 'effect/Number'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { CANVAS_CODECS, COLOUR_MATRIX, COLOUR_PRIMARIES, COLOUR_TRANSFER } from './canvas'
import type { TDomNode } from './dom'
import { REPLAY_PROBLEMS } from './drawn'
import { StorySummary } from './story'
import { Who, Why } from '../who/shape'

import {
  BUILD_KEPT,
  FORMATS,
  PAGES_NAMED,
  PATH_KEPT,
  REPLAY_ID,
  TAG_KEPT,
  TAG_NAME,
  TAGS_MOST,
  UTM_KEPT,
  UTM_KEYS,
  clip,
  type TDetail,
} from './plain'

export * from './plain'

/** A replay's id as a value: branded, so it is never taken for another id. */
export const ReplayId = Schema.String.check(Schema.isPattern(REPLAY_ID)).pipe(
  Schema.brand('ReplayId'),
)

/** A chunk's number in its visit, from 0, as its key says it: branded, so it is never taken for another number. */
export const ChunkSeq = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).pipe(Schema.brand('ChunkSeq'))
export type TChunkSeq = typeof ChunkSeq.Type

/** A replay's name in an address: its head's key after `heads/`. */
export const REPLAY_NAME = /^(\d{13})-([0-9a-f]{32})$/

const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
const Moment = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))

/** A browser's language as BCP 47 says it (`th-TH`, `en`, `zh-Hant-TW`): at most 35 characters. */
export const LANGUAGE = /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8}){0,6}$/
const LANGUAGE_MOST = 35

/** An IANA time zone's name (`Asia/Bangkok`, `Etc/GMT+7`): at most 64 characters. */
export const TIME_ZONE = /^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/

const UtmValue = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(UTM_KEPT))

/** The `utm_*` tags the link a visit landed by carried: only those it had. */
export const Utm = Schema.Struct({
  source: Schema.optionalKey(UtmValue),
  medium: Schema.optionalKey(UtmValue),
  campaign: Schema.optionalKey(UtmValue),
  term: Schema.optionalKey(UtmValue),
  content: Schema.optionalKey(UtmValue),
})
export type TUtm = typeof Utm.Type

const Language = Schema.String.check(Schema.isMaxLength(LANGUAGE_MOST), Schema.isPattern(LANGUAGE))

/** How many of the languages a browser asks for a head keeps, first first. */
export const LANGUAGES_KEPT = 5

/**
 * The ad click ids a landing link can carry — Google's, Meta's, Microsoft's,
 * TikTok's, LinkedIn's, X's. A head keeps the NAME of the first one present,
 * never its value: the value is an id the ad network made for this click.
 */
export const AD_CLICKS = [
  'gclid',
  'gbraid',
  'wbraid',
  'dclid',
  'fbclid',
  'msclkid',
  'ttclid',
  'li_fat_id',
  'twclid',
] as const

/** The format a head says its chunks are in: one of `FORMATS`. */
export const ReplayFormat = Schema.Literals(FORMATS)

/** A visit's tags as a head carries them (`tags_of` makes them so in the tab). */
export const Tags = Schema.Record(
  Schema.String.check(Schema.isPattern(TAG_NAME)),
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(TAG_KEPT)),
).check(Schema.isMaxProperties(TAGS_MOST))

/** A screen's side in CSS pixels. */
const Pixels = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 19_999 }))

/** The whole screen, CSS pixels: `screen.width` × `screen.height` (the window is `width`, `height`). */
export const Display = Schema.Struct({ width: Pixels, height: Pixels })

/** CSS pixels to the device's: `devicePixelRatio`, to two places. */
const PixelRatio = Schema.Finite.check(Schema.isBetween({ minimum: 0.25, maximum: 10 }))
const TouchPoints = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 50 }))
const Cores = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1_024 }))
/** `navigator.deviceMemory`, in GB, as Chromium rounds it (0.25 … 8). */
const Memory = Schema.Finite.check(Schema.isBetween({ minimum: 0.1, maximum: 1_024 }))
/** `navigator.connection.effectiveType`, as Chromium says it: `4g`, `3g`, `2g`, `slow-2g`. */
const Connection = Schema.String.check(Schema.isPattern(/^[a-z0-9-]{1,10}$/))

/**
 * What the tab knows of its visit, sent whole with every chunk.
 *
 * `pages` are paths, never with their query; `referrer` is the host the visit
 * came from, empty for none or our own. What the browser says of itself is
 * read once, as a visit starts, each only when it says it and it is what its
 * name says (`visitor_of`): its languages, its time zone, the campaign tags of
 * the link it landed by, the screen, its pixel ratio and touch points, whether
 * it asks for dark mode and less motion, opened from the home screen, its
 * cores and memory, the connection it thinks it has and whether it asks to
 * save data — and the name of an ad click id in the landing link, never the
 * id. `reduced_motion`, `standalone` and `save_data` are kept only when true.
 *
 * Every optional key came after the first heads were kept: a head from before
 * has none of them.
 */
export const ReplayHead = Schema.Struct({
  started: Moment,
  last: Moment,
  pages: Schema.Array(Schema.String.check(Schema.isMaxLength(PATH_KEPT))).check(
    Schema.isMaxLength(PAGES_NAMED),
  ),
  /** Every page the visit opened, counted, named in `pages` or not. */
  opened: Count,
  events: Count,
  bytes: Count,
  width: Count,
  height: Count,
  signed_in: Schema.Boolean,
  referrer: Schema.String.check(Schema.isMaxLength(PATH_KEPT)),
  language: Schema.optionalKey(Language),
  time_zone: Schema.optionalKey(Schema.String.check(Schema.isPattern(TIME_ZONE))),
  utm: Schema.optionalKey(Utm),
  languages: Schema.optionalKey(
    Schema.Array(Language).check(Schema.isMinLength(1), Schema.isMaxLength(LANGUAGES_KEPT)),
  ),
  display: Schema.optionalKey(Display),
  pixel_ratio: Schema.optionalKey(PixelRatio),
  touch_points: Schema.optionalKey(TouchPoints),
  dark: Schema.optionalKey(Schema.Boolean),
  reduced_motion: Schema.optionalKey(Schema.Boolean),
  standalone: Schema.optionalKey(Schema.Boolean),
  cores: Schema.optionalKey(Cores),
  memory: Schema.optionalKey(Memory),
  connection: Schema.optionalKey(Connection),
  save_data: Schema.optionalKey(Schema.Boolean),
  ad: Schema.optionalKey(Schema.Literals(AD_CLICKS)),
  /**
   * The format the chunks are in — Effect UI's message log, or rrweb's events —
   * and the build that recorded them, which the player compares with its own. A
   * head without them is an older recorder's: rrweb too.
   */
  format: Schema.optionalKey(ReplayFormat),
  build: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(BUILD_KEPT))),
  /**
   * The product's own words for whose visit it is (`ReplayTags`): at
   * most eight, each a short name and a value. The Worker tells them to the
   * product's `ReplayVisits`, and keeps on the head only those it says to.
   */
  tags: Schema.optionalKey(Tags),
  /**
   * What the visit's story says so far (`effect-session-replay/story`): its errors, requests failed
   * and slow, rage and dead taps, its slowest load and the product's steps reached. What a list
   * filters by.
   */
  story: Schema.optionalKey(StorySummary),
})
export type TReplayHead = typeof ReplayHead.Type

/**
 * What a visit's start says of the browser, each only when it is one: its
 * language, time zone and campaign tags, its details and the ad click's name.
 */
export type TVisitor = Pick<TReplayHead, 'language' | 'time_zone' | 'utm' | 'ad' | TDetail>

/** `{ [key]: value }` when there is a value, nothing when there is none: what a head keeps of what was said. */
const kept = <K extends string, A>(key: K, value: Option.Option<A>): { readonly [P in K]?: A } =>
  Option.match(value, { onNone: () => ({}), onSome: (one) => Record.singleton(key, one) })

/** What a landing link's query says under `key`, trimmed: none for a key it does not have, or with nothing after it. */
const said_in = (query: URLSearchParams, key: string): Option.Option<string> =>
  Option.fromNullOr(query.get(key)).pipe(Option.map(Str.trim), Option.filter(Str.isNonEmpty))

/** The `utm_*` tags of a landing link's query (`?utm_source=x`), trimmed and cut: none, nothing. */
export const utm_of = (search: string): TUtm | undefined => {
  const query = new URLSearchParams(search)
  const tags = Record.fromEntries(Arr.map(UTM_KEYS, (key) => [key, said_in(query, `utm_${key}`)] as const))
  const kept = Record.map(Record.getSomes(tags), (value) => clip(value, UTM_KEPT))
  return Record.isEmptyRecord(kept) ? undefined : kept
}

/**
 * The name of the first ad click id the landing link's query carries
 * (`?gclid=…` → `gclid`), in `AD_CLICKS`' order: never its value.
 */
export const ad_of = (search: string): (typeof AD_CLICKS)[number] | undefined => {
  const query = new URLSearchParams(search)
  return Option.getOrUndefined(Arr.findFirst(AD_CLICKS, (name) => Option.isSome(said_in(query, name))))
}

/**
 * What the browser says of itself as a visit starts, as it says it. A
 * browser's `navigator` is not always what its types say, so each is decoded
 * by `visitor_of` before a head keeps it, never trusted.
 */
export const BrowserSaid = Schema.Struct({
  /** `navigator.language`. */
  language: Schema.String,
  /** The time zone `Intl` resolves. */
  time_zone: Schema.String,
  /** `location.search`: read for its tags and an ad click's name, never kept. */
  search: Schema.String,
  /** `navigator.languages`. */
  languages: Schema.optionalKey(Schema.Unknown),
  /** `{ width: screen.width, height: screen.height }`. */
  display: Schema.optionalKey(Schema.Unknown),
  /** `devicePixelRatio`. */
  pixel_ratio: Schema.optionalKey(Schema.Unknown),
  /** `navigator.maxTouchPoints`. */
  touch_points: Schema.optionalKey(Schema.Unknown),
  /** `(prefers-color-scheme: dark)` matches. */
  dark: Schema.optionalKey(Schema.Unknown),
  /** `(prefers-reduced-motion: reduce)` matches. */
  reduced_motion: Schema.optionalKey(Schema.Unknown),
  /** `(display-mode: standalone)` matches, or `navigator.standalone` (iOS). */
  standalone: Schema.optionalKey(Schema.Unknown),
  /** `navigator.hardwareConcurrency`. */
  cores: Schema.optionalKey(Schema.Unknown),
  /** `navigator.deviceMemory` (Chromium). */
  memory: Schema.optionalKey(Schema.Unknown),
  /** `navigator.connection.effectiveType` (Chromium). */
  connection: Schema.optionalKey(Schema.Unknown),
  /** `navigator.connection.saveData` (Chromium). */
  save_data: Schema.optionalKey(Schema.Unknown),
})
export type TBrowserSaid = typeof BrowserSaid.Type

const is_language = Schema.is(Language)
const decode_display = Schema.decodeUnknownOption(Display)
const decode_touch_points = Schema.decodeUnknownOption(TouchPoints)
const decode_cores = Schema.decodeUnknownOption(Cores)
const decode_memory = Schema.decodeUnknownOption(Memory)
const decode_connection = Schema.decodeUnknownOption(Connection)
/** Only `true` is said: `reduced_motion`, `standalone` and `save_data` are kept only when they are. */
const decode_true = Schema.decodeUnknownOption(Schema.Literal(true))

/**
 * What the head keeps of the browser as a visit starts, from what it says
 * (`TBrowserSaid`). A value that is not what its name says is left out, so a
 * head the tab makes always decodes at the Worker.
 */
export const visitor_of = (said: TBrowserSaid): TVisitor => {
  const listed = Arr.isArray(said.languages) ? said.languages : []
  const languages = Arr.take(Arr.filter(listed, is_language), LANGUAGES_KEPT)
  return {
    ...kept('language', Option.liftPredicate(said.language, is_language)),
    ...kept(
      'time_zone',
      Option.liftPredicate(said.time_zone, (zone) => TIME_ZONE.test(zone) && zone !== 'Etc/Unknown'),
    ),
    ...kept('utm', Option.fromUndefinedOr(utm_of(said.search))),
    ...kept('languages', Option.liftPredicate(languages, Arr.isReadonlyArrayNonEmpty)),
    ...kept('display', decode_display(said.display)),
    // 2.625 stays; a zoomed page's 1.100000023841858 is 1.1.
    ...kept(
      'pixel_ratio',
      Option.liftPredicate(said.pixel_ratio, Predicate.isNumber).pipe(
        Option.map(Num.round(2)),
        Option.filter(Schema.is(PixelRatio)),
      ),
    ),
    ...kept('touch_points', decode_touch_points(said.touch_points)),
    ...kept('dark', Option.liftPredicate(said.dark, Predicate.isBoolean)),
    ...kept('reduced_motion', decode_true(said.reduced_motion)),
    ...kept('standalone', decode_true(said.standalone)),
    ...kept('cores', decode_cores(said.cores)),
    ...kept('memory', decode_memory(said.memory)),
    ...kept('connection', decode_connection(said.connection)),
    ...kept('save_data', decode_true(said.save_data)),
    ...kept('ad', Option.fromUndefinedOr(ad_of(said.search))),
  }
}

/**
 * Google's networks, by autonomous system: Google (15169), Google Cloud
 * (396982) and Google's two others (19527, 36040). PageSpeed Insights loads a
 * page from them as plain Chrome — no `Lighthouse` in its agent, no
 * `navigator.webdriver` — so its visits are recorded like any reader's, and
 * marked a robot's (`bot`) for the product to tell apart.
 */
const ROBOT_ASNS = [15169, 396982, 19527, 36040] as const
export const ROBOT_NETWORKS: ReadonlyArray<number> = ROBOT_ASNS

/** Whether a request's `cf.asn` is a robot's network. Anything that is not a number is not. */
export const robot_network = Schema.is(Schema.Literals(ROBOT_ASNS))

/** What the Worker knows that the tab does not say: where, on what. */
export const ReplayWhere = Schema.Struct({
  chunks: Count,
  /** Two letters, as Cloudflare reads the address; empty when it could not. */
  country: Schema.String,
  device: Schema.Literals(['phone', 'tablet', 'desktop']),
  browser: Schema.String,
  /**
   * The system under the browser (`os_of`), the town Cloudflare reads the
   * address to be in, and whether the visit came from a known robot's
   * network (`robot_network`). An older head has none of these, nor of the
   * keys below.
   */
  os: Schema.optionalKey(Schema.String),
  city: Schema.optionalKey(Schema.String),
  bot: Schema.optionalKey(Schema.Boolean),
  /**
   * Who made it, and what said so (`../who`, v0.15.0): a person's when it says nothing. The browser's own name
   * is read for it and not kept.
   */
  who: Schema.optionalKey(Who),
  why: Schema.optionalKey(Why),
  /**
   * More of what Cloudflare reads off the address, each only when it said it:
   * the region (*California*, *Bangkok*), the
   * continent (`EU`), who runs the network (`asOrganization`) and its number,
   * the data centre that answered (`OSL`) and the round trip to it in ms
   * (`clientTcpRtt`). Never the postal code or the coordinates.
   */
  region: Schema.optionalKey(Schema.String),
  continent: Schema.optionalKey(Schema.String),
  network: Schema.optionalKey(Schema.String),
  asn: Schema.optionalKey(Schema.Int),
  colo: Schema.optionalKey(Schema.String),
  rtt_ms: Schema.optionalKey(Schema.Int),
})
export type TReplayWhere = typeof ReplayWhere.Type

/** One row of the console's list: the head, where, and its name. */
export const Replay = Schema.Struct({
  name: Schema.String.check(Schema.isPattern(REPLAY_NAME)),
  ...ReplayHead.fields,
  ...ReplayWhere.fields,
})
export type TReplay = typeof Replay.Type

/** A page of the list, newest first, and where the next one starts. */
export const ReplayList = Schema.Struct({
  replays: Schema.Array(Replay),
  cursor: Schema.NullOr(Schema.String),
})
export type TReplayList = typeof ReplayList.Type

/** One replay opened: its row and the chunks there are of it, by number. */
export const ReplayOpened = Schema.Struct({
  replay: Replay,
  chunks: Schema.Array(Count),
})
export type TReplayOpened = typeof ReplayOpened.Type

/** The head and where, as a head's metadata holds them: one JSON string. */
export const HeadStored = Schema.fromJsonString(
  Schema.Struct({ ...ReplayHead.fields, ...ReplayWhere.fields }),
)

/** The last moment a key can count down from: a start after it is not a start. */
const END = 9_999_999_999_999

/** A replay's name, from when it started and its id. */
export const replay_name = (started: number, id: string): string =>
  `${String(END - Num.clamp(Math.trunc(started), { minimum: 0, maximum: END })).padStart(13, '0')}-${id}`

const decode_id = Schema.decodeUnknownOption(ReplayId)
const decode_seq = Schema.decodeUnknownOption(ChunkSeq)

/** The id a name carries, or null for a name that is not one. */
export const id_of_name = (name: string): typeof ReplayId.Type | null =>
  Option.fromNullishOr(REPLAY_NAME.exec(name)?.[2]).pipe(Option.flatMap(decode_id), Option.getOrNull)

/** Where a replay's head is. */
export const head_key = (name: string): string => `heads/${name}`

/** Where the heads are. */
export const HEADS = 'heads/'

/** Where it is written that a replay was forgotten, so that a chunk still on its way does not bring it back. */
export const forgotten_key = (name: string): string => `${FORGOTTEN}${name}`
export const FORGOTTEN = 'forgotten/'

/** Where a replay's chunks are. */
export const chunks_prefix = (id: string): string => `chunks/${id}/`

/** Where one chunk is: numbered so that the bucket's order is the visit's. */
export const chunk_key = (id: string, seq: number): string =>
  `${chunks_prefix(id)}${String(seq).padStart(5, '0')}`

/** A chunk's number from its key, or null for a key that is not a chunk's. */
export const seq_of_key = (key: string): TChunkSeq | null =>
  Option.fromNullishOr(/\/(\d{5})$/.exec(key)?.[1]).pipe(Option.map(Number), Option.flatMap(decode_seq), Option.getOrNull)

/** The browsers a console names, by their engine, and a product's own app: what `browser_of` says. */
export const BROWSERS = ['App', 'Edge', 'Opera', 'Samsung', 'Firefox', 'Chrome', 'Safari', 'Other'] as const
export type TBrowser = (typeof BROWSERS)[number]

/** The systems a console names: what `os_of` says. */
export const SYSTEMS = ['iOS', 'Android', 'ChromeOS', 'macOS', 'Windows', 'Linux', 'Other'] as const
export type TSystem = (typeof SYSTEMS)[number]

/** The first name whose sign the agent carries, in order, or `Other`. */
const named = <N extends string>(signs: ReadonlyArray<readonly [RegExp, N]>, agent: string): N | 'Other' =>
  Arr.findFirst(signs, ([sign]) => sign.test(agent)).pipe(
    Option.match({ onNone: () => 'Other' as const, onSome: ([, name]) => name }),
  )

/** Edge and Opera wear Chrome's name too, so they go first. */
const BROWSER_SIGNS = [
  // A native recorder's own agent (`swift/`): no browser at all.
  [/ SessionReplayApp\//, 'App'],
  [/Edg\//, 'Edge'],
  [/OPR\//, 'Opera'],
  [/SamsungBrowser\//, 'Samsung'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
] as const satisfies ReadonlyArray<readonly [RegExp, TBrowser]>

/** An iPad that asks for the desktop site says it is a Mac, and is one here. */
const SYSTEM_SIGNS = [
  [/iPhone|iPad|iPod/, 'iOS'],
  [/Android/, 'Android'],
  [/CrOS/, 'ChromeOS'],
  [/Mac OS X|Macintosh/, 'macOS'],
  [/Windows/, 'Windows'],
  [/Linux/, 'Linux'],
] as const satisfies ReadonlyArray<readonly [RegExp, TSystem]>

/**
 * What a reader's browser is, as the console says it: the engine underneath,
 * never its version. Edge and Opera wear Chrome's name too, so they go first.
 */
export const browser_of = (agent: string): TBrowser => named(BROWSER_SIGNS, agent)

/**
 * The system a browser runs on, as a console says it: never its
 * version. An iPad that asks for the desktop site says it is a Mac, and is one
 * here.
 */
export const os_of = (agent: string): TSystem => named(SYSTEM_SIGNS, agent)

/** A phone, a tablet or the rest, from what the browser says it is. */
export const device_of = (agent: string): TReplayWhere['device'] =>
  /iPad|Tablet|Android(?!.*Mobile)/.test(agent)
    ? 'tablet'
    : /Mobi|iPhone|Android/.test(agent)
      ? 'phone'
      : 'desktop'

/* ── The DOM format's shapes ─────────────────────────────────────────────── */
/*
 * `./dom.ts` reads them as types alone (`import type`): the DOM recorder and player run in a
 * guest's tab, which carries no Schema (it would add 15 kB gzipped to `record()`, measured).
 */

/**
 * One of rrweb's events, as the core reads it: its kind, its moment, its data (each reader checks
 * the fields it reads). What `is_dom_event` lets through in a guest's tab, it decodes: a kind and
 * a moment that are finite numbers (and a `delay`, when there is one).
 */
export const DomEvent = Schema.Struct({
  type: Schema.Finite,
  timestamp: Schema.Finite,
  data: Schema.optionalKey(Schema.Unknown),
  /** Set by rrweb's own player as it plays, never recorded. */
  delay: Schema.optionalKey(Schema.Finite),
})

/** A DOM recording's events, as a chunk's JSON says them. */
export const DomEventsJson = DomEvent.pipe(Schema.Array, Schema.fromJsonString)

/** An attribute's value as a serialised node carries it: rrweb wrote some as numbers or `true`. */
export const DomAttribute = Schema.Union([Schema.String, Schema.Finite, Schema.Boolean, Schema.Null])

/** A serialised node's children: every node it holds, in order. */
const DomChildren = Schema.Array(Schema.suspend((): Schema.Codec<TDomNode> => DomNode))

/** A serialised node (`TDomNode`, rrweb-snapshot's `serializedNodeWithId`), as a full snapshot or an addition carries it. */
export const DomNode: Schema.Codec<TDomNode> = Schema.Union([
  Schema.Struct({
    type: Schema.Literal(0),
    id: Schema.Finite,
    childNodes: DomChildren,
    compatMode: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    type: Schema.Literal(1),
    id: Schema.Finite,
    name: Schema.String,
    publicId: Schema.String,
    systemId: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal(2),
    id: Schema.Finite,
    tagName: Schema.String,
    attributes: Schema.Record(Schema.String, DomAttribute),
    childNodes: DomChildren,
    isSVG: Schema.optionalKey(Schema.Literal(true)),
    needBlock: Schema.optionalKey(Schema.Boolean),
  }),
  Schema.Struct({
    type: Schema.Literal(3),
    id: Schema.Finite,
    textContent: Schema.String,
    isStyle: Schema.optionalKey(Schema.Literal(true)),
  }),
  Schema.Struct({ type: Schema.Literals([4, 5]), id: Schema.Finite, textContent: Schema.String }),
])

/** Where a still page was scrolled to as its picture was taken. */
export const DomOffset = Schema.Struct({ left: Schema.Finite, top: Schema.Finite })

/* ── What was drawn on a canvas (`./canvas.ts`), in either format ── */

/** What a film's colours mean, as its encoder said. */
export const CanvasColours = Schema.Struct({
  matrix: Schema.Literals(COLOUR_MATRIX),
  primaries: Schema.Literals(COLOUR_PRIMARIES),
  transfer: Schema.Literals(COLOUR_TRANSFER),
  fullRange: Schema.Boolean,
})

/**
 * How a frame that stands by itself, and those after it, are read: its codec, and how many pixels the
 * canvas had, which is the room it takes on its page (the film has fewer). With `alpha`, the canvas may be
 * seen through: the film's upper half is its colours over black, its lower half how much of each there is.
 */
export const CanvasKey = Schema.Struct({
  codec: Schema.Literals(CANVAS_CODECS),
  width: Schema.Int,
  height: Schema.Int,
  alpha: Schema.optionalKey(Schema.Literal(true)),
  colours: Schema.optionalKey(CanvasColours),
})

/** One frame: its place since the last that stands by itself, which is 0 and says how it is read; and its bytes, in base64. */
export const CanvasFrame = Schema.Struct({
  n: Schema.Int,
  bytes: Schema.String,
  key: Schema.optionalKey(CanvasKey),
})

/** What a DOM player draws in words: the panel where a part was left out. */
export const DomWords = Schema.Struct({ hidden: Schema.String })

/* ── What a player found wrong with what it drew (`./drawn.ts`, Schema-free in a console's page) ── */

/** What a player tells its product: which player, and what it found. Nothing of the visit's own. */
export const DrawnReport = Schema.Struct({ player: Schema.String, problem: Schema.Literals(REPLAY_PROBLEMS) })

/** As much of a drawn document as the checks read: a browser's `Document`, or a test's. */
export const DrawnDocument = Schema.Struct({
  documentElement: Schema.Unknown,
  body: Schema.NullOr(Schema.Struct({ childElementCount: Count })),
})

/* ── What a product's page says of whose visit it is (`./plain.ts`'s `tags_of` checks it) ── */

/** The tags a product's page said, before `tags_of` keeps those a head may carry. */
export const TagsSaid = Schema.Record(Schema.String, Schema.Unknown)
