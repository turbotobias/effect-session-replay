/**
 * The product's bucket as Effect (v0.9.0): `ReplayObjects`, what the stores
 * (`./store.ts`, `../server-marks/store.ts`) read and write, its calls typed
 * in their failure (`ErrorBucket`) and each in its own span.
 *
 * A product still hands the core R2's own shape, `TReplayBucket` (`../seams`):
 * a binding of Promises. `objects_of` is that edge, the one place a bucket's
 * Promise is awaited (`Effect.tryPromise`); `bucket_over` is the other way,
 * for the core's own buckets (in memory, in a folder, in SQL) that a caller
 * still holds as a `TReplayBucket`, one run a call.
 *
 * @see ./store.ts — what reads it
 */
import * as Arr from 'effect/Array'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as ManagedRuntime from 'effect/ManagedRuntime'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'

import { ReplayStorage, type TReplayBucket } from '../seams'

/** Which of the bucket's calls it was. */
export const BucketCall = Schema.Literals(['put', 'get', 'read', 'list', 'delete'])
export type TBucketCall = typeof BucketCall.Type

/** The bucket did not answer: which call, on which key (or prefix), and what it threw. */
export class ErrorBucket extends Schema.TaggedError<ErrorBucket>()('ErrorBucket', {
  call: BucketCall,
  key: Schema.String,
  cause: Schema.Defect(),
}) {}

/** An object's metadata: a few strings, as R2 keeps them. */
export const BucketMeta = Schema.Record(Schema.String, Schema.String)
export type TBucketMeta = typeof BucketMeta.Type

/** One object as a listing names it: its key, and its metadata when it was asked for. */
export const BucketObject = Schema.Struct({
  key: Schema.String,
  customMetadata: Schema.optional(BucketMeta),
})
export type TBucketObject = typeof BucketObject.Type

/** What a listing asks: the keys under `prefix`, `limit` of them from `cursor`, with their metadata if `include` says so. */
export const BucketListing = Schema.Struct({
  prefix: Schema.String,
  limit: Schema.optionalKey(Schema.Int),
  cursor: Schema.optionalKey(Schema.String),
  include: Schema.optionalKey(Schema.Array(Schema.Literal('customMetadata'))),
})
export type TBucketListing = typeof BucketListing.Type

/** A page of a listing, in key order, and where the next one starts when there is one. */
export const BucketPage = Schema.Struct({
  objects: Schema.Array(BucketObject),
  truncated: Schema.Boolean,
  cursor: Schema.optionalKey(Schema.String),
})
export type TBucketPage = typeof BucketPage.Type

/** As much of an object store as replays use, as Effect: what `ReplayObjects` is. */
export type TReplayObjects = {
  /** Keep `body` (none, for a key that is only its metadata) at `key`, over whatever was there. */
  readonly put: (key: string, body: ArrayBuffer | null, meta?: TBucketMeta) => Effect.Effect<void, ErrorBucket>
  /** The bytes at `key`, read whole; none for no such object, or one with no body. */
  readonly get: (key: string) => Effect.Effect<Option.Option<ArrayBuffer>, ErrorBucket>
  readonly list: (listing: TBucketListing) => Effect.Effect<TBucketPage, ErrorBucket>
  readonly delete: (keys: ReadonlyArray<string>) => Effect.Effect<void, ErrorBucket>
}

/**
 * The bucket the stores read and write, as Effect. `layer` is over the
 * product's own (`ReplayStorage`); a product with an Effect store of its own
 * may provide this instead.
 */
export class ReplayObjects extends Context.Service<ReplayObjects, TReplayObjects>()(
  'effect-session-replay/ReplayObjects',
) {
  /** Over the product's bucket (`ReplayStorage`). */
  static readonly layer: Layer.Layer<ReplayObjects, never, ReplayStorage> = Layer.effect(
    ReplayObjects,
    ReplayStorage.useSync(objects_of),
  )

  /** Over a bucket in hand. */
  static readonly layerFrom = (bucket: TReplayBucket): Layer.Layer<ReplayObjects> =>
    Layer.succeed(ReplayObjects, objects_of(bucket))
}

/** One call of a product's bucket: its Promise awaited here, and nowhere else. */
const called = <A>(
  call: TBucketCall,
  key: string,
  attempt: () => Promise<A>,
  attributes: Readonly<Record<string, string | number>> = {},
): Effect.Effect<A, ErrorBucket> =>
  Effect.tryPromise({ try: attempt, catch: (cause) => new ErrorBucket({ call, key, cause }) }).pipe(
    Effect.withSpan(`replay.bucket.${call}`, { kind: 'client', attributes: { 'replay.key': key, ...attributes } }),
  )

/** A listing as R2's binding takes one: its own array, and no key it was not given. */
const r2_listing = (listing: TBucketListing): Parameters<TReplayBucket['list']>[0] => ({
  prefix: listing.prefix,
  ...Option.match(Option.fromUndefinedOr(listing.limit), { onNone: () => ({}), onSome: (limit) => ({ limit }) }),
  ...Option.match(Option.fromUndefinedOr(listing.cursor), { onNone: () => ({}), onSome: (cursor) => ({ cursor }) }),
  ...Option.match(Option.fromUndefinedOr(listing.include), {
    onNone: () => ({}),
    onSome: (include) => ({ include: [...include] }),
  }),
})

