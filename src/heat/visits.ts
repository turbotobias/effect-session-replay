/**
 * The visits a heatmap is summed from: which opened a page in a period, and one of them read (`HeatVisits`).
 *
 * The core's own store lists its visits by their heads, each naming its pages, so over it there is nothing to give:
 * `HeatVisits.of_replays`. A marks product keeps its list in its own database, so it says which visits those are
 * (`THeatList`, two queries), and the core reads them: `HeatVisits.of_marks(list)`.
 */
import * as Arr from 'effect/Array'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Order from 'effect/Order'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'

import { is_dom_event, type TDomEvent } from '../domain/dom'
import { log_chunk_of } from '../domain/log'
import { PATH_KEPT } from '../domain/plain'
import { RRWEB_FORMAT, type TReplay } from '../domain/shape'
import { MARKS_FORMAT, events_of, type TMarkEvent } from '../marks/format'
import type { ErrorMarksVisits } from '../seams'
import { AT_ONCE } from '../server/bucket'
import { ErrorReplays, Replays } from '../server/store'
import { MarksStore } from '../server-marks/store'
import { is_person } from '../who'
import type { THeatPage, THeatPages } from './api'
import { heat_of_dom } from './dom'
import { heat_path } from './follow'
import { heat_of_log } from './log'
import { heat_of_marks } from './marks'
import type { THeatPart } from './shape'

/** A page over a period, `since` to `until`, ms since 1970. */
export const HeatPeriod = Schema.Struct({ since: Schema.Finite, until: Schema.Finite })
export type THeatPeriod = typeof HeatPeriod.Type

/** One visit that opened the page: how much there is of it to read, and where a list goes on after it. */
export const HeatListed = Schema.Struct({
  id: Schema.String,
  /** What its chunks weigh as kept, gzipped, and how many there are. */
  bytes: Schema.Finite,
  chunks: Schema.Finite,
  /** Anything that finds this visit's place in the list again. */
  cursor: Schema.String,
})
export type THeatListed = typeof HeatListed.Type

/** Some of the visits that opened a page, newest first; and where to go on from, when there may be more. */
export const HeatFound = Schema.Struct({ visits: Schema.Array(HeatListed), cursor: Schema.Option(Schema.String) })
export type THeatFound = typeof HeatFound.Type

/** What to look for: `most` visits that opened `path` in the period, after `cursor`. */
export type THeatAsked = THeatPeriod & { readonly path: string; readonly cursor: Option.Option<string>; readonly most: number }

/** What a marks product answers out of its own database. */
export type THeatList = {
  readonly on: (asked: THeatAsked) => Effect.Effect<THeatFound, ErrorMarksVisits>
  readonly pages: (period: THeatPeriod) => Effect.Effect<THeatPages, ErrorMarksVisits>
}

/** Heads read at a time, and at most in one answer: a list of them is a call to the bucket for each thousand. */
const HEADS_PAGE = 500
export const HEADS_MOST = 5_000

/** The most pages a console is given to choose from. */
export const PAGES_MOST = 200

/** The visits read as one: every part of the pages they opened. A chunk that does not read is a gap. */
type TRead = (visit: THeatListed) => Effect.Effect<ReadonlyArray<THeatPart>, ErrorReplays>

export class HeatVisits extends Context.Service<
  HeatVisits,
  {
    readonly on: (asked: THeatAsked) => Effect.Effect<THeatFound, ErrorReplays | ErrorMarksVisits>
    readonly pages: (period: THeatPeriod) => Effect.Effect<THeatPages, ErrorReplays | ErrorMarksVisits>
    readonly read: TRead
  }
>()('effect-session-replay/HeatVisits') {
  /** Over the core's own store: visits kept as Effect UI's log, or in the DOM format. */
  static readonly of_replays: Layer.Layer<HeatVisits, never, Replays> = Layer.effect(
    HeatVisits,
    Replays.useSync((replays) => HeatVisits.of({ ...over_heads(replays), read: read_replay(replays) })),
  )

  /** Over a marks product's bucket, and its own list. */
  static readonly of_marks = (list: THeatList): Layer.Layer<HeatVisits, never, MarksStore> =>
    Layer.effect(
      HeatVisits,
      MarksStore.useSync((store) => HeatVisits.of({ ...list, read: read_marks(store) })),
    )
}

/* ── The core's own list ─────────────────────────────────────────────────── */

/** Most visited first; those as often by their names. */
const BY_VISITS = Order.combine(
  Order.mapInput(Order.flip(Order.Number), (page: THeatPage) => page.visits),
  Order.mapInput(Order.String, (page: THeatPage) => page.path),
)

