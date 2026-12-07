/**
 * The README's "At the Worker": the ingest a tab sends to and the watch routes a console reads,
 * over the product's own bucket, behind its own sign-in. Type-checked with the core (`pnpm check`).
 */
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { HttpRouter, HttpServerRequest, type HttpServerResponse } from 'effect/http'
import { ReplayForbidden, ReplayWatcher } from 'effect-session-replay/api'
import { ReplayGate, ReplayStorage, type TReplayBucket } from 'effect-session-replay/seams'
import {
  Replays,
  chunk_route,
  drawn_route,
  forget_route,
  list_route,
  open_route,
  watch_chunk_route,
  watch_forget_route,
} from 'effect-session-replay/server'

/** Who may watch: the console's own sign-in, in front of every watch route. */
const signed_in = (key: string) =>
  Layer.succeed(
    ReplayWatcher,
    ReplayWatcher.of((endpoint) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        if (request.headers['x-console-key'] !== key) return yield* Effect.fail(new ReplayForbidden())
        return yield* endpoint
      }),
    ),
  )

/** The door: a web handler for `fetch(request)`, over an R2 binding or anything shaped like one. */
export const replay_door = (bucket: TReplayBucket, console_key: string) => {
  const seams = Layer.mergeAll(
    Replays.layer.pipe(Layer.provideMerge(ReplayStorage.layer(bucket))),
    ReplayGate.layer({ cookie: 'shop_replay', admits: () => Effect.succeed(true) }),
    signed_in(console_key),
  )
  const served = <E, R>(route: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>) => route.pipe(Effect.provide(seams))
  return HttpRouter.toWebHandler(
    HttpRouter.addAll([
      HttpRouter.route('POST', '/api/replay/:id/forget', served(forget_route)),
      HttpRouter.route('POST', '/api/replay/:id/:seq([0-9]+)', served(chunk_route)),
      HttpRouter.route('GET', '/api/admin/replays', served(list_route)),
      HttpRouter.route('GET', '/api/admin/replays/:name', served(open_route)),
      HttpRouter.route('GET', '/api/admin/replays/:name/:seq([0-9]+)', served(watch_chunk_route)),
      HttpRouter.route('POST', '/api/admin/replays/:name/drawn', served(drawn_route)),
      HttpRouter.route('POST', '/api/admin/replays/:name/forget', served(watch_forget_route)),
    ]),
  )
}
