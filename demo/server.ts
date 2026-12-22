/**
 * The demo's server, in the page itself: `handler` from `effect-session-replay/handler`, as a Worker
 * or Node would run it, over a bucket in memory. The app and the viewer ask it by a call instead of
 * over the network, so it needs no service worker (an embedded browser or a private window may have
 * none) and answers at once. Nothing leaves the browser, and every load starts empty.
 */
import { handler, memory_bucket } from '../src/handler'

/** Ask the demo's server, as `fetch` asks a real one. */
export type TAsk = (input: string, init?: RequestInit) => Promise<Response>
/** The page that holds the server, as the app in its frame sees it. */
export type TDemoPage = Window & { demo_server?: TAsk }

/** How many keys one page of the bucket's list holds, as R2's does. */
const PAGE = 1000

/** A server for this load of the page, at `endpoint`. */
export const demo_server = (endpoint: `/${string}`): TAsk => {
  const replay = handler({ bucket: memory_bucket(PAGE), endpoint, watch: () => true })
  return (input, init) =>
    replay(new Request(new URL(input, location.href), init)).then((answer) => answer ?? new Response('Not found', { status: 404 }))
}
