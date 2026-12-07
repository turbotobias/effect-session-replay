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
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'

import { MARKS_FORMAT, MARKS_MAX_CHUNKS, type TMarksFormat } from '../marks/format'
import { marks_chunk_key, marks_prefix, marks_seq_of } from '../marks/visit'
import { ReplayStorage, type TReplayBucket } from '../seams'
import type { TDrawnReport } from '../domain/drawn'
import { count_drawn, keep_drawn, prefixed, PROBES } from '../server/health'
import { ErrorReplays } from '../server/store'
import { memory_bucket } from '../testing/bucket'

/** A visit's chunks, by number in order, and the format they are in. */
export type TMarksChunks = {
  readonly seqs: ReadonlyArray<number>
  readonly format: TMarksFormat
}

const store = <A>(name: string, attempt: () => Promise<A>) =>
  Effect.tryPromise({
    try: attempt,
    catch: () => new ErrorReplays({ reason: 'store' }),
  }).pipe(Effect.withSpan(name, { kind: 'client' }))

/** Keep one chunk, gzipped, marked with its format when it says one. */
export type TMarksPut = (input: {
  readonly id: string
  readonly seq: number
  readonly body: ArrayBuffer
  readonly format: typeof MARKS_FORMAT | undefined
}) => Effect.Effect<void, ErrorReplays>

export class MarksStore extends Context.Service<
  MarksStore,
  {
    /** Keep one chunk, gzipped, marked with its format when it says one. */
    readonly put: TMarksPut
    /** A visit's chunks and their format: none, a visit that sent nothing yet (or was forgotten). */
    readonly open: (id: string) => Effect.Effect<TMarksChunks, ErrorReplays>
    /** One chunk's bytes, gzipped as kept. */
    readonly chunk: (id: string, seq: number) => Effect.Effect<ArrayBuffer, ErrorReplays>
    /** Delete a visit's chunks; how many went. */
    readonly forget: (id: string) => Effect.Effect<number, ErrorReplays>
    /**
     * The nightly probe's visits (v0.5.0), kept apart under `probe/` (`../server/health.ts`):
     * `put` as a reader's chunk; `take` reads one back whole, then forgets it.
     */
    readonly probe: {
      readonly put: TMarksPut
      readonly take: (
        id: string,
      ) => Effect.Effect<{ readonly format: TMarksFormat; readonly chunks: ReadonlyArray<ArrayBuffer> }, ErrorReplays>
    }
    /** Keep what a console's player heard of a visit it drew (v0.5.0): once a visit, player and problem. */
    readonly drawn: (id: string, report: TDrawnReport) => Effect.Effect<void, ErrorReplays>
    /** How many reports were heard since `since`. */
    readonly undrawn: (since: number) => Effect.Effect<number, ErrorReplays>
  }
>()('effect-session-replay/MarksStore') {
  /** Over the product's bucket (`ReplayStorage`). */
  static readonly layer: Layer.Layer<MarksStore, never, ReplayStorage> = Layer.effect(
    MarksStore,
    Effect.gen(function* () {
      return MarksStore.of(make(yield* ReplayStorage))
    }),
  )

  /** Over a bucket in hand. */
  static readonly layerFrom = (bucket: TReplayBucket): Layer.Layer<MarksStore> =>
    Layer.succeed(MarksStore, MarksStore.of(make(bucket)))

  /** Over a bucket in memory: what the tests write and read. */
  static readonly layerTest = (objects = memory_bucket()): Layer.Layer<MarksStore> => MarksStore.layerFrom(objects)
}

/** Every chunk of a visit, with its metadata, page by page: never more than twice what a visit may send. */
const listed = (bucket: TReplayBucket, id: string) =>
  Effect.gen(function* () {
    const objects: Array<{ readonly key: string; readonly customMetadata?: Record<string, string> | undefined }> = []
    let cursor: string | undefined
    do {
      const page = yield* store('replays.marks.list', () =>
        bucket.list({
          prefix: marks_prefix(id),
          limit: 1000,
          include: ['customMetadata'],
          ...(cursor === undefined ? {} : { cursor }),
        }),
      )
      objects.push(...page.objects)
      cursor = page.truncated ? page.cursor : undefined
    } while (cursor !== undefined && objects.length < MARKS_MAX_CHUNKS * 2)
    return objects
  })

/** A store's own work over a bucket: what a reader's visits and the probe's both are. */
const plain = (bucket: TReplayBucket): Omit<MarksStore['Service'], 'probe' | 'drawn' | 'undrawn'> => ({
  put: Effect.fn('replays.marks.put')(function* ({ id, seq, body, format }) {
    yield* Effect.annotateCurrentSpan({ 'replay.seq': seq, 'replay.bytes': body.byteLength })
    yield* store('replays.marks.put.chunk', () =>
      bucket.put(marks_chunk_key(id, seq), body, format === undefined ? {} : { customMetadata: { format } }),
    )
  }),

  open: Effect.fn('replays.marks.open')(function* (id) {
    const objects = yield* listed(bucket, id)
    const seqs = objects
      .flatMap((object) => {
        const seq = marks_seq_of(id, object.key)
        return seq === null ? [] : [seq]
      })
      .sort((a, b) => a - b)
    const format: TMarksFormat = objects.some((object) => object.customMetadata?.['format'] === MARKS_FORMAT)
      ? MARKS_FORMAT
      : 'rrweb'
    return { seqs, format }
  }),

  chunk: Effect.fn('replays.marks.chunk')(function* (id, seq) {
    const object = yield* store('replays.marks.get', () => bucket.get(marks_chunk_key(id, seq)))
    if (object === null) return yield* new ErrorReplays({ reason: 'not_found' })
    return yield* store('replays.marks.read', () => object.arrayBuffer())
  }),

  forget: Effect.fn('replays.marks.forget')(function* (id) {
    const keys = (yield* listed(bucket, id)).map((object) => object.key)
    // A thousand a call: R2's own ceiling on one delete.
    for (let from = 0; from < keys.length; from += 1000) {
      const some = keys.slice(from, from + 1000)
      yield* store('replays.marks.delete', () => bucket.delete(some))
    }
    yield* Effect.annotateCurrentSpan({ 'replay.chunks': keys.length })
    return keys.length
  }),
})

const failed = () => new ErrorReplays({ reason: 'store' })

const make = (bucket: TReplayBucket): MarksStore['Service'] => {
  const probes = plain(prefixed(bucket, PROBES))
  return {
    ...plain(bucket),
    probe: {
      put: probes.put,
      take: Effect.fn('replays.marks.probe.take')(function* (id) {
        const opened = yield* probes.open(id)
        if (opened.seqs.length === 0) return yield* new ErrorReplays({ reason: 'not_found' })
        const chunks: Array<ArrayBuffer> = []
        for (const seq of opened.seqs) chunks.push(yield* probes.chunk(id, seq))
        yield* probes.forget(id)
        yield* Effect.annotateCurrentSpan({ 'replay.chunks': chunks.length })
        return { format: opened.format, chunks }
      }),
    },
    drawn: Effect.fn('replays.marks.drawn')(function* (id, report) {
      yield* keep_drawn(bucket, id, report, Date.now(), failed)
    }),
    undrawn: (since) => count_drawn(bucket, since, failed).pipe(Effect.withSpan('replays.marks.undrawn')),
  }
}
