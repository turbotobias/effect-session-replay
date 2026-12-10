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
import type * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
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

/** The product's own answer failed: it threw, or its Promise rejected. */
export class ErrorAsked extends Schema.TaggedError<ErrorAsked>()('ErrorAsked', {
  question: Schema.Literals(['watch', 'admits']),
  cause: Schema.Defect(),
}) {}

/**
 * A yes or no from the product, as it answers: at once, or in a Promise. An
 * answer that throws or rejects is a no, and said in the product's logs.
 */
export const asked = Effect.fn('replay.asked')(
  function* (question: ErrorAsked['question'], ask: () => boolean | Promise<boolean>) {
    const said = yield* Effect.try({ try: ask, catch: (cause) => new ErrorAsked({ question, cause }) })
    return Predicate.isPromiseLike(said)
      ? yield* Effect.tryPromise({ try: () => said, catch: (cause) => new ErrorAsked({ question, cause }) })
      : said
  },
  Effect.catchTag('ErrorAsked', (error) =>
    Effect.logWarning(`replay: the product's ${error.question} failed, so it is a no`, error.cause).pipe(
      Effect.as(false),
    ),
  ),
)

/** The request a `watch` is asked about: the one that came in, as the platform gave it. */
const web_request = (request: HttpServerRequest.HttpServerRequest): Request =>
  request.source instanceof Request
    ? request.source
    : new Request(new URL(request.url, 'http://localhost'), { headers: request.headers })

/** `ReplayWatcher` from a plain yes or no: none is a no for everyone, and a `watch` that throws is a no. */
const watcher = (watch: THandlerOptions['watch']): Layer.Layer<ReplayWatcher> =>
  Layer.succeed(
    ReplayWatcher,
    ReplayWatcher.of(
      Effect.fn('replay.watcher')(function* (endpoint) {
        const request = yield* HttpServerRequest.HttpServerRequest
        const allowed = yield* Option.match(Option.fromUndefinedOr(watch), {
          onNone: () => Effect.succeed(false),
          onSome: (ask) => asked('watch', () => ask(web_request(request))),
        })
        if (!allowed) return yield* new ReplayForbidden()
        return yield* endpoint
      }),
    ),
  )

/** The replay routes as an Effect `HttpRouter` layer, their seams given: merge it into your router. */
export const routes = (options: THandlerOptions) => {
  const base = options.endpoint ?? DEFAULT_ENDPOINT
  const seams = Layer.mergeAll(
    Replays.layer.pipe(Layer.provideMerge(ReplayStorage.layer(options.bucket))),
    ReplayGate.layer({
      cookie: options.cookie ?? DEFAULT_COOKIE,
      ...Option.match(Option.fromUndefinedOr(options.admits), {
        onNone: () => ({}),
        onSome: (admits) => ({ admits: (address: string) => asked('admits', () => admits(address)) }),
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

/** The routes as the platform's `fetch`: what `HttpRouter.toWebHandler` builds, once. */
type TWebApp = {
  readonly handler: (request: Request, context?: Context.Context<never>) => Promise<Response>
}

/**
 * One request through the routes, in its own span: the router's spans are its
 * children, as it runs in this fiber's services.
 */
const served = Effect.fn('replay.handler', { kind: 'server' })(function* (app: TWebApp, request: Request) {
  yield* Effect.annotateCurrentSpan({ 'http.method': request.method })
  const context = yield* Effect.context<never>()
  return yield* Effect.promise(() => app.handler(request, context))
})

/**
 * The replay routes as a `fetch` handler: a `Response` for a replay route, `undefined` for any
 * other request, so `(await replay(request)) ?? your_app(request)` serves both.
 */
export const handler = (options: THandlerOptions): ((request: Request) => Promise<Response | undefined>) => {
  const base = options.endpoint ?? DEFAULT_ENDPOINT
  const app = HttpRouter.toWebHandler(routes(options), { disableLogger: true })
  return (request) =>
    // effect-allow(no-run): the fetch handler is the edge the platform calls in at, one run a request; the router's layer is built once
    Effect.runPromise(is_replay_path(new URL(request.url).pathname, base) ? served(app, request) : Effect.undefined)
}
