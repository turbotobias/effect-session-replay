#!/usr/bin/env node
/**
 * The recorder and the player where it hurts: a page of 6,000 nodes (`--nodes`), thousands of changes
 * at once, an idle page, and a visit of ten minutes sought through. `bench.mjs` measures a light
 * visit; this one finds what grows with the page.
 *
 *   node scripts/stress.mjs [--base <checkout>] [--rrweb <folder>] [--runs 3] [--nodes 6000]
 *                           [--only record|play] [--profile <which>] [--json out.json]
 *
 * `--base` measures another checkout beside this one, `--rrweb` a folder whose `node_modules` holds
 * `@rrweb/record`; their runs are interleaved. Each number is ms of the main thread over the same page
 * recording nothing: what the page waits for in each scene, then all it takes to send what was
 * gathered (`sending`). `--profile here` says which functions took it.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { build } from 'esbuild'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const RUNS = Number(arg('--runs', '3'))
const NODES = Number(arg('--nodes', '6000'))
const ONLY = arg('--only', null)
const PROFILE = arg('--profile', null)
const BASE = arg('--base', null)
const RRWEB = arg('--rrweb', null)
const OUT = arg('--json', null)
const MAC_ENGINES = join(homedir(), '.cache', 'pace', 'playwright')
if (process.env.PLAYWRIGHT_BROWSERS_PATH === undefined && existsSync(MAC_ENGINES)) process.env.PLAYWRIGHT_BROWSERS_PATH = MAC_ENGINES
const { chromium } = await import('playwright-core')

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
const round = (value) => Math.round(value * 10) / 10

/* ── What is built ───────────────────────────────────────────────────────── */

const bundle = (stdin) =>
  build({
    stdin,
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    logLevel: 'silent',
    minify: PROFILE === null,
    nodePaths: [join(ROOT, 'node_modules')],
  }).then((out) => out.outputFiles[0].text)
const ours = (root) =>
  bundle({
    contents: readFileSync(join(ROOT, 'bench', 'stress.ts'), 'utf8').replaceAll("'../src/", "'./"),
    resolveDir: join(root, 'src'),
    sourcefile: 'stress.ts',
    loader: 'ts',
  })
/** rrweb as its guide says to use it: its events kept, and sent as JSON as often as ours are. */
const rrweb = (folder) =>
  bundle({
    contents: `import { record } from '@rrweb/record'
      let events = []
      const sent = { requests: 0, bytes: 0 }
      const flush = () => {
        if (events.length === 0) return
        const body = JSON.stringify(events)
        events = []
        sent.requests += 1
        sent.bytes += body.length
      }
      globalThis.stress = {
        start: () => { record({ emit: (event) => events.push(event), maskAllInputs: true }); setInterval(flush, 2500) },
        flush, sent: () => ({ ...sent }),
      }`,
    resolveDir: folder,
    loader: 'js',
  })
const scripts = { here: await ours(ROOT) }
if (BASE !== null) scripts.base = await ours(BASE)
const recorders = { ...scripts }
if (PROFILE !== null) writeFileSync(join(process.env.TMPDIR ?? '/tmp', 'stress-bundle.js'), scripts[PROFILE])
if (RRWEB !== null) recorders.rrweb = await rrweb(RRWEB)

/* ── The page, and what happens on it ────────────────────────────────────── */

/** A shop's page: a grid, a long table, a form, 600 rules of style. About 11 nodes a row. */
const page_of = (nodes) => {
  const rules = Array.from({ length: 600 }, (_, at) => `.c${at}{color:rgb(${at % 255},20,40);padding:${at % 7}px}.c${at}:hover{opacity:.${1 + (at % 9)}}`).join('\n')
  const rows = Array.from(
    { length: Math.round(nodes / 11) },
    (_, at) =>
      `<tr class="row c${at % 600}" data-order="A-${at}"><td>${at}</td><td>Order of ${at} blue cups</td><td title="Customer ${at}">person${at}@shop.example</td><td><button class="c${(at * 7) % 600}" aria-label="Open order ${at}">Open</button></td></tr>`,
  ).join('')
  return `<!doctype html><html><head><meta charset="utf-8"><title>Shop</title><style>${rules}</style></head><body>
<h1>Shop</h1><form><input name="name"><input name="email" type="email"><textarea></textarea></form>
<table><tbody id="rows">${rows}</tbody></table><div id="room"></div></body></html>`
}

