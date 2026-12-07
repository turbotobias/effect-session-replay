/**
 * The store: what the tabs send, kept in the product's bucket
 * (`ReplayStorage`), and read back for its console.
 *
 * The keys and what is in them are `../domain/shape.ts`; this is the IO. A
 * head is an object with no body whose metadata is the head and where, keyed
 * newest first; a chunk is its gzipped bytes, numbered in the visit's order.
 *
 * Retention is thirty days (`RETENTION_DAYS`): on R2, the bucket's own
 * lifecycle rule (`RETENTION_RULE`); a store without one runs `sweep`.
 *
 * @see ../domain/shape.ts
 * @see ./ingest.ts — the tab's door
 */
import type { TDrawnReport } from '../domain/drawn'
import { count_drawn, keep_drawn, prefixed, PROBES, sweep_drawn } from './health'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

import {
  HEADS,
  HeadStored,
  chunk_key,
  chunks_prefix,
  head_key,
  id_of_name,
  seq_of_key,
  type TReplay,
  type TReplayList,
  type TReplayOpened,
} from '../domain/shape'
import { ReplayStorage, type TReplayBucket } from '../seams'
import { story_filter_said, story_matches, type TStoryFilter } from '../story/model'
import { memory_bucket } from '../testing/bucket'

export type { TReplayBucket } from '../seams'
/** The bucket `layerTest` keeps in memory, paged two at a time: a product's tests build on it. */
export { memory_bucket } from '../testing/bucket'

/** How long a replay is kept, in days: a lifecycle rule on R2, `sweep` elsewhere. */
export const RETENTION_DAYS = 30

/** The rule that keeps an R2 bucket to {@link RETENTION_DAYS}, as wrangler adds it. */
export const RETENTION_RULE = (bucket: string): string =>
  `wrangler r2 bucket lifecycle add ${bucket} replay-${RETENTION_DAYS}d --expire-days ${RETENTION_DAYS}`

/**
 * `'not_found'` — no replay by that name, or no such chunk of it: a 404.
 * `'store'` — the bucket itself did not answer.
 */
export class ErrorReplays extends Schema.TaggedError<ErrorReplays>()('ErrorReplays', {
  reason: Schema.Literals(['not_found', 'store']),
}) {}

/** How many rows a page of the console's list holds. */
export const LIST_PAGE = 50

/** How many heads a filtered page reads through at most before it answers with what it found. */
export const SCAN_MOST = 1_000

const decode_head = Schema.decodeUnknownOption(HeadStored)
const encode_head = Schema.encodeSync(HeadStored)

/** A head's row, from its key and its metadata — or nothing, for one that does not read. */
export const row_of = (
  key: string,
  metadata: Record<string, string> | undefined,
): Option.Option<TReplay> => {
  const name = key.slice(HEADS.length)
  if (id_of_name(name) === null) return Option.none()
  return Option.map(decode_head(metadata?.['head']), (head) => ({ name, ...head }))
}

const store = <A>(name: string, attempt: () => Promise<A>) =>
  Effect.tryPromise({
    try: attempt,
    catch: () => new ErrorReplays({ reason: 'store' }),
  }).pipe(Effect.withSpan(name, { kind: 'client' }))

/** Keep one chunk, and write the head over with what the tab says now. */
export type TReplayPut = (input: {
  readonly name: string
  readonly seq: number
  readonly body: ArrayBuffer
  readonly head: Omit<TReplay, 'name'>
}) => Effect.Effect<void, ErrorReplays>

