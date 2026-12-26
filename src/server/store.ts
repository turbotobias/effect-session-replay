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
import * as Clock from 'effect/Clock'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Num from 'effect/Number'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'

import type { TDrawnReport } from '../domain/drawn'
import {
  FORGOTTEN,
  HEADS,
  HeadStored,
  chunk_key,
  chunks_prefix,
  forgotten_key,
  head_key,
  id_of_name,
  seq_of_key,
  type ReplayId,
  type TReplay,
  type TReplayList,
  type TReplayOpened,
} from '../domain/shape'
import { ReplayStorage, type TReplayBucket } from '../seams'
import type { TSourcesAnswer } from '../sources/shape'
import { story_filter_said, story_matches, type TStoryFilter } from '../story/model'
import { memory_bucket } from '../testing/bucket'
import { PERSON, type TSaid } from '../who'
import {
  AT_ONCE,
  delete_all,
  keys_under,
  listed,
  objects_of,
  objects_under,
  ReplayObjects,
  type ErrorBucket,
  type TBucketMeta,
  type TBucketObject,
  type TReplayObjects,
} from './bucket'
import { count_drawn, keep_drawn, PROBES, sweep_drawn, type DrawnMeta } from './health'
import { among_said, is_among, oldest_key, sources_in, type TAmong, type TSourcesAsked } from './sources'

export type { TReplayBucket } from '../seams'
/** The bucket `layerTest` keeps in memory, paged two at a time: a product's tests build on it. */
export { memory_bucket } from '../testing/bucket'

/** How long a replay is kept, in days: a lifecycle rule on R2, `sweep` elsewhere. */
export const RETENTION_DAYS = 30

/** The rule that keeps an R2 bucket to {@link RETENTION_DAYS}, as wrangler adds it. */
export const RETENTION_RULE = (bucket: string): string =>
  `wrangler r2 bucket lifecycle add ${bucket} replay-${RETENTION_DAYS}d --expire-days ${RETENTION_DAYS}`

/**
 * Why the store could not, on which key (or the name it was asked for), and
 * what it threw when something did:
 *
 * - `'not_found'` — no replay by that name, or no such chunk of it: a 404;
 * - `'head'` — a head that does not encode: the tags a product's
 *   `ReplayVisits.stored` keeps are the one part of it no Schema has read;
 * - `'forgotten'` — a chunk of a replay that was forgotten: nothing of it is kept, and its tab is told it is over;
 * - `'store'` — the bucket itself did not answer.
 */
export class ErrorReplays extends Schema.TaggedError<ErrorReplays, { readonly brand: unique symbol }>()('ErrorReplays', {
  reason: Schema.Literals(['not_found', 'head', 'forgotten', 'store']),
  key: Schema.String,
  cause: Schema.optionalKey(Schema.Defect()),
}) {}

/** How many rows a page of the console's list holds. */
export const LIST_PAGE = 50

/** How many heads a filtered page goes through at most before it answers with what it found. */
export const SCAN_MOST = 1_000

const decode_head = Schema.decodeUnknownOption(HeadStored)
const encode_head = Schema.encodeEffect(HeadStored)

/** The id a replay's name carries: none for a name that is not one. */
export const id_in = (name: string): Option.Option<typeof ReplayId.Type> => Option.fromNullOr(id_of_name(name))

/** A head's row, from its key and its metadata — or nothing, for one that does not read. */
export const row_of = (key: string, metadata: TBucketMeta | undefined): Option.Option<TReplay> => {
  const name = key.slice(HEADS.length)
  return Option.flatMap(id_in(name), () =>
    Option.map(decode_head(metadata?.['head']), (head) => ({ name, ...head })),
  )
}

/** The bucket did not answer: said in the product's logs with what it threw, and to the caller as `store`. */
export const unanswered = Effect.fnUntraced(function* (error: ErrorBucket): Effect.fn.Return<never, ErrorReplays> {
  yield* Effect.logWarning('replay bucket did not answer', error.cause).pipe(
    Effect.annotateLogs({ 'replay.call': error.call, 'replay.key': error.key }),
  )
  return yield* ErrorReplays.make({ reason: 'store', key: error.key, cause: error })
})

