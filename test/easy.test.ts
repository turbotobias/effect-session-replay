/**
 * The one-line ways in (v0.7.0): `handler` as a plain `fetch` handler, and the Vite plugin end to
 * end — a real Vite dev server over a project with the core installed in its `node_modules`, a page
 * recorded in Chromium, and the visit played back on `/__session-replay/`. Then a build: the recorder is
 * in it only when an `endpoint` is named.
 *
 * Chromium as `play.test.ts` finds it. It runs without automation's flag, so the gate takes it for
 * a person's browser, as it would take yours in dev.
 */
import { execFile } from 'node:child_process'
import { cp, mkdtemp, readdir, readFile, rm, symlink, writeFile, mkdir } from 'node:fs/promises'
import { promisify } from 'node:util'
import { existsSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Browser, Page } from 'playwright-core'
import { afterAll, assert, beforeAll, describe, it } from 'vitest'

import { HEAD_HEADER, head_header, type TReplayHead } from '../src/domain/shape'
import { handler, memory_bucket } from '../src/handler'

const HERE = dirname(fileURLToPath(import.meta.url))
const CORE = join(HERE, '..')
const ID = 'b'.repeat(32)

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

const chunk = (base: string, started: number) =>
  new Request(`http://app.test${base}/replay/${ID}/0`, {
    method: 'POST',
    headers: { [HEAD_HEADER]: head_header(head(started)) },
    body: new Uint8Array([31, 139, 8, 0]),
  })

describe('handler', () => {
  it('keeps what a tab sends, and lets only whom `watch` says list it', async () => {
    const replay = handler({ bucket: memory_bucket(), watch: (request) => request.headers.get('x-key') === 'k' })
    assert.strictEqual((await replay(chunk('/api', Date.now() - 60_000)))?.status, 204)
    assert.strictEqual((await replay(new Request('http://app.test/api/admin/replays')))?.status, 403)
    const listed = await replay(new Request('http://app.test/api/admin/replays', { headers: { 'x-key': 'k' } }))
    assert.isDefined(listed)
    assert.strictEqual(listed.status, 200)
    const { replays } = (await listed.json()) as { replays: ReadonlyArray<{ name: string }> }
    assert.lengthOf(replays, 1)
    assert.isTrue(replays[0]?.name.endsWith(ID))
  })

  it('lets nobody watch when no `watch` is given', async () => {
    const replay = handler({ bucket: memory_bucket() })
    assert.strictEqual((await replay(new Request('http://app.test/api/admin/replays')))?.status, 403)
  })

  it('answers only its own routes, under its endpoint', async () => {
    const replay = handler({ bucket: memory_bucket(), endpoint: '/r', watch: () => true })
    assert.isUndefined(await replay(new Request('http://app.test/api/admin/replays')))
    assert.isUndefined(await replay(new Request('http://app.test/')))
    assert.strictEqual((await replay(chunk('/r', Date.now() - 60_000)))?.status, 204)
    assert.strictEqual((await replay(new Request('http://app.test/r/admin/replays')))?.status, 200)
  })

  it('refuses an address `admits` turns away, and a `watch` that throws is a no', async () => {
    const replay = handler({
      bucket: memory_bucket(),
      admits: () => false,
      watch: () => {
        throw new Error('sign-in down')
      },
    })
    assert.notStrictEqual((await replay(chunk('/api', Date.now() - 60_000)))?.status, 204)
    assert.strictEqual((await replay(new Request('http://app.test/api/admin/replays')))?.status, 403)
  })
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

let browser: Browser
let project = ''

/**
 * Headless Chromium names itself `HeadlessChrome`, which the gate rightly takes for a machine:
 * told it is the Chrome on a Mac, as your browser in dev would be.
 */
const as_a_person = async (page: Page) => {
  const version = '153'
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setUserAgentOverride', {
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
  })
}

