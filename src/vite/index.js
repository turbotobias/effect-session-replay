/**
 * effect-session-replay in a Vite app, in one line (v0.7.0; named as Vite's plugins are from v0.8.0):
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
 * Plain JavaScript, so Node loads it as it is; the routes are `effect-session-replay/node`'s middleware as
 * built for Node (`dist/`), over a folder (`folder_bucket`).
 */
import { resolve } from 'node:path'

import { folder_bucket, middleware } from '../../dist/node.js'

export { folder_bucket }

/** Where the dev server keeps and plays its visits. */
const DEV_PATH = '/__session-replay'

/** The options a page's `record` is given, as a line of JavaScript. */
const options_said = (options) =>
  `{${Object.entries(options)
    .filter(([, value]) => value !== undefined)
    .map(
      ([name, value]) =>
        `${JSON.stringify(name)}:${value instanceof RegExp ? `new RegExp(${JSON.stringify(value.source)},${JSON.stringify(value.flags)})` : JSON.stringify(value)}`,
    )
    .join(',')}}`

/** The tag that records a page, at the end of its head: Vite bundles it with the page. */
const recorder_tag = (options) => ({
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

/** Is this address the machine itself? */
const loopback = (address) =>
  address === undefined || address === '::1' || address.startsWith('127.') || address === '::ffff:127.0.0.1'

/**
 * The plugin. Every option but `endpoint` and `dir` is `record`'s (`effect-session-replay`), and goes to the
 * page as it is (a function cannot: `tags` is for `record` itself); `dir` is where the dev server
 * keeps visits (`.session-replay` by default). Named as Vite's own plugins are: a camelCase factory, and
 * `vite-plugin-…` as the plugin's name in Vite's errors and its inspector.
 */
export function sessionReplay(options = {}) {
  const { endpoint, dir = '.session-replay', ...recorded } = options
  let root = process.cwd()
  let building = false
  return {
    name: 'vite-plugin-effect-session-replay',
    config: (_config, env) => {
      building = env.command === 'build'
      return building ? {} : { optimizeDeps: { include: ['effect-session-replay', 'effect-session-replay/viewer'] } }
    },
    configResolved: (config) => {
      root = config.root
    },
    configureServer: (server) => {
      const routes = middleware({ bucket: folder_bucket(resolve(root, dir)), endpoint: DEV_PATH, watch: () => true })
      server.middlewares.use(async (req, res, next) => {
        const path = (req.url ?? '/').split('?')[0]
        if (path !== DEV_PATH && !path.startsWith(`${DEV_PATH}/`)) return next()
        const page = path === DEV_PATH || path === `${DEV_PATH}/`
        if ((page || path.startsWith(`${DEV_PATH}/admin/`)) && !loopback(req.socket.remoteAddress)) {
          res.statusCode = 403
          return res.end('Replays are watched from this machine only.')
        }
        if (!page) return routes(req, res, next)
        try {
          res.setHeader('content-type', 'text/html; charset=utf-8')
          return res.end(await server.transformIndexHtml(`${DEV_PATH}/`, VIEWER_PAGE))
        } catch (error) {
          return next(error)
        }
      })
      const printed = server.printUrls.bind(server)
      server.printUrls = () => {
        printed()
        const local = server.resolvedUrls?.local[0]
        if (local !== undefined) server.config.logger.info(`  ➜  Replays: ${new URL(`${DEV_PATH.slice(1)}/`, local).href}`)
      }
    },
    transformIndexHtml: {
      order: 'pre',
      handler: (_html, context) => {
        if (context.path === DEV_PATH || context.path.startsWith(`${DEV_PATH}/`)) return []
        if (building) return endpoint === undefined ? [] : [recorder_tag({ ...recorded, endpoint })]
        return [recorder_tag({ ...recorded, endpoint: DEV_PATH })]
      },
    },
  }
}

export default sessionReplay
