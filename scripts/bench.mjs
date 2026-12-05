#!/usr/bin/env node
/**
 * What recording costs a guest's tab: each recorder's chunk as a product bundles it (bytes, minified
 * and gzipped, alone and beside the effect, @effect/ui and rrweb a page already carries), and the
 * script time it adds to one scripted visit in Chromium at a 4× slower CPU — moves, taps, a page that
 * reacts and a part that does not, quick taps on one spot, requests that land, fail and are slow, a
 * script error — against the same visit recording nothing. The median of `--runs` (5) each.
 *
 *   node scripts/bench.mjs [--runs 5] [--json out.json] [--base ../replay-core]
 *
 * With `--base`, another checkout of the core (the release before) is measured the same way, its
 * runs interleaved with this one's, so a busy machine's drift falls on both alike.
 *
 * Chromium: Playwright's own engine for this version, from PLAYWRIGHT_BROWSERS_PATH or
 * ~/.cache/pace/playwright (as test/play.test.ts).
 */
import { build } from 'esbuild'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const arg = (name, fallback) => {
  const at = args.indexOf(name)
  return at === -1 ? fallback : args[at + 1]
}
const RUNS = Number(arg('--runs', '5'))
const OUT = arg('--json', null)
const BASE = arg('--base', null)

/* ── Bytes ───────────────────────────────────────────────────────────────── */

const bytes_of = async (entry, external, root = ROOT) => {
  const out = await build({
    entryPoints: [join(root, entry)],
    bundle: true,
    minify: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    logLevel: 'silent',
    external,
  })
  const text = out.outputFiles[0]?.text ?? ''
  return { min: text.length, gz: gzipSync(text).length }
}

const SHARED = ['effect', 'effect/*', '@effect/ui', '@effect/ui/*', '@rrweb/record']
const ENTRIES = {
  'record-dom': 'src/record-dom/index.ts',
  'record-marks': 'src/record-marks/index.ts',
  record: 'src/record/index.ts',
  gate: 'src/gate/index.ts',
}
const bytes_at = async (root) => {
  const bytes = {}
  for (const [name, entry] of Object.entries(ENTRIES)) {
    bytes[name] = {
      whole: await bytes_of(entry, name === 'record' ? ['@effect/ui', '@effect/ui/*'] : [], root),
      own: await bytes_of(entry, SHARED, root),
    }
  }
  for (const extra of ['src/say/index.ts', 'src/story/index.ts'])
    if (existsSync(join(root, extra))) bytes[extra.split('/')[1]] = { own: await bytes_of(extra, SHARED, root) }
  return bytes
}
const ROOTS = BASE === null ? { here: ROOT } : { base: BASE, here: ROOT }
const bytes = {}
for (const [label, root] of Object.entries(ROOTS)) bytes[label] = await bytes_at(root)

/* ── Script time ─────────────────────────────────────────────────────────── */

const MAC_ENGINES = join(homedir(), '.cache', 'pace', 'playwright')
if (process.env.PLAYWRIGHT_BROWSERS_PATH === undefined && existsSync(MAC_ENGINES)) process.env.PLAYWRIGHT_BROWSERS_PATH = MAC_ENGINES
const { chromium } = await import('playwright-core')

// The bench's page is this checkout's, built over each root's source.
const page_of = async (root) =>
  (
    await build({
      // From the root's `src`, which every checkout has: `../src/x` is `./x` there.
      stdin: {
        contents: readFileSync(join(ROOT, 'bench', 'page.ts'), 'utf8').replaceAll("'../src/", "'./"),
        resolveDir: join(root, 'src'),
        sourcefile: 'page.ts',
        loader: 'ts',
      },
      bundle: true,
      write: false,
      format: 'iife',
      platform: 'browser',
      target: 'es2022',
      logLevel: 'silent',
      nodePaths: [join(ROOT, 'node_modules')],
    })
  ).outputFiles[0].text
const scripts = {}
for (const [label, root] of Object.entries(ROOTS)) scripts[label] = await page_of(root)

