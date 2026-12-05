/**
 * A session replay, as the tab sends it, the product's Worker keeps it and its
 * console reads it.
 *
 * A replay is one tab's visit: what the page's parts held and what the reader
 * did in it, recorded in the tab and kept in the product's own bucket — no
 * third party sees any of it. Pace's D400 began it (rrweb, 2026-10-27) and
 * its D598 made it Effect UI's message log (2026-12-05); this is that, made
 * the core's. A `Dnnn` below is Pace's decision of record, where a rule began.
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
import * as Schema from 'effect/Schema'

/** A replay's id: 32 hex digits, made by the tab (a UUID without its dashes). */
export const REPLAY_ID = /^[0-9a-f]{32}$/

/** A replay's id as a value: branded, so it is never taken for another id. */
export const ReplayId = Schema.String.check(Schema.isPattern(REPLAY_ID)).pipe(
  Schema.brand('ReplayId'),
)

/** A replay's name in an address: its head's key after `heads/`. */
export const REPLAY_NAME = /^(\d{13})-([0-9a-f]{32})$/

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
 * and every chunk does too (`./log.ts`). A head without it is a product's
 * older recorder's (Pace's rrweb, before 2026-12-05), which the core neither
 * reads nor refuses.
 */
export const LOG_FORMAT = 'eui-log'

/** How much of a build's name a head keeps: `Date.now().toString(36)` is eight. */
export const BUILD_KEPT = 40

/**
 * The header the head travels in: the core's, whatever the product. Pace's
 * tabs sent `x-pace-replay` until replay-core v0.1.0.
 */
export const HEAD_HEADER = 'x-replay-head'

const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
const Moment = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))

/** A browser's language as BCP 47 says it (`th-TH`, `en`, `zh-Hant-TW`): at most 35 characters. */
export const LANGUAGE = /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8}){0,6}$/
const LANGUAGE_MOST = 35

/** An IANA time zone's name (`Asia/Bangkok`, `Etc/GMT+7`): at most 64 characters. */
export const TIME_ZONE = /^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/

/** How much of one `utm_*` value a head keeps. */
export const UTM_KEPT = 100

/** The campaign tags a head keeps, in the order a head too heavy lets them go — last first. */
export const UTM_KEYS = ['source', 'medium', 'campaign', 'term', 'content'] as const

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

/** How many of the languages a browser asks for a head keeps, first first (D440). */
export const LANGUAGES_KEPT = 5

/**
 * The ad click ids a landing link can carry — Google's, Meta's, Microsoft's,
 * TikTok's, LinkedIn's, X's. A head keeps the NAME of the first one present,
 * never its value: the value is an id the ad network made for this click (D440).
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
 * came from, empty for none or our own. `language`, `time_zone` and `utm` are
 * read once, as a visit starts (D433): the browser's first language, its time
 * zone, and the campaign tags of the link it landed by. A head from before
 * 2026-10-29 has none of the three, and a visit without them says none.
 *
 * From 2026-10-30 (D440) the start reads more of the browser, each only when
 * it says it and it is what its name says: every language it asks for, the
 * screen, its pixel ratio and touch points, whether it asks for dark mode and
 * less motion, opened from the home screen, its cores and memory, the
 * connection it thinks it has and whether it asks to save data — and the name
 * of an ad click id in the landing link, never the id. `reduced_motion`,
 * `standalone` and `save_data` are kept only when true. A head from before has
 * none of them.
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
   * The format the chunks are in — Effect UI's message log — and the build
   * that recorded them, which the player compares with its own. A head
   * without them is a product's older recorder's (Pace's rrweb, before
   * 2026-12-05).
   */
  format: Schema.optionalKey(Schema.Literal(LOG_FORMAT)),
  build: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(BUILD_KEPT))),
})
export type TReplayHead = typeof ReplayHead.Type

