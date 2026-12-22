/**
 * The server's half on Node: replays kept in a folder on your own disk, and the routes as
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
// @effect-diagnostics-next-line nodeBuiltinImport:off this file is Node's edge, and @effect/platform-node is no dependency of the package
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
// @effect-diagnostics-next-line nodeBuiltinImport:off the types Node's middleware is handed, erased as it is built
import type { IncomingMessage, ServerResponse } from 'node:http'

import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'

import { handler, type THandlerOptions } from '../handler'
import type { TReplayBucket } from '../seams'
import {
  AT_ONCE,
  BucketMeta,
  bucket_of_layer,
  ErrorBucket,
  LIST_MOST,
  page_of,
  ReplayObjects,
  type TBucketCall,
  type TBucketMeta,
  type TReplayObjects,
} from '../server/bucket'

export { handler, memory_bucket, routes, type THandlerOptions } from '../handler'

/** A key's metadata as its file keeps it: JSON of strings. */
const MetaFile = Schema.fromJsonString(BucketMeta)
const encode_meta = Schema.encodeEffect(MetaFile)
const decode_meta = Schema.decodeEffect(MetaFile)

/** The folder's own note to git: never commit what it keeps. */
const GITIGNORE = "# effect-session-replay's visits, never committed\n*\n"

/** Did the disk say there is no such file? Any other failure is one. */
const is_absent = (error: ErrorBucket): boolean =>
  Predicate.hasProperty(error.cause, 'code') && error.cause.code === 'ENOENT'

/**
 * `ReplayObjects` in a folder: each object a file named by its key, its
 * metadata beside it. The folder, and its note to git, are made first.
 */
