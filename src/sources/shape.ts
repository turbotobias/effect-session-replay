/**
 * Where visits come from, and the signs in them that say how they went: the closed sets, one visit as this area
 * reads it, and the table a console draws. Total and synchronous, so plain values and Schemas (R1).
 *
 * Nothing here is collected: a visit's head has held all of it since v0.4.0 (the referrer's host, the landing link's
 * `utm_*` tags, the name of an ad click's id, the story's summary), so visits already stored are read as they are.
 * No visitor's page loads any of it.
 *
 * @see ./source.ts — a visit's source
 * @see ./signals.ts — a visit's signs
 * @see ./sum.ts — many visits summed
 * @see ./table.ts — the sum as a console draws it
 */
import * as Schema from 'effect/Schema'

import { StorySummary } from '../domain/story'
import { Who } from '../who/shape'

/** The ways a visit comes, in the order a console names them. The set is closed: a new one is a type error where it is not said. */
export const CHANNELS = ['ads', 'search', 'social', 'ai', 'messaging', 'email', 'site', 'direct'] as const
export const Channel = Schema.Literals(CHANNELS)
export type TChannel = typeof Channel.Type

/** The channels that have sources in them: every one but `direct`, which is a visit that names none. */
export const NamedChannel = Schema.Literals(['ads', 'search', 'social', 'ai', 'messaging', 'email', 'site'])
export type TNamedChannel = typeof NamedChannel.Type

/** How long a source's name may be: a known one's own (`LinkedIn`), another site's host, or a tag's word. */
export const NAME_MOST = 100

/** Where a visit came from: its channel, and who sent it. `direct` says nobody did: typed, a bookmark, or an app that does not tell. */
export const Source = Schema.Union([
  Schema.Struct({ channel: Schema.Literal('direct') }),
  Schema.Struct({ channel: NamedChannel, name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(NAME_MOST)) }),
])
export type TSource = typeof Source.Type

/**
 * The signs of how a visit went, each in one line:
 *
 * - `stayed` — ten seconds or more, or a second page, or one of the product's steps;
 * - `left` — left at once: none of those. Every visit is one of these two;
 * - `deep` — stayed, and opened three pages or more, or read nine tenths down one (the marks format says how far);
 * - `problem` — met a problem: an error, a request failed or slow, or a tap in vain. What the list's filter calls one;
 * - `vain` — tapped in vain: the same spot over and over, or something that did nothing;
 * - `step` — reached one of the product's steps, any of them;
 * - `goal` — reached the step, or one of the steps, the product calls its goal.
 *
 * The last four are read from the visit's story: a visit recorded without one says neither yes nor no.
 */
export const SIGNALS = ['stayed', 'left', 'deep', 'problem', 'vain', 'step', 'goal'] as const
export const Signal = Schema.Literals(SIGNALS)
export type TSignal = typeof Signal.Type

/** What a visit says of how it came, whatever its format: what a head holds, or a product's own row. */
export const Came = Schema.Struct({
  /** The page or only the host it came from; empty for none. */
  referrer: Schema.optionalKey(Schema.String),
  /** The landing link's `utm_*` tags. */
  utm: Schema.optionalKey(Schema.Struct({ source: Schema.optionalKey(Schema.String), medium: Schema.optionalKey(Schema.String) })),
  /** The name of the ad click's id the link carried (`gclid`), never its value. */
  ad: Schema.optionalKey(Schema.String),
  /** The app whose own browser opened the page (`LinkedIn`), for a product that keeps it: such an app often says no referrer. */
  app: Schema.optionalKey(Schema.String),
})
export type TCame = typeof Came.Type

/** What a visit says of how it went. */
export const Went = Schema.Struct({
  /** How long it ran. */
  ms: Schema.Finite,
  /** The pages it opened, counted. */
  opened: Schema.Finite,
  /** How far down a page it got, at most, in %: the marks format's own. */
  depth: Schema.optionalKey(Schema.Finite),
  /** Its story's summary: none for a visit recorded without one. */
  story: Schema.optionalKey(StorySummary),
})
export type TWent = typeof Went.Type

/** One visit, as a sum reads it. */
export const Visit = Schema.Struct({
  ...Came.fields,
  ...Went.fields,
  /** From a known robot's network: counted apart, never among people. */
  bot: Schema.optionalKey(Schema.Boolean),
  /** Who made it (`../who`): a person when it says nothing. Anybody else is counted apart too. */
  who: Schema.optionalKey(Who),
})
export type TVisit = typeof Visit.Type

/* ── The table ───────────────────────────────────────────────────────────── */

const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))

/** Some visits, counted: how many, how many of them told a story, and how many showed each sign. */
export const Tally = Schema.Struct({
  visits: Count,
  /** Those with a story: what `problem`, `vain`, `step` and `goal` are counted among. */
  told: Count,
  signals: Schema.Struct({
    stayed: Count,
    left: Count,
    deep: Count,
    problem: Count,
    vain: Count,
    step: Count,
    goal: Count,
  } satisfies { readonly [S in TSignal]: typeof Count }),
})
export type TTally = typeof Tally.Type

/** One channel of the table, whole, and one source of it. */
export const ChannelTally = Schema.Struct({ channel: Channel, ...Tally.fields })
export const SourceTally = Schema.Struct({ source: Source, ...Tally.fields })
export type TChannelTally = typeof ChannelTally.Type
export type TSourceTally = typeof SourceTally.Type

/** One of the product's steps, and how many visits reached it: what a console offers as a goal. */
export const StepTally = Schema.Struct({ name: Schema.String, visits: Count })

/** Many visits summed. Each list has its most visits first. */
export const SourcesTable = Schema.Struct({
  /** Every visit counted. */
  all: Tally,
  channels: Schema.Array(ChannelTally),
  /** The sources with the most visits, `SOURCES_KEPT` of them. */
  sources: Schema.Array(SourceTally),
  /** What the sources past those hold: how many sources, and their visits. */
  rest: Schema.Struct({ sources: Count, visits: Count }),
  steps: Schema.Array(StepTally),
  /** The visits left out of every count: robots, and our own (the owner's, an agent's, a test's; v0.15.0). */
  robots: Count,
  ours: Schema.optionalKey(Count),
})
export type TSourcesTable = typeof SourcesTable.Type

/** The devices a table can be cut by, as a head says them. */
export const Device = Schema.Literals(['phone', 'tablet', 'desktop'])
export type TDevice = typeof Device.Type

/** What a server answers: the table, and what it covers. */
export const SourcesAnswer = Schema.Struct({
  ...SourcesTable.fields,
  covers: Schema.Struct({
    /** The heads read for it, those on other devices with them. */
    read: Count,
    /** Whether those were all there are of the time asked for; when not, they are the newest. */
    whole: Schema.Boolean,
    /** When the oldest read began, ms since 1970: none when there was none. */
    since: Schema.NullOr(Schema.Finite),
  }),
})
export type TSourcesAnswer = typeof SourcesAnswer.Type
