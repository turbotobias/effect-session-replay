/**
 * The server's half on Node (v0.7.0): replays kept in a folder on your own disk, and the routes as
 * middleware for Express, Connect, Fastify's middie or Node's own `http`.
 *
 * ```ts
 * import express from 'express'
 * import { folder_bucket, middleware } from 'effect-session-replay/node'
 *
 * const app = express()
 * app.use(middleware({ bucket: folder_bucket('./replays'), watch: (request) => is_admin(request) }))
 * ```
 *
 * Node runs it as it is: the package's `node` export is the core built to JavaScript (`dist/`).
 *
 * @see ../handler — the same routes as a `fetch` handler, and what each one is
 */
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'

import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'

import { handler, type THandlerOptions } from '../handler'
import type { TReplayBucket } from '../seams'
import {
  BucketMeta,
  bucket_of_layer,
  ErrorBucket,
  ReplayObjects,
  type TBucketCall,
  type TBucketMeta,
  type TReplayObjects,
} from '../server/bucket'

export { handler, memory_bucket, routes, type THandlerOptions } from '../handler'

/** What a listing hands back when it is not told how many: R2's own default. */
const LIST_DEFAULT = 1000

/** A key's metadata as its file keeps it: JSON of strings. */
const MetaFile = Schema.fromJsonString(BucketMeta)
const encode_meta = Schema.encodeEffect(MetaFile)
const decode_meta = Schema.decodeUnknownEffect(MetaFile)

/** The folder's own note to git: never commit what it keeps. */
const GITIGNORE = "# effect-session-replay's visits, never committed\n*\n"

/**
 * `ReplayObjects` in a folder: each object a file named by its key, its
 * metadata beside it. The folder, and its note to git, are made first.
 */
export const folder_objects = Effect.fn('replay.folder')(function* (dir: string) {
  const file = (key: string) => join(dir, encodeURIComponent(key))
  const fs =
    (call: TBucketCall, key: string) =>
    <A>(attempt: () => Promise<A>): Effect.Effect<A, ErrorBucket> =>
      Effect.tryPromise({ try: attempt, catch: (cause) => new ErrorBucket({ call, key, cause }) })

  yield* fs('put', dir)(() => mkdir(dir, { recursive: true }))
  yield* fs('put', '.gitignore')(() => writeFile(join(dir, '.gitignore'), GITIGNORE))
  yield* Effect.annotateCurrentSpan({ 'replay.dir': dir })

  /** A key's metadata, as its file says it: `{}` for a file that cannot be read, as R2 has none. */
  const meta_of = (key: string): Effect.Effect<TBucketMeta, ErrorBucket> =>
    Effect.tryPromise(() => readFile(`${file(key)}.json`, 'utf8')).pipe(
      Effect.orElseSucceed(() => '{}'),
      Effect.flatMap(decode_meta),
      Effect.mapError((cause) => new ErrorBucket({ call: 'read', key, cause })),
    )

  const objects: TReplayObjects = {
    put: Effect.fn('replay.folder.put')(function* (key, body, meta) {
      yield* Effect.annotateCurrentSpan({ 'replay.key': key, 'replay.bytes': body?.byteLength ?? 0 })
      const said = yield* encode_meta(meta ?? {}).pipe(Effect.mapError((cause) => new ErrorBucket({ call: 'put', key, cause })))
      yield* fs('put', key)(() =>
        writeFile(
          `${file(key)}.bin`,
          Option.match(Option.fromNullOr(body), { onNone: () => new Uint8Array(), onSome: (bytes) => new Uint8Array(bytes) }),
        ),
      )
      yield* fs('put', key)(() => writeFile(`${file(key)}.json`, said))
    }),

    get: Effect.fn('replay.folder.get')(function* (key) {
      yield* Effect.annotateCurrentSpan({ 'replay.key': key })
      // A file that cannot be read is one the folder does not hold.
      const bytes = yield* Effect.option(fs('get', key)(() => readFile(`${file(key)}.bin`)))
      return Option.map(bytes, (read) => new Uint8Array(read).buffer)
    }),

    list: Effect.fn('replay.folder.list')(function* ({ prefix, limit, cursor, include }) {
      const names = yield* fs('list', prefix)(() => readdir(dir))
      const keys = yield* Effect.try({
        try: () =>
          names
            .filter((name) => name.endsWith('.bin'))
            .map((name) => decodeURIComponent(name.slice(0, -4)))
            .filter((key) => key.startsWith(prefix))
            .sort(),
        catch: (cause) => new ErrorBucket({ call: 'list', key: prefix, cause }),
      })
      const from = Option.match(Option.fromUndefinedOr(cursor), { onNone: () => 0, onSome: Number })
      const taken = keys.slice(from, from + (limit ?? LIST_DEFAULT))
      const truncated = from + taken.length < keys.length
      const metadata = include?.includes('customMetadata') ?? false
      const objects = yield* Effect.forEach(
        taken,
        (key) =>
          metadata
            ? Effect.map(meta_of(key), (customMetadata) => ({ key, customMetadata }))
            : Effect.succeed({ key }),
        { concurrency: 'unbounded' },
      )
      yield* Effect.annotateCurrentSpan({ 'replay.prefix': prefix, 'replay.keys': objects.length })
      return { objects, truncated, ...(truncated ? { cursor: String(from + taken.length) } : {}) }
    }),

    delete: Effect.fn('replay.folder.delete')(function* (keys) {
      yield* Effect.annotateCurrentSpan({ 'replay.keys': keys.length })
      yield* Effect.forEach(
        keys,
        (key) =>
          Effect.andThen(
            fs('delete', key)(() => rm(`${file(key)}.bin`, { force: true })),
            fs('delete', key)(() => rm(`${file(key)}.json`, { force: true })),
          ),
        { discard: true },
      )
    }),
  }
  return objects
})

