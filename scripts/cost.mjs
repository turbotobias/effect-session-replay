#!/usr/bin/env node
/**
 * What each way in costs, measured as the README states it (every example there carries these
 * numbers):
 *
 *   node scripts/cost.mjs [--runs 5] [--json cost.json]
 *   node scripts/cost.mjs --payload   only the sizes, in seconds
 *
 * - **Payload**: each tab example bundled as an app would (esbuild, minified, gzipped, split): what
 *   loads with the page and what loads only once a tab is recorded; for Effect apps, what it adds
 *   to an app that already runs Effect.
 * - **The tab** (Chromium, a mid phone's CPU: 4× slower): main-thread time at start, then over one
 *   scripted minute of use (taps, scrolls, requests that fail and are slow, a script error),
 *   against the same page recording nothing; the heap after it; what was uploaded.
 * - **The viewer**: its start, the heap with a visit open, the main thread while it plays.
 * - **The server** (Node, one process each): start and heap for the handler and the middleware,
 *   and CPU per chunk kept, over the chunks the tab sent.
 * - **The Vite plugin**: the dev server's first page with it and without.
 *
 * GPU: none anywhere. The recorder draws nothing; the viewer draws the page as DOM, scaled by one
 * CSS transform.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

import { build } from 'esbuild'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const RUNS = Number(arg('--runs', '5'))
const OUT = arg('--json', null)
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
const kb = (bytes) => Math.round(bytes / 100) / 10
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const log = (line) => process.stderr.write(`${line}\n`)

/* ── Payload ─────────────────────────────────────────────────────────────── */

/** An app that already runs Effect: the base the Effect examples are measured over. */
const EFFECT_APP = `import { Effect, Layer, Schema } from 'effect'
const Booking = Schema.Struct({ name: Schema.String, seats: Schema.Number })
export const app = Effect.gen(function* () {
  const booking = yield* Schema.decodeUnknownEffect(Booking)({ name: 'Ada', seats: 2 })
  yield* Effect.log(booking)
}).pipe(Effect.provide(Layer.empty))
Effect.runFork(app)
`
const TABS = {
  record: `import { record } from './src/browser/index.ts'\nrecord()\n`,
  record_marks: `import { record_marks } from './src/browser/index.ts'\nrecord_marks()\n`,
  effect_app: EFFECT_APP,
  recording: `${EFFECT_APP}import { recording } from './src/browser/index.ts'\nEffect.runFork(recording({}))\n`,
  viewer: `import { viewer } from './src/viewer/index.ts'\nviewer(document.body)\n`,
  effect_viewer: `${EFFECT_APP}import { viewer } from './src/viewer/index.ts'\nviewer(document.body)\n`,
}

/** One entry built as an app would: every file, and which load with the page. */
const bundle = async (contents, options = {}) => {
  const out = await build({
    stdin: { contents, resolveDir: ROOT, sourcefile: 'app.ts', loader: 'ts' },
    bundle: true,
    minify: true,
    splitting: true,
    write: false,
    metafile: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    outdir: '/app',
    entryNames: 'app',
    logLevel: 'silent',
    ...options,
  })
  const files = Object.fromEntries(out.outputFiles.map((file) => [`/${basename(file.path)}`, file.contents]))
  const outputs = out.metafile.outputs
  const entry = Object.keys(outputs).find((path) => outputs[path].entryPoint !== undefined)
  /** What loads with `path`, and with `asked`, what it asks for later too: a file nothing asks for (esbuild writes one for an entry point left out) loads never. */
  const loaded_with = (path, asked, seen = new Set()) => {
    if (seen.has(path)) return seen
    seen.add(path)
    for (const imported of outputs[path].imports) if (!imported.external && (asked || imported.kind === 'import-statement')) loaded_with(imported.path, asked, seen)
    return seen
  }
  const at_start = loaded_with(entry, false)
  const gz = (paths) => paths.reduce((sum, path) => sum + gzipSync(files[`/${basename(path)}`]).length, 0)
  /** What records canvases is its own file, for a page that names one: weighed apart. */
  const is_canvas = (path) => outputs[path].entryPoint?.endsWith('src/canvas/take.ts') === true
  const asked = [...loaded_with(entry, true)]
  const all = asked.filter((path) => !is_canvas(path))
  return { files, start: gz([...at_start]), later: gz(all.filter((path) => !at_start.has(path))), all: gz(all), canvas: gz(asked.filter(is_canvas)) }
}

