/**
 * What a `tt1` chunk says of itself and of the visitor, beside its events: in
 * its address, since `sendBeacon()` cannot set headers. Every chunk says which
 * visit and which chunk it is, how long the visit has run, its pages and what
 * the reader did so far (`MarksSummary`); the first says too what the page
 * knows of the device and how they came (`MarksClient`).
 *
 * Read leniently: an odd value is left out, not the chunk, since a chunk
 * carries the recording itself. What the Worker knows that the tab does not
 * (the network, the town) is the product's to keep (`ReplayMarksVisits`).
 *
 * Total and synchronous, so plain values and Schemas (R1).
 *
 * @see ./format.ts — the events
 * @see ../server-marks — where a chunk is kept
 */
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'

import { StorySummary } from '../domain/story'
import { MARKS_FORMAT, MARKS_MAX_CHUNKS, MAX_MS, Text } from './format'

/** Odd values are left out, not refused, since they come with the recording itself. */
const maybe = <S extends Schema.Top>(schema: S) =>
  Schema.optionalKey(Schema.catchDecoding<S>(() => Effect.succeedNone)(schema))

/** Missing or odd, it is `fallback`. */
const or = <S extends Schema.Top>(schema: S, fallback: S['Type'] & S['Encoded']) =>
  Schema.withDecodingDefault<Schema.middlewareDecoding<S, S['DecodingServices']>>(Effect.succeed(fallback))(
    Schema.catchDecoding<S>(() => Effect.succeedSome(fallback))(schema),
  )

const Int = (minimum: number, maximum: number) =>
  Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum, maximum }))
const Between = (minimum: number, maximum: number) => Schema.Number.check(Schema.isBetween({ minimum, maximum }))

/** What the page knows of the device and of how they came, sent with a recording's first chunk. */
export const MarksClient = Schema.Struct({
  time_zone: maybe(Text(60)),
  languages: maybe(Schema.Array(Text(35)).check(Schema.isMaxLength(5))),
  /** The whole screen's size, in CSS pixels. */
  screen: maybe(Schema.Tuple([Int(0, 20_000), Int(0, 20_000)])),
  pixel_ratio: maybe(Between(0.1, 10)),
  touch_points: maybe(Int(0, 32)),
  dark: maybe(Schema.Boolean),
  reduced_motion: maybe(Schema.Boolean),
  /** Opened from the home screen, as an app. */
  standalone: maybe(Schema.Boolean),
  cores: maybe(Int(0, 1024)),
  /** Gigabytes, rounded, and only in Chromium. */
  memory: maybe(Between(0, 1024)),
  /** `4g`, `3g`: what Chromium thinks of the connection. */
  connection: maybe(Text(10)),
  save_data: maybe(Schema.Boolean),
  /** The page they landed on. */
  landing: maybe(Text(300)),
  /** The page they came from, as much of it as their browser tells. */
  referrer: maybe(Text(300)),
  utm: maybe(
    Schema.Struct({
      source: maybe(Text(100)),
      medium: maybe(Text(100)),
      campaign: maybe(Text(100)),
      term: maybe(Text(100)),
      content: maybe(Text(100)),
    }),
  ),
  /** Came through an ad: `gclid` (Google), `fbclid` (Meta), …: the name, never the id. */
  ad: maybe(Text(20)),
  /** Has written in the product's chat on an earlier visit (`ReplayMarksTags.wrote`, as the visit started). */
  chatted_before: maybe(Schema.Boolean),
})
export type TMarksClient = typeof MarksClient.Type

const count = or(Int(0, 100_000), 0)

