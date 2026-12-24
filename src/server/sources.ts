/**
 * Where visits come from, over the product's bucket (`../sources`): the table for a time and a device, and the visits
 * of one source in the list. It reads heads only, a listing's metadata, never a chunk; one answer reads at most
 * {@link SOURCES_MOST} of them and says how many it read, and whether those were all.
 *
 * @see ./store.ts — `Replays.sources` and `Replays.list`, which are made of these
 */
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import * as Struct from 'effect/Struct'

import { HEADS, head_key, replay_name, type TReplay } from '../domain/shape'
import { came_from } from '../sources/source'
import { Device, type TDevice, type TSourcesAnswer } from '../sources/shape'
import { visit_of_head } from '../sources/signals'
import { sum_of, visit_read } from '../sources/sum'
import { source_filter_said, type TSourceFilter } from '../sources/table'
import { listed, type ErrorBucket, type TBucketObject, type TReplayObjects } from './bucket'

/** How many heads one table reads at most: the newest. Five or six listings of R2's. */
export const SOURCES_MOST = 5_000

/** How far back a table goes when it is not told, and the furthest it can be: a visit is kept thirty days (`RETENTION_DAYS`). */
export const SOURCES_DAYS = 30
export const Days = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 366 }))

/** What a table is asked for: how many days back, on which devices, and the steps the product calls its goal. */
export const SourcesAsked = Schema.Struct({
  days: Schema.optionalKey(Days),
  device: Schema.optionalKey(Device),
  goals: Schema.String.pipe(Schema.Array, Schema.optionalKey),
})
export type TSourcesAsked = typeof SourcesAsked.Type

/** Which visits a list keeps, beside its story's filter: those of a source, on a device, of the last `days`. */
// effect-allow(prefer-schema): made by the route from what its Schemas read (`../api`), or by a product's own code
export type TAmong = { readonly from?: TSourceFilter; readonly device?: TDevice; readonly days?: number }

/**
 * The last key a listing of the last `days` reads: heads are keyed newest first, so every one past it is older. `~`
 * comes after every id.
 */
export const oldest_key = Effect.fnUntraced(function* (days: number) {
  const now = yield* Clock.currentTimeMillis
  return head_key(replay_name(now - Duration.toMillis(Duration.days(days)), '~'))
})

/** Is this row among them? Its time is the listing's to say (`oldest_key`). */
export const is_among = (row: TReplay, { from, device }: TAmong): boolean =>
  Option.match(Option.fromUndefinedOr(from), { onNone: () => true, onSome: (filter) => came_from(row, filter) }) &&
  Option.match(Option.fromUndefinedOr(device), { onNone: () => true, onSome: (one) => row.device === one })

/** What a list was narrowed to, for its span: the source's channel, never its name, which a visitor's link can say. */
export const among_said = ({ from, device, days }: TAmong) => ({
  'replay.from': Option.match(Option.fromUndefinedOr(from), {
    onNone: () => '',
    onSome: ({ channel }) => source_filter_said({ channel, name: Option.none() }),
  }),
  'replay.device': device ?? '',
  'replay.days': days ?? 0,
})

/** The table, from the heads a bucket lists; `row_of` reads one. */
export const sources_in = Effect.fn('replay.sources.sum')(function* (
  objects: TReplayObjects,
  row_of: (object: TBucketObject) => Option.Option<TReplay>,
  asked: TSourcesAsked,
): Effect.fn.Return<TSourcesAnswer, ErrorBucket> {
  const days = asked.days ?? SOURCES_DAYS
  const on = Struct.pick(asked, ['device'])
  const oldest = yield* oldest_key(days)
  // Each head is let go once it is read: a month of them would weigh 10 MB, and what a sum keeps is a few words each.
  const reads = yield* listed(objects, { prefix: HEADS, include: ['customMetadata'] }).pipe(
    Stream.takeWhile((object) => object.key <= oldest),
    // One more than the most, which only says that there is one.
    Stream.take(SOURCES_MOST + 1),
    Stream.map((object) =>
      Option.map(row_of(object), (row) => ({
        started: row.started,
        read: is_among(row, on) ? [visit_read(visit_of_head(row), asked.goals)] : [],
      })),
    ),
    Stream.runCollect,
  )
  const kept = Arr.getSomes(Arr.take(reads, SOURCES_MOST))
  const table = sum_of(Arr.flatMap(kept, ({ read }) => read))
  const covers = {
    read: kept.length,
    whole: reads.length <= SOURCES_MOST,
    since: Arr.last(kept).pipe(
      Option.map(({ started }) => started),
      Option.getOrNull,
    ),
  }
  yield* Effect.annotateCurrentSpan({
    'replay.days': days,
    'replay.device': asked.device ?? '',
    'replay.heads': covers.read,
    'replay.whole': covers.whole,
    'replay.visits': table.all.visits,
    'replay.sources': table.sources.length + table.rest.sources,
  })
  return { ...table, covers }
})
