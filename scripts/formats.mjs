#!/usr/bin/env node
/**
 * The marks format (`tt1`) and Effect UI's log (`log1`) where they are heavy: what recording holds the
 * main thread for, and what their players take. `stress.mjs` does the same for the DOM format.
 *
 *   node scripts/formats.mjs [--base <checkout>] [--runs 5] [--only log|marks|load|players] [--profile here:<scene>] [--json out.json]
 *
 * `--base` measures another checkout beside this one, their runs interleaved. Numbers are ms of the
 * main thread, the median of the runs; a scene of marks is over the same page recording nothing.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

import { build } from 'esbuild'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const RUNS = Number(arg('--runs', '5'))
const BASE = arg('--base', null)
const OUT = arg('--json', null)
const PROFILE = arg('--profile', null)
/** One part of it, or all. */
const ONLY = arg('--only', null)
const does = (part) => ONLY === null || ONLY === part
const MAC_ENGINES = join(homedir(), '.cache', 'pace', 'playwright')
if (process.env.PLAYWRIGHT_BROWSERS_PATH === undefined && existsSync(MAC_ENGINES)) process.env.PLAYWRIGHT_BROWSERS_PATH = MAC_ENGINES
const { chromium } = await import('playwright-core')

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
const round = (value) => Math.round(value * (value < 1 ? 1000 : 10)) / (value < 1 ? 1000 : 10)
const roots = BASE === null ? { here: ROOT } : { base: BASE, here: ROOT }

const bundle = (contents, root, options = {}) =>
  build({
    stdin: { contents, resolveDir: join(root, 'src'), sourcefile: 'formats.ts', loader: 'ts' },
    bundle: true,
    write: false,
    platform: 'browser',
    target: 'es2022',
    logLevel: 'silent',
    minify: PROFILE === null,
    nodePaths: [join(ROOT, 'node_modules')],
    ...options,
  }).then((out) => out.outputFiles[0].text)
const page_of = readFileSync(join(ROOT, 'bench', 'formats.ts'), 'utf8').replaceAll("'../src/", "'./")
const scripts = {}
for (const [label, root] of Object.entries(roots)) scripts[label] = await bundle(page_of, root, { format: 'iife' })

/**
 * A page with no Effect of its own that records its visit as marks: with `record_marks()` where the
 * checkout has it, else as a product had to before, the recorder's Effect and its seams with it.
 */
const PLAIN = `import { record_marks } from './browser/marks'
record_marks({ endpoint: '/api' })`
const THROUGH_EFFECT = `import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { FetchHttpClient } from 'effect/http'
import { record_marks } from './record-marks'
import { ReplayPages, ReplayTransport } from './seams'
Effect.runFork(record_marks().pipe(Effect.provide(Layer.mergeAll(ReplayTransport.layer('/api'), ReplayPages.layer({ private: /^.admin/ }), FetchHttpClient.layer))))`
const visits = {}
for (const [label, root] of Object.entries(roots))
  visits[label] = await bundle(existsSync(join(root, 'src/browser/marks.ts')) ? PLAIN : THROUGH_EFFECT, root, { format: 'iife', minify: true })

/** What a recorded visitor downloads: a page with no Effect of its own (`alone`), and one that has it (`beside`). */
const kb = (text) => Math.round(gzipSync(text).length / 100) / 10
const SHARED = ['effect', 'effect/*', '@effect/ui', '@effect/ui/*']
const sizes = {}
for (const [label, root] of Object.entries(roots)) {
  const of = (entry, external) => bundle(`export * from '${entry}'`, root, { format: 'esm', minify: true, external }).then(kb)
  sizes[label] = {
    'marks, alone': kb(visits[label]),
    'marks, beside Effect': await of('./record-marks', SHARED),
    'log, beside Effect UI': await of('./record', SHARED),
  }
}

/* ── The page ────────────────────────────────────────────────────────────── */

const ROWS = Array.from({ length: 600 }, (_, at) => `<tr><td>${at}</td><td>Order of ${at} blue cups</td><td><button>Open ${at}</button></td></tr>`).join('')
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Shop</title><style>body{margin:0}td{padding:6px}</style></head><body><h1>Shop</h1><table>${ROWS}</table></body></html>`
const ORIGIN = 'https://formats.test'

const metrics = async (cdp) => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value]))
const in_task = (page, work) => page.evaluate(`new Promise((done) => setTimeout(() => { (${work})(); setTimeout(done) }))`)
/** The main thread's time in `during`, and until it is quiet. */
const spent = async (page, cdp, during) => {
  const before = await metrics(cdp)
  await during()
  await page.waitForTimeout(250)
  return ((await metrics(cdp)).TaskDuration - before.TaskDuration) * 1000
}
const profiled = async (cdp, during) => {
  await cdp.send('Profiler.enable')
  await cdp.send('Profiler.setSamplingInterval', { interval: 100 })
  await cdp.send('Profiler.start')
  await during()
  const { profile } = await cdp.send('Profiler.stop')
  const own = new Map()
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]))
  profile.samples.forEach((id, at) => {
    const { functionName, lineNumber } = nodes.get(id).callFrame
    const name = `${functionName || '(anonymous)'}:${lineNumber + 1}`
    own.set(name, (own.get(name) ?? 0) + profile.timeDeltas[at] / 1000)
  })
  const top = [...own].filter(([name]) => !/^\((idle|program|root)\)/.test(name)).sort((a, b) => b[1] - a[1]).slice(0, 18)
  console.log(top.map(([name, ms]) => `  ${round(ms)} ${name}`).join('\n'))
}
const opened = async (browser, script) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  await page.route(`${ORIGIN}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: PAGE }))
  await page.goto(`${ORIGIN}/`)
  await page.addScriptTag({ content: script })
  const cdp = await context.newCDPSession(page)
  await cdp.send('Performance.enable')
  return { context, page, cdp }
}

