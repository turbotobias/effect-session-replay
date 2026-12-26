/**
 * Where a marks visit's chunks are kept: the product's bucket
 * (`ReplayStorage`), each chunk at `<id>/<seq>` (`marks_chunk_key`), gzipped,
 * marked with its format. turbotobias.com kept them there from the start, so
 * every chunk it ever kept is read as it lies; a chunk kept with no format is
 * rrweb's, from before December 2026.
 *
 * What is known of a visit beside its chunks — its list, the visitor — is
 * the product's own (`ReplayMarksVisits`). Retention is the bucket's lifecycle
 * rule (`RETENTION_RULE`, `effect-session-replay/server`).
 *
 * @see ../marks/visit.ts — the keys
 * @see ./ingest.ts — the tab's door
 */
import * as Arr from 'effect/Array'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Order from 'effect/Order'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'

import type { TDrawnReport } from '../domain/drawn'
import { forgotten_key } from '../domain/shape'
import { MARKS_FORMAT, MARKS_MAX_CHUNKS, type TMarksFormat } from '../marks/format'
import { marks_chunk_key, marks_prefix, marks_seq_of } from '../marks/visit'
import { ReplayStorage, type TReplayBucket } from '../seams'
import {
  AT_ONCE,
  delete_all,
  LIST_MOST,
  listed,
  objects_of,
  objects_under,
  ReplayObjects,
  type ErrorBucket,
  type TBucketObject,
  type TReplayObjects,
} from '../server/bucket'
import { count_drawn, keep_drawn, PROBES } from '../server/health'
import { ErrorReplays, known_of, noted, unanswered, type TChunkKept } from '../server/store'
import { memory_bucket } from '../testing/bucket'

/** A marks visit's format, as a store reads it off its chunks. */
export const MarksFormat = Schema.Literals([MARKS_FORMAT, 'rrweb'])

/** A visit's chunks, by number in order, and the format they are in. */
export const MarksChunks = Schema.Struct({
  seqs: Schema.Array(Schema.Int),
  format: MarksFormat,
})
export type TMarksChunks = typeof MarksChunks.Type

/** Keep one chunk, gzipped, marked with its format when it says one. */
export type TMarksPut = (input: {
  readonly id: string
  readonly seq: number
  readonly body: ArrayBuffer
  readonly format: typeof MARKS_FORMAT | undefined
}) => Effect.Effect<TChunkKept, ErrorReplays>

export class MarksStore extends Context.Service<
  MarksStore,
  {
    /** Keep one chunk, gzipped, marked with its format when it says one. */
    readonly put: TMarksPut
    /** A visit's chunks and their format: none, a visit that sent nothing yet (or was forgotten). */
    readonly open: (id: string) => Effect.Effect<TMarksChunks, ErrorReplays>
    /** One chunk's bytes, gzipped as kept. */
    readonly chunk: (id: string, seq: number) => Effect.Effect<ArrayBuffer, ErrorReplays>
    /** Delete a visit's chunks; how many went. What its tab still sends of it is not kept (`forgotten`). */
    readonly forget: (id: string) => Effect.Effect<number, ErrorReplays>
    /**
     * The nightly probe's visits, kept apart under `probe/` (`../server/health.ts`):
     * `put` as a reader's chunk; `take` reads one back whole, then forgets it.
     */
    readonly probe: {
      readonly put: TMarksPut
      readonly take: (
        id: string,
      ) => Effect.Effect<{ readonly format: TMarksFormat; readonly chunks: ReadonlyArray<ArrayBuffer> }, ErrorReplays>
    }
    /** Keep what a console's player heard of a visit it drew: once a visit, player and problem. */
    readonly drawn: (id: string, report: TDrawnReport) => Effect.Effect<void, ErrorReplays>
    /** How many reports were heard since `since`. */
    readonly undrawn: (since: number) => Effect.Effect<number, ErrorReplays>
  }
>()('effect-session-replay/MarksStore') {
  /** Over the product's bucket (`ReplayStorage`). */
  static readonly layer: Layer.Layer<MarksStore, never, ReplayStorage> = Layer.effect(
    MarksStore,
    ReplayObjects.useSync((objects) => MarksStore.of(make(objects))),
  ).pipe(Layer.provide(ReplayObjects.layer))

  /** Over a bucket in hand. */
  static readonly layerFrom = (bucket: TReplayBucket): Layer.Layer<MarksStore> =>
    Layer.succeed(MarksStore, MarksStore.of(make(objects_of(bucket))))

  /** Over a bucket in memory: what the tests write and read. */
  static readonly layerTest = (objects = memory_bucket()): Layer.Layer<MarksStore> => MarksStore.layerFrom(objects)
}

