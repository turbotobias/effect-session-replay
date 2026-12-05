/**
 * Where a marks visit's chunks are kept: the product's bucket
 * (`ReplayStorage`), each chunk at `<id>/<seq>` (`marks_chunk_key`), gzipped,
 * marked with its format. turbotobias.com kept them there from the start, so
 * every chunk it ever kept is read as it lies; a chunk kept with no format is
 * rrweb's, from before December 2026.
 *
 * What is known of a visit beside its chunks — its list, the visitor — is
 * the product's own (`ReplayMarksVisits`). Retention is the bucket's lifecycle
 * rule (`RETENTION_RULE`, `replay-core/server`).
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

export class MarksStore extends Context.Service<
  MarksStore,
  {
    /** Keep one chunk, gzipped, marked with its format when it says one. */
    readonly put: (input: {
      readonly id: string
      readonly seq: number
      readonly body: ArrayBuffer
      readonly format: typeof MARKS_FORMAT | undefined
    }) => Effect.Effect<void, ErrorReplays>
    /** A visit's chunks and their format: none, a visit that sent nothing yet (or was forgotten). */
    readonly open: (id: string) => Effect.Effect<TMarksChunks, ErrorReplays>
    /** One chunk's bytes, gzipped as kept. */
    readonly chunk: (id: string, seq: number) => Effect.Effect<ArrayBuffer, ErrorReplays>
    /** Delete a visit's chunks; how many went. */
    readonly forget: (id: string) => Effect.Effect<number, ErrorReplays>
  }
>()('replay-core/MarksStore') {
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

const make = (bucket: TReplayBucket): MarksStore['Service'] => ({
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