log('payload…')
const built = {}
for (const [name, contents] of Object.entries(TABS)) built[name] = await bundle(contents)
const worker = await bundle(
  `import { handler } from './src/handler/index.ts'\nconst replay = handler({ bucket: globalThis.REPLAYS, watch: () => false })\nexport default { fetch: (request) => replay(request) }\n`,
  { platform: 'neutral', conditions: ['workerd', 'worker', 'browser'], mainFields: ['module', 'main'], splitting: false },
)
const payload = {
  record: { start: kb(built.record.start), later: kb(built.record.later) },
  canvas: kb(built.record.canvas),
  record_marks: { start: kb(built.record_marks.start), later: kb(built.record_marks.later) },
  recording: {
    start: kb(built.recording.start - built.effect_app.start),
    later: kb(built.recording.later),
    effect_app: kb(built.effect_app.all),
  },
  viewer: { all: kb(built.viewer.all), over_effect: kb(built.effect_viewer.all - built.effect_app.all) },
  worker: kb(worker.all),
}
if (args.includes('--payload')) {
  console.log(JSON.stringify(payload, null, 2))
  process.exit(0)
}

/* ── The tab and the viewer, in Chromium ─────────────────────────────────── */

const MAC_ENGINES = join(homedir(), '.cache', 'pace', 'playwright')
if (process.env.PLAYWRIGHT_BROWSERS_PATH === undefined && existsSync(MAC_ENGINES)) process.env.PLAYWRIGHT_BROWSERS_PATH = MAC_ENGINES
const { chromium } = await import('playwright-core')
const { handler, memory_bucket } = await import('../dist/handler.js')

const ORIGIN = 'https://app.test'
const PAGE = (script) => `<!doctype html><html><head><meta charset="utf-8"><title>Shop</title></head><body>
<h1>Book a table</h1>
<label>Name <input id="name"></label>
<button id="live" style="padding:20px">Book</button>
<button id="dead" style="padding:20px">Does nothing</button>
<div id="out"></div>
${Array.from({ length: 120 }, (_, at) => `<p>Paragraph ${at}: a few words of the page, as a guest reads them.</p>`).join('')}
<script>document.getElementById('live').addEventListener('click', () => {
  window.n = (window.n || 0) + 1; document.getElementById('out').textContent = 'Booked ' + window.n })</script>
${script === null ? '' : '<script type="module" src="/app.js"></script>'}
</body></html>`

/** What a person's browser says it is: the gate records people, never a headless browser. */
const as_a_person = async (cdp) => {
  const version = '153'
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

const metrics = async (cdp) => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value]))
const heap_mb = async (cdp) => {
  await cdp.send('HeapProfiler.collectGarbage')
  return (await metrics(cdp)).JSHeapUsedSize / 1e6
}

/** One minute of a person using the page. */
const use = async (page) => {
  const started = Date.now()
  const at = async (selector) => {
    const box = await page.locator(selector).boundingBox()
    return [box.x + box.width / 2, box.y + box.height / 2]
  }
  await page.click('#name')
  await page.keyboard.type('Ada Lovelace', { delay: 40 })
  for (let i = 0; Date.now() - started < 60_000; i += 1) {
    await page.mouse.move(50 + ((i * 37) % 300), 100 + ((i * 53) % 500), { steps: 6 })
    await page.mouse.click(...(await at('#live')))
    if (i % 5 === 0) await page.mouse.click(...(await at('#dead')))
    if (i % 3 === 0) await page.evaluate(() => fetch('/shop/ok').then((r) => r.text()))
    if (i % 10 === 0) await page.evaluate(() => fetch('/shop/fail').then((r) => r.text()))
    if (i % 4 === 0) await page.mouse.wheel(0, i % 8 === 0 ? 400 : -400)
    if (i === 12) await page.evaluate(() => setTimeout(() => { throw new Error('a script error') }))
    await pause(400)
  }
}