beforeAll(async () => {
  // A project with the core installed as a package manager would: a copy in its node_modules.
  project = await mkdtemp(join(tmpdir(), 'effect-session-replay-vite-'))
  const installed = join(project, 'node_modules', 'effect-session-replay')
  await mkdir(installed, { recursive: true })
  await cp(join(CORE, 'src'), join(installed, 'src'), { recursive: true })
  await cp(join(CORE, 'dist'), join(installed, 'dist'), { recursive: true })
  await cp(join(CORE, 'package.json'), join(installed, 'package.json'))
  await symlink(join(CORE, 'node_modules', 'effect'), join(project, 'node_modules', 'effect'))
  await writeFile(join(project, 'index.html'), PAGE)
  await writeFile(join(project, 'package.json'), '{ "name": "shop", "type": "module", "private": true }')
  if (process.env['PLAYWRIGHT_BROWSERS_PATH'] === undefined && existsSync(MAC_ENGINES)) process.env['PLAYWRIGHT_BROWSERS_PATH'] = MAC_ENGINES
  const executablePath = process.env['EFFECT_SESSION_REPLAY_CHROMIUM']
  const { chromium } = await import('playwright-core')
  browser = await chromium.launch({
    ...(executablePath === undefined ? {} : { executablePath }),
    args: ['--disable-blink-features=AutomationControlled'],
  })
}, 60_000)

afterAll(async () => {
  await browser?.close()
  if (project !== '') await rm(project, { recursive: true, force: true })
})