/** Pages counted: each once a visit, however often it was opened in it. */
export const heat_pages = (visits: ReadonlyArray<ReadonlyArray<string>>): ReadonlyArray<THeatPage> =>
  Arr.take(
    Arr.sort(
      Arr.map(
        Record.toEntries(Arr.groupBy(Arr.flatMap(visits, (pages) => Arr.dedupe(Arr.map(pages, heat_path))), (path) => path)),
        ([path, opened]) => ({ path, visits: opened.length }),
      ),
      BY_VISITS,
    ),
    PAGES_MOST,
  )

/** A place in the heads: the bucket's own place a page of them started at, and the last visit taken of it. */
const HeadsPlace = Schema.fromJsonString(Schema.Tuple([Schema.NullOr(Schema.String), Schema.String]))
// @effect-diagnostics-next-line schemaSync:off a pair of strings always says itself as JSON: nothing in it to fail
const place_said = Schema.encodeSync(HeadsPlace)
const place_read = Schema.decodeUnknownOption(HeadsPlace)

/** Did this visit open the page: named among its pages, or perhaps one of those past the most a head names. */
const opened = (row: TReplay, path: string): boolean =>
  Arr.some(row.pages, (page) => heat_path(page) === path) || row.opened > row.pages.length

const over_heads = (replays: Replays['Service']) => {
  /** The period's heads from a place on, a page of them at a time, until `enough` or the most are read. */
  const walked = Effect.fnUntraced(function* <A>(
    period: THeatPeriod,
    from: readonly [string | null, string],
    kept: ReadonlyArray<A>,
    take: (row: TReplay, page: string | null) => ReadonlyArray<A>,
    enough: number,
    read: number,
  ): Effect.fn.Return<{ readonly kept: ReadonlyArray<A>; readonly next: Option.Option<readonly [string | null, string]> }, ErrorReplays> {
    const [page, after] = from
    const list = yield* replays.list(page, HEADS_PAGE)
    // A name counts down from when its visit started, so newest first is the names' own order.
    // People's alone: a robot's taps, and our own, are nobody's interest.
    const rows = Arr.filter(
      list.replays,
      (row) => row.name > after && row.started >= period.since && row.started < period.until && row.bot !== true && is_person(row.who),
    )
    const all = [...kept, ...Arr.flatMap(rows, (row) => take(row, page))]
    const past = Arr.some(list.replays, (row) => row.started < period.since)
    const next = past ? Option.none() : Option.map(Option.fromNullOr(list.cursor), (cursor) => [cursor, ''] as const)
    const so_far = read + list.replays.length
    return Option.isNone(next) || all.length >= enough || so_far >= HEADS_MOST
      ? { kept: all, next }
      : yield* walked(period, next.value, all, take, enough, so_far)
  })

  return {
    on: Effect.fn('replay.heat.visits')(function* (asked: THeatAsked) {
      const from = asked.cursor.pipe(
        Option.flatMap(place_read),
        Option.getOrElse((): readonly [string | null, string] => [null, '']),
      )
      const { kept, next } = yield* walked(
        asked,
        from,
        [],
        (row, page): ReadonlyArray<THeatListed> =>
          opened(row, asked.path) ? [{ id: row.name, bytes: row.bytes, chunks: row.chunks, cursor: place_said([page, row.name]) }] : [],
        asked.most,
        0,
      )
      yield* Effect.annotateCurrentSpan({ 'replay.visits': kept.length })
      const visits = Arr.take(kept, asked.most)
      const cut = kept.length > visits.length ? Option.map(Arr.last(visits), (visit) => visit.cursor) : Option.none()
      return { visits, cursor: Option.orElse(cut, () => Option.map(next, place_said)) }
    }),
    pages: Effect.fn('replay.heat.opened')(function* (period: THeatPeriod) {
      const { kept, next } = yield* walked(period, [null, ''], [], (row) => [row.pages], Number.POSITIVE_INFINITY, 0)
      yield* Effect.annotateCurrentSpan({ 'replay.visits': kept.length })
      return { pages: heat_pages(kept), visits: kept.length, whole: Option.isNone(next) }
    }),
  }
}

/* ── A visit read ────────────────────────────────────────────────────────── */

/** A chunk that does not read: not gzip, or no JSON. */
export class ErrorHeatChunk extends Schema.TaggedError<ErrorHeatChunk, { readonly brand: unique symbol }>()('ErrorHeatChunk', {
  bytes: Schema.Int,
  cause: Schema.Defect(),
}) {}

