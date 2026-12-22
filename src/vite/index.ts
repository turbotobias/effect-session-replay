/**
 * effect-session-replay in a Vite app, in one line:
 *
 * ```js
 * import sessionReplay from 'effect-session-replay/vite'
 * export default defineConfig({ plugins: [sessionReplay()] })
 * ```
 *
 * - **In dev**, every page Vite serves from an `index.html` records itself. The visits are kept in
 *   `.session-replay/` beside your config (it ignores itself in git), and `/__session-replay/` plays them. Only
 *   this machine may watch them: a request from anywhere else is refused.
 * - **In a build**, nothing is added unless you name an `endpoint`: then the built pages record to
 *   your server's replay routes there (`effect-session-replay/handler`, `effect-session-replay/node`).
 *
 * Node runs it as it is: the package's `vite` export is this file built to JavaScript (`dist/`). The routes are
 * `../node`'s middleware, over a folder (`folder_bucket`).
 */
// @effect-diagnostics-next-line nodeBuiltinImport:off Vite's config runs in Node, and @effect/platform-node is no dependency of the package
import { resolve } from 'node:path'

import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as MutableRef from 'effect/MutableRef'
import * as Predicate from 'effect/Predicate'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'
import type { HtmlTagDescriptor, Plugin, ViteDevServer } from 'vite'

import type { TRecordOptions } from '../browser'
import { ErrorMiddleware, folder_bucket, middleware, response_sent } from '../node'

export { folder_bucket }

export type TReplayViteOptions = Omit<TRecordOptions, 'endpoint'> & {
  /** Where the built pages send: your server's replay routes (`effect-session-replay/handler`). None: a build records nothing. */
  readonly endpoint?: `/${string}` | ''
  /** Where the dev server keeps its visits, from the project's root: `.session-replay` by default. */
  readonly dir?: string
}

/** Where the dev server keeps and plays its visits. */
const DEV_PATH = '/__session-replay'

/** A value as JSON, as a page's script reads it. */
// @effect-diagnostics-next-line schemaSync:off a page's tag is made in Vite's own hook, where a throw is how Vite shows a bad option
const json = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown))

/** The options a page's `record` is given, as a line of JavaScript: a pattern as the `RegExp` it is, anything else as JSON. */
// effect-allow(no-unknown): whatever a page's options hold, said as JSON
export const options_said = (options: Readonly<Record<string, unknown>>): string => {
  const given = Arr.filter(Record.toEntries(options), ([, value]) => Predicate.isNotUndefined(value))
  const said = Arr.map(given, ([name, value]) => {
    const as_js = value instanceof RegExp ? `new RegExp(${json(value.source)},${json(value.flags)})` : json(value)
    return `${json(name)}:${as_js}`
  })
  return `{${Arr.join(said, ',')}}`
}

/** The tag that records a page, at the end of its head: Vite bundles it with the page. */
const recorder_tag = (options: TRecordOptions): HtmlTagDescriptor => ({
  tag: 'script',
  attrs: { type: 'module' },
  children: `import { record } from 'effect-session-replay'\nrecord(${options_said(options)})`,
  injectTo: 'head',
})

/** The page `/__session-replay/` serves: the core's viewer over the dev server's own visits. */
const VIEWER_PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Replays</title>
    <style>html, body { margin: 0; height: 100%; }</style>
  </head>
  <body>
    <script type="module">
      import { viewer } from 'effect-session-replay/viewer'
      viewer(document.body, { endpoint: '${DEV_PATH}' })
    </script>
  </body>
</html>
`

/** Is this address the machine itself? None (a socket already gone) is taken as it. */
export const loopback = (address: string | undefined): boolean =>
  Predicate.isUndefined(address) || address === '::1' || address.startsWith('127.') || address === '::ffff:127.0.0.1'

/** The viewer's page, through Vite's own transform (its client, its modules), written to Node's response. */
const viewer_page = Effect.fn('replay.vite.viewer', { kind: 'server' })(function* (
  server: ViteDevServer,
  res: Parameters<typeof response_sent>[0],
) {
  const html = yield* Effect.tryPromise({
    try: () => server.transformIndexHtml(`${DEV_PATH}/`, VIEWER_PAGE),
    catch: (cause) => ErrorMiddleware.make({ step: 'answer', cause }),
  })
  yield* response_sent(res, new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }))
})

/**
 * The plugin. Every option but `endpoint` and `dir` is `record`'s (`effect-session-replay`), and goes to the
 * page as it is (a function cannot: `tags` is for `record` itself); `dir` is where the dev server
 * keeps visits. Named as Vite's own plugins are: a camelCase factory, and `vite-plugin-…` as the
 * plugin's name in Vite's errors and its inspector.
 */
export function sessionReplay(options: TReplayViteOptions = {}): Plugin {
  const { endpoint, dir = '.session-replay', ...recorded } = options
  /** The project's root, as Vite resolves it: where Node runs, until it has. */
  const root = MutableRef.make('.')
  /** Whether this is a build, not the dev server. */
  const building = MutableRef.make(false)
  return {
    name: 'vite-plugin-effect-session-replay',
    config: (_config, env) => {
      MutableRef.set(building, env.command === 'build')
      return MutableRef.get(building)
        ? {}
        : { optimizeDeps: { include: ['effect-session-replay', 'effect-session-replay/viewer'] } }
    },
    configResolved: (config) => {
      MutableRef.set(root, config.root)
    },
    configureServer: (server) => {
      const routes = middleware({
        bucket: folder_bucket(resolve(MutableRef.get(root), dir)),
        endpoint: DEV_PATH,
        watch: () => true,
      })
      server.middlewares.use((req, res, next) => {
        const [path] = Str.split(req.url ?? '/', '?')
        if (path !== DEV_PATH && !path.startsWith(`${DEV_PATH}/`)) return next()
        const page = path === DEV_PATH || path === `${DEV_PATH}/`
        if ((page || path.startsWith(`${DEV_PATH}/admin/`)) && !loopback(req.socket.remoteAddress)) {
          res.statusCode = 403
          return res.end('Replays are watched from this machine only.')
        }
        if (!page) return routes(req, res, next)
        // effect-allow(no-run): Vite's dev server calls its middleware in; the viewer's page is one run a request
        Effect.runFork(viewer_page(server, res).pipe(Effect.catch((error) => Effect.sync(() => next(error.cause)))))
      })
      const printed = server.printUrls.bind(server)
      server.printUrls = () => {
        printed()
        const local = server.resolvedUrls?.local[0]
        if (Predicate.isNotUndefined(local))
          server.config.logger.info(`  ➜  Replays: ${new URL(`${DEV_PATH.slice(1)}/`, local).href}`)
      }
    },
    transformIndexHtml: {
      order: 'pre',
      handler: (_html, context) => {
        if (context.path === DEV_PATH || context.path.startsWith(`${DEV_PATH}/`)) return []
        if (!MutableRef.get(building)) return [recorder_tag({ ...recorded, endpoint: DEV_PATH })]
        return Predicate.isUndefined(endpoint) ? [] : [recorder_tag({ ...recorded, endpoint })]
      },
    },
  }
}

export default sessionReplay
