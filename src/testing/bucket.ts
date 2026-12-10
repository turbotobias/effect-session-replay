/**
 * A bucket in memory: what the core's tests and a product's conformance run
 * keep replays in. `memory_objects` is it as Effect (`ReplayObjects`);
 * `memory_bucket` is the same as R2's Promise shape, as a product's tests
 * hand it around.
 */
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'

import type { TReplayBucket } from '../seams'
import { BucketMeta, bucket_of_layer, ReplayObjects, type TReplayObjects } from '../server/bucket'

/** What a bucket in memory holds of one object: its bytes (none, for a head) and its metadata. */
export const Kept = Schema.Struct({
  body: Schema.NullOr(Schema.instanceOf(ArrayBuffer)),
  meta: Schema.optionalKey(BucketMeta),
})
export type TKept = typeof Kept.Type

/** How many keys a listing in memory hands back when it is not told: R2's own default. */
const LIST_DEFAULT = 1000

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
  list: ({ prefix, limit, cursor, include }) =>
    Effect.sync(() => {
      const keys = Object.keys(objects)
        .filter((key) => key.startsWith(prefix))
        .sort()
      const from = Option.match(Option.fromUndefinedOr(cursor), { onNone: () => 0, onSome: Number })
      const size = Math.min(limit ?? LIST_DEFAULT, page)
      const truncated = from + size < keys.length
      return {
        objects: keys.slice(from, from + size).map((key) => ({
          key,
          customMetadata: include?.includes('customMetadata') ? objects[key]?.meta : undefined,
        })),
        truncated,
        ...(truncated ? { cursor: String(from + size) } : {}),
      }
    }),
  delete: (keys) =>
    Effect.sync(() => {
      keys.forEach((key) => {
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
