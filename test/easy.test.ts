/**
 * The one-line ways in: `handler` as a plain `fetch` handler, and the Vite plugin end to
 * end — a real Vite dev server over a project with the core installed in its `node_modules`, a page
 * recorded in Chromium, and the visit played back on `/__session-replay/`. Then a build: the recorder is
 * in it only when an `endpoint` is named.
 *
 * Chromium as `play.test.ts` finds it. It runs without automation's flag, so the gate takes it for
 * a person's browser, as it would take yours in dev.
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { cp, mkdir, readdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { assert, describe, it, layer } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Config from 'effect/Config'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Schedule from 'effect/Schedule'
import type { Browser, BrowserContext } from 'playwright-core'
import { build, createServer, type Plugin } from 'vite'
import { vi } from 'vitest'

import { HEAD_HEADER, head_header, type TReplayHead } from '../src/domain/shape'
import { handler, memory_bucket } from '../src/handler'
import type { TReplayViteOptions } from '../src/vite'
import { folder, gives, json_in } from './serving'

const HERE = dirname(fileURLToPath(import.meta.url))
const CORE = join(HERE, '..')
const ID = 'b'.repeat(32)

/** What a browser, Vite or the disk is asked, each a Promise. */
const ask = <A>(question: () => Promise<A>) => Effect.promise(question)

const head = (started: number): TReplayHead => ({
  started,
  last: started + 30_000,
  pages: ['/'],
  opened: 1,
  events: 12,
  bytes: 4_000,
  width: 1280,
  height: 800,
  signed_in: false,
  referrer: '',
})

describe('handler', () => {
  type THandler = ReturnType<typeof handler>
  const listing = (path: string, headers: Readonly<Record<string, string>> = {}) =>
    new Request(`http://app.test${path}`, { headers })
  /** The status `replay` answers with: none for a path that is not its own. */
  const status = (replay: THandler, request: Request) => Effect.map(ask(() => replay(request)), (answer) => answer?.status)
  /** The status of a chunk sent under `base`, of a visit begun a minute ago. */
  const sent = Effect.fnUntraced(function* (replay: THandler, base: string) {
    const started = (yield* Clock.currentTimeMillis) - 60_000
    const chunk = new Request(`http://app.test${base}/replay/${ID}/0`, {
      method: 'POST',
      headers: { [HEAD_HEADER]: head_header(head(started)) },
      body: new Uint8Array([31, 139, 8, 0]),
    })
    return yield* status(replay, chunk)
  })

  it.live('keeps what a tab sends, and lets only whom `watch` says list it', () =>
    Effect.gen(function* () {
      const replay = handler({ bucket: memory_bucket(), watch: (request) => request.headers.get('x-key') === 'k' })
      yield* gives(sent(replay, '/api'), 204)
      yield* gives(status(replay, listing('/api/admin/replays')), 403)
      const listed = yield* ask(() => replay(listing('/api/admin/replays', { 'x-key': 'k' })))
      assert.strictEqual(listed?.status, 200)
      const { replays } = yield* ask<{ readonly replays: ReadonlyArray<{ readonly name: string }> }>(() => listed!.json())
      assert.lengthOf(replays, 1)
      assert.isTrue(replays[0]?.name.endsWith(ID))
    }),
  )

  it.effect('lets nobody watch when no `watch` is given', () =>
    gives(status(handler({ bucket: memory_bucket() }), listing('/api/admin/replays')), 403),
  )

  it.live('answers only its own routes, under its endpoint', () =>
    Effect.gen(function* () {
      const replay = handler({ bucket: memory_bucket(), endpoint: '/r', watch: () => true })
      yield* gives(ask(() => replay(listing('/api/admin/replays'))), undefined)
      yield* gives(ask(() => replay(listing('/'))), undefined)
      yield* gives(sent(replay, '/r'), 204)
      yield* gives(status(replay, listing('/r/admin/replays')), 200)
    }),
  )

  it.live('refuses an address `admits` turns away, and a `watch` that throws is a no', () =>
    Effect.gen(function* () {
      const replay = handler({
        bucket: memory_bucket(),
        admits: () => false,
        watch: () => {
          throw new Error('sign-in down')
        },
      })
      yield* gives(sent(replay, '/api'), 429)
      yield* gives(status(replay, listing('/api/admin/replays')), 403)
    }),
  )
})

/* ── The Vite plugin, end to end ─────────────────────────────────────────── */

const MAC_ENGINES = join(homedir(), '.cache', 'pace', 'playwright')

