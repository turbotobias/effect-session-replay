/**
 * A bucket in memory: what the core's tests and a product's conformance run
 * keep replays in. `memory_objects` is it as Effect (`ReplayObjects`);
 * `memory_bucket` is the same as R2's Promise shape, as a product's tests
 * hand it around.
 */
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'

import type { TReplayBucket } from '../seams'
import { BucketMeta, bucket_of_layer, LIST_MOST, page_of, ReplayObjects, type TReplayObjects } from '../server/bucket'

/** What a bucket in memory holds of one object: its bytes (none, for a head) and its metadata. */
export const Kept = Schema.Struct({
  body: Schema.NullOr(Schema.instanceOf(ArrayBuffer)),
  meta: Schema.optionalKey(BucketMeta),
})
export type TKept = typeof Kept.Type

/**
 * Objects in memory, in `objects` (a test reads it as it is), ordered by key
 * as R2 is, paged `page` at a time so a test walks every cursor a real
 * listing could hand back.
 */
export const memory_objects = (objects: Record<string, TKept>, page = 2): TReplayObjects => ({
  put: (key, body, meta) =>
    Effect.sync(() => {
      objects[key] = Predicate.isUndefined(meta) ? { body } : { body, meta }
    }),
  get: (key) => Effect.sync(() => Option.fromNullishOr(objects[key]?.body)),
  list: (listing) =>
    Effect.suspend(() => page_of(Record.keys(objects), listing, Math.min(listing.limit ?? LIST_MOST, page))).pipe(
      Effect.map(({ taken, rest }) => ({
        objects: Arr.map(taken, (key) => ({
          key,
          customMetadata: listing.include?.includes('customMetadata') === true ? objects[key]?.meta : undefined,
        })),
        ...rest,
      })),
    ),
  delete: (keys) =>
    Effect.sync(() => {
      Arr.forEach(keys, (key) => {
        delete objects[key]
      })
    }),
})

/**
 * A bucket in memory, as R2's binding is shaped, ordered by key as R2 is,
 * paged two at a time so a test walks every cursor a real listing could hand
 * back. `objects` is what it holds.
 */
export const memory_bucket = (page = 2): TReplayBucket & { readonly objects: Record<string, TKept> } => {
  const objects: Record<string, TKept> = {}
  return { ...bucket_of_layer(Layer.succeed(ReplayObjects, memory_objects(objects, page))), objects }
}
