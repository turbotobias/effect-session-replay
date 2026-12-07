/**
 * The demo's server, in the visitor's own browser: `handler` from `effect-session-replay/handler`,
 * as a Worker or Node would run it, over a bucket in the Cache API. Nothing leaves the browser.
 */
import { handler } from '../src/handler'
import type { TReplayBucket } from '../src/seams'

/** What a service worker is, as much as this one uses. */
type TWorker = {
  readonly registration: { readonly scope: string }
  readonly clients: { readonly claim: () => Promise<void> }
  readonly skipWaiting: () => Promise<void>
  readonly addEventListener: (name: string, then: (event: never) => void) => void
}
type TWaiting = { readonly waitUntil: (done: Promise<unknown>) => void }
type TFetching = { readonly request: Request; readonly respondWith: (answer: Promise<Response>) => void }

const worker = self as unknown as TWorker
/** The Cache API's name for the demo's visits: `index.ts` empties it to start over. */
export const CACHE = 'effect-session-replay-demo'
const base = new URL(worker.registration.scope).pathname.replace(/\/$/, '')
const endpoint = `${base}/api` as `/${string}`

/** A key's place in the cache: any https address does. */
const at = (key: string) => new Request(`https://bucket.invalid/${encodeURIComponent(key)}`)
const opened = () => caches.open(CACHE)

/** A bucket shaped as R2's binding is, kept in the Cache API so it outlives the worker's restarts. */
const bucket: TReplayBucket = {
  put: async (key, body, options) => {
    const meta = options?.customMetadata === undefined ? {} : { 'x-meta': JSON.stringify(options.customMetadata) }
    await (await opened()).put(at(key), new Response(body, { headers: meta }))
  },
  get: async (key) => {
    const found = await (await opened()).match(at(key))
    return found === undefined ? null : { arrayBuffer: () => found.arrayBuffer() }
  },
  list: async ({ prefix, limit = 1000, cursor, include }) => {
    const cache = await opened()
    const keys = (await cache.keys())
      .map((request) => decodeURIComponent(new URL(request.url).pathname.slice(1)))
      .filter((key) => key.startsWith(prefix))
      .sort()
    const from = cursor === undefined ? 0 : Number(cursor)
    const taken = keys.slice(from, from + limit)
    const truncated = from + limit < keys.length
    const objects = await Promise.all(
      taken.map(async (key) => {
        const meta = include?.includes('customMetadata') ? (await cache.match(at(key)))?.headers.get('x-meta') : null
        return { key, customMetadata: meta === null || meta === undefined ? undefined : (JSON.parse(meta) as Record<string, string>) }
      }),
    )
    return { objects, truncated, ...(truncated ? { cursor: String(from + limit) } : {}) }
  },
  delete: async (keys) => {
    const cache = await opened()
    for (const key of typeof keys === 'string' ? [keys] : keys) await cache.delete(at(key))
  },
}

const replay = handler({ bucket, endpoint, watch: () => true })

worker.addEventListener('install', () => void worker.skipWaiting())
worker.addEventListener('activate', (event: TWaiting) => event.waitUntil(worker.clients.claim()))
worker.addEventListener('fetch', (event: TFetching) => {
  const url = new URL(event.request.url)
  if (url.origin !== location.origin || !url.pathname.startsWith(`${endpoint}/`)) return
  event.respondWith(replay(event.request).then((answer) => answer ?? new Response('Not found', { status: 404 })))
})