/** What the browser's details are called on a head (D440): what a head too heavy lets go first. */
const DETAILS = [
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
type TDetail = (typeof DETAILS)[number]

/**
 * What a visit's start says of the browser, each only when it is one: the
 * three a head keeps from D433, its details and the ad click's name (D440).
 */
export type TVisitor = Pick<TReplayHead, 'language' | 'time_zone' | 'utm' | 'ad' | TDetail>

/** A value cut to `most` code units, never leaving half of a character that takes two. */
export const clip = (value: string, most: number): string => {
  const cut = value.slice(0, most)
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut
}

/** The `utm_*` tags of a landing link's query (`?utm_source=x`), trimmed and cut: none, nothing. */
export const utm_of = (search: string): TUtm | undefined => {
  const query = new URLSearchParams(search)
  const tags: Partial<Record<(typeof UTM_KEYS)[number], string>> = {}
  for (const key of UTM_KEYS) {
    const value = clip((query.get(`utm_${key}`) ?? '').trim(), UTM_KEPT)
    if (value !== '') tags[key] = value
  }
  return Object.keys(tags).length === 0 ? undefined : tags
}

/**
 * The name of the first ad click id the landing link's query carries
 * (`?gclid=…` → `gclid`), in `AD_CLICKS`' order: never its value (D440).
 */
export const ad_of = (search: string): (typeof AD_CLICKS)[number] | undefined => {
  const query = new URLSearchParams(search)
  return AD_CLICKS.find((name) => (query.get(name) ?? '').trim() !== '')
}

/**
 * What the browser says of itself as a visit starts, as it says it. Past the
 * first three (D433) each is `unknown` until `visitor_of` has checked it: a
 * browser's `navigator` is not always what its types say (D440).
 */
export type TBrowserSaid = {
  /** `navigator.language`. */
  readonly language: string
  /** The time zone `Intl` resolves. */
  readonly time_zone: string
  /** `location.search`: read for its tags and an ad click's name, never kept. */
  readonly search: string
  /** `navigator.languages`. */
  readonly languages?: unknown
  /** `{ width: screen.width, height: screen.height }`. */
  readonly display?: unknown
  /** `devicePixelRatio`. */
  readonly pixel_ratio?: unknown
  /** `navigator.maxTouchPoints`. */
  readonly touch_points?: unknown
  /** `(prefers-color-scheme: dark)` matches. */
  readonly dark?: unknown
  /** `(prefers-reduced-motion: reduce)` matches. */
  readonly reduced_motion?: unknown
  /** `(display-mode: standalone)` matches, or `navigator.standalone` (iOS). */
  readonly standalone?: unknown
  /** `navigator.hardwareConcurrency`. */
  readonly cores?: unknown
  /** `navigator.deviceMemory` (Chromium). */
  readonly memory?: unknown
  /** `navigator.connection.effectiveType` (Chromium). */
  readonly connection?: unknown
  /** `navigator.connection.saveData` (Chromium). */
  readonly save_data?: unknown
}

const is_language = (value: unknown): value is string => Schema.is(Language)(value)
const is_display = Schema.is(Display)
const is_pixel_ratio = Schema.is(PixelRatio)
const is_touch_points = Schema.is(TouchPoints)
const is_cores = Schema.is(Cores)
const is_memory = Schema.is(Memory)
const is_connection = Schema.is(Connection)

/**
 * What the head keeps of the browser as a visit starts, from what it says
 * (`TBrowserSaid`). A value that is not what its name says is left out, so a
 * head the tab makes always decodes at the Worker.
 */
export const visitor_of = (said: TBrowserSaid): TVisitor => {
  const utm = utm_of(said.search)
  const ad = ad_of(said.search)
  const listed: ReadonlyArray<unknown> = Array.isArray(said.languages) ? said.languages : []
  const languages = listed.filter(is_language).slice(0, LANGUAGES_KEPT)
  const display = is_display(said.display)
    ? { width: said.display.width, height: said.display.height }
    : undefined
  // 2.625 stays; a zoomed page's 1.100000023841858 is 1.1.
  const pixel_ratio =
    typeof said.pixel_ratio === 'number' ? Math.round(said.pixel_ratio * 100) / 100 : undefined
  return {
    ...(is_language(said.language) ? { language: said.language } : {}),
    ...(TIME_ZONE.test(said.time_zone) && said.time_zone !== 'Etc/Unknown'
      ? { time_zone: said.time_zone }
      : {}),
    ...(utm === undefined ? {} : { utm }),
    ...(languages.length === 0 ? {} : { languages }),
    ...(display === undefined ? {} : { display }),
    ...(is_pixel_ratio(pixel_ratio) ? { pixel_ratio } : {}),
    ...(is_touch_points(said.touch_points) ? { touch_points: said.touch_points } : {}),
    ...(typeof said.dark === 'boolean' ? { dark: said.dark } : {}),
    ...(said.reduced_motion === true ? { reduced_motion: true } : {}),
    ...(said.standalone === true ? { standalone: true } : {}),
    ...(is_cores(said.cores) ? { cores: said.cores } : {}),
    ...(is_memory(said.memory) ? { memory: said.memory } : {}),
    ...(is_connection(said.connection) ? { connection: said.connection } : {}),
    ...(said.save_data === true ? { save_data: true } : {}),
    ...(ad === undefined ? {} : { ad }),
  }
}

/**
 * The head as its header says it: JSON, every character past ASCII written
 * `\uXXXX` — a header carries Latin-1 at most, and `fetch` throws on Thai —
 * and, while it weighs more than the Worker takes (`MAX_HEAD_CHARS`), the
 * least of what it says let go: the browser's details first (`DETAILS`, D440),
 * then the campaign tags, last first (D433). A visit is never refused for
 * what it says of the visitor.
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
const tags_kept = (head: TReplayHead, keep: number): TReplayHead => {
  const { utm, ...bare } = head
  const kept = utm === undefined ? undefined : utm_with(utm, UTM_KEYS.slice(0, keep))
  return kept === undefined ? bare : { ...bare, utm: kept }
}

/** What a head too heavy lets go, one at a time, in order: the details, then the tags, last first. */
const LET_GO: ReadonlyArray<(head: TReplayHead) => TReplayHead> = [
  ...DETAILS.map((detail) => (head: TReplayHead) => without(head, detail)),
  ...UTM_KEYS.map((_, at) => (head: TReplayHead) => tags_kept(head, UTM_KEYS.length - 1 - at)),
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

/**
 * Google's networks, by autonomous system: Google (15169), Google Cloud
 * (396982) and Google's two others (19527, 36040). PageSpeed Insights loads a
 * page from them as plain Chrome — no `Lighthouse` in its agent, no
 * `navigator.webdriver` — so its visits are recorded like any reader's, and
 * marked a robot's (`bot`) for the product to tell apart (Pace's D419).
 */
export const ROBOT_NETWORKS: ReadonlyArray<number> = [15169, 396982, 19527, 36040]

/** Whether a request's `cf.asn` is a robot's network. Anything that is not a number is not. */
export const robot_network = (asn: unknown): boolean =>
  typeof asn === 'number' && ROBOT_NETWORKS.includes(asn)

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
   * network (`robot_network`). Pace kept them from 2026-10-29; a head from
   * before has none of the three.
   */
  os: Schema.optionalKey(Schema.String),
  city: Schema.optionalKey(Schema.String),
  bot: Schema.optionalKey(Schema.Boolean),
  /**
   * More of what Cloudflare reads off the address, from 2026-10-30 (D440),
   * each only when it said it: the region (*California*, *Bangkok*), the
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
  `${String(END - Math.min(Math.max(0, Math.trunc(started)), END)).padStart(13, '0')}-${id}`

/** The id a name carries, or null for a name that is not one. */
export const id_of_name = (name: string): string | null => REPLAY_NAME.exec(name)?.[2] ?? null

/** Where a replay's head is. */
export const head_key = (name: string): string => `heads/${name}`

/** Where the heads are. */
export const HEADS = 'heads/'

/** Where a replay's chunks are. */
export const chunks_prefix = (id: string): string => `chunks/${id}/`

/** Where one chunk is: numbered so that the bucket's order is the visit's. */
export const chunk_key = (id: string, seq: number): string =>
  `${chunks_prefix(id)}${String(seq).padStart(5, '0')}`

/** A chunk's number from its key, or null for a key that is not a chunk's. */
export const seq_of_key = (key: string): number | null => {
  const match = /\/(\d{5})$/.exec(key)
  return match?.[1] === undefined ? null : Number(match[1])
}

/**
 * What a reader's browser is, as the console says it: the engine underneath,
 * never its version. Edge and Opera wear Chrome's name too, so they go first.
 */
export const browser_of = (agent: string): string =>
  /Edg\//.test(agent)
    ? 'Edge'
    : /OPR\//.test(agent)
      ? 'Opera'
      : /SamsungBrowser\//.test(agent)
        ? 'Samsung'
        : /Firefox\/|FxiOS\//.test(agent)
          ? 'Firefox'
          : /Chrome\/|CriOS\//.test(agent)
            ? 'Chrome'
            : /Safari\//.test(agent)
              ? 'Safari'
              : 'Other'

/**
 * The system a browser runs on, as a console says it: never its
 * version. An iPad that asks for the desktop site says it is a Mac, and is one
 * here.
 */
export const os_of = (agent: string): string =>
  /iPhone|iPad|iPod/.test(agent)
    ? 'iOS'
    : /Android/.test(agent)
      ? 'Android'
      : /CrOS/.test(agent)
        ? 'ChromeOS'
        : /Mac OS X|Macintosh/.test(agent)
          ? 'macOS'
          : /Windows/.test(agent)
            ? 'Windows'
            : /Linux/.test(agent)
              ? 'Linux'
              : 'Other'

/** A phone, a tablet or the rest, from what the browser says it is. */
export const device_of = (agent: string): TReplayWhere['device'] =>
  /iPad|Tablet|Android(?!.*Mobile)/.test(agent)
    ? 'tablet'
    : /Mobi|iPhone|Android/.test(agent)
      ? 'phone'
      : 'desktop'