const bucket = memory_bucket()
const replay = handler({ bucket, watch: () => true })
const chunks = []

const serve = async (context, files, keep) => {
  await context.route(`${ORIGIN}/**`, async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/') return route.fulfill({ status: 200, contentType: 'text/html', body: PAGE(files) })
    if (path === '/shop/fail') return route.fulfill({ status: 500, body: 'no' })
    if (path.startsWith('/shop/')) return route.fulfill({ status: 200, body: 'ok' })
    const file = files?.[path]
    if (file !== undefined) return route.fulfill({ status: 200, contentType: 'text/javascript', body: Buffer.from(file) })
    if (path.startsWith('/api/')) {
      const body = request.postDataBuffer()
      if (keep && body !== null) chunks.push({ url: request.url(), headers: request.headers(), body: body.toString('base64') })
      const answer = await replay(
        new Request(request.url(), { method: request.method(), headers: request.headers(), body: body ?? undefined }),
      )
      if (answer === undefined) return route.fulfill({ status: 404 })
      return route.fulfill({ status: answer.status, headers: Object.fromEntries(answer.headers), body: Buffer.from(await answer.arrayBuffer()) })
    }
    return route.fulfill({ status: 404 })
  })
}

const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] })

/** One visit: with the recorder (`files`) or recording nothing (`null`). */
const tab_once = async (files) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  await as_a_person(cdp)
  let sent = 0
  let requests = 0
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/')) {
      requests += 1
      sent += request.postDataBuffer()?.length ?? 0
    }
  })
  await serve(context, files, files !== null)
  await cdp.send('Performance.enable')
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await page.goto(`${ORIGIN}/`)
  if (files !== null)
    await page.waitForFunction(() => Object.keys(sessionStorage).some((key) => key.startsWith('effect-session-replay')), undefined, { timeout: 20_000 })
  const recording_at = await page.evaluate(() => performance.now())
  await pause(2_000)
  const boot = await metrics(cdp)
  await use(page)
  await pause(3_000)
  const end = await metrics(cdp)
  const heap = await heap_mb(cdp)
  await page.close({ runBeforeUnload: true })
  await pause(300)
  await context.close()
  return {
    recording_at,
    boot_script: boot.ScriptDuration * 1000,
    use_script: (end.ScriptDuration - boot.ScriptDuration) * 1000,
    use_task: (end.TaskDuration - boot.TaskDuration) * 1000,
    heap,
    sent,
    requests,
  }
}

const files_of = (made) => Object.fromEntries(Object.entries(made.files).map(([path, contents]) => [path, contents]))
const recorder_files = files_of(built.record)
const tab_runs = { none: [], record: [] }
for (let run = 0; run < RUNS; run += 1) {
  log(`tab, run ${run + 1}/${RUNS}…`)
  tab_runs.none.push(await tab_once(null))
  tab_runs.record.push(await tab_once(recorder_files))
}
const at = (which, key) => median(tab_runs[which].map((run) => run[key]))
const tab = {
  boot_ms: Math.round(at('record', 'boot_script') - at('none', 'boot_script')),
  recording_after_ms: Math.round(at('record', 'recording_at')),
  cpu_ms_per_min: Math.round(at('record', 'use_script') - at('none', 'use_script')),
  task_ms_per_min: Math.round(at('record', 'use_task') - at('none', 'use_task')),
  heap_mb: Math.round((at('record', 'heap') - at('none', 'heap')) * 10) / 10,
  upload_kb_per_min: kb(at('record', 'sent')),
  requests_per_min: at('record', 'requests'),
}