const ORIGIN = 'https://bench.test'
const PARAGRAPHS = Array.from({ length: 120 }, (_, at) => `<p>Paragraph ${at}: a few words of the page, as a guest reads them.</p>`).join('')
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Bench</title></head><body>
<h1>Bench</h1>
<button id="live" style="padding:20px">Live</button>
<button id="dead" style="padding:20px">Does nothing</button>
<div id="out"></div>
${PARAGRAPHS}
<script>
document.getElementById('live').addEventListener('click', () => {
  window.n = (window.n || 0) + 1
  document.getElementById('out').textContent = 'pressed ' + window.n
})
</script>
</body></html>`

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** One scripted visit: the same for every recorder. */
const visit = async (page) => {
  const live = await page.locator('#live').boundingBox()
  const dead = await page.locator('#dead').boundingBox()
  const at = (box) => [box.x + box.width / 2, box.y + box.height / 2]
  for (let i = 0; i < 30; i += 1) {
    await page.mouse.move(50 + ((i * 37) % 300), 100 + ((i * 53) % 500), { steps: 6 })
    await page.mouse.click(...at(live))
    if (i % 5 === 0) await page.mouse.click(...at(dead))
    if (i % 3 === 0) await page.evaluate(() => fetch('/api/ok').then((r) => r.text()))
    if (i % 10 === 0) await page.evaluate(() => fetch('/api/fail').then((r) => r.text()))
    if (i % 15 === 0) await page.evaluate(() => fetch('/api/slow').then((r) => r.text()))
    if (i % 4 === 0) await page.mouse.wheel(0, 400)
    if (i % 10 === 5) for (let k = 0; k < 3; k += 1) await page.mouse.click(...at(dead), { delay: 10 })
    if (i === 12) await page.evaluate(() => setTimeout(() => { throw new Error('bench: a script error') }))
  }
  await pause(1200)
}

const metrics = async (cdp) =>
  Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value]))

const run_once = async (browser, which, page_script) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  await page.route(`${ORIGIN}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/fail') return route.fulfill({ status: 500, body: 'no' })
    if (path === '/api/slow') {
      await pause(3200)
      return route.fulfill({ status: 200, body: 'late' })
    }
    if (path.startsWith('/api/')) return route.fulfill({ status: 200, body: 'ok' })
    return route.fulfill({ status: 200, contentType: 'text/html', body: PAGE })
  })
  await page.goto(`${ORIGIN}/`)
  await page.addScriptTag({ content: page_script })
  const cdp = await context.newCDPSession(page)
  await cdp.send('Performance.enable')
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  const before = await metrics(cdp)
  await page.evaluate((which) => globalThis.bench_start(which), which)
  await visit(page)
  await page.evaluate(() => globalThis.bench_flush())
  await pause(400)
  const after = await metrics(cdp)
  const sent = await page.evaluate(() => globalThis.bench_sent())
  await context.close()
  return { script_ms: (after.ScriptDuration - before.ScriptDuration) * 1000, task_ms: (after.TaskDuration - before.TaskDuration) * 1000, ...sent }
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

const browser = await chromium.launch()
const runs = {}
for (let i = 0; i < RUNS; i += 1)
  for (const which of ['none', 'dom', 'marks'])
    for (const label of Object.keys(ROOTS)) ((runs[label] ??= {})[which] ??= []).push(await run_once(browser, which, scripts[label]))
await browser.close()
const time = {}
for (const label of Object.keys(ROOTS)) {
  time[label] = {}
  for (const which of ['none', 'dom', 'marks']) {
    const each = runs[label][which]
    time[label][which] = {
      script_ms: Math.round(median(each.map((r) => r.script_ms))),
      task_ms: Math.round(median(each.map((r) => r.task_ms))),
      requests: median(each.map((r) => r.requests)),
      bytes: median(each.map((r) => r.bytes)),
    }
  }
  for (const which of ['dom', 'marks']) {
    time[label][which].added_script_ms = time[label][which].script_ms - time[label].none.script_ms
    time[label][which].added_task_ms = time[label][which].task_ms - time[label].none.task_ms
  }
}

const result = { runs: RUNS, cpu: '4x slower', bytes, time }
if (OUT !== null) writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`)
console.log(JSON.stringify(result, null, 2))