/** What a chunk's JSON holds, each format's to read. */
const ChunkJson = Schema.fromJsonString(Schema.Unknown)
type TChunk = typeof ChunkJson.Type

/** A chunk's JSON, from its bytes as the store keeps them: gzipped. */
const chunk_json = Effect.fn('replay.heat.chunk')(function* (bytes: ArrayBuffer) {
  yield* Effect.annotateCurrentSpan({ 'replay.bytes': bytes.byteLength })
  const damaged = (cause: Schema.SchemaError | Error) => ErrorHeatChunk.make({ bytes: bytes.byteLength, cause })
  const text = yield* Effect.tryPromise({
    try: () => new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text(),
    catch: (cause) => ErrorHeatChunk.make({ bytes: bytes.byteLength, cause }),
  })
  return yield* Schema.decodeEffect(ChunkJson)(text).pipe(Effect.mapError(damaged))
})

/** A visit's chunks, in order: one that is gone or damaged is a gap, said in the logs, never the visit's end. */
const chunks_read = (seqs: ReadonlyArray<number>, chunk: (seq: number) => Effect.Effect<ArrayBuffer, ErrorReplays>) =>
  Effect.forEach(
    seqs,
    (seq): Effect.Effect<Option.Option<TChunk>, ErrorReplays> =>
      chunk(seq).pipe(
        Effect.flatMap(chunk_json),
        Effect.asSome,
        Effect.catchTags({
          ErrorHeatChunk: (error) =>
            Effect.logWarning('replay chunk left out of a heatmap', error.cause).pipe(Effect.annotateLogs({ 'replay.seq': seq }), Effect.as(Option.none())),
          ErrorReplays: (error) => (error.reason === 'not_found' ? Effect.succeedNone : Effect.fail(error)),
        }),
      ),
    { concurrency: AT_ONCE },
  ).pipe(Effect.map(Arr.getSomes))

const BY_T = Order.mapInput(Order.Number, (event: TMarkEvent) => event.t)
const BY_TIMESTAMP = Order.mapInput(Order.Number, (event: TDomEvent) => event.timestamp)

/** A visit's parts from its chunks, in each of the three formats. */
export const parts_of_marks = (chunks: ReadonlyArray<TChunk>): ReadonlyArray<THeatPart> =>
  heat_of_marks(Arr.sort(Arr.flatMap(chunks, events_of), BY_T))
export const parts_of_dom = (chunks: ReadonlyArray<TChunk>): ReadonlyArray<THeatPart> =>
  heat_of_dom(Arr.sort(Arr.flatMap(chunks, (chunk) => (Arr.isArray(chunk) ? Arr.filter(chunk, is_dom_event) : [])), BY_TIMESTAMP))
export const parts_of_log = (chunks: ReadonlyArray<TChunk>): ReadonlyArray<THeatPart> =>
  heat_of_log(Arr.flatMap(Arr.getSomes(Arr.map(chunks, log_chunk_of)), (chunk) => chunk.side))

/** Forgotten since it was listed: it has no parts, and the others are read. */
const forgotten = (error: ErrorReplays): Effect.Effect<ReadonlyArray<THeatPart>, ErrorReplays> =>
  error.reason === 'not_found' ? Effect.succeed([]) : Effect.fail(error)

const read_replay = (replays: Replays['Service']): TRead =>
  Effect.fn('replay.heat.read')(function* ({ id }) {
    yield* Effect.annotateCurrentSpan({ 'replay.name': id })
    const { replay, chunks } = yield* replays.open(id)
    const read = yield* chunks_read(chunks, (seq) => replays.chunk(id, seq))
    // A page's name as the head cuts it: a visit from before v0.14.0 has its whole address.
    return replay.format === RRWEB_FORMAT
      ? Arr.map(parts_of_dom(read), (part) => ({ ...part, path: part.path.slice(0, PATH_KEPT) }))
      : parts_of_log(read)
  }, Effect.catchTag('ErrorReplays', forgotten))

const read_marks = (store: MarksStore['Service']): TRead =>
  Effect.fn('replay.heat.read')(function* ({ id }) {
    yield* Effect.annotateCurrentSpan({ 'replay.id': id })
    const { seqs, format } = yield* store.open(id)
    const read = yield* chunks_read(seqs, (seq) => store.chunk(id, seq))
    return format === MARKS_FORMAT ? parts_of_marks(read) : parts_of_dom(read)
  })