export const folder_objects = Effect.fn('replay.folder.open')(function* (dir: string) {
  const file = (key: string) => `${dir}/${encodeURIComponent(key)}`
  const fs =
    (call: TBucketCall, key: string) =>
    <A>(attempt: () => Promise<A>): Effect.Effect<A, ErrorBucket> =>
      Effect.tryPromise({ try: attempt, catch: (cause) => ErrorBucket.make({ call, key, cause }) })

  yield* Effect.annotateCurrentSpan({ 'replay.dir': dir })
  yield* fs('put', dir)(() => mkdir(dir, { recursive: true }))
  yield* fs('put', '.gitignore')(() => writeFile(`${dir}/.gitignore`, GITIGNORE))

  /** A key's file, read whole: none for one the folder does not hold. */
  const read = (call: TBucketCall, key: string, kind: 'bin' | 'json') =>
    fs(call, key)(() => readFile(`${file(key)}.${kind}`)).pipe(
      Effect.asSome,
      Effect.catchIf(is_absent, () => Effect.succeedNone),
    )

  /** A key's metadata, as its file says it: empty for a key that has none. */
  const meta_of = Effect.fnUntraced(function* (key: string): Effect.fn.Return<TBucketMeta, ErrorBucket> {
    const said = yield* read('read', key, 'json')
    if (Option.isNone(said)) return {}
    return yield* Effect.mapError(decode_meta(said.value.toString('utf8')), (cause) =>
      ErrorBucket.make({ call: 'read', key, cause }),
    )
  })

  const objects: TReplayObjects = {
    put: Effect.fn('replay.folder.put')(function* (key, body, meta) {
      const bytes = Option.match(Option.fromNullOr(body), {
        onNone: () => new Uint8Array(),
        onSome: (given) => new Uint8Array(given),
      })
      yield* Effect.annotateCurrentSpan({ 'replay.key': key, 'replay.bytes': bytes.byteLength })
      const said = yield* Effect.mapError(encode_meta(meta ?? {}), (cause) => ErrorBucket.make({ call: 'put', key, cause }))
      yield* fs('put', key)(() => writeFile(`${file(key)}.bin`, bytes))
      yield* fs('put', key)(() => writeFile(`${file(key)}.json`, said))
    }),

    get: Effect.fn('replay.folder.get')(function* (key) {
      yield* Effect.annotateCurrentSpan({ 'replay.key': key })
      const bytes = yield* read('get', key, 'bin')
      return Option.map(bytes, (found) => new Uint8Array(found).buffer)
    }),

    list: Effect.fn('replay.folder.list')(function* (listing) {
      const names = yield* fs('list', listing.prefix)(() => readdir(dir))
      const keys = yield* Effect.try({
        try: () =>
          Arr.map(
            Arr.filter(names, (name) => name.endsWith('.bin')),
            (name) => decodeURIComponent(name.slice(0, -4)),
          ),
        catch: (cause) => ErrorBucket.make({ call: 'list', key: listing.prefix, cause }),
      })
      const { taken, rest } = yield* page_of(keys, listing, listing.limit ?? LIST_MOST)
      yield* Effect.annotateCurrentSpan({ 'replay.prefix': listing.prefix, 'replay.keys': taken.length })
      if (listing.include?.includes('customMetadata') !== true) return { objects: Arr.map(taken, (key) => ({ key })), ...rest }
      const objects = yield* Effect.forEach(
        taken,
        (key) => Effect.map(meta_of(key), (customMetadata) => ({ key, customMetadata })),
        { concurrency: AT_ONCE },
      )
      return { objects, ...rest }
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
        { concurrency: AT_ONCE, discard: true },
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
  folder_objects(dir).pipe(Layer.effect(ReplayObjects), bucket_of_layer)

/**
 * The replay routes could not answer: what Node's `next` is handed. At which
 * step: as the request's body was read (`read`), as the routes answered
 * (`answer`), or as the answer was written (`send`).
 */
export class ErrorMiddleware extends Schema.TaggedError<ErrorMiddleware, { readonly brand: unique symbol }>()(
  'ErrorMiddleware',
  { step: Schema.Literals(['read', 'answer', 'send']), cause: Schema.Defect() },
) {}

/** What a Node framework hands middleware to go on with: an error, or nothing for the next route. */
export type TNext = (error?: ErrorMiddleware) => void

/** One of Node's header values as the web says it: several joined by commas, as HTTP does. */
const header_value = (value: string | ReadonlyArray<string>): string =>
  Predicate.isString(value) ? value : Arr.join(value, ', ')

/** Node's request body as a web stream of its bytes. */
const body_of = (req: IncomingMessage): ReadableStream<Uint8Array> =>
  Stream.fromAsyncIterable(req, (cause) => ErrorMiddleware.make({ step: 'read', cause })).pipe(
    Stream.filter(Predicate.isUint8Array),
    Stream.toReadableStream(),
  )

/** Node's request as a web `Request`. */
export const web_request = (req: IncomingMessage & { readonly originalUrl?: string }): Request => {
  const url = new URL(req.originalUrl ?? req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
  const headers = new Headers(
    Arr.flatMap(Record.toEntries(req.headers), ([name, value]): Array<[string, string]> =>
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
  // effect-allow(no-unknown): whatever the body or Node's response threw
  const failed = (cause: unknown) => ErrorMiddleware.make({ step: 'send', cause })
  const body = yield* Effect.tryPromise({ try: () => response.arrayBuffer(), catch: failed })
  yield* Effect.annotateCurrentSpan({ 'http.status': response.status, 'replay.bytes': body.byteLength })
  yield* Effect.try({
    try: () => {
      res.statusCode = response.status
      response.headers.forEach((value, name) => res.setHeader(name, value))
      res.end(new Uint8Array(body))
    },
    catch: failed,
  })
})

/** A web `Response` written to Node's. */
export const send_response = (res: ServerResponse, response: Response): Promise<void> =>
  // effect-allow(no-run): a Promise for a caller outside Effect, who awaits the response written
  Effect.runPromise(response_sent(res, response))

/** On to the next route, or to Node's error handler; with no `next`, a 404 or a 500, as Node's own `http` gives. */
const gone_on = (res: ServerResponse, next: TNext | undefined, error: Option.Option<ErrorMiddleware>) =>
  Effect.sync(() =>
    Option.match(Option.fromUndefinedOr(next), {
      onSome: (go_on) => go_on(Option.getOrUndefined(error)),
      onNone: () => {
        res.statusCode = Option.isNone(error) ? 404 : 500
        res.end()
      },
    }),
  )

/** One request through the replay routes: answered, or handed on. What fails is said, and handed on too. */
const answered = Effect.fn('replay.node.answer', { kind: 'server' })(
  function* (
    replay: (request: Request) => Promise<Response | undefined>,
    req: IncomingMessage,
    res: ServerResponse,
    next: TNext | undefined,
  ) {
    const answer = yield* Effect.tryPromise({
      try: () => replay(web_request(req)),
      catch: (cause) => ErrorMiddleware.make({ step: 'answer', cause }),
    })
    if (Predicate.isUndefined(answer)) return yield* gone_on(res, next, Option.none())
    yield* response_sent(res, answer)
  },
  (answering, _replay, _req, res, next) =>
    Effect.catchTag(answering, 'ErrorMiddleware', (error) =>
      Effect.andThen(
        Effect.logWarning('replay middleware could not answer', error.cause).pipe(
          Effect.annotateLogs({ 'replay.step': error.step }),
        ),
        gone_on(res, next, Option.some(error)),
      ),
    ),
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
