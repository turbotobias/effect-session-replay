/**
 * The server's half in one line (v0.7.0): the routes a recording tab sends to and a viewer reads,
 * over your own bucket.
 *
 * ```ts
 * import { handler } from 'effect-session-replay/handler'
 * const replay = handler({ bucket: env.REPLAYS, watch: (request) => signed_in(request) })
 * // in your fetch: return (await replay(request)) ?? your_app(request)
 * ```
 *
 * `handler` is a plain `fetch` handler, for Workers, Bun, Deno or anything that speaks `Request`.
 * `routes` is the same as an Effect `HttpRouter` layer, to merge into your own router.
 *
 * Under the endpoint (`/api` by default):
 * - `POST /replay/:id/:seq`, `POST /replay/:id/forget`: what a tab sends. Open to anyone, as a
 *   page's own requests are.
 * - `GET /admin/replays`, `GET /admin/replays/:name`, `GET /admin/replays/:name/:seq`,
 *   `POST /admin/replays/:name/drawn`, `POST /admin/replays/:name/forget`: what a viewer reads.
 *   Only for a request `watch` lets in; with no `watch`, for nobody.
 *
 * @see ../server — the routes one by one, for a product that mounts its own
 */
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { HttpRouter, HttpServerRequest, type HttpServerResponse } from 'effect/http'

import { ReplayForbidden, ReplayWatcher } from '../api'
import { DEFAULT_COOKIE, DEFAULT_ENDPOINT, ReplayGate, ReplayStorage, type TReplayBucket } from '../seams'
import {
  chunk_route,
  drawn_route,
  forget_route,
  list_route,
  open_route,
  watch_chunk_route,
  watch_forget_route,
} from '../server/ingest'
import { Replays } from '../server/store'

export { memory_bucket } from '../testing/bucket'
export type { TReplayBucket } from '../seams'

/** What `handler` and `routes` are told: only the bucket has no default. */
export type THandlerOptions = {
  /** Where replays are kept: an R2 binding, or anything with its `put`, `get`, `list` and `delete`. */
  readonly bucket: TReplayBucket
  /** Where the routes are mounted: `/api` by default, as `record` sends. */
  readonly endpoint?: `/${string}` | ''
  /** Who may list and watch replays: your own sign-in. With none, nobody may. */
  readonly watch?: (request: Request) => boolean | Promise<boolean>
  /** May this address send (a rate limit, by `cf-connecting-ip`)? Every one may, by default. */
  readonly admits?: (address: string) => boolean | Promise<boolean>
  /** The opt-out cookie, as `record` was told: a tab holding `<cookie>=off` is refused. `replay` by default. */
  readonly cookie?: string
}

/** The request a `watch` is asked about: the one that came in, as the platform gave it. */
const web_request = (request: HttpServerRequest.HttpServerRequest): Request =>
  request.source instanceof Request
    ? request.source
    : new Request(new URL(request.url, 'http://localhost'), { headers: request.headers })

/** `ReplayWatcher` from a plain yes or no: a `watch` that throws is a no. */
const watcher = (watch: THandlerOptions['watch']): Layer.Layer<ReplayWatcher> =>
  Layer.succeed(
    ReplayWatcher,
    ReplayWatcher.of((endpoint) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        const allowed =
          watch !== undefined &&
          (yield* Effect.tryPromise(async () => await watch(web_request(request))).pipe(
            Effect.orElseSucceed(() => false),
          ))
        if (!allowed) return yield* Effect.fail(new ReplayForbidden())
        return yield* endpoint
      }),
    ),
  )

/** The replay routes as an Effect `HttpRouter` layer, their seams given: merge it into your router. */
export const routes = (options: THandlerOptions) => {
  const base = options.endpoint ?? DEFAULT_ENDPOINT
  const admits = options.admits
  const seams = Layer.mergeAll(
    Replays.layer.pipe(Layer.provideMerge(ReplayStorage.layer(options.bucket))),
    ReplayGate.layer({
      cookie: options.cookie ?? DEFAULT_COOKIE,
      ...(admits === undefined
        ? {}
        : {
            admits: (address: string) =>
              Effect.tryPromise(async () => await admits(address)).pipe(Effect.orElseSucceed(() => false)),
          }),
    }),
    watcher(options.watch),
  )
  const served = <E, R>(route: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>) =>
    route.pipe(Effect.provide(seams))
  return HttpRouter.addAll([
    HttpRouter.route('POST', `${base}/replay/:id/forget`, served(forget_route)),
    HttpRouter.route('POST', `${base}/replay/:id/:seq([0-9]+)`, served(chunk_route)),
    HttpRouter.route('GET', `${base}/admin/replays`, served(list_route)),
    HttpRouter.route('GET', `${base}/admin/replays/:name`, served(open_route)),
    HttpRouter.route('GET', `${base}/admin/replays/:name/:seq([0-9]+)`, served(watch_chunk_route)),
    HttpRouter.route('POST', `${base}/admin/replays/:name/drawn`, served(drawn_route)),
    HttpRouter.route('POST', `${base}/admin/replays/:name/forget`, served(watch_forget_route)),
  ])
}

/** Is this path one of the replay routes under `base`? */
export const is_replay_path = (path: string, base: string = DEFAULT_ENDPOINT): boolean =>
  path.startsWith(`${base}/replay/`) || path === `${base}/admin/replays` || path.startsWith(`${base}/admin/replays/`)

/**
 * The replay routes as a `fetch` handler: a `Response` for a replay route, `undefined` for any
 * other request, so `(await replay(request)) ?? your_app(request)` serves both.
 */
export const handler = (options: THandlerOptions): ((request: Request) => Promise<Response | undefined>) => {
  const base = options.endpoint ?? DEFAULT_ENDPOINT
  const app = HttpRouter.toWebHandler(routes(options), { disableLogger: true })
  return async (request) => (is_replay_path(new URL(request.url).pathname, base) ? app.handler(request) : undefined)
}