/** Each scene: what the page does, in the page. Its own time is in the run that records nothing, and taken off. */
const SCENES = {
  adds: () => {
    const room = document.getElementById('room')
    for (let at = 0; at < 1000; at += 1) {
      const card = document.createElement('div')
      card.className = `card c${at % 600}`
      card.innerHTML = `<h3>Card ${at}</h3><p>Some words about card ${at}, as a shop writes them.</p><img alt="Cup ${at}" src="/cup-${at}.png"><button class="c${at % 600}">Add</button>`
      room.append(card)
    }
  },
  attributes: () => {
    for (const row of document.querySelectorAll('#rows tr')) {
      row.className = `row c${Math.trunc(Math.random() * 600)}`
      row.style.transform = `translateX(${Math.trunc(Math.random() * 9)}px)`
    }
  },
  texts: () => {
    for (const cell of document.querySelectorAll('#rows td:nth-child(2)')) cell.firstChild.data = `Order now ${Math.random()}`
  },
  reorder: () => {
    const body = document.getElementById('rows')
    body.append(...[...body.children].reverse())
  },
  churn: () => {
    const room = document.getElementById('room')
    for (let at = 0; at < 1500; at += 1) {
      const tip = document.createElement('div')
      tip.innerHTML = '<b>Tip</b><i>gone at once</i>'
      room.append(tip)
      tip.remove()
    }
  },
  moves: () => {
    const targets = [...document.querySelectorAll('#rows td')]
    for (let at = 0; at < 3000; at += 1) {
      const said = { bubbles: true, clientX: at % 900, clientY: at % 700, pointerType: 'mouse' }
      const target = targets[at % targets.length]
      target.dispatchEvent(new PointerEvent('pointermove', said))
      target.dispatchEvent(new MouseEvent('mousemove', said))
    }
  },
}
SCENES.rules = () => {
  const { sheet } = (globalThis.injected ??= document.head.appendChild(document.createElement('style')))
  for (let at = 0; at < 400; at += 1) sheet.insertRule(`.i${sheet.cssRules.length}{margin:${at % 5}px}`, sheet.cssRules.length)
}
const SAMPLES = { rules: 3,  adds: 3, attributes: 10, texts: 10, reorder: 5, churn: 5, moves: 3 }

const metrics = async (cdp) =>
  Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value]))
/** The main thread's time in `during` and the moment after: script, the layouts it forces, the zipping. */
const spent = async (page, cdp, during) => {
  const before = await metrics(cdp)
  await during()
  await page.waitForTimeout(150)
  const after = await metrics(cdp)
  return (after.TaskDuration - before.TaskDuration) * 1000
}
/** The longest the page could not answer in `during`: the widest gap between two beats of its own. */
const frozen = async (page, during) => {
  await page.evaluate(() => {
    const seen = { on: true, last: performance.now(), widest: 0 }
    globalThis.beats = seen
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      const at = performance.now()
      seen.widest = Math.max(seen.widest, at - seen.last)
      seen.last = at
      if (seen.on) port2.postMessage(0)
    }
    port2.postMessage(0)
  })
  await during()
  await page.waitForTimeout(150)
  return page.evaluate(() => {
    globalThis.beats.on = false
    return globalThis.beats.widest
  })
}

/** `work` as a task of the page's own, which Chromium counts as script: what `evaluate` runs itself, it does not. */
const in_task = (page, work) =>
  page.evaluate(`new Promise((done) => setTimeout(() => { (${work})(); setTimeout(done) }))`)

