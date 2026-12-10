/**
 * The Node entry (`../src/node`) over Effect: the folder bucket as
 * `ReplayObjects` and as R2's Promise shape, Node's request and response as
 * the web's, and the middleware as Node's frameworks call it.
 */
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { assert, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'

import { folder_bucket, folder_objects, middleware, send_response, web_request, type TNext } from '../src/node'
import { keys_under } from '../src/server/bucket'

const folder = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), 'replay-folder-'))),
  (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
)

/** A Node server on a free port, answering with `listener`, closed after. */
const serving = (listener: (req: IncomingMessage, res: ServerResponse) => void) =>
  Effect.acquireRelease(
    Effect.callback<{ readonly server: Server; readonly origin: string }>((resume) => {
      const server = createServer(listener)
      server.listen(0, '127.0.0.1', () =>
        resume(Effect.succeed({ server, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}` })),
      )
    }),
    ({ server }) => Effect.sync(() => server.close()),
  ).pipe(Effect.map(({ origin }) => origin))

describe('folder_objects', () => {
  it.effect('keeps, reads, lists by page and deletes, the folder ignored in git', () =>
    Effect.gen(function* () {
      const dir = yield* folder
      const objects = yield* folder_objects(dir)
      assert.include(yield* Effect.promise(() => readFile(join(dir, '.gitignore'), 'utf8')), '*')
      yield* objects.put('a/1', new Uint8Array([1, 2, 3]).buffer)
      yield* objects.put('a/2', null, { head: 'x' })
      yield* objects.put('b/1', new Uint8Array([9]).buffer)
      const one = yield* objects.get('a/1')
      assert.deepStrictEqual(Option.map(one, (bytes) => [...new Uint8Array(bytes)]), Option.some([1, 2, 3]))
      assert.deepStrictEqual(Option.map(yield* objects.get('a/2'), (bytes) => bytes.byteLength), Option.some(0))
      assert.isTrue(Option.isNone(yield* objects.get('none')))

      const first = yield* objects.list({ prefix: 'a/', limit: 1, include: ['customMetadata'] })
      assert.deepStrictEqual(first, { objects: [{ key: 'a/1', customMetadata: {} }], truncated: true, cursor: '1' })
      const second = yield* objects.list({ prefix: 'a/', cursor: '1', include: ['customMetadata'] })
      assert.deepStrictEqual(second, { objects: [{ key: 'a/2', customMetadata: { head: 'x' } }], truncated: false })
      assert.deepStrictEqual((yield* objects.list({ prefix: '' })).objects, [{ key: 'a/1' }, { key: 'a/2' }, { key: 'b/1' }])
      assert.deepStrictEqual(yield* keys_under(objects, 'a/'), ['a/1', 'a/2'])

      yield* objects.delete(['a/1', 'a/2'])
      assert.deepStrictEqual(yield* keys_under(objects, ''), ['b/1'])
    }).pipe(Effect.scoped),
  )

  it.effect('metadata that is not JSON of strings fails the listing, as it did', () =>
    Effect.gen(function* () {
      const dir = yield* folder
      const objects = yield* folder_objects(dir)
      yield* objects.put('k', null, { head: 'x' })
      yield* Effect.promise(() => writeFile(join(dir, 'k.json'), '{not json'))
      const error = yield* Effect.flip(objects.list({ prefix: '', include: ['customMetadata'] }))
      assert.strictEqual(error._tag, 'ErrorBucket')
      assert.strictEqual(error.call, 'read')
    }).pipe(Effect.scoped),
  )
})

describe('folder_bucket', () => {
  it.effect('is R2-shaped: a string key deletes, a missing key reads as null', () =>
    Effect.gen(function* () {
      const dir = yield* folder
      const bucket = folder_bucket(dir)
      yield* Effect.promise(() => bucket.put('x', new Uint8Array([4]).buffer, { customMetadata: { at: '1' } }))
      const got = yield* Effect.promise(() => bucket.get('x'))
      assert.deepStrictEqual([...new Uint8Array(yield* Effect.promise(() => got!.arrayBuffer()))], [4])
      assert.isNull(yield* Effect.promise(() => bucket.get('y')))
      yield* Effect.promise(() => bucket.delete('x'))
      assert.deepStrictEqual(
        (yield* Effect.promise(() => readdir(dir))).filter((name) => name !== '.gitignore'),
        [],
      )
    }).pipe(Effect.scoped),
  )
})

describe('web_request and send_response', () => {
  it.effect('carries the method, headers and streamed body across, and writes the answer back', () =>
    Effect.gen(function* () {
      const origin = yield* serving((req, res) => {
        const request = web_request(req)
        void request.text().then((text) =>
          send_response(
            res,
            new Response(`${request.method} ${new URL(request.url).pathname} ${request.headers.get('x-said')} ${text}`, {
              status: 201,
              headers: { 'x-back': 'yes' },
            }),
          ),
        )
      })
      const answer = yield* Effect.promise(() =>
        fetch(`${origin}/path?q=1`, { method: 'POST', headers: { 'x-said': 'hello' }, body: 'the body' }),
      )
      assert.strictEqual(answer.status, 201)
      assert.strictEqual(answer.headers.get('x-back'), 'yes')
      assert.strictEqual(yield* Effect.promise(() => answer.text()), 'POST /path hello the body')
    }).pipe(Effect.scoped),
  )
})

describe('middleware', () => {
  it.effect('answers a replay route, hands anything else on, and 404s with no next', () =>
    Effect.gen(function* () {
      const dir = yield* folder
      const routes = middleware({ bucket: folder_bucket(dir), watch: () => true })
      assert.strictEqual(routes.length, 3)
      const handed: Array<string> = []
      const origin = yield* serving((req, res) => {
        const next: TNext = () => {
          handed.push(req.url ?? '')
          res.statusCode = 299
          res.end()
        }
        routes(req, res, req.url === '/bare' ? undefined : next)
      })
      const list = yield* Effect.promise(() => fetch(`${origin}/api/admin/replays`))
      assert.strictEqual(list.status, 200)
      assert.deepStrictEqual(yield* Effect.promise(() => list.json()), { replays: [], cursor: null })
      assert.strictEqual((yield* Effect.promise(() => fetch(`${origin}/other`))).status, 299)
      assert.deepStrictEqual(handed, ['/other'])
      assert.strictEqual((yield* Effect.promise(() => fetch(`${origin}/bare`))).status, 404)
    }).pipe(Effect.scoped),
  )
})