export class Replays extends Context.Service<
  Replays,
  {
    /** Keep one chunk, and write the head over with what the tab says now. */
    readonly put: TReplayPut
    /**
     * A page of the list, newest first, from where the last page stopped: `size` rows at most —
     * with a filter (v0.4.0), only visits whose story says it, read through at most
     * {@link SCAN_MOST} heads a page, so a page may hold fewer with a cursor to go on from.
     */
    readonly list: (
      cursor: string | null,
      size?: number,
      filter?: TStoryFilter,
    ) => Effect.Effect<TReplayList, ErrorReplays>
    /** One replay's row and the numbers of its chunks, in order. */
    readonly open: (name: string) => Effect.Effect<TReplayOpened, ErrorReplays>
    /** One chunk's bytes, gzipped as the tab sent them. */
    readonly chunk: (name: string, seq: number) => Effect.Effect<ArrayBuffer, ErrorReplays>
    /** Delete a replay: its chunks, then its head. */
    readonly forget: (name: string) => Effect.Effect<void, ErrorReplays>
    /**
     * Retention, for a store with no lifecycle rule: every replay whose visit
     * ended (`last`) before `before` goes, chunks and head. How many went.
     */
    readonly sweep: (before: number) => Effect.Effect<number, ErrorReplays>
    /**
     * The nightly probe's visits (v0.5.0), kept apart under `probe/` (`./health.ts`):
     * `put` as a reader's chunk; `take` reads one back whole, then forgets it.
     */
    readonly probe: {
      readonly put: TReplayPut
      readonly take: (
        name: string,
      ) => Effect.Effect<{ readonly replay: TReplay; readonly chunks: ReadonlyArray<ArrayBuffer> }, ErrorReplays>
    }
    /** Keep what a console's player heard of a replay it drew (v0.5.0): once a replay, player and problem. */
    readonly drawn: (name: string, report: TDrawnReport) => Effect.Effect<void, ErrorReplays>
    /** How many reports were heard since `since`. */
    readonly undrawn: (since: number) => Effect.Effect<number, ErrorReplays>
  }
>()('effect-session-replay/Replays') {
  /** Over the product's bucket (`ReplayStorage`). */
  static readonly layer: Layer.Layer<Replays, never, ReplayStorage> = Layer.effect(
    Replays,
    Effect.gen(function* () {
      return Replays.of(make(yield* ReplayStorage))
    }),
  )

  /** Over a bucket in hand. */
  static readonly layerFrom = (bucket: TReplayBucket): Layer.Layer<Replays> =>
    Layer.succeed(Replays, Replays.of(make(bucket)))

  /** Over a bucket in memory — what the tests write and read. */
  static readonly layerTest = (objects = memory_bucket()): Layer.Layer<Replays> =>
    Replays.layerFrom(objects)
}

/** Every key under a prefix, page by page. */
const keys_under = (bucket: TReplayBucket, prefix: string) =>
  Effect.gen(function* () {
    const keys: Array<string> = []
    let cursor: string | undefined
    do {
      const page = yield* store('replays.list', () =>
        bucket.list({ prefix, ...(cursor === undefined ? {} : { cursor }) }),
      )
      for (const object of page.objects) keys.push(object.key)
      cursor = page.truncated ? page.cursor : undefined
    } while (cursor !== undefined)
    return keys
  })