const profiled = async (cdp, during) => {
  await cdp.send('Profiler.enable')
  await cdp.send('Profiler.setSamplingInterval', { interval: 100 })
  await cdp.send('Profiler.start')
  await during()
  const { profile } = await cdp.send('Profiler.stop')
  const own = new Map()
  const step = new Map(profile.nodes.map((node) => [node.id, node]))
  profile.samples.forEach((id, at) => {
    const { functionName, lineNumber } = step.get(id).callFrame
    const name = `${functionName || '(anonymous)'}:${lineNumber + 1}`
    own.set(name, (own.get(name) ?? 0) + profile.timeDeltas[at] / 1000)
  })
  const skip = /^\((idle|program|root)\)/
  const top = [...own].filter(([name]) => !skip.test(name)).sort((a, b) => b[1] - a[1]).slice(0, 14)
  return top.map(([name, ms]) => `${round(ms)} ${name}`)
}

const ORIGIN = 'https://stress.test'
const opened = async (browser, html, script) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  await page.route(`${ORIGIN}/**`, (route) =>
    new URL(route.request().url()).pathname === '/'
      ? route.fulfill({ status: 200, contentType: 'text/html', body: html })
      : route.fulfill({ status: 204, body: '' }),
  )
  await page.goto(`${ORIGIN}/`)
  if (script !== null) await page.addScriptTag({ content: script })
  const cdp = await context.newCDPSession(page)
  await cdp.send('Performance.enable')
  return { context, page, cdp }
}

/** One recorder through every scene, each measured alone, with what it sends after. */
const record_run = async (browser, which, froze = false) => {
  const { context, page, cdp } = await opened(browser, page_of(NODES), which === 'none' ? null : recorders[which])
  const seen = {}
  const measured = async (name, during) => {
    if (PROFILE !== null && which === PROFILE) console.log(`\n${name}\n  ${(await profiled(cdp, during)).join('\n  ')}`)
    else await during()
  }
  const settled = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 30)))))
  /** What the page waits for: the work, and what the recorder does of it before the page goes on. */
  const waited = (work) =>
    page.evaluate(`new Promise((done) => setTimeout(async () => {
      const at = performance.now()
      ;(${work})()
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
      done(performance.now() - at)
    }))`)
  let sending = 0
  /** What was gathered goes: the main thread's time for it, with nothing else to do. */
  const flushed = async () => {
    await settled()
    sending += await spent(page, cdp, () => in_task(page, () => globalThis.stress?.flush()))
  }
  await cdp.send('HeapProfiler.collectGarbage')
  const heap = (await metrics(cdp)).JSHeapUsedSize
  const begun = async () => {
    seen.start = await waited(() => globalThis.stress?.start())
    // A person's own input: what was held goes.
    await in_task(page, () => document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'a' })))
  }
  if (froze) {
    seen['frozen at start'] = await frozen(page, begun)
    await context.close()
    return seen
  }
  await measured('start', begun)
  await flushed()
  for (const [name, scene] of Object.entries(SCENES))
    await measured(name, async () => {
      const each = []
      for (let at = 0; at < SAMPLES[name]; at += 1) {
        each.push(await waited(scene))
        await settled()
      }
      seen[name] = median(each)
      await flushed()
    })
  seen.sending = sending
  const rested = async (name) =>
    measured(name, async () => {
      seen[name] = await spent(page, cdp, () => page.waitForTimeout(3000))
    })
  await rested('idle 3 s')
  // The page adopts a sheet of 600 rules, as web components do, then rests.
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync([...document.styleSheets[0].cssRules].map((rule) => rule.cssText).join(''))
    document.adoptedStyleSheets = [sheet]
  })
  await rested('idle 3 s, sheet adopted')
  await cdp.send('HeapProfiler.collectGarbage')
  seen.heap_kb = ((await metrics(cdp)).JSHeapUsedSize - heap) / 1000
  seen.sent_kb = which === 'none' ? 0 : (await page.evaluate(() => globalThis.stress.sent().bytes)) / 1000
  await context.close()
  return seen
}

/* ── A long visit, played ────────────────────────────────────────────────── */

