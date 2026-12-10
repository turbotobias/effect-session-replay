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
import * as Arr from 'effect/Array'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'

import type { TDrawnReport } from '../domain/drawn'
import {
  HEADS,
  HeadStored,
  ReplayId,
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
import {
  delete_all,
  keys_under,
  listed,
  objects_of,
  objects_under,
  ReplayObjects,
  type ErrorBucket,
  type TBucketMeta,
  type TReplayObjects,
} from './bucket'
import { count_drawn, keep_drawn, PROBES, sweep_drawn } from './health'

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
const encode_head = Schema.encodeEffect(HeadStored)
const decode_id = Schema.decodeUnknownOption(ReplayId)

/** The id a replay's name carries, branded: none for a name that is not one. */
export const id_in = (name: string): Option.Option<typeof ReplayId.Type> =>
  Option.flatMap(Option.fromNullOr(id_of_name(name)), decode_id)

/** A head's row, from its key and its metadata — or nothing, for one that does not read. */
export const row_of = (key: string, metadata: TBucketMeta | undefined): Option.Option<TReplay> => {
  const name = key.slice(HEADS.length)
  return Option.flatMap(id_in(name), () =>
    Option.map(decode_head(metadata?.['head']), (head) => ({ name, ...head })),
  )
}

/** The bucket did not answer: said in the product's logs, and to the caller as `store`. */
export const unanswered = Effect.fn('replays.unanswered')(function* (error: ErrorBucket) {
  yield* Effect.logWarning('replay bucket did not answer').pipe(
    Effect.annotateLogs({ 'replay.call': error.call, 'replay.key': error.key }),
  )
  return yield* new ErrorReplays({ reason: 'store' })
})

/** A bucket's work, its failure as the store's. */
const stored = <A, R>(effect: Effect.Effect<A, ErrorBucket, R>): Effect.Effect<A, ErrorReplays, R> =>
  Effect.catchTag(effect, 'ErrorBucket', unanswered)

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
    ReplayObjects.useSync((objects) => Replays.of(make(objects))),
  ).pipe(Layer.provide(ReplayObjects.layer))

  /** Over a bucket in hand. */
  static readonly layerFrom = (bucket: TReplayBucket): Layer.Layer<Replays> =>
    Layer.succeed(Replays, Replays.of(make(objects_of(bucket))))

  /** Over a bucket in memory — what the tests write and read. */
  static readonly layerTest = (objects = memory_bucket()): Layer.Layer<Replays> =>
    Replays.layerFrom(objects)
}

/** The visit's id in its name, or `not_found`: a name that is not one names nothing. */
const named = (name: string): Effect.Effect<typeof ReplayId.Type, ErrorReplays> =>
  Option.match(id_in(name), {
    onNone: () => Effect.fail(new ErrorReplays({ reason: 'not_found' })),
    onSome: Effect.succeed,
  })

/** Where a listing goes on from: nothing for the first page. */
const from_cursor = (at: Option.Option<string>) =>
  Option.match(at, { onNone: () => ({}), onSome: (cursor) => ({ cursor }) })

/**
 * The heads from `at` on, newest first, until the page holds `size` rows, the
 * listing ends, or {@link SCAN_MOST} heads were read. R2 may answer a listing
 * that asks for metadata with fewer than it was asked for, and say it is
 * truncated: so ask again until the page is full — never for more than the
 * page still needs, so the cursor never steps past a row a filter would keep.
 */
const heads_from = Effect.fnUntraced(function* (
  objects: TReplayObjects,
  at: Option.Option<string>,
  kept: ReadonlyArray<TReplay>,
  read: number,
  size: number,
  keeps: (row: TReplay) => boolean,
): Effect.fn.Return<TReplayList, ErrorBucket> {
  const page = yield* objects.list({
    prefix: HEADS,
    limit: size - kept.length,
    include: ['customMetadata'],
    ...from_cursor(at),
  })
  const rows = [...kept, ...Arr.getSomes(page.objects.map((object) => row_of(object.key, object.customMetadata))).filter(keeps)]
  const next = page.truncated ? Option.fromUndefinedOr(page.cursor) : Option.none()
  const now_read = read + page.objects.length
  return Option.isSome(next) && rows.length < size && now_read < SCAN_MOST
    ? yield* heads_from(objects, next, rows, now_read, size, keeps)
    : { replays: rows, cursor: Option.getOrNull(next) }
})

/** A replay deleted: its chunks, a thousand a call (R2's own ceiling on one delete), then its head. */
const forget_whole = Effect.fnUntraced(function* (objects: TReplayObjects, id: string, name: string) {
  const keys = yield* keys_under(objects, chunks_prefix(id))
  yield* delete_all(objects, keys)
  yield* objects.delete([head_key(name)])
  yield* Effect.annotateCurrentSpan({ 'replay.chunks': keys.length })
})