/** What a person does on a page recorded as marks, each at its own pace: 100 to 150 ms apart, as the recorder keeps them. */
const MARKS_SCENES = {
  'moves, 6,000': () => {
    for (let at = 0; at < 6000; at += 1) window.dispatchEvent(new PointerEvent('pointermove', { clientX: at % 900, clientY: at % 700, pointerType: 'mouse' }))
  },
  'clicks, 200': () => {
    const targets = document.querySelectorAll('button')
    for (let at = 0; at < 200; at += 1) targets[at].dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: at, clientY: at * 3 }))
  },
  'scrolls, 200': () => {
    for (let at = 0; at < 200; at += 1) window.dispatchEvent(new Event('scroll'))
  },
}

const measured = async (name, cdp, label, during) => {
  if (PROFILE === `${label}:${name}`) await profiled(cdp, during)
  else await during()
}
const run = async (browser, label) => {
  const seen = {}
  const script = scripts[label]
  /** The recorder of Effect UI's log, fed what its runtime gave. */
  if (does('log')) {
    const { context, page, cdp } = await opened(browser, script)
    await page.evaluate(() => globalThis.formats.gathered())
    await cdp.send('HeapProfiler.collectGarbage')
    seen['log: start'] = await spent(page, cdp, () => in_task(page, () => globalThis.formats.start('log')))
    for (const scene of ['mounted', 'typing', 'hovering', 'new lists']) {
      const before = await page.evaluate(() => globalThis.formats.sent().bytes)
      await measured(scene, cdp, label, async () => {
        seen[`log: ${scene}`] = await spent(page, cdp, async () => {
          await in_task(page, `() => globalThis.formats.feed(${JSON.stringify(scene)})`)
          await page.waitForTimeout(400)
          await in_task(page, () => globalThis.formats.flush())
        })
      })
      seen[`log: ${scene}, kB sent`] = ((await page.evaluate(() => globalThis.formats.sent().bytes)) - before) / 1000
    }
    await context.close()
  }
  /** The marks recorder. */
  for (const recording of does('marks') ? [false, true] : []) {
    const { context, page, cdp } = await opened(browser, script)
    const add = (name, ms) => (seen[`marks: ${name}`] = recording ? ms - seen[`marks: ${name}`] : ms)
    add('start', await spent(page, cdp, () => in_task(page, recording ? () => globalThis.formats.start('marks') : () => {})))
    for (const [name, scene] of Object.entries(MARKS_SCENES))
      await measured(name, cdp, recording ? label : 'none', async () => add(name, await spent(page, cdp, () => in_task(page, scene))))
    add('sending', await spent(page, cdp, () => in_task(page, recording ? () => globalThis.formats.flush() : () => {})))
    add('idle 6 s', await spent(page, cdp, () => page.waitForTimeout(6000)))
    await context.close()
  }
  /** A page that has loaded and is idle comes to record its visit as marks, on a CPU four times slower: the script read, run and started. */
  for (const recording of does('load') ? [false, true] : []) {
    const { context, page, cdp } = await opened(browser, '0')
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    const add = (name, ms) => (seen[`marks, 4x slower: ${name}`] = recording ? ms - seen[`marks, 4x slower: ${name}`] : ms)
    add('load and start', await spent(page, cdp, async () => {
      await page.addScriptTag({ content: recording ? visits[label] : '0' })
      await page.waitForTimeout(600)
    }))
    await context.close()
  }
  /** The players. */
  if (does('players')) {
    const { context, page, cdp } = await opened(browser, script)
    for (const [name, key] of [['log player', 'log_player'], ['marks player', 'marks_player']])
      await measured(name, cdp, label, async () => {
        const { opening, frame } = await page.evaluate((which) => globalThis.formats[which](), key)
        seen[`${name}: opening`] = opening
        seen[`${name}: a frame`] = frame
      })
    await context.close()
  }
  return seen
}

const browser = await chromium.launch()
const runs = Object.fromEntries(Object.keys(roots).map((label) => [label, []]))
for (let at = 0; at < RUNS; at += 1) {
  const labels = Object.keys(roots)
  for (const label of at % 2 === 0 ? labels : labels.toReversed()) runs[label].push(await run(browser, label))
}
await browser.close()

const table = {}
for (const name of Object.keys(runs.here[0])) table[name] = Object.fromEntries(Object.keys(roots).map((label) => [label, round(median(runs[label].map((one) => one[name])))]))
console.table(table)
console.table(sizes)
if (OUT !== null) writeFileSync(OUT, `${JSON.stringify({ table, sizes, runs }, null, 2)}\n`)