/** Ten minutes on a page of `NODES`: 12,000 changes, 6,000 places of the pointer; the same every time. */
const visit_of = () => {
  let id = 0
  let seed = 7
  const chance = (most) => (seed = (seed * 48271) % 2147483647) % most
  const text = (textContent) => ({ type: 3, id: ++id, textContent })
  const element = (tagName, attributes, ...childNodes) => ({ type: 2, id: ++id, tagName, attributes, childNodes })
  const texts = []
  const rows = []
  const row = (at) => {
    const words = text(`Order of ${at} blue cups`)
    texts.push(words.id)
    const made = element('tr', { class: `row c${at % 600}`, 'data-order': `A-${at}` },
      element('td', {}, text(String(at))), element('td', {}, words),
      element('td', { title: `Customer ${at}` }, text('**************')),
      element('td', {}, element('button', { class: `c${(at * 7) % 600}`, 'aria-label': `Open order ${at}` }, text('Open'))))
    rows.push(made.id)
    return made
  }
  const css = Array.from({ length: 600 }, (_, at) => `.c${at} { color: rgb(${at % 255}, 20, 40); padding: ${at % 7}px; }.c${at}:hover { opacity: 0.${1 + (at % 9)}; }`).join('')
  const injected = element('style', {})
  const field = element('input', { type: 'text', value: '' })
  const body = element('tbody', {}, ...Array.from({ length: Math.round(NODES / 11) }, (_, at) => row(at)))
  const doc = { type: 0, id: ++id, childNodes: [
    { type: 1, id: ++id, name: 'html', publicId: '', systemId: '' },
    element('html', {}, element('head', {}, element('style', { _cssText: css }, text('')), injected), element('body', {}, field, element('table', {}, body))),
  ] }
  const from = 1_760_000_000_000
  const events = [
    { type: 4, data: { href: 'https://shop.example/', width: 1280, height: 800 }, timestamp: from },
    { type: 2, data: { node: doc, initialOffset: { left: 0, top: 0 } }, timestamp: from },
  ]
  for (let at = 0; at < 12_000; at += 1) {
    const timestamp = from + 50 * (at + 1)
    const change = { source: 0, removes: [], adds: [], texts: [], attributes: [] }
    const kind = chance(10)
    if (kind < 4) change.texts.push({ id: texts[chance(texts.length)], value: `Order now ${chance(1e6)}` })
    else if (kind < 8) change.attributes.push({ id: rows[chance(rows.length)], attributes: { class: `row c${chance(600)}` } })
    else if (kind === 8) change.adds.push({ parentId: body.id, nextId: null, node: row(at) })
    else {
      const gone = rows.splice(chance(rows.length), 1)[0]
      change.removes.push({ parentId: body.id, id: gone })
    }
    events.push({ type: 3, data: change, timestamp })
    if (at % 6 === 0) events.push({ type: 3, timestamp: timestamp + 2, data: { source: 3, id: doc.id, x: 0, y: chance(9000) } })
    if (at % 20 === 0) events.push({ type: 3, timestamp: timestamp + 3, data: { source: 5, id: field.id, text: '*'.repeat(chance(20)), isChecked: false } })
    if (at % 12 === 0) events.push({ type: 3, timestamp: timestamp + 4, data: { source: 8, id: injected.id, adds: [{ rule: `.i${at} { margin: ${at % 5}px; }`, index: at / 12 }] } })
    // The first places are said once the pointer has been somewhere for a while: none from before the picture.
    if (at % 10 === 0 && at > 0)
      events.push({ type: 3, timestamp: timestamp + 1, data: { source: 1, positions: Array.from({ length: 5 }, (_, k) => ({ x: chance(1200), y: chance(700), id: rows[chance(rows.length)], timeOffset: -50 * (5 - k) })) } })
  }
  return events
}

/** How long a visit is played to be measured: two seconds said a third more or less from run to run. */
const PLAYED_S = 8