/** The viewer: its list, then one visit open and playing. */
const viewer_once = async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  const files = files_of(await bundle(`import { viewer } from './src/viewer/index.ts'\nviewer(document.body, { endpoint: '/api', link: false })\n`))
  await serve(context, files, false)
  await context.route(`${ORIGIN}/`, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><body style="margin:0;height:100vh"><script type="module" src="/app.js"></script>' }),
  )
  await cdp.send('Performance.enable')
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  const heap_before = await (async () => {
    await page.goto('about:blank')
    return heap_mb(cdp)
  })()
  await page.goto(`${ORIGIN}/`)
  await page.locator('.row').first().waitFor({ timeout: 20_000 })
  const listed = await metrics(cdp)
  const listed_at = await page.evaluate(() => performance.now())
  await page.locator('.row').first().click()
  await page.locator('.play').waitFor({ timeout: 20_000 })
  await pause(1_500)
  const opened = await metrics(cdp)
  await pause(10_000)
  const played = await metrics(cdp)
  const heap = await heap_mb(cdp)
  await context.close()
  return {
    listed_at,
    start_script: listed.ScriptDuration * 1000,
    open_script: (opened.ScriptDuration - listed.ScriptDuration) * 1000,
    play_script_per_s: ((played.ScriptDuration - opened.ScriptDuration) * 1000) / 10,
    heap: heap - heap_before,
  }
}
const viewer_runs = []
for (let run = 0; run < Math.min(RUNS, 3); run += 1) {
  log(`viewer, run ${run + 1}…`)
  viewer_runs.push(await viewer_once())
}
const v = (key) => median(viewer_runs.map((run) => run[key]))
const viewer_cost = {
  start_ms: Math.round(v('start_script')),
  listed_after_ms: Math.round(v('listed_at')),
  open_ms: Math.round(v('open_script')),
  play_ms_per_s: Math.round(v('play_script_per_s') * 10) / 10,
  heap_mb: Math.round(v('heap') * 10) / 10,
}

/* ── The Vite plugin's dev server ────────────────────────────────────────── */

const project = mkdtempSync(join(tmpdir(), 'session-replay-cost-'))
mkdirSync(join(project, 'node_modules'))
for (const [name, target] of [
  ['effect-session-replay', ROOT],
  ['effect', join(ROOT, 'node_modules', 'effect')],
  ['vite', join(ROOT, 'node_modules', 'vite')],
])
  symlinkSync(target, join(project, 'node_modules', name))
writeFileSync(join(project, 'index.html'), PAGE(null))
const { createServer } = await import('vite')
const { sessionReplay } = await import('../dist/vite.js')
const dev_once = async (plugins) => {
  rmSync(join(project, 'node_modules', '.vite'), { recursive: true, force: true })
  rmSync(join(project, '.session-replay'), { recursive: true, force: true })
  const started = performance.now()
  const server = await createServer({ root: project, configFile: false, logLevel: 'silent', plugins, server: { port: 0 } })
  await server.listen()
  const origin = server.resolvedUrls.local[0]
  const context = await browser.newContext()
  const page = await context.newPage()
  await as_a_person(await context.newCDPSession(page))
  await page.goto(origin)
  if (plugins.length > 0)
    await page.waitForFunction(() => Object.keys(sessionStorage).some((key) => key.startsWith('effect-session-replay')), undefined, { timeout: 60_000 })
  const ready = performance.now() - started
  await context.close()
  await server.close()
  return ready
}
const dev = { none: [], plugin: [] }
for (let run = 0; run < Math.min(RUNS, 3); run += 1) {
  log(`vite dev, run ${run + 1}…`)
  dev.none.push(await dev_once([]))
  dev.plugin.push(await dev_once([sessionReplay()]))
}
await browser.close()
rmSync(project, { recursive: true, force: true })
const vite = { first_page_ms: Math.round(median(dev.plugin) - median(dev.none)) }

/* ── The server, in Node ─────────────────────────────────────────────────── */