/** What they did so far, sent with every chunk: the tally's summary (`./tally.ts`). */
export const MarksSummary = Schema.Struct({
  clicks: count,
  /** Bursts of 3 or more clicks on one spot within a second, which says something did not work. */
  rage: count,
  /** Time they moved, scrolled, clicked or typed, without gaps over 10 seconds. */
  active_ms: or(Int(0, MAX_MS), 0),
  input: or(Schema.Literals(['mouse', 'touch', '']), ''),
  /** 1 opened the chat, 2 wrote in it. */
  chat: or(Schema.Literals([0, 1, 2]), 0),
  /** Sites they left for, through links. */
  left_for: or(Schema.Array(Text(100)).check(Schema.isMaxLength(20)), []),
  /** How far down a page they got, at most, in %. */
  depth: or(Int(0, 100), 0),
  copies: count,
  /** Times they switched to another tab or app. */
  hidden: count,
  /** Each page and how long they were on it. */
  pages: or(Schema.Array(Schema.Tuple([Text(200), Int(0, MAX_MS)])).check(Schema.isMaxLength(50)), []),
  /**
   * What the visit's story says so far (v0.4.0, `effect-session-replay/story`): errors, requests failed and
   * slow, rage (the tally's own) and dead taps, the slowest load, the product's steps reached. What a
   * product's list filters by; a chunk from before has none.
   */
  story: maybe(StorySummary),
})
export type TMarksSummary = typeof MarksSummary.Type

const Whole = (minimum: number, maximum: number) =>
  Schema.NumberFromString.check(Schema.isInt(), Schema.isBetween({ minimum, maximum }))

/** A language as a page or a browser says it (`en`, `nb`, `zh-Hant-TW`). */
const LANGUAGE = /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8}){0,6}$/

/**
 * What a chunk says about itself, in its address (`POST <base>/replays?…`),
 * since `sendBeacon()` cannot set headers. The first chunk (`seq` 0) says
 * `lang`, `w`, `h`, `ref` and `e` too.
 */
export const MarksAddress = Schema.Struct({
  /** The visit: a UUID, made by the tab. */
  id: Schema.String.check(Schema.isUUID()),
  seq: Whole(0, MARKS_MAX_CHUNKS - 1),
  /** Ms from the recording's start to this chunk's last event. */
  d: Whole(0, MAX_MS),
  /** Every page so far, `/,/en/me` (`paths_of`). */
  paths: Schema.String.check(Schema.isMaxLength(4000)),
  /** What they did so far. */
  s: maybe(Schema.fromJsonString(MarksSummary)),
  /** The recording's format; rrweb's chunks, before, had none. */
  f: maybe(Schema.Literal(MARKS_FORMAT)),
  /** The page's language, as the product says it (`ReplayMarksTags.language`). */
  lang: maybe(Schema.String.check(Schema.isMaxLength(35), Schema.isPattern(LANGUAGE))),
  /** The window, as the visit started. */
  w: maybe(Whole(1, 10_000)),
  h: maybe(Whole(1, 10_000)),
  /** The host they came from, when another site's. */
  ref: maybe(Schema.String.check(Schema.isMaxLength(200))),
  e: maybe(Schema.fromJsonString(MarksClient)),
})
export type TMarksAddress = typeof MarksAddress.Type

/** `/,/en/me` → the paths, those that are paths, at most 50. */
export const paths_of = (paths: string): Array<string> =>
  paths
    .split(',')
    .filter((path) => /^\/\S{0,200}$/.test(path))
    .slice(0, 50)

/** Where a visit's chunks go, under the transport's base: the address carries the rest. */
export const marks_path = (base: string): string => `${base}/replays`

/** The nightly probe's own visit, read back once (v0.5.0), under the door's base. */
export const marks_probe_path = (base: string, id: string): string => `${base}/replays/probe?id=${id}`

/** How many visits the consoles' players found wanting lately (v0.5.0), under the door's base. */
export const marks_health_path = (base: string): string => `${base}/replays/health`

/** Where one chunk of a visit is kept in the product's bucket: `<id>/<seq>`, four digits, the visit's order. */
export const marks_chunk_key = (id: string, seq: number): string => `${id}/${String(seq).padStart(4, '0')}`

/** Where a visit's chunks are kept. */
export const marks_prefix = (id: string): string => `${id}/`

/** A chunk's number from its key under `marks_prefix(id)`, or null for a key that is not one. */
export const marks_seq_of = (id: string, key: string): number | null => {
  const rest = key.slice(marks_prefix(id).length)
  return key.startsWith(marks_prefix(id)) && /^\d{1,5}$/.test(rest) ? Number(rest) : null
}
