/**
 * A bucket in memory: what the core's tests and a product's conformance run
 * keep replays in.
 */
import type { TReplayBucket } from '../seams'

/** What a bucket in memory holds of one object. */
type TKept = { readonly body: ArrayBuffer | null; readonly meta?: Record<string, string> }

/**
 * A bucket in memory, ordered by key as R2 is, paged two at a time so a test
 * walks every cursor a real listing could hand back.
 */
export const memory_bucket = (
  page = 2,
): TReplayBucket & { readonly objects: Record<string, TKept> } => {
  const objects: Record<string, TKept> = {}
  return {
    objects,
    put: async (key, body, options) => {
      objects[key] = {
        body,
        ...(options?.customMetadata === undefined ? {} : { meta: options.customMetadata }),
      }
    },
    get: async (key) => {
      const body = objects[key]?.body
      return body === undefined || body === null ? null : { arrayBuffer: async () => body }
    },
    list: async ({ prefix, limit, cursor, include }) => {
      const keys = Object.keys(objects)
        .filter((key) => key.startsWith(prefix))
        .sort()
      const from = cursor === undefined ? 0 : Number(cursor)
      const size = Math.min(limit ?? 1000, page)
      const taken = keys.slice(from, from + size)
      const truncated = from + size < keys.length
      return {
        objects: taken.map((key) => ({
          key,
          customMetadata: include?.includes('customMetadata') ? objects[key]?.meta : undefined,
        })),
        truncated,
        ...(truncated ? { cursor: String(from + size) } : {}),
      }
    },
    delete: async (keys) => {
      for (const key of typeof keys === 'string' ? [keys] : keys) delete objects[key]
    },
  }
}