/** A bucket's work, its failure as the store's. */
const stored = <A, R>(effect: Effect.Effect<A, ErrorBucket, R>): Effect.Effect<A, ErrorReplays, R> =>
  Effect.catchTag(effect, 'ErrorBucket', unanswered)

/** A chunk kept: whether it is the `first` of its visit that is. Not always its number 0, which may never have come. */
export const ChunkKept = Schema.Struct({ first: Schema.Boolean })
export type TChunkKept = typeof ChunkKept.Type

/** Keep one chunk, and write the head over with what the tab says now. */
export type TReplayPut = (input: {
  readonly name: string
  readonly seq: number
  readonly body: ArrayBuffer
  readonly head: Omit<TReplay, 'name'>
}) => Effect.Effect<TChunkKept, ErrorReplays>

/**
 * What is asked of the bucket once a chunk is kept. Asked again when it does not answer; and when it will not, it is no,
 * and said in the logs: failing the chunk would keep it all the same, and the product would not hear of it.
 */
const asked_after = (look: Effect.Effect<boolean, ErrorBucket>): Effect.Effect<boolean> =>
  look.pipe(
    Effect.retry({ times: 2 }),
    Effect.catchTag('ErrorBucket', (error) => unanswered(error).pipe(Effect.ignore, Effect.as(false))),
  )

/**
 * A chunk just kept at `own`, under its visit's `prefix`: whether the visit was forgotten, by the note at `note`, which
 * forgetting writes before it deletes, so whichever comes last sees the other; and whether nothing else of it is kept.
 */
export const known_of = Effect.fnUntraced(function* (
  objects: TReplayObjects,
  { own, prefix, note, seq }: { readonly own: string; readonly prefix: string; readonly note: string; readonly seq: number },
) {
  const forgotten = objects.get(note).pipe(Effect.map(Option.isSome), asked_after)
  const alone = Effect.map(objects.list({ prefix, limit: 2 }), (page) => Arr.every(page.objects, ({ key }) => key === own))
  return yield* Effect.all({ forgotten, first: seq === 0 ? Effect.succeed(true) : asked_after(alone) }, { concurrency: 2 })
})

/** That a visit was forgotten, written at `note`: a byte, as an object with no body reads as none. */
export const noted = Effect.fnUntraced(function* (objects: TReplayObjects, note: string): Effect.fn.Return<void, ErrorBucket> {
  const at = yield* Clock.currentTimeMillis
  yield* objects.put(note, new ArrayBuffer(1), { at: String(at) } satisfies typeof DrawnMeta.Encoded)
})

