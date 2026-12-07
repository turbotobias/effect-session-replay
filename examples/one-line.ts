/**
 * The README's one-line ways in (v0.7.0; the Vite plugin's name and `follow` v0.8.1), type-checked with the core (`pnpm check`), so what the
 * README shows compiles.
 */
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { HttpRouter } from 'effect/http'
import { record, recording } from 'effect-session-replay'
import { handler, memory_bucket, routes } from 'effect-session-replay/handler'
import { folder_bucket, middleware } from 'effect-session-replay/node'
import { viewer } from 'effect-session-replay/viewer'
import sessionReplay from 'effect-session-replay/vite'

declare const is_admin: (request: Request) => boolean
declare const app: { readonly use: (handle: ReturnType<typeof middleware>) => void; readonly fetch: (request: Request) => Promise<Response> }
declare const token: string
declare const AppRoutes: Layer.Layer<never, never, HttpRouter.HttpRouter>

/** 1 · Record, without Effect: the answer stops it. */
export const stop = record({ tags: { user: 'u_1' } })

/** 2 · Keep, on Node. */
app.use(middleware({ bucket: folder_bucket('.replays'), watch: is_admin }))

/** 2 · Keep, as a `fetch` handler (an R2 binding is a `TReplayBucket`; memory here). */
const replay = handler({ bucket: memory_bucket(), watch: is_admin })
export const worker = { fetch: async (request: Request) => (await replay(request)) ?? app.fetch(request) }

/** 3 · Watch. */
export const watching = () => viewer(document.querySelector<HTMLElement>('#replays')!, { headers: { authorization: `Bearer ${token}` } })

/** With Effect: the recorder as an Effect, the routes as a layer of your router. */
export const tab = () => Effect.runFork(recording({ endpoint: '/api' }))
export const server = HttpRouter.serve(Layer.mergeAll(AppRoutes, routes({ bucket: memory_bucket(), watch: is_admin })))

/** With Effect, as the README shows it. */
export const tab_tagged = () => Effect.runFork(recording({ tags: { user: 'u_1' } }))

/** Vite, in dev. */
export const vite_config = { plugins: [sessionReplay()] }

/** The demo's viewer: one visit, as it happens. */
export const live = () => viewer(document.querySelector<HTMLElement>('#replay')!, { list: false, link: false }).follow()