const PAGE = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Shop</title>
    <style>body { font: 16px system-ui; margin: 40px } .card { padding: 24px; background: #fde68a; border-radius: 12px }</style>
  </head>
  <body>
    <div class="card"><h1>Book a table</h1><input id="name" placeholder="Your name" /><button id="book">Book</button></div>
    <p id="said"></p>
    <script type="module">
      document.querySelector('#book').addEventListener('click', () => {
        document.querySelector('#said').textContent = 'Booked'
        fetch('/missing-api', { method: 'POST' })
      })
    </script>
  </body>
</html>
`

/** What the core's `./vite` exports, as a project's `vite.config.ts` takes it. */
type TPlugin = (options?: TReplayViteOptions) => Plugin

/** A project with the core installed, and the browser that visits it. */
class Shop extends Context.Service<
  Shop,
  { readonly project: string; readonly plugin: { readonly default: TPlugin; readonly sessionReplay: TPlugin }; readonly browser: Browser }
>()('test/Shop') {
  static readonly layer = Layer.effect(
    Shop,
    Effect.gen(function* () {
      const project = yield* folder
      // Installed as a package manager would: a copy in its node_modules.
      const installed = join(project, 'node_modules', 'effect-session-replay')
      yield* ask(() => mkdir(installed, { recursive: true }))
      yield* Effect.forEach(
        ['src', 'dist', 'package.json'],
        (part) => ask(() => cp(join(CORE, part), join(installed, part), { recursive: true })),
        { concurrency: 3, discard: true },
      )
      yield* Effect.forEach(
        ['effect', 'vite'],
        (name) => ask(() => symlink(join(CORE, 'node_modules', name), join(project, 'node_modules', name))),
        { concurrency: 2, discard: true },
      )
      yield* ask(() => writeFile(join(project, 'index.html'), PAGE))
      yield* ask(() => writeFile(join(project, 'package.json'), '{ "name": "shop", "type": "module", "private": true }'))
      // The file the package's own `exports` name.
      const path = createRequire(join(project, 'index.html')).resolve('effect-session-replay/vite')
      const plugin = yield* ask(() => import(path))

      const engines = yield* Config.option(Config.String('PLAYWRIGHT_BROWSERS_PATH'))
      // Playwright reads where its engines are as it is imported.
      if (Option.isNone(engines) && existsSync(MAC_ENGINES)) vi.stubEnv('PLAYWRIGHT_BROWSERS_PATH', MAC_ENGINES)
      const { chromium } = yield* ask(() => import('playwright-core'))
      const own = yield* Config.option(Config.String('EFFECT_SESSION_REPLAY_CHROMIUM'))
      const browser = yield* Effect.acquireRelease(
        ask(() =>
          chromium.launch({
            ...Option.match(own, { onNone: () => ({}), onSome: (executablePath) => ({ executablePath }) }),
            args: ['--disable-blink-features=AutomationControlled'],
          }),
        ),
        (opened) => ask(() => opened.close()),
      )
      return Shop.of({ project, plugin, browser })
    }),
  )
}

/** The project's dev server, with the core's plugin told `options`: its origin. */
const dev = Effect.fnUntraced(function* (options: TReplayViteOptions) {
  const { project, plugin } = yield* Shop
  const server = yield* Effect.acquireRelease(
    ask(() =>
      createServer({
        root: project,
        configFile: false,
        logLevel: 'silent',
        server: { port: 0, host: '127.0.0.1' },
        plugins: [plugin.sessionReplay(options)],
      }),
    ),
    (opened) => ask(() => opened.close()),
  )
  yield* ask(() => server.listen())
  return server.resolvedUrls?.local[0]?.replace(/\/$/, '') ?? ''
})

/** A window on the project. */
const window_open = Effect.gen(function* () {
  const { browser } = yield* Shop
  return yield* Effect.acquireRelease(
    ask(() => browser.newContext({ viewport: { width: 1000, height: 700 } })),
    (context) => ask(() => context.close()),
  )
})

/**
 * A tab a person opened. Headless Chromium names itself `HeadlessChrome`, which the gate rightly takes for a machine:
 * told it is the Chrome on a Mac, as your browser in dev would be.
 */
const tab_open = Effect.fnUntraced(function* (context: BrowserContext, url: string) {
  const version = '153'
  const page = yield* ask(() => context.newPage())
  const cdp = yield* ask(() => context.newCDPSession(page))
  yield* ask(() =>
    cdp.send('Emulation.setUserAgentOverride', {
      userAgent: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version}.0.0.0 Safari/537.36`,
      userAgentMetadata: {
        brands: [
          { brand: 'Google Chrome', version },
          { brand: 'Chromium', version },
          { brand: 'Not_A Brand', version: '24' },
        ],
        platform: 'macOS',
        platformVersion: '15.0.0',
        architecture: 'arm',
        model: '',
        mobile: false,
      },
    }),
  )
  yield* ask(() => page.goto(url))
  return page
})