/** A store's own work over a bucket: what a reader's replays and the probe's both are. */
const plain = (objects: TReplayObjects): Omit<Replays['Service'], 'probe' | 'drawn' | 'undrawn'> => ({
  put: Effect.fn('replays.put')(function* ({ name, seq, body, head }) {
    const id = yield* named(name)
    yield* Effect.annotateCurrentSpan({ 'replay.id': id, 'replay.seq': seq, 'replay.bytes': body.byteLength })
    // A head that does not encode is the caller's bug, never the bucket's: it dies.
    const said = yield* encode_head(head).pipe(Effect.orDie)
    // The chunk first: a head that names a chunk the bucket lost would open
    // to a gap, where a chunk without its head is only not listed yet.
    yield* stored(objects.put(chunk_key(id, seq), body))
    yield* stored(objects.put(head_key(name), null, { head: said }))
  }),

  list: Effect.fn('replays.list')(function* (cursor, size = LIST_PAGE, filter) {
    yield* Option.match(Option.fromUndefinedOr(filter), {
      onNone: () => Effect.void,
      onSome: (said) => Effect.annotateCurrentSpan({ 'replay.filter': story_filter_said(said) }),
    })
    const keeps = (row: TReplay) =>
      Option.match(Option.fromUndefinedOr(filter), { onNone: () => true, onSome: (said) => story_matches(row.story, said) })
    const page = yield* stored(heads_from(objects, Option.fromNullOr(cursor), [], 0, size, keeps))
    yield* Effect.annotateCurrentSpan({ 'replay.rows': page.replays.length })
    return page
  }),

  open: Effect.fn('replays.open')(function* (name) {
    const id = yield* named(name)
    const heads = yield* stored(objects.list({ prefix: head_key(name), limit: 1, include: ['customMetadata'] }))
    const row = Option.flatMap(
      Arr.findFirst(heads.objects, (object) => object.key === head_key(name)),
      (object) => row_of(object.key, object.customMetadata),
    )
    if (Option.isNone(row)) return yield* new ErrorReplays({ reason: 'not_found' })
    const keys = yield* stored(keys_under(objects, chunks_prefix(id)))
    const chunks = Arr.getSomes(keys.map((key) => Option.fromNullOr(seq_of_key(key))))
    yield* Effect.annotateCurrentSpan({ 'replay.id': id, 'replay.chunks': chunks.length })
    return { replay: row.value, chunks }
  }),

  chunk: Effect.fn('replays.chunk')(function* (name, seq) {
    const id = yield* named(name)
    yield* Effect.annotateCurrentSpan({ 'replay.id': id, 'replay.seq': seq })
    const found = yield* stored(objects.get(chunk_key(id, seq)))
    if (Option.isNone(found)) return yield* new ErrorReplays({ reason: 'not_found' })
    yield* Effect.annotateCurrentSpan({ 'replay.bytes': found.value.byteLength })
    return found.value
  }),

  forget: Effect.fn('replays.forget')(function* (name) {
    const id = yield* named(name)
    yield* Effect.annotateCurrentSpan({ 'replay.id': id })
    yield* stored(forget_whole(objects, id, name))
  }),

  sweep: Effect.fn('replays.sweep')(function* (before) {
    // Newest first by key, so the old are at the end: every head is read, a page at a time.
    const heads = yield* stored(
      Stream.runCollect(listed(objects, { prefix: HEADS, include: ['customMetadata'] })),
    )
    const old = Arr.getSomes(heads.map((object) => row_of(object.key, object.customMetadata)))
      .filter((row) => row.last < before)
      .map((row) => row.name)
    yield* Effect.forEach(
      old,
      (name) =>
        Option.match(id_in(name), { onNone: () => Effect.void, onSome: (id) => stored(forget_whole(objects, id, name)) }),
      { discard: true },
    )
    yield* Effect.annotateCurrentSpan({ 'replay.swept': old.length })
    return old.length
  }),
})

const make = (objects: TReplayObjects): Replays['Service'] => {
  const readers = plain(objects)
  const probes = plain(objects_under(objects, PROBES))
  return {
    ...readers,
    // Retention covers the probe's leftovers (a probe that died before it read back) and the reports.
    sweep: Effect.fn('replays.sweep.all')(function* (before) {
      const went = yield* readers.sweep(before)
      const probed = yield* probes.sweep(before)
      const heard = yield* stored(sweep_drawn(objects, before))
      return went + probed + heard
    }),
    probe: {
      put: probes.put,
      take: Effect.fn('replays.probe.take')(function* (name) {
        const opened = yield* probes.open(name)
        const chunks = yield* Effect.forEach(opened.chunks, (seq) => probes.chunk(name, seq))
        yield* probes.forget(name)
        yield* Effect.annotateCurrentSpan({ 'replay.chunks': chunks.length })
        return { replay: opened.replay, chunks }
      }),
    },
    drawn: Effect.fn('replays.drawn')(function* (name, report) {
      if (Option.isNone(id_in(name))) return yield* new ErrorReplays({ reason: 'not_found' })
      yield* stored(keep_drawn(objects, name, report))
    }),
    undrawn: Effect.fn('replays.undrawn')(function* (since) {
      return yield* stored(count_drawn(objects, since))
    }),
  }
}