/** A store's own work over a bucket: what a reader's replays and the probe's both are. */
const plain = (bucket: TReplayBucket): Omit<Replays['Service'], 'probe' | 'drawn' | 'undrawn'> => {
  const id_or_missing = (name: string) => {
    const id = id_of_name(name)
    return id === null ? Effect.fail(new ErrorReplays({ reason: 'not_found' })) : Effect.succeed(id)
  }

  return {
    put: Effect.fn('replays.put')(function* ({ name, seq, body, head }) {
      const id = yield* id_or_missing(name)
      yield* Effect.annotateCurrentSpan({ 'replay.seq': seq, 'replay.bytes': body.byteLength })
      // The chunk first: a head that names a chunk the bucket lost would open
      // to a gap, where a chunk without its head is only not listed yet.
      yield* store('replays.put.chunk', () => bucket.put(chunk_key(id, seq), body))
      yield* store('replays.put.head', () =>
        bucket.put(head_key(name), null, { customMetadata: { head: encode_head(head) } }),
      )
    }),

    list: Effect.fn('replays.list')(function* (cursor, size = LIST_PAGE, filter) {
      const replays: Array<TReplay> = []
      let at: string | undefined = cursor ?? undefined
      let read = 0
      if (filter !== undefined) yield* Effect.annotateCurrentSpan({ 'replay.filter': story_filter_said(filter) })
      // R2 may answer a listing that asks for metadata with fewer than it was
      // asked for, and say it is truncated: so ask again until the page is full.
      // Never more than the page still needs, so the cursor never steps past a row a filter would keep.
      do {
        const page = yield* store('replays.list.heads', () =>
          bucket.list({
            prefix: HEADS,
            limit: size - replays.length,
            include: ['customMetadata'],
            ...(at === undefined ? {} : { cursor: at }),
          }),
        )
        for (const object of page.objects) {
          read += 1
          const row = row_of(object.key, object.customMetadata)
          if (Option.isSome(row) && (filter === undefined || story_matches(row.value.story, filter))) replays.push(row.value)
        }
        at = page.truncated ? page.cursor : undefined
      } while (at !== undefined && replays.length < size && read < SCAN_MOST)
      return { replays, cursor: at ?? null }
    }),

    open: Effect.fn('replays.open')(function* (name) {
      const id = yield* id_or_missing(name)
      const heads = yield* store('replays.open.head', () =>
        bucket.list({ prefix: head_key(name), limit: 1, include: ['customMetadata'] }),
      )
      const found = heads.objects.find((object) => object.key === head_key(name))
      const row = found === undefined ? Option.none() : row_of(found.key, found.customMetadata)
      if (Option.isNone(row)) return yield* new ErrorReplays({ reason: 'not_found' })
      const keys = yield* keys_under(bucket, chunks_prefix(id))
      const chunks = keys.flatMap((key) => {
        const seq = seq_of_key(key)
        return seq === null ? [] : [seq]
      })
      return { replay: row.value, chunks }
    }),

    chunk: Effect.fn('replays.chunk')(function* (name, seq) {
      const id = yield* id_or_missing(name)
      const object = yield* store('replays.get', () => bucket.get(chunk_key(id, seq)))
      if (object === null) return yield* new ErrorReplays({ reason: 'not_found' })
      return yield* store('replays.read', () => object.arrayBuffer())
    }),

    forget: Effect.fn('replays.forget')(function* (name) {
      const id = yield* id_or_missing(name)
      yield* forget_whole(bucket, id, name)
    }),

    sweep: Effect.fn('replays.sweep')(function* (before) {
      const old: Array<string> = []
      let at: string | undefined
      // Newest first by key, so the old are at the end: every head is read, a page at a time.
      do {
        const page = yield* store('replays.sweep.heads', () =>
          bucket.list({
            prefix: HEADS,
            include: ['customMetadata'],
            ...(at === undefined ? {} : { cursor: at }),
          }),
        )
        for (const object of page.objects) {
          const row = row_of(object.key, object.customMetadata)
          if (Option.isSome(row) && row.value.last < before) old.push(row.value.name)
        }
        at = page.truncated ? page.cursor : undefined
      } while (at !== undefined)
      for (const name of old) {
        const id = id_of_name(name)
        if (id !== null) yield* forget_whole(bucket, id, name)
      }
      yield* Effect.annotateCurrentSpan({ 'replay.swept': old.length })
      return old.length
    }),
  }
}

const failed = () => new ErrorReplays({ reason: 'store' })

const make = (bucket: TReplayBucket): Replays['Service'] => {
  const readers = plain(bucket)
  const probes = plain(prefixed(bucket, PROBES))
  return {
    ...readers,
    // Retention covers the probe's leftovers (a probe that died before it read back) and the reports.
    sweep: Effect.fn('replays.sweep.all')(function* (before) {
      const went = yield* readers.sweep(before)
      const probed = yield* probes.sweep(before)
      const heard = yield* sweep_drawn(bucket, before, failed)
      return went + probed + heard
    }),
    probe: {
      put: probes.put,
      take: Effect.fn('replays.probe.take')(function* (name) {
        const opened = yield* probes.open(name)
        const chunks: Array<ArrayBuffer> = []
        for (const seq of opened.chunks) chunks.push(yield* probes.chunk(name, seq))
        yield* probes.forget(name)
        yield* Effect.annotateCurrentSpan({ 'replay.chunks': chunks.length })
        return { replay: opened.replay, chunks }
      }),
    },
    drawn: Effect.fn('replays.drawn')(function* (name, report) {
      if (id_of_name(name) === null) return yield* new ErrorReplays({ reason: 'not_found' })
      yield* keep_drawn(bucket, name, report, Date.now(), failed)
    }),
    undrawn: (since) => count_drawn(bucket, since, failed).pipe(Effect.withSpan('replays.undrawn')),
  }
}

/** A replay deleted: its chunks, a thousand a call (R2's own ceiling on one delete), then its head. */
const forget_whole = (bucket: TReplayBucket, id: string, name: string) =>
  Effect.gen(function* () {
    const keys = yield* keys_under(bucket, chunks_prefix(id))
    for (let from = 0; from < keys.length; from += 1000) {
      const some = keys.slice(from, from + 1000)
      yield* store('replays.delete.chunks', () => bucket.delete(some))
    }
    yield* store('replays.delete.head', () => bucket.delete(head_key(name)))
    yield* Effect.annotateCurrentSpan({ 'replay.chunks': keys.length })
  })
