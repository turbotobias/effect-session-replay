/**
 * The table as a console reads it: what a share is a share of, a channel with its sources under it, and the filter that
 * lists the visits a row counted.
 *
 * Plain functions (R1), and neither Schema nor the known hosts: a console's page loads it.
 *
 * @see ./say.ts — its words
 */
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'

import type { TChannel, TChannelTally, TSignal, TSource, TSourceTally, TSourcesTable, TTally } from './shape'

/* ── Shares ──────────────────────────────────────────────────────────────── */

/** The signs only a visit's story can tell: a visit recorded without one says neither yes nor no. */
const TOLD: { readonly [S in TSignal]: boolean } = {
  stayed: false,
  left: false,
  deep: false,
  problem: true,
  vain: true,
  step: true,
  goal: true,
}

/** How many of a tally's visits could show a sign: those with a story, for what only a story tells. */
export const among = (tally: TTally, signal: TSignal): number => (TOLD[signal] ? tally.told : tally.visits)

/** The part of its visits that showed a sign, 0 to 1; none when no visit could say. */
export const share_of = (tally: TTally, signal: TSignal): Option.Option<number> => {
  const of = among(tally, signal)
  return of === 0 ? Option.none() : Option.some(tally.signals[signal] / of)
}

/* ── The filter ──────────────────────────────────────────────────────────── */

/**
 * What a visit list can be narrowed to, as the story's filter is (`TStoryFilter`): the visits of one channel, or of one
 * source in it. In an address (`?from=…`) it is the channel, and the name after a colon: `search`, `search:Google`,
 * `site:news.example`, `direct`.
 *
 * @see ./source.ts — `source_filter_of`, which reads one from an address, and `came_from`, which asks a visit
 */
// effect-allow(prefer-schema): read from an address by `source_filter_of`, as the story's filter is
export type TSourceFilter = { readonly channel: TChannel; readonly name: Option.Option<string> }

/** The filter that finds one source's visits. */
export const filter_of_source = (source: TSource): TSourceFilter => ({
  channel: source.channel,
  name: source.channel === 'direct' ? Option.none() : Option.some(source.name),
})

/** A filter as an address says it. */
export const source_filter_said = ({ channel, name }: TSourceFilter): string =>
  Option.match(name, { onNone: () => channel, onSome: (said) => `${channel}:${said}` })

/* ── The rows ────────────────────────────────────────────────────────────── */

/** One line of the table: a channel, or a source of the channel above it. `from` lists its visits. */
// effect-allow(prefer-schema): made by `rows_of` and drawn at once, never decoded
export type TSourceRow = {
  /** A channel's own line says no source; `direct` has only that. */
  readonly source: Option.Option<TSource>
  readonly channel: TChannel
  readonly tally: TTally
  readonly from: string
}

const of_channel = ({ channel, ...tally }: TChannelTally): TSourceRow => ({
  source: Option.none(),
  channel,
  tally,
  from: source_filter_said({ channel, name: Option.none() }),
})
const of_source = ({ source, ...tally }: TSourceTally): TSourceRow => ({
  source: Option.some(source),
  channel: source.channel,
  tally,
  from: source_filter_said(filter_of_source(source)),
})

/** The table's lines: each channel, the one with the most visits first, and its sources under it. */
export const rows_of = (table: Pick<TSourcesTable, 'channels' | 'sources'>): ReadonlyArray<TSourceRow> =>
  Arr.flatMap(table.channels, (channel) => [
    of_channel(channel),
    ...Arr.map(
      Arr.filter(table.sources, ({ source }) => source.channel !== 'direct' && source.channel === channel.channel),
      of_source,
    ),
  ])

/** How long a line's bar is, 0 to 1: its visits beside the most any channel has. */
export const bar_of = (tally: TTally, table: Pick<TSourcesTable, 'channels'>): number =>
  Option.match(Arr.head(table.channels), { onNone: () => 0, onSome: (most) => tally.visits / most.visits })