export class Replays extends Context.Service<
  Replays,
  {
    /** Keep one chunk, and write the head over with what the tab says now. */
    readonly put: TReplayPut
    /**
     * A page of the list, newest first, from where the last page stopped: `size` rows at most —
     * with a filter, only visits whose story says it, read through at most
     * {@link SCAN_MOST} heads a page, so a page may hold fewer with a cursor to go on from.
     * `among`: only those of a source, on a device, of the last days (`./sources.ts`).
     */
    readonly list: (
      cursor: string | null,
      size?: number,
      filter?: TStoryFilter,
      among?: TAmong,
    ) => Effect.Effect<TReplayList, ErrorReplays>
    /** Where the visits kept come from, and how they went (`../sources`): heads only, and at most `SOURCES_MOST`. */
    readonly sources: (asked?: TSourcesAsked) => Effect.Effect<TSourcesAnswer, ErrorReplays>
    /** One replay's row and the numbers of its chunks, in order. */
    readonly open: (name: string) => Effect.Effect<TReplayOpened, ErrorReplays>
    /** One chunk's bytes, gzipped as the tab sent them. */
    readonly chunk: (name: string, seq: number) => Effect.Effect<ArrayBuffer, ErrorReplays>
    /**
     * Say who made a visit after it was kept (`../who`): a console's hand, or what was learned since. Its head is written over
     * with the new label, and what it said before comes back, so it can be undone.
     */
    readonly label: (name: string, said: TSaid) => Effect.Effect<TSaid, ErrorReplays>
    /** Delete a replay: its chunks, then its head. What its tab still sends of it is not kept (`forgotten`). */
    readonly forget: (name: string) => Effect.Effect<void, ErrorReplays>
    /**
     * Retention, for a store with no lifecycle rule: every replay whose visit
     * ended (`last`) before `before` goes, chunks and head. How many went.
     */
    readonly sweep: (before: number) => Effect.Effect<number, ErrorReplays>
    /**
     * The nightly probe's visits, kept apart under `probe/` (`./health.ts`):
     * `put` as a reader's chunk; `take` reads one back whole, then forgets it.
     */
    readonly probe: {
      readonly put: TReplayPut
      readonly take: (
        name: string,
      ) => Effect.Effect<{ readonly replay: TReplay; readonly chunks: ReadonlyArray<ArrayBuffer> }, ErrorReplays>
    }
    /** Keep what a console's player heard of a replay it drew: once a replay, player and problem. */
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

/** What was asked for, or `not_found` by its key. */
const found = <A>(kept: Option.Option<A>, key: string): Effect.Effect<A, ErrorReplays> =>
  Effect.fromOption(kept, () => ErrorReplays.make({ reason: 'not_found', key }))

/** The visit's id in its name: a name that is not one names nothing. */
const named = (name: string): Effect.Effect<typeof ReplayId.Type, ErrorReplays> => found(id_in(name), name)

/** The rows of the heads a listing names, each that reads. */
const rows_of = (heads: ReadonlyArray<TBucketObject>): Array<TReplay> =>
  Arr.getSomes(Arr.map(heads, (head) => row_of(head.key, head.customMetadata)))

/** Where a listing goes on from: nothing for the first page. */
const from_cursor = (at: Option.Option<string>) =>
  Option.match(at, { onNone: () => ({}), onSome: (cursor) => ({ cursor }) })

/**
 * The heads from `at` on, newest first, `ask` of them at first, until the page holds
 * `size` rows, the listing ends, or it went through {@link SCAN_MOST} heads. R2 may answer a listing
 * that asks for metadata with fewer than it was asked for, and say it is
 * truncated: so ask again until the page is full, for what it still needs —
 * and for twice as many as before where the filter left some out, or a page
 * one row short would ask for a head at a time.
 *
 * Only the bucket knows a cursor, and it is the end of a listing. So a listing
 * with more rows than the page has room for is asked for again, as far as the
 * last that fits: the cursor never steps past a row the filter would keep.
 */
const heads_from = Effect.fnUntraced(function* (
  objects: TReplayObjects,
  at: Option.Option<string>,
  kept: ReadonlyArray<TReplay>,
  read: number,
  ask: number,
  size: number,
  keeps: (row: TReplay) => boolean,
  oldest: Option.Option<string>,
): Effect.fn.Return<TReplayList, ErrorBucket> {
  const page = yield* objects.list({ prefix: HEADS, limit: ask, include: ['customMetadata'], ...from_cursor(at) })
  const recent = Arr.filter(page.objects, ({ key }) => Option.match(oldest, { onNone: () => true, onSome: (last) => key <= last }))
  // Each row the filter keeps, and how many of the listing's heads it takes to reach it.
  const found_here = Arr.getSomes(
    Arr.map(recent, (head, before) =>
      row_of(head.key, head.customMetadata).pipe(
        Option.filter(keeps),
        Option.map((row) => ({ row, far: before + 1 })),
      ),
    ),
  )
  const room = size - kept.length
  const last_that_fits = found_here.length > room ? Arr.get(found_here, room - 1) : Option.none()
  if (Option.isSome(last_that_fits)) return yield* heads_from(objects, at, kept, read, last_that_fits.value.far, size, keeps, oldest)

  const rows = [...kept, ...Arr.map(found_here, ({ row }) => row)]
  // Newest first, so one too old ends the list.
  const next = page.truncated && recent.length === page.objects.length ? Option.fromUndefinedOr(page.cursor) : Option.none()
  const now_read = read + page.objects.length
  if (Option.isNone(next) || rows.length >= size || now_read >= SCAN_MOST) return { replays: rows, cursor: Option.getOrNull(next) }
  const wanted = found_here.length < page.objects.length ? Math.max(size - rows.length, ask * 2) : size - rows.length
  return yield* heads_from(objects, next, rows, now_read, Math.min(wanted, SCAN_MOST - now_read), size, keeps, oldest)
})

/** A visit gone: its chunks, then its head, so one cut short is still listed, to be gone again. How many chunks it had. */
const gone = Effect.fnUntraced(function* (objects: TReplayObjects, id: typeof ReplayId.Type, name: string) {
  const keys = yield* stored(keys_under(objects, chunks_prefix(id)))
  yield* stored(delete_all(objects, keys))
  yield* stored(objects.delete([head_key(name)]))
  return keys.length
})

/** A store's own work over a bucket: what a reader's replays and the probe's both are. */
const plain = (objects: TReplayObjects): Omit<Replays['Service'], 'probe' | 'drawn' | 'undrawn'> => ({
  put: Effect.fn('replay.store.put')(function* ({ name, seq, body, head }) {
    const id = yield* named(name)
    yield* Effect.annotateCurrentSpan({ 'replay.id': id, 'replay.seq': seq, 'replay.bytes': body.byteLength })
    const said = yield* encode_head(head).pipe(
      Effect.mapError((cause) => ErrorReplays.make({ reason: 'head', key: head_key(name), cause })),
    )
    // The chunk first: a head that names a chunk the bucket lost would open
    // to a gap, where a chunk without its head is only not listed yet.
    yield* stored(objects.put(chunk_key(id, seq), body))
    yield* stored(objects.put(head_key(name), null, { head: said }))
    const note = forgotten_key(name)
    const { first, forgotten } = yield* known_of(objects, { own: chunk_key(id, seq), prefix: chunks_prefix(id), note, seq })
    if (!forgotten) return { first }
    yield* gone(objects, id, name)
    return yield* ErrorReplays.make({ reason: 'forgotten', key: note })
  }),

  list: Effect.fn('replay.store.list')(function* (cursor, size = LIST_PAGE, filter, among = {}) {
    const asked = Option.fromUndefinedOr(filter)
    if (Option.isSome(asked)) yield* Effect.annotateCurrentSpan({ 'replay.filter': story_filter_said(asked.value) })
    yield* Effect.annotateCurrentSpan(among_said(among))
    const keeps = (row: TReplay) =>
      is_among(row, among) && Option.match(asked, { onNone: () => true, onSome: (said) => story_matches(row.story, said) })
    const oldest = yield* Option.fromUndefinedOr(among.days).pipe(Option.map(oldest_key), Effect.transposeOption)
    const page = yield* stored(heads_from(objects, Option.fromNullOr(cursor), [], 0, Math.min(size, SCAN_MOST), size, keeps, oldest))
    yield* Effect.annotateCurrentSpan({ 'replay.rows': page.replays.length })
    return page
  }),

  sources: Effect.fn('replay.store.sources')(function* (asked = {}) {
    return yield* stored(sources_in(objects, (head) => row_of(head.key, head.customMetadata), asked))
  }),

  open: Effect.fn('replay.store.open')(function* (name) {
    const id = yield* named(name)
    const key = head_key(name)
    const [heads, keys] = yield* Effect.all(
      [
        stored(objects.list({ prefix: key, limit: 1, include: ['customMetadata'] })),
        stored(keys_under(objects, chunks_prefix(id))),
      ],
      { concurrency: 2 },
    )
    const head = Arr.findFirst(heads.objects, (object) => object.key === key)
    const replay = yield* found(
      Option.flatMap(head, (object) => row_of(object.key, object.customMetadata)),
      key,
    )
    const chunks = Arr.getSomes(Arr.map(keys, (at) => Option.fromNullOr(seq_of_key(at))))
    yield* Effect.annotateCurrentSpan({ 'replay.id': id, 'replay.chunks': chunks.length })
    return { replay, chunks }
  }),

  chunk: Effect.fn('replay.store.chunk')(function* (name, seq) {
    const id = yield* named(name)
    yield* Effect.annotateCurrentSpan({ 'replay.id': id, 'replay.seq': seq })
    const key = chunk_key(id, seq)
    const kept = yield* stored(objects.get(key))
    const bytes = yield* found(kept, key)
    yield* Effect.annotateCurrentSpan({ 'replay.bytes': bytes.byteLength })
    return bytes
  }),

  label: Effect.fn('replay.store.label')(function* (name, said) {
    const key = head_key(name)
    yield* named(name)
    const heads = yield* stored(objects.list({ prefix: key, limit: 1, include: ['customMetadata'] }))
    const row = yield* found(
      Option.flatMap(
        Arr.findFirst(heads.objects, (object) => object.key === key),
        (object) => row_of(object.key, object.customMetadata),
      ),
      key,
    )
    const { name: _, ...head } = row
    const written = yield* encode_head({ ...head, ...said }).pipe(
      Effect.mapError((cause) => ErrorReplays.make({ reason: 'head', key, cause })),
    )
    yield* stored(objects.put(key, null, { head: written }))
    yield* Effect.annotateCurrentSpan({ 'replay.who': `${said.who}/${said.why}` })
    return { who: row.who ?? PERSON.who, why: row.why ?? PERSON.why }
  }),

  forget: Effect.fn('replay.store.forget')(function* (name) {
    const id = yield* named(name)
    yield* stored(noted(objects, forgotten_key(name)))
    const chunks = yield* gone(objects, id, name)
    yield* Effect.annotateCurrentSpan({ 'replay.id': id, 'replay.chunks': chunks })
  }),

  sweep: Effect.fn('replay.store.sweep')(function* (before) {
    // Newest first by key, so the old are at the end: every head is read, a page at a time.
    const heads = yield* listed(objects, { prefix: HEADS, include: ['customMetadata'] }).pipe(Stream.runCollect, stored)
    const rows = rows_of(heads)
    const old = Arr.filter(rows, (row) => row.last < before)
    // A visit at a time, whole: a sweep the platform cuts short has still made room, and the next goes on from there.
    const chunks = yield* Effect.forEach(
      Arr.getSomes(Arr.map(old, (row) => Option.map(id_in(row.name), (id) => ({ id, name: row.name })))),
      ({ id, name }) => gone(objects, id, name),
      { concurrency: AT_ONCE },
    )
    yield* Effect.annotateCurrentSpan({
      'replay.swept': old.length,
      'replay.chunks': Num.sumAll(chunks),
      'replay.unread': heads.length - rows.length,
    })
    return old.length
  }),
})

const make = (objects: TReplayObjects): Replays['Service'] => {
  const readers = plain(objects)
  const under_probe = objects_under(objects, PROBES)
  const probes = plain(under_probe)
  return {
    ...readers,
    // Retention covers the probe's leftovers (a probe that died before it read back) and the reports.
    sweep: Effect.fnUntraced(function* (before) {
      const went = yield* readers.sweep(before)
      const probed = yield* probes.sweep(before)
      const heard = yield* stored(sweep_drawn(objects, before))
      yield* stored(sweep_drawn(objects, before, FORGOTTEN))
      return went + probed + heard
    }),
    probe: {
      put: probes.put,
      take: Effect.fn('replay.probe.take')(function* (name) {
        const opened = yield* probes.open(name)
        const chunks = yield* Effect.forEach(opened.chunks, (seq) => probes.chunk(name, seq), { concurrency: AT_ONCE })
        // Its tab is gone too, so nothing of it is still to come, and nothing is left.
        const id = yield* named(name)
        yield* gone(under_probe, id, name)
        yield* Effect.annotateCurrentSpan({ 'replay.chunks': chunks.length })
        return { replay: opened.replay, chunks }
      }),
    },
    drawn: (name, report) => Effect.andThen(named(name), stored(keep_drawn(objects, name, report))),
    undrawn: (since) => stored(count_drawn(objects, since)),
  }
}