/** A tab of the shop's that records, its mouse on the page. */
const visit_begun = Effect.fnUntraced(function* (context: BrowserContext, origin: string) {
  const page = yield* tab_open(context, `${origin}/`)
  yield* ask(() =>
    page.waitForFunction(() => sessionStorage.getItem('effect-session-replay-dom-visit') !== null, undefined, { timeout: 20_000 }),
  )
  yield* ask(() => page.mouse.move(200, 200))
  return page
})

/** Until a chunk is in `kept`, or ten seconds: what was left goes as the page closes, the first chunk on the timer. */
const chunk_kept = (kept: string) =>
  // No folder yet is no chunk yet.
  ask(() => readdir(kept).catch((): Array<string> => [])).pipe(
    Effect.map(Arr.some((name) => name.endsWith('.bin'))),
    Effect.repeat({ until: (there) => there, times: 50, schedule: Schedule.spaced('200 millis') }),
  )

layer(Shop.layer, { excludeTestServices: true, timeout: '60 seconds' })('the Vite plugin', (it) => {
  it.effect(
    'records a page in dev and plays it on /__session-replay/',
    () =>
      Effect.gen(function* () {
        const { project } = yield* Shop
        const origin = yield* dev({ tags: { user: 'ada' } })
        const context = yield* window_open
        const page = yield* visit_begun(context, origin)
        yield* ask(() => page.click('#name'))
        yield* ask(() => page.keyboard.type('Ada'))
        yield* ask(() => page.click('#book'))
        yield* Effect.sleep('300 millis')
        yield* ask(() => page.close({ runBeforeUnload: true }))
        const kept = join(project, '.session-replay')
        yield* chunk_kept(kept)
        const ignored = yield* ask(() => readFile(join(kept, '.gitignore'), 'utf8'))
        assert.include(ignored, '*')

        const watch = yield* tab_open(context, `${origin}/__session-replay/`)
        const row = watch.locator('.row').first()
        yield* ask(() => row.waitFor({ timeout: 20_000 }))
        yield* ask(() => row.click())
        const frame = watch.frameLocator('iframe').first()
        yield* ask(() => frame.locator('h1').waitFor({ timeout: 20_000 }))
        yield* gives(ask(() => frame.locator('h1').textContent()), 'Book a table')
        // What was typed is never in the replay: the field's value is stars.
        const typed = yield* ask(() => frame.locator('#name').inputValue())
        assert.notInclude(typed, 'Ada')
        // The story: the failed request is on the visit's line.
        yield* ask(() => watch.locator('.moment').first().waitFor({ timeout: 10_000 }))
        const story = yield* ask(() => watch.locator('.story').textContent())
        assert.include(story, '/missing-api')
        // The viewer itself was not recorded: one visit only, with its tags, found by them.
        yield* gives(ask(() => watch.locator('.row').count()), 1)
        const said = yield* ask(() => row.textContent())
        assert.include(said, 'user: ada')
        yield* ask(() => watch.locator('.find').fill('nobody'))
        yield* gives(ask(() => row.isHidden()), true)
        yield* ask(() => watch.locator('.find').fill('ada'))
        yield* gives(ask(() => row.isVisible()), true)
        // The open visit is in the address: a link opens it.
        const link = watch.url()
        assert.match(link, /#replay=/)
        const linked = yield* tab_open(context, link)
        yield* ask(() => linked.frameLocator('iframe').first().locator('h1').waitFor({ timeout: 20_000 }))
        // Forget: gone for good, once the person says so.
        watch.on('dialog', (dialog) => void dialog.accept())
        yield* ask(() => watch.locator('.bar .small').click())
        yield* ask(() => watch.locator('.list .empty').waitFor({ timeout: 10_000 }))
        yield* gives(ask(() => watch.locator('.row').count()), 0)
      }),
    90_000,
  )

  it.effect(
    'masks every letter on the page with `mask: body`, and the page still plays',
    () =>
      Effect.gen(function* () {
        const { project } = yield* Shop
        const origin = yield* dev({ mask: 'body', dir: '.session-replay-masked' })
        const context = yield* window_open
        const page = yield* visit_begun(context, origin)
        yield* ask(() => page.click('#book'))
        yield* Effect.sleep('300 millis')
        yield* ask(() => page.close({ runBeforeUnload: true }))
        yield* chunk_kept(join(project, '.session-replay-masked'))
        const watch = yield* tab_open(context, `${origin}/__session-replay/`)
        yield* ask(() => watch.locator('.row').first().click())
        const heading = watch.frameLocator('iframe').first().locator('h1')
        yield* ask(() => heading.waitFor({ timeout: 20_000 }))
        const said = yield* ask(() => heading.textContent())
        assert.strictEqual(said?.length, 'Book a table'.length)
        assert.notInclude(said, 'Book')
      }),
    90_000,
  )

  /** The code in a build's `assets`. */
  const code_in = Effect.fnUntraced(function* (out: string) {
    const assets = yield* ask(() => readdir(join(out, 'assets')))
    const code = yield* Effect.forEach(
      Arr.filter(assets, (name) => name.endsWith('.js')),
      (name) => ask(() => readFile(join(out, 'assets', name), 'utf8')),
      { concurrency: 4 },
    )
    return Arr.join(code, '\n')
  })

  it.effect(
    'adds the recorder to a build only when an endpoint is named',
    () =>
      Effect.gen(function* () {
        const { project, plugin } = yield* Shop
        const built = Effect.fnUntraced(function* (options: TReplayViteOptions) {
          const outDir = join(project, options.endpoint === undefined ? 'dist-bare' : 'dist-recorded')
          yield* ask(() =>
            build({ root: project, configFile: false, logLevel: 'silent', build: { outDir }, plugins: [plugin.default(options)] }),
          )
          return yield* code_in(outDir)
        })
        const bare = yield* built({})
        assert.notInclude(bare, 'effect-session-replay-dom-visit')
        const recorded = yield* built({ endpoint: '/api' })
        assert.include(recorded, '/api')
        assert.include(recorded, 'effect-session-replay-dom-visit')
      }),
    90_000,
  )

  it.effect(
    'is told in a vite.config.ts, by its default or its name, with its bucket and its options\u2019 type',
    () =>
      Effect.gen(function* () {
        const { project } = yield* Shop
        yield* ask(() =>
          writeFile(
            join(project, 'vite.config.ts'),
            `import { defineConfig } from 'vite'
import replay, { folder_bucket, sessionReplay, type TReplayViteOptions } from 'effect-session-replay/vite'

const options: TReplayViteOptions = { endpoint: '/told-in-config' }
if (replay !== sessionReplay || typeof folder_bucket !== 'function') throw new Error('not what ./vite exports')
export default defineConfig({ plugins: [replay(options)] })
`,
          ),
        )
        const outDir = join(project, 'dist-config')
        yield* ask(() => build({ root: project, logLevel: 'silent', build: { outDir } }))
        const code = yield* code_in(outDir)
        assert.include(code, '/told-in-config')
      }),
    90_000,
  )

  it.effect(
    'serves the routes from plain Node, with no bundler',
    () =>
      Effect.gen(function* () {
        const { project } = yield* Shop
        yield* ask(() =>
          writeFile(
            join(project, 'server.mjs'),
      `import { folder_bucket, middleware } from 'effect-session-replay/node'
const routes = middleware({ bucket: folder_bucket('./kept'), watch: () => true })
const started = Date.now() - 60_000
const arity = routes.length // Express takes four for an error handler: three is plain middleware
const http = await import('node:http')
const server = http.createServer(routes).listen(0, async () => {
  const base = 'http://127.0.0.1:' + server.address().port + '/api'
  const head = JSON.stringify({ started, last: started + 1000, pages: ['/'], opened: 1, events: 1, bytes: 4, width: 800, height: 600, signed_in: false, referrer: '' })
  const put = await fetch(base + '/replay/${'c'.repeat(32)}/0', { method: 'POST', headers: { '${HEAD_HEADER}': head }, body: new Uint8Array([31, 139, 8, 0]) })
  const list = await (await fetch(base + '/admin/replays')).json()
  const other = await fetch('http://127.0.0.1:' + server.address().port + '/elsewhere')
  console.log(JSON.stringify({ put: put.status, listed: list.replays.length, other: other.status, arity }))
  server.close()
})
`,
          ),
        )
        const { stdout } = yield* ask(() => promisify(execFile)(process.execPath, ['server.mjs'], { cwd: project }))
        yield* gives(json_in(stdout), { put: 204, listed: 1, other: 404, arity: 3 })
      }),
    30_000,
  )
})