describe('the Vite plugin', () => {
  it('records a page in dev and plays it on /__session-replay/', async () => {
    const { createServer } = await import('vite')
    const { sessionReplay: replay } = (await import(join(project, 'node_modules', 'effect-session-replay', 'src', 'vite', 'index.js'))) as {
      sessionReplay: (options?: object) => import('vite').Plugin
    }
    const server = await createServer({
      root: project,
      configFile: false,
      logLevel: 'silent',
      server: { port: 0, host: '127.0.0.1' },
      plugins: [replay({ tags: { user: 'ada' } })],
    })
    await server.listen()
    const origin = server.resolvedUrls?.local[0]?.replace(/\/$/, '') ?? ''
    try {
      const context = await browser.newContext({ viewport: { width: 1000, height: 700 } })
      const page = await context.newPage()
      await as_a_person(page)
      await page.goto(`${origin}/`)
      await page.waitForFunction(() => sessionStorage.getItem('effect-session-replay-dom-visit') !== null, undefined, { timeout: 20_000 })
      await page.mouse.move(200, 200)
      await page.click('#name')
      await page.keyboard.type('Ada')
      await page.click('#book')
      await page.waitForTimeout(300)
      await page.close({ runBeforeUnload: true })
      // What was left goes as the page closes; the first chunk went on the timer.
      const kept = join(project, '.session-replay')
      for (let tries = 0; tries < 50 && !(await readdir(kept).catch(() => [] as string[])).some((name) => name.endsWith('.bin')); tries++) {
        await new Promise((done) => setTimeout(done, 200))
      }
      assert.include(await readFile(join(kept, '.gitignore'), 'utf8'), '*')

      const watch = await context.newPage()
      await as_a_person(watch)
      await watch.goto(`${origin}/__session-replay/`)
      const row = watch.locator('.row').first()
      await row.waitFor({ timeout: 20_000 })
      await row.click()
      const frame = watch.frameLocator('iframe').first()
      await frame.locator('h1').waitFor({ timeout: 20_000 })
      assert.strictEqual(await frame.locator('h1').textContent(), 'Book a table')
      // What was typed is never in the replay: the field's value is stars.
      assert.notInclude(await frame.locator('#name').inputValue(), 'Ada')
      // The story: the failed request is on the visit's line.
      await watch.locator('.moment').first().waitFor({ timeout: 10_000 })
      assert.include(await watch.locator('.story').textContent(), '/missing-api')
      // The viewer itself was not recorded: one visit only, with its tags, found by them.
      assert.strictEqual(await watch.locator('.row').count(), 1)
      assert.include(await row.textContent(), 'user: ada')
      await watch.locator('.find').fill('nobody')
      assert.isTrue(await row.isHidden())
      await watch.locator('.find').fill('ada')
      assert.isTrue(await row.isVisible())
      // The open visit is in the address: a link opens it.
      const link = watch.url()
      assert.match(link, /#replay=/)
      const linked = await context.newPage()
      await as_a_person(linked)
      await linked.goto(link)
      await linked.frameLocator('iframe').first().locator('h1').waitFor({ timeout: 20_000 })
      // Forget: gone for good, once the person says so.
      watch.on('dialog', (dialog) => void dialog.accept())
      await watch.locator('.bar .small').click()
      await watch.locator('.list .empty').waitFor({ timeout: 10_000 })
      assert.strictEqual(await watch.locator('.row').count(), 0)
      await context.close()
    } finally {
      await server.close()
    }
  }, 90_000)

  it('masks every letter on the page with `mask: body`, and the page still plays', async () => {
    const { createServer } = await import('vite')
    const { default: replay } = (await import(join(project, 'node_modules', 'effect-session-replay', 'src', 'vite', 'index.js'))) as {
      default: (options?: object) => import('vite').Plugin
    }
    const server = await createServer({
      root: project,
      configFile: false,
      logLevel: 'silent',
      server: { port: 0, host: '127.0.0.1' },
      plugins: [replay({ mask: 'body', dir: '.session-replay-masked' })],
    })
    await server.listen()
    const origin = server.resolvedUrls?.local[0]?.replace(/\/$/, '') ?? ''
    try {
      const context = await browser.newContext({ viewport: { width: 1000, height: 700 } })
      const page = await context.newPage()
      await as_a_person(page)
      await page.goto(`${origin}/`)
      await page.waitForFunction(() => sessionStorage.getItem('effect-session-replay-dom-visit') !== null, undefined, { timeout: 20_000 })
      await page.mouse.move(200, 200)
      await page.click('#book')
      await page.waitForTimeout(300)
      await page.close({ runBeforeUnload: true })
      const kept = join(project, '.session-replay-masked')
      for (let tries = 0; tries < 50 && !(await readdir(kept).catch(() => [] as string[])).some((name) => name.endsWith('.bin')); tries++) {
        await new Promise((done) => setTimeout(done, 200))
      }
      const watch = await context.newPage()
      await as_a_person(watch)
      await watch.goto(`${origin}/__session-replay/`)
      await watch.locator('.row').first().click()
      const heading = watch.frameLocator('iframe').first().locator('h1')
      await heading.waitFor({ timeout: 20_000 })
      const said = (await heading.textContent()) ?? ''
      assert.strictEqual(said.length, 'Book a table'.length)
      assert.notInclude(said, 'Book')
      await context.close()
    } finally {
      await server.close()
    }
  }, 90_000)

  it('adds the recorder to a build only when an endpoint is named', async () => {
    const { build } = await import('vite')
    const { default: replay } = (await import(join(project, 'node_modules', 'effect-session-replay', 'src', 'vite', 'index.js'))) as {
      default: (options?: object) => import('vite').Plugin
    }
    const built = async (options: object) => {
      const out = join(project, `dist-${Object.keys(options).length}`)
      await build({ root: project, configFile: false, logLevel: 'silent', build: { outDir: out }, plugins: [replay(options)] })
      const assets = await readdir(join(out, 'assets'))
      const code = await Promise.all(assets.filter((name) => name.endsWith('.js')).map((name) => readFile(join(out, 'assets', name), 'utf8')))
      return code.join('\n')
    }
    assert.notInclude(await built({}), 'effect-session-replay-dom-visit')
    const recorded = await built({ endpoint: '/api' })
    assert.include(recorded, '/api')
    assert.include(recorded, 'effect-session-replay-dom-visit')
  }, 90_000)

  it('serves the routes from plain Node, with no bundler', async () => {
    await writeFile(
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
    )
    const { stdout } = await promisify(execFile)(process.execPath, ['server.mjs'], { cwd: project })
    assert.deepStrictEqual(JSON.parse(stdout), { put: 204, listed: 1, other: 404, arity: 3 })
  }, 30_000)
})