/** A bucket's work, its failure as the store's. */
const stored = <A, R>(effect: Effect.Effect<A, ErrorBucket, R>): Effect.Effect<A, ErrorReplays, R> =>
  Effect.catchTag(effect, 'ErrorBucket', unanswered)

/** Every chunk of a visit, with its metadata, page by page: never more than twice what a visit may send. */
const chunks_of = (objects: TReplayObjects, id: string): Effect.Effect<Array<TBucketObject>, ErrorReplays> =>
  stored(
    listed(objects, { prefix: marks_prefix(id), limit: LIST_MOST, include: ['customMetadata'] }).pipe(
      Stream.take(MARKS_MAX_CHUNKS * 2),
      Stream.runCollect,
    ),
  )

/** Nothing kept at `key`. */
const not_found = (key: string): ErrorReplays => ErrorReplays.make({ reason: 'not_found', key })

/** A visit's chunks gone; how many there were. */
const gone = Effect.fnUntraced(function* (objects: TReplayObjects, id: string) {
  const kept = yield* chunks_of(objects, id)
  yield* stored(
    delete_all(
      objects,
      Arr.map(kept, (object) => object.key),
    ),
  )
  return kept.length
})

/** A store's own work over a bucket: what a reader's visits and the probe's both are. */
const plain = (objects: TReplayObjects): Omit<MarksStore['Service'], 'probe' | 'drawn' | 'undrawn'> => ({
  put: Effect.fn('replay.marks_store.put')(function* ({ id, seq, body, format }) {
    yield* Effect.annotateCurrentSpan({ 'replay.id': id, 'replay.seq': seq, 'replay.bytes': body.byteLength })
    const [own, note] = [marks_chunk_key(id, seq), forgotten_key(id)]
    yield* stored(objects.put(own, body, Predicate.isUndefined(format) ? undefined : { format }))
    const { first, forgotten } = yield* known_of(objects, { own, prefix: marks_prefix(id), note, seq })
    if (!forgotten) return { first }
    yield* gone(objects, id)
    return yield* ErrorReplays.make({ reason: 'forgotten', key: note })
  }),

  open: Effect.fn('replay.marks_store.open')(function* (id) {
    const kept = yield* chunks_of(objects, id)
    const seqs = Arr.sort(
      Arr.getSomes(Arr.map(kept, (object) => Option.fromNullOr(marks_seq_of(id, object.key)))),
      Order.Number,
    )
    const format: TMarksFormat = Arr.some(kept, (object) => object.customMetadata?.['format'] === MARKS_FORMAT)
      ? MARKS_FORMAT
      : 'rrweb'
    yield* Effect.annotateCurrentSpan({ 'replay.id': id, 'replay.chunks': seqs.length, 'replay.format': format })
    return { seqs, format }
  }),

  chunk: Effect.fn('replay.marks_store.chunk')(function* (id, seq) {
    yield* Effect.annotateCurrentSpan({ 'replay.id': id, 'replay.seq': seq })
    const key = marks_chunk_key(id, seq)
    const kept = yield* stored(objects.get(key))
    return yield* Effect.fromOption(kept, () => not_found(key))
  }),

  forget: Effect.fn('replay.marks_store.forget')(function* (id) {
    yield* stored(noted(objects, forgotten_key(id)))
    const chunks = yield* gone(objects, id)
    yield* Effect.annotateCurrentSpan({ 'replay.id': id, 'replay.chunks': chunks })
    return chunks
  }),
})

const make = (objects: TReplayObjects): MarksStore['Service'] => {
  const under_probe = objects_under(objects, PROBES)
  const probes = plain(under_probe)
  return {
    ...plain(objects),
    probe: {
      put: probes.put,
      take: Effect.fn('replay.marks_probe.take')(function* (id) {
        const { format, seqs } = yield* probes.open(id)
        yield* Effect.annotateCurrentSpan({ 'replay.chunks': seqs.length })
        if (seqs.length === 0) return yield* not_found(marks_prefix(id))
        const chunks = yield* Effect.forEach(seqs, (seq) => probes.chunk(id, seq), { concurrency: AT_ONCE })
        // Its tab is gone too, so nothing of it is still to come, and nothing is left.
        yield* gone(under_probe, id)
        return { format, chunks }
      }),
    },
    drawn: (id, report) => stored(keep_drawn(objects, id, report)),
    undrawn: (since) => stored(count_drawn(objects, since)),
  }
}
