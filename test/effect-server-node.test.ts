/**
 * The Node entry (`../src/node`) over Effect: the folder bucket as
 * `ReplayObjects` and as R2's Promise shape, Node's request and response as
 * the web's, and the middleware as Node's frameworks call it.
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'

import { assert, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http'

import {
  type ErrorMiddleware,
  folder_bucket,
  folder_objects,
  middleware,
  response_sent,
  send_response,
  web_request,
  type TNext,
} from '../src/node'
import { keys_under } from '../src/server/bucket'
import { folder, gives, serving } from './serving'

describe('folder_objects', () => {
  it.effect('keeps, reads, lists by page and deletes, the folder ignored in git', () =>
    Effect.gen(function* () {
      const dir = yield* folder
      const objects = yield* folder_objects(dir)
      const ignored = yield* Effect.promise(() => readFile(join(dir, '.gitignore'), 'utf8'))
      assert.include(ignored, '*')
      yield* objects.put('a/1', new Uint8Array([1, 2, 3]).buffer)
      yield* objects.put('a/2', null, { head: 'x' })
      yield* objects.put('b/1', new Uint8Array([9]).buffer)
      const one = yield* objects.get('a/1')
      assert.deepStrictEqual(Option.map(one, (bytes) => [...new Uint8Array(bytes)]), Option.some([1, 2, 3]))
      yield* gives(Effect.map(objects.get('a/2'), Option.map((bytes) => bytes.byteLength)), Option.some(0))
      yield* gives(objects.get('none'), Option.none())

      const first = yield* objects.list({ prefix: 'a/', limit: 1, include: ['customMetadata'] })
      assert.deepStrictEqual(first, { objects: [{ key: 'a/1', customMetadata: {} }], truncated: true, cursor: '1' })
      const second = yield* objects.list({ prefix: 'a/', cursor: '1', include: ['customMetadata'] })
      assert.deepStrictEqual(second, { objects: [{ key: 'a/2', customMetadata: { head: 'x' } }], truncated: false })
      assert.deepStrictEqual((yield* objects.list({ prefix: '' })).objects, [{ key: 'a/1' }, { key: 'a/2' }, { key: 'b/1' }])
      yield* gives(keys_under(objects, 'a/'), ['a/1', 'a/2'])

      yield* objects.delete(['a/1', 'a/2'])
      yield* gives(keys_under(objects, ''), ['b/1'])
    }).pipe(Effect.scoped),
  )

  it.effect('a file the disk will not read is a failure, never an object there is not', () =>
    Effect.gen(function* () {
      const dir = yield* folder
      const objects = yield* folder_objects(dir)
      yield* objects.put('k', null, { head: 'x' })
      // A folder where the file should be: it is there, and does not read.
      yield* Effect.promise(() => mkdir(join(dir, 'odd.bin')))
      const got = yield* Effect.flip(objects.get('odd'))
      assert.deepStrictEqual([got.call, got.key], ['get', 'odd'])
      yield* Effect.promise(() => mkdir(join(dir, 'odd.json')))
      const listed = yield* Effect.flip(objects.list({ prefix: 'odd', include: ['customMetadata'] }))
      assert.deepStrictEqual([listed.call, listed.key], ['read', 'odd'])
      const past = yield* Effect.flip(objects.list({ prefix: '', cursor: 'k' }))
      assert.deepStrictEqual([past.call, past.key], ['list', ''])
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
      const kept = yield* Effect.promise(() => got!.arrayBuffer())
      assert.deepStrictEqual([...new Uint8Array(kept)], [4])
      yield* gives(Effect.promise(() => bucket.get('y')), null)
      yield* Effect.promise(() => bucket.delete('x'))
      yield* gives(Effect.promise(() => readdir(dir)), ['.gitignore'])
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
      const answer = yield* HttpClientRequest.post(`${origin}/path?q=1`).pipe(
        HttpClientRequest.setHeader('x-said', 'hello'),
        HttpClientRequest.bodyText('the body'),
        HttpClient.execute,
      )
      assert.strictEqual(answer.status, 201)
      assert.strictEqual(answer.headers['x-back'], 'yes')
      yield* gives(answer.text, 'POST /path hello the body')
    }).pipe(Effect.scoped, Effect.provide(FetchHttpClient.layer)),
  )
})

describe('response_sent', () => {
  it.effect('a body that fails on its way is the send\'s failure, with nothing written', () =>
    Effect.gen(function* () {
      const written: Array<string> = []
      const res = { setHeader: (name: string) => written.push(name), end: () => written.push('end') }
      const body = new ReadableStream({ start: (controller) => controller.error(new Error('cut')) })
      const error = yield* Effect.flip(response_sent(res as unknown as ServerResponse, new Response(body)))
      assert.deepStrictEqual([error._tag, error.step], ['ErrorMiddleware', 'send'])
      assert.deepStrictEqual(written, [])
    }),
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
      const list = yield* HttpClient.get(`${origin}/api/admin/replays`)
      assert.strictEqual(list.status, 200)
      yield* gives(list.json, { replays: [], cursor: null })
      const other = yield* HttpClient.get(`${origin}/other`)
      assert.strictEqual(other.status, 299)
      assert.deepStrictEqual(handed, ['/other'])
      const bare = yield* HttpClient.get(`${origin}/bare`)
      assert.strictEqual(bare.status, 404)
    }).pipe(Effect.scoped, Effect.provide(FetchHttpClient.layer)),
  )

  it.effect('hands on what failed and where: a request it cannot read, an answer it cannot write', () =>
    Effect.gen(function* () {
      const dir = yield* folder
      const routes = middleware({ bucket: folder_bucket(dir), watch: () => true })
      const request = (host: string) => ({ url: '/api/admin/replays', method: 'GET', headers: { host } }) as unknown as IncomingMessage
      const closed = {
        setHeader: () => {
          throw new Error('already sent')
        },
      } as unknown as ServerResponse
      /** The step `next` is handed. */
      const failed_at = (host: string) =>
        Effect.callback<Option.Option<ErrorMiddleware['step']>>((resume) =>
          routes(request(host), closed, (error) =>
            resume(
              Effect.succeed(
                Option.fromUndefinedOr(error).pipe(Option.map(({ step }) => step)),
              ),
            ),
          ),
        )
      yield* gives(failed_at('no host'), Option.some('answer'))
      yield* gives(failed_at('app.test'), Option.some('send'))
      // With no `next`, a request that cannot be read is a 500.
      const status = yield* Effect.callback<number>((resume) => {
        const res = { statusCode: 200, end: () => resume(Effect.succeed(res.statusCode)) }
        routes(request('no host'), res as unknown as ServerResponse)
      })
      assert.strictEqual(status, 500)
    }).pipe(Effect.scoped),
  )
})