const play_run = async (browser, which) => {
  const { context, page, cdp } = await opened(browser, '<!doctype html><body><div id="stage"></div></body>', scripts[which])
  await page.evaluate((json) => (globalThis.events_json = json), JSON.stringify(visit))
  const seen = {}
  const go = async () => {
    await cdp.send('HeapProfiler.collectGarbage')
    const heap = (await metrics(cdp)).JSHeapUsedSize
    Object.assign(seen, await page.evaluate(async () => {
      const events = JSON.parse(globalThis.events_json)
      const frame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)))
      const timed = (work) => {
        const at = performance.now()
        work()
        return performance.now() - at
      }
      const seen = {}
      seen.built = timed(() => globalThis.stress.play(events, document.getElementById('stage')))
      const player = globalThis.stress.player()
      seen['first picture'] = timed(() => player.pause(0))
      const middle = timed(() => player.pause(300_000))
      const seeks = [middle]
      let seed = 11
      for (let at = 0; at < 12; at += 1) {
        await frame()
        seed = (seed * 48271) % 2147483647
        seeks.push(timed(() => player.pause(seed % 600_000)))
      }
      seeks.sort((a, b) => a - b)
      seen['seek, median'] = seeks[6]
      seen['seek, worst'] = seeks[12]
      player.pause(400_000)
      seen['5 s back'] = timed(() => player.pause(395_000))
      return seen
    }))
    await page.evaluate(() => globalThis.stress.player().play(100_000))
    await page.waitForTimeout(200)
    const before = await metrics(cdp)
    await page.waitForTimeout(PLAYED_S * 1000)
    const after = await metrics(cdp)
    const each = (name) => ((after[name] - before[name]) * 1000) / PLAYED_S
    // All of it, then the player's own part: the rest is the browser laying out and styling what changed.
    seen['a second of play'] = each('TaskDuration')
    seen['of it, script'] = each('ScriptDuration')
    seen['of it, layout and style'] = each('LayoutDuration') + each('RecalcStyleDuration')
    await page.evaluate(() => globalThis.stress.player().pause())
    await cdp.send('HeapProfiler.collectGarbage')
    seen.heap_kb = ((await metrics(cdp)).JSHeapUsedSize - heap) / 1000
  }
  if (PROFILE === which) console.log(`\nplay\n  ${(await profiled(cdp, go)).join('\n  ')}`)
  else await go()
  await context.close()
  return seen
}

/* ── The runs, interleaved, their order turned round each time: the machine's own speed drifts by half ── */

const visit = ONLY === 'record' ? [] : visit_of()
const browser = await chromium.launch()
const runs = { record: {}, play: {} }
for (let at = 0; at < (PROFILE === null ? RUNS : 1); at += 1) {
  const in_turn = (names) => (at % 2 === 0 ? names : names.toReversed())
  if (ONLY !== 'play')
    for (const which of PROFILE === null ? in_turn(['none', ...Object.keys(recorders)]) : [PROFILE]) {
      const seen = await record_run(browser, which)
      if (PROFILE === null) Object.assign(seen, await record_run(browser, which, true))
      ;(runs.record[which] ??= []).push(seen)
    }
  if (ONLY !== 'record')
    for (const which of PROFILE === null ? in_turn(Object.keys(scripts)) : [PROFILE]) (runs.play[which] ??= []).push(await play_run(browser, which))
}
await browser.close()
if (PROFILE !== null) process.exit(0)

const table = (each, less) => {
  const names = Object.keys(Object.values(each)[0]?.[0] ?? {})
  const rows = {}
  for (const name of names) {
    rows[name] = {}
    for (const [which, got] of Object.entries(each)) {
      if (which === less) continue
      rows[name][which] = round(median(got.map((one) => one[name])) - (less === undefined ? 0 : median(each[less].map((one) => one[name]))))
    }
  }
  return rows
}
const result = { record: ONLY === 'play' ? {} : table(runs.record, 'none'), play: ONLY === 'record' ? {} : table(runs.play) }
if (ONLY !== 'play') console.table(result.record)
if (ONLY !== 'record') console.table(result.play)
if (OUT !== null) writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`)
