/**
 * The demo's server, in the page itself: `handler` from `effect-session-replay/handler`, as a Worker
 * or Node would run it, over a bucket in memory. The app and the viewer ask it by a call instead of
 * over the network, so it needs no service worker (an embedded browser or a private window may have
 * none) and answers at once. Nothing leaves the browser, and every load starts empty.
 */
import { handler } from '../src/handler'
import type { TReplayBucket } from '../src/seams'

/** Ask the demo's server, as `fetch` asks a real one. */
export type TAsk = (input: string, init?: RequestInit) => Promise<Response>
/** The page that holds the server, as the app in its frame sees it. */
export type TDemoPage = Window & { demo_server?: TAsk }

type TKept = { readonly body: ArrayBuffer; readonly meta: Record<string, string> | undefined }

/** A bucket shaped as R2's binding is. */
const in_memory = (): TReplayBucket => {
  const kept = new Map<string, TKept>()
  return {
    put: async (key, body, options) => {
      kept.set(key, { body: await new Response(body).arrayBuffer(), meta: options?.customMetadata })
    },
    get: async (key) => {
      const found = kept.get(key)
      return found === undefined ? null : { arrayBuffer: async () => found.body.slice(0) }
    },
    list: async ({ prefix, limit = 1000, cursor, include }) => {
      const keys = [...kept.keys()].filter((key) => key.startsWith(prefix)).sort()
      const from = cursor === undefined ? 0 : Number(cursor)
      const truncated = from + limit < keys.length
      const objects = keys.slice(from, from + limit).map((key) => ({
        key,
        customMetadata: include?.includes('customMetadata') ? kept.get(key)?.meta : undefined,
      }))
      return { objects, truncated, ...(truncated ? { cursor: String(from + limit) } : {}) }
    },
    delete: async (keys) => {
      for (const key of typeof keys === 'string' ? [keys] : keys) kept.delete(key)
    },
  }
}

/** A server for this load of the page, at `endpoint`. */
export const demo_server = (endpoint: `/${string}`): TAsk => {
  const replay = handler({ bucket: in_memory(), endpoint, watch: () => true })
  return async (input, init) =>
    (await replay(new Request(new URL(input, location.href), init))) ?? new Response('Not found', { status: 404 })
}