/** The product's bucket (R2's binding, or anything shaped as it is) as `ReplayObjects`. */
export function objects_of(bucket: TReplayBucket): TReplayObjects {
  return {
    put: (key, body, meta) =>
      called('put', key, () =>
        bucket.put(key, body, Predicate.isUndefined(meta) ? undefined : { customMetadata: { ...meta } }),
      ).pipe(Effect.asVoid),
    get: (key) =>
      called('get', key, () => bucket.get(key)).pipe(
        Effect.flatMap((found) =>
          Option.match(Option.fromNullishOr(found), {
            onNone: () => Effect.succeedNone,
            onSome: (object) => called('read', key, () => object.arrayBuffer()).pipe(Effect.map(Option.some)),
          }),
        ),
      ),
    list: (listing) => called('list', listing.prefix, () => bucket.list(r2_listing(listing))),
    delete: (keys) => called('delete', keys[0] ?? '', () => bucket.delete([...keys]), { 'replay.keys': keys.length }),
  }
}

/** The same objects, every key under `prefix`: a store built over them never sees another key. */
export const objects_under = (objects: TReplayObjects, prefix: string): TReplayObjects => ({
  put: (key, body, meta) => objects.put(prefix + key, body, meta),
  get: (key) => objects.get(prefix + key),
  delete: (keys) => objects.delete(keys.map((key) => prefix + key)),
  list: (listing) =>
    objects.list({ ...listing, prefix: prefix + listing.prefix }).pipe(
      Effect.map((page) => ({
        ...page,
        objects: page.objects.map((object) => ({ ...object, key: object.key.slice(prefix.length) })),
      })),
    ),
})

/** Where a page says the next one starts: none when it is the last. */
const next_of = (page: TBucketPage): Option.Option<string> =>
  page.truncated ? Option.fromUndefinedOr(page.cursor) : Option.none()

/** Every object a listing names, page by page as the bucket hands them over. */
export const listed = (
  objects: TReplayObjects,
  listing: Omit<TBucketListing, 'cursor'>,
): Stream.Stream<TBucketObject, ErrorBucket> =>
  Stream.paginate(Option.none<string>(), (at) =>
    objects
      .list({ ...listing, ...Option.match(at, { onNone: () => ({}), onSome: (cursor) => ({ cursor }) }) })
      .pipe(Effect.map((page) => [page.objects, Option.map(next_of(page), Option.some)] as const)),
  )

/** Every key under a prefix. */
export const keys_under = (objects: TReplayObjects, prefix: string): Effect.Effect<Array<string>, ErrorBucket> =>
  listed(objects, { prefix }).pipe(
    Stream.map((object) => object.key),
    Stream.runCollect,
  )

/** The most keys one delete names: R2's own ceiling. */
export const DELETE_MOST = 1000

/** Delete every key given, a thousand a call. */
export const delete_all = Effect.fn('replay.bucket.delete_all')(function* (
  objects: TReplayObjects,
  keys: ReadonlyArray<string>,
): Effect.fn.Return<void, ErrorBucket> {
  yield* Effect.annotateCurrentSpan({ 'replay.keys': keys.length })
  yield* Effect.forEach(Arr.chunksOf(keys, DELETE_MOST), (some) => objects.delete(some), { discard: true })
})

/** How a `TReplayBucket` made by `bucket_over` runs one call: the runtime its objects live in. */
export type TBucketRun = <A>(use: (objects: TReplayObjects) => Effect.Effect<A, ErrorBucket>) => Promise<A>

/**
 * Objects as R2's Promise shape, for a caller that holds a `TReplayBucket`
 * (`Replays.layerFrom`, a product's tests, the conformance run): each call
 * one run, by `run`. It rejects with the `ErrorBucket` it failed with.
 */
export const bucket_over = (run: TBucketRun): TReplayBucket => ({
  put: (key, body, options) => run((objects) => objects.put(key, body, options?.customMetadata)),
  get: (key) =>
    run((objects) =>
      objects.get(key).pipe(
        Effect.map(
          Option.match({
            onNone: () => null,
            onSome: (bytes) => ({ arrayBuffer: () => run(() => Effect.succeed(bytes)) }),
          }),
        ),
      ),
    ),
  list: (options) => run((objects) => objects.list(options)),
  delete: (keys) => run((objects) => objects.delete(Predicate.isString(keys) ? [keys] : keys)),
})

/**
 * A `TReplayBucket` over the objects a Layer makes: the Layer is built once,
 * by a `ManagedRuntime`, on the first call (AGENTS.md, "Integrating Effect
 * into existing applications"), and every call runs in it.
 */
export const bucket_of_layer = (layer: Layer.Layer<ReplayObjects, ErrorBucket>): TReplayBucket => {
  const runtime = ManagedRuntime.make(layer)
  return bucket_over((use) => runtime.runPromise(ReplayObjects.use(use)))
}