/**
 * A bucket in a folder, shaped as R2's binding is: each object a file named by its key, its
 * metadata beside it. The folder ignores itself in git; it is made at the first call.
 */
export const folder_bucket = (dir: string): TReplayBucket =>
  bucket_of_layer(Layer.effect(ReplayObjects, folder_objects(dir)))

/** One of Node's header values as the web says it: several joined by commas, as HTTP does. */
const header_value = (value: string | ReadonlyArray<string>): string =>
  Predicate.isString(value) ? value : value.join(', ')

/** Node's request body as a web stream of its bytes. */
const body_of = (req: IncomingMessage): ReadableStream<Uint8Array> =>
  Stream.toReadableStream(
    Stream.fromAsyncIterable(req, (cause) => new ErrorBucket({ call: 'read', key: req.url ?? '/', cause })).pipe(
      Stream.filter(Predicate.isUint8Array),
    ),
  )

/** Node's request as a web `Request`. */
export const web_request = (req: IncomingMessage & { readonly originalUrl?: string }): Request => {
  const url = new URL(req.originalUrl ?? req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
  const headers = new Headers(
    Object.entries(req.headers).flatMap(([name, value]): Array<[string, string]> =>
      Predicate.isUndefined(value) || name.startsWith(':') ? [] : [[name, header_value(value)]],
    ),
  )
  const bodied = req.method !== 'GET' && req.method !== 'HEAD'
  // A body that streams in is sent as it comes (`duplex: 'half'`), which Node's fetch asks to be told.
  const init: RequestInit & { readonly duplex?: 'half' } = {
    method: req.method ?? 'GET',
    headers,
    ...(bodied ? { body: body_of(req), duplex: 'half' } : {}),
  }
  return new Request(url, init)
}

/** A web `Response` written to Node's: its status, its headers, then its body whole. */
export const response_sent = Effect.fn('replay.node.send')(function* (res: ServerResponse, response: Response) {
  res.statusCode = response.status
  response.headers.forEach((value, name) => res.setHeader(name, value))
  const body = yield* Effect.tryPromise(() => response.arrayBuffer())
  yield* Effect.annotateCurrentSpan({ 'http.status': response.status, 'replay.bytes': body.byteLength })
  res.end(new Uint8Array(body))
})

/** A web `Response` written to Node's. */
export const send_response = (res: ServerResponse, response: Response): Promise<void> =>
  // effect-allow(no-run): a Promise for a caller outside Effect, who awaits the response written
  Effect.runPromise(response_sent(res, response))

/** The replay routes could not answer: what Node's `next` is handed. */
export class ErrorMiddleware extends Schema.TaggedError<ErrorMiddleware>()('ErrorMiddleware', {
  cause: Schema.Defect(),
}) {}

/** What a Node framework hands middleware to go on with: an error, or nothing for the next route. */
export type TNext = (error?: ErrorMiddleware) => void

/** One request through the replay routes: answered, or handed on (or a 404, or a 500, with no `next`). */
const answered = Effect.fn('replay.node.middleware', { kind: 'server' })(
  function* (
    replay: (request: Request) => Promise<Response | undefined>,
    req: IncomingMessage,
    res: ServerResponse,
    next: TNext | undefined,
  ) {
    const on = (error: Option.Option<ErrorMiddleware>) =>
      Option.match(Option.fromUndefinedOr(next), {
        onSome: (go_on) => go_on(Option.getOrUndefined(error)),
        onNone: () => {
          res.statusCode = Option.isNone(error) ? 404 : 500
          res.end()
        },
      })
    const answer = yield* Effect.tryPromise({
      try: () => replay(web_request(req)),
      catch: (cause) => new ErrorMiddleware({ cause }),
    }).pipe(Effect.tapError((error) => Effect.sync(() => on(Option.some(error)))))
    yield* Option.match(Option.fromUndefinedOr(answer), {
      onNone: () => Effect.sync(() => on(Option.none())),
      onSome: (response) =>
        response_sent(res, response).pipe(
          Effect.ignore({ log: 'Warn', message: 'replay response could not be written to Node' }),
        ),
    })
  },
  Effect.catchTag('ErrorMiddleware', (error) => Effect.logWarning('replay middleware could not answer', error.cause)),
)

/**
 * The replay routes as middleware: a replay route is answered, anything else goes on to `next`
 * (or a 404 when there is none, as Node's own `http` gives).
 */
export const middleware = (options: THandlerOptions) => {
  const replay = handler(options)
  return (req: IncomingMessage, res: ServerResponse, next?: TNext): void => {
    // effect-allow(no-run): middleware is the edge Node calls in at, one run a request
    Effect.runFork(answered(replay, req, res, next))
  }
}
