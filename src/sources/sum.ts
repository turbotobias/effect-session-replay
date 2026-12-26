/**
 * Many visits summed: for each channel and each source, its visits, how many of them showed each sign, and how many
 * reached the product's goal. It takes any list of visits, whatever their format or where they are kept.
 *
 * Total and synchronous, so plain functions (R1).
 */
import * as Arr from 'effect/Array'
import * as Num from 'effect/Number'
import * as Order from 'effect/Order'
import * as Predicate from 'effect/Predicate'
import * as Record from 'effect/Record'

import { is_ours } from '../who'
import { signals_of } from './signals'
import { source_of } from './source'
import { filter_of_source, source_filter_said } from './table'
import { CHANNELS, type TSignal, type TSource, type TSourceTally, type TSourcesTable, type TTally, type TVisit } from './shape'

/** How many sources a table names, and how many of the product's steps: past them they are only counted. */
export const SOURCES_KEPT = 50
export const STEPS_NAMED = 40

/**
 * What a sum keeps of one visit: little enough that a server reads a month of heads and holds only this. `robot`: from
 * a known robot's network. `ours`: the owner's, an agent's or a test's.
 */
// effect-allow(prefer-schema): made by `visit_read` and summed at once, never decoded
export type TVisitRead = {
  readonly source: TSource
  readonly signals: ReadonlyArray<TSignal>
  readonly told: boolean
  readonly steps: ReadonlyArray<string>
  readonly robot: boolean
  readonly ours: boolean
}

/** One visit read for a sum. */
export const visit_read = (visit: TVisit, goals: ReadonlyArray<string> = []): TVisitRead => ({
  source: source_of(visit),
  signals: signals_of(visit, goals),
  told: Predicate.isNotUndefined(visit.story),
  steps: visit.story?.steps ?? [],
  robot: visit.bot === true || visit.who === 'robot',
  ours: is_ours(visit.who),
})

const tally = (reads: ReadonlyArray<TVisitRead>): TTally => {
  const showing = (signal: TSignal) => Arr.countBy(reads, ({ signals }) => Arr.contains(signals, signal))
  return {
    visits: reads.length,
    told: Arr.countBy(reads, ({ told }) => told),
    signals: {
      stayed: showing('stayed'),
      left: showing('left'),
      deep: showing('deep'),
      problem: showing('problem'),
      vain: showing('vain'),
      step: showing('step'),
      goal: showing('goal'),
    },
  }
}

/** The most visits first, and by name where they are as many: the same table every time. */
const most_first = Order.flip(Order.mapInput(Order.Number, ({ visits }: { readonly visits: number }) => visits))
const word_of = (source: TSource): string => source_filter_said(filter_of_source(source))
const by_visits_then_name: Order.Order<TSourceTally> = Order.combine<TSourceTally>(
  most_first,
  Order.mapInput(Order.String, ({ source }) => word_of(source)),
)

/** What was read, summed. */
export const sum_of = (reads: ReadonlyArray<TVisitRead>, kept: number = SOURCES_KEPT): TSourcesTable => {
  const others = Arr.filter(reads, ({ ours }) => !ours)
  const people = Arr.filter(others, ({ robot }) => !robot)
  const channels = Arr.map(CHANNELS, (channel) => ({ channel, ...tally(Arr.filter(people, ({ source }) => source.channel === channel)) }))
  const by_source = Record.values(Arr.groupBy(people, ({ source }) => word_of(source)))
  const sources = Arr.map(by_source, (own) => ({ source: own[0].source, ...tally(own) }))
  const ranked = Arr.sort(sources, by_visits_then_name)
  const past = Arr.drop(ranked, kept)
  const steps = Arr.map(Record.toEntries(Arr.groupBy(Arr.flatMap(people, (read) => Arr.dedupe(read.steps)), (step) => step)), ([name, reached]) => ({
    name,
    visits: reached.length,
  }))
  return {
    all: tally(people),
    channels: Arr.sort(
      Arr.filter(channels, ({ visits }) => visits > 0),
      most_first,
    ),
    sources: Arr.take(ranked, kept),
    rest: { sources: past.length, visits: Num.sumAll(Arr.map(past, ({ visits }) => visits)) },
    steps: Arr.take(Arr.sort(steps, most_first), STEPS_NAMED),
    robots: others.length - people.length,
    ours: reads.length - others.length,
  }
}

/** Many visits summed. `goals`: the steps the product calls its goal; a visit that reached any of them reached it. */
export const sources_of = (visits: ReadonlyArray<TVisit>, goals: ReadonlyArray<string> = [], kept: number = SOURCES_KEPT): TSourcesTable =>
  sum_of(
    Arr.map(visits, (visit) => visit_read(visit, goals)),
    kept,
  )