const kept = join(mkdtempSync(join(tmpdir(), 'session-replay-chunks-')), 'chunks.json')
writeFileSync(kept, JSON.stringify(chunks))
/** One fresh process: start, heap, and CPU for every chunk the tabs sent, 20 times over. */
const SERVER = (way) => `
const chunks = JSON.parse(require('node:fs').readFileSync(${JSON.stringify(kept)}, 'utf8'))
const gc = () => { globalThis.gc(); globalThis.gc() }
gc()
const heap0 = process.memoryUsage().heapUsed
const t0 = performance.now()
const { handler, memory_bucket } = await import(${JSON.stringify(join(ROOT, 'dist', 'handler.js'))})
const { middleware, folder_bucket } = await import(${JSON.stringify(join(ROOT, 'dist', 'node.js'))})
const dir = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'session-replay-folder-'))
let send
if (${JSON.stringify(way)} === 'handler') {
  const replay = handler({ bucket: memory_bucket() })
  send = (request) => replay(request)
} else {
  const routes = middleware({ bucket: folder_bucket(dir) })
  const http = require('node:http')
  const server = http.createServer((req, res) => routes(req, res))
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  const port = server.address().port
  send = (request) => fetch(request.url.replace(/^https?:\\/\\/[^/]+/, 'http://127.0.0.1:' + port), { method: 'POST', headers: request.headers, body: request.body, duplex: 'half' })
  globalThis.close = () => server.close()
}
const boot = performance.now() - t0
gc()
const heap = process.memoryUsage().heapUsed - heap0
let n = 0
const cpu0 = process.cpuUsage()
for (let round = 0; round < 20; round += 1) {
  const ids = new Map()
  for (const chunk of chunks) {
    const url = chunk.url.replace(/\\/replay\\/([^/]+)\\//, (_, id) => {
      if (!ids.has(id)) ids.set(id, crypto.randomUUID().replaceAll('-', ''))
      return '/replay/' + ids.get(id) + '/'
    })
    const answer = await send(new Request(url, { method: 'POST', headers: chunk.headers, body: Buffer.from(chunk.body, 'base64') }))
    if (answer.status >= 400) throw new Error('chunk refused: ' + answer.status + ' ' + (await answer.text()))
    n += 1
  }
}
const cpu = process.cpuUsage(cpu0)
globalThis.close?.()
require('node:fs').rmSync(dir, { recursive: true, force: true })
console.log(JSON.stringify({ boot, heap, per_chunk: (cpu.user + cpu.system) / 1000 / n }))
`
const server_once = (way) =>
  JSON.parse(
    execFileSync(process.execPath, ['--expose-gc', '--input-type=module', '-e', `import { createRequire } from 'node:module'\nconst require = createRequire(${JSON.stringify(join(ROOT, 'package.json'))})\n${SERVER(way)}`], {
      cwd: ROOT,
      encoding: 'utf8',
    }),
  )
const server = {}
for (const way of ['handler', 'middleware']) {
  log(`${way}…`)
  const runs = Array.from({ length: Math.min(RUNS, 3) }, () => server_once(way))
  server[way] = {
    boot_ms: Math.round(median(runs.map((run) => run.boot))),
    heap_mb: Math.round(median(runs.map((run) => run.heap)) / 1e5) / 10,
    cpu_ms_per_chunk: Math.round(median(runs.map((run) => run.per_chunk)) * 100) / 100,
  }
}
rmSync(dirname(kept), { recursive: true, force: true })

const result = {
  measured: new Date().toISOString().slice(0, 10),
  runs: RUNS,
  cpu: 'tab and viewer at 4× slower CPU (a mid phone); server and dev on this machine',
  machine: `${process.platform} ${process.arch}, Node ${process.versions.node}`,
  chunks: chunks.length / RUNS,
  payload,
  tab,
  viewer: viewer_cost,
  vite,
  server,
}
if (OUT !== null) writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`)
console.log(JSON.stringify(result, null, 2))
