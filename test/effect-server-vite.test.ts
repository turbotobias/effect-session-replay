/**
 * The Vite plugin (`../src/vite`): what it says
 * to a page, which addresses may watch, its hooks as Vite calls them, and the
 * dev server's middleware over a real Node server.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'

import { assert, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import { FetchHttpClient, HttpClient } from 'effect/http'

import sessionReplay, { loopback, options_said } from '../src/vite'
import { folder, gives, serving } from './serving'

type TMiddleware = (req: IncomingMessage, res: ServerResponse, next: (error?: unknown) => void) => void

/** The dev server, as much of it as the plugin touches. */
type TFakeServer = {
  readonly middlewares: { readonly use: (middleware: TMiddleware) => void }
  readonly transformIndexHtml: (url: string, html: string) => Promise<string>
  printUrls: () => void
  readonly resolvedUrls: { readonly local: ReadonlyArray<string> }
  readonly config: { readonly logger: { readonly info: (line: string) => void } }
}

/** The plugin's hooks, as Vite calls them. */
type THooks = {
  readonly name: string
  readonly config: (config: object, env: { readonly command: 'build' | 'serve' }) => object
  readonly configResolved: (config: { readonly root: string }) => void
  readonly configureServer: (server: TFakeServer) => void
  readonly transformIndexHtml: {
    readonly handler: (html: string, context: { readonly path: string }) => ReadonlyArray<{ readonly children: string }>
  }
}

const hooks_of = (options?: Parameters<typeof sessionReplay>[0]): THooks => sessionReplay(options) as unknown as THooks

describe('options_said', () => {
  it('says each option as JSON, a pattern as its RegExp, and leaves out what is not given', () => {
    assert.strictEqual(
      options_said({ endpoint: '/api', private: /^\/console(\/|$)/i, gone: undefined, quote: 'a"b', list: [1, 'x'] }),
      '{"endpoint":"/api","private":new RegExp("^\\\\/console(\\\\/|$)","i"),"quote":"a\\"b","list":[1,"x"]}',
    )
    assert.strictEqual(options_said({}), '{}')
  })
})

describe('loopback', () => {
  it('lets only the machine itself watch', () => {
    assert.isTrue(loopback('127.0.0.1'))
    assert.isTrue(loopback('::1'))
    assert.isTrue(loopback('::ffff:127.0.0.1'))
    assert.isTrue(loopback(undefined))
    assert.isFalse(loopback('10.0.0.2'))
    assert.isFalse(loopback('::ffff:10.0.0.2'))
  })
})

describe('sessionReplay', () => {
  it('is named as Vite names plugins, and the default export', () => {
    assert.strictEqual(hooks_of().name, 'vite-plugin-effect-session-replay')
  })

  it('records every dev page to the dev path, and a build only to an endpoint named', () => {
    const dev = hooks_of({ tags: { user: 'ada' } })
    assert.deepStrictEqual(dev.config({}, { command: 'serve' }), {
      optimizeDeps: { include: ['effect-session-replay', 'effect-session-replay/viewer'] },
    })
    const [tag] = dev.transformIndexHtml.handler('', { path: '/index.html' })
    assert.include(tag?.children, 'record({"tags":{"user":"ada"},"endpoint":"/__session-replay"})')
    assert.deepStrictEqual(dev.transformIndexHtml.handler('', { path: '/__session-replay/' }), [])

    const built = hooks_of()
    assert.deepStrictEqual(built.config({}, { command: 'build' }), {})
    assert.deepStrictEqual(built.transformIndexHtml.handler('', { path: '/index.html' }), [])
    const named = hooks_of({ endpoint: '/api' })
    named.config({}, { command: 'build' })
    assert.include(named.transformIndexHtml.handler('', { path: '/index.html' })[0]?.children, '"endpoint":"/api"')
  })

  it.effect('serves the viewer and the routes to this machine, refuses anywhere else, and hands on the rest', () =>
    Effect.gen(function* () {
      const root = yield* folder
      const said: Array<string> = []
      const used: Array<TMiddleware> = []
      const failing = { now: false }
      const server: TFakeServer = {
        middlewares: { use: (middleware) => void used.push(middleware) },
        transformIndexHtml: (url, html) =>
          failing.now ? Promise.reject(new Error('transform failed')) : Promise.resolve(`${url}|${html}`),
        printUrls: () => void said.push('printed'),
        resolvedUrls: { local: ['http://localhost:5173/'] },
        config: { logger: { info: (line) => void said.push(line) } },
      }
      const plugin = hooks_of()
      plugin.config({}, { command: 'serve' })
      plugin.configResolved({ root })
      plugin.configureServer(server)
      server.printUrls()
      assert.deepStrictEqual(said, ['printed', '  ➜  Replays: http://localhost:5173/__session-replay/'])

      const [use] = used
      assert.isDefined(use)
      const handed: Array<unknown> = []
      const origin = yield* serving((req, res) =>
        use!(req, res, (error) => {
          handed.push(error)
          res.statusCode = error === undefined ? 299 : 500
          res.end()
        }),
      )

      const page = yield* HttpClient.get(`${origin}/__session-replay/`)
      assert.strictEqual(page.status, 200)
      assert.strictEqual(page.headers['content-type'], 'text/html; charset=utf-8')
      const html = yield* page.text
      assert.include(html, "viewer(document.body, { endpoint: '/__session-replay' })")

      const list = yield* HttpClient.get(`${origin}/__session-replay/admin/replays`)
      assert.strictEqual(list.status, 200)
      yield* gives(list.json, { replays: [], cursor: null })

      const elsewhere = yield* HttpClient.get(`${origin}/elsewhere`)
      assert.strictEqual(elsewhere.status, 299)
      assert.deepStrictEqual(handed, [undefined])

      failing.now = true
      const failed = yield* HttpClient.get(`${origin}/__session-replay`)
      assert.strictEqual(failed.status, 500)
      assert.strictEqual((handed[1] as Error).message, 'transform failed')

      // From anywhere else: refused, before anything is read.
      const refused = { status: 0, body: '' }
      use!(
        { url: '/__session-replay/', socket: { remoteAddress: '10.0.0.2' } } as unknown as IncomingMessage,
        {
          set statusCode(status: number) {
            refused.status = status
          },
          end: (body: string) => void (refused.body = body),
        } as unknown as ServerResponse,
        () => assert.fail('a refused request goes no further'),
      )
      assert.deepStrictEqual(refused, { status: 403, body: 'Replays are watched from this machine only.' })
    }).pipe(Effect.scoped, Effect.provide(FetchHttpClient.layer)),
  )
})
