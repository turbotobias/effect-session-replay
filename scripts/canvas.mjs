#!/usr/bin/env node
/**
 * Is what was drawn on a canvas what is replayed, and what does it cost the page? A page with canvases of
 * every kind (2D, WebGL, WebGPU, one a worker draws on, one that was drawn before the recorder came, one that
 * can be seen through), recorded and replayed in Chromium and in WebKit: at moments of the visit, in any
 * order, the colours drawn are compared with those that were there. Then the page's thread, with and
 * without the recorder.
 *
 *   node scripts/canvas.mjs [--only chromium|webkit] [--cost] [--shot <folder>]
 */
import { existsSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { build } from 'esbuild'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const arg = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const ONLY = arg('--only')
const SHOT = arg('--shot')
const COST = args.includes('--cost')
if (SHOT !== undefined) mkdirSync(SHOT, { recursive: true })
const MAC_ENGINES = join(homedir(), '.cache', 'pace', 'playwright')
if (process.env.PLAYWRIGHT_BROWSERS_PATH === undefined && existsSync(MAC_ENGINES)) process.env.PLAYWRIGHT_BROWSERS_PATH = MAC_ENGINES
const browsers = await import('playwright-core')

const out = await build({
  entryPoints: [join(ROOT, 'bench', 'canvas.ts')],
  bundle: true,
  splitting: true,
  outdir: '/out',
  write: false,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  logLevel: 'silent',
})
const files = new Map(out.outputFiles.map((file) => [file.path.slice('/out'.length), file.text]))

const PAGE = `<!doctype html><meta charset=utf-8><style>
body{margin:0;background:rgb(0,0,255);font:12px system-ui}
canvas{width:240px;height:150px;display:inline-block}
#wide{width:300px;height:auto}
</style><body><div id=page>
<canvas id=two width=480 height=300>words inside</canvas><canvas id=gl width=960 height=600></canvas><canvas id=gpu width=960 height=600></canvas>
<canvas id=worker width=480 height=300></canvas><canvas id=before width=480 height=300></canvas><canvas id=glass width=480 height=300></canvas>
<canvas id=wide width=400 height=100></canvas><canvas id=not width=480 height=300></canvas>
<div class=mask><canvas id=masked width=480 height=300></canvas></div><div class=block><canvas id=blocked width=480 height=300></canvas></div>
</div><div id=replay></div><script type=module src=/canvas.js></script>`

const server = createServer((request, response) => {
  const file = files.get(request.url)
  response.setHeader('content-type', file === undefined ? 'text/html' : 'text/javascript')
  response.end(file ?? PAGE)
}).listen(0)
await new Promise((ready) => server.once('listening', ready))
const address = `http://localhost:${server.address().port}/`

/* ── In the page ─────────────────────────────────────────────────────────── */

const in_page = async () => {
  const { bench } = globalThis
  const wait = (ms) => new Promise((ready) => setTimeout(ready, ms))
  const get = (id) => document.getElementById(id)
  /** The colours each canvas goes through, one a step. */
  const COLOURS = [
    [220, 30, 30],
    [30, 200, 60],
    [240, 200, 20],
    [160, 40, 200],
    [250, 250, 250],
    [20, 20, 20],
  ]
  const css = ([r, g, b], a = 1) => `rgba(${r},${g},${b},${a})`
  const wrong = []
  const kinds = {}
  /** The recorder has come and hears the canvases: what was drawn on WebGL or WebGPU before, nobody can read. */
  const listening = async () => {
    while (/\[native code\]/.test(CanvasRenderingContext2D.prototype.fillRect.toString())) await wait(20)
    await wait(100)
  }

  const flat = (id, a = 1) => {
    const pen = get(id).getContext('2d')
    return (colour) => {
      pen.clearRect(0, 0, 480, 300)
      pen.fillStyle = css(colour, a)
      pen.fillRect(0, 0, id === 'glass' ? 240 : 480, 300)
    }
  }
  const gl = get('gl').getContext('webgl2')
  if (gl !== null)
    kinds.gl = ([r, g, b]) => {
      gl.clearColor(r / 255, g / 255, b / 255, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
    }
  const device = await navigator.gpu?.requestAdapter().then((adapter) => adapter?.requestDevice())
  if (device) {
    const context = get('gpu').getContext('webgpu')
    context.configure({ device, format: navigator.gpu.getPreferredCanvasFormat(), alphaMode: 'opaque' })
    kinds.gpu = ([r, g, b]) => {
      const encoder = device.createCommandEncoder()
      encoder.beginRenderPass({ colorAttachments: [{ view: context.getCurrentTexture().createView(), clearValue: { r: r / 255, g: g / 255, b: b / 255, a: 1 }, loadOp: 'clear', storeOp: 'store' }] }).end()
      device.queue.submit([encoder.finish()])
    }
  }
  flat('before')(COLOURS[2])
  const worker = new Worker(URL.createObjectURL(new Blob([`let pen;onmessage=({data})=>{if(data.canvas){pen=data.canvas.getContext('2d');return}pen.fillStyle=data.colour;pen.fillRect(0,0,480,300)}`])))
  const canvas = get('worker').transferControlToOffscreen()
  worker.postMessage({ canvas }, [canvas])
  kinds.worker = (colour) => worker.postMessage({ colour: css(colour) })

  bench.record({ canvas: '#page canvas:not(#not)' })
  await listening()
  kinds.two = flat('two')
  kinds.glass = flat('glass', 0.5)
  kinds.wide = flat('wide')
  const never = [flat('not'), flat('masked'), flat('blocked')]

  // Each step drawn in one frame alone, as a page that rests between its drawings does.
  const steps = []
  for (const colour of [...COLOURS, ...COLOURS]) {
    await new Promise(requestAnimationFrame)
    for (const draw of [...Object.values(kinds), ...never]) draw(colour)
    steps.push({ at: Date.now(), colour })
    // Told apart from the frame the step before it left waiting.
    await wait(steps.length % 3 === 0 ? 600 : 900)
  }
  // Drawn, then put on the page.
  const made = document.createElement('canvas')
  made.id = 'late'
  made.width = 480
  made.height = 300
  made.getContext('2d').fillStyle = css(COLOURS[1])
  made.getContext('2d').fillRect(0, 0, 480, 300)
  await wait(100)
  get('page').append(made)
  // Moved in the page, and not drawn on since.
  get('page').prepend(get('gl'))
  await wait(4_000)
  bench.flush()
  await wait(300)
  const frames = () => bench.events.filter(({ data }) => data.source === 9).length
  const rested = frames()
  await wait(3_000)
  bench.flush()
  await wait(100)
  // What a worker draws on is looked at now and then; nothing else is said of a page that rests.
  const id_of = {}
  const walk = (node) => {
    if (node.attributes?.id !== undefined) id_of[node.attributes.id] = node.id
    for (const child of node.childNodes ?? []) walk(child)
  }
  for (const { type, data } of bench.events) {
    if (type === 2) walk(data.node)
    for (const { node } of data.adds ?? []) walk(node)
  }
  const said_of = (id) => bench.events.filter(({ data }) => data.source === 9 && data.id === id_of[id]).length
  const after = bench.events.filter(({ data }, at) => at >= rested && data.source === 9 && data.id !== id_of.worker)
  const resting = frames() - rested
  if (resting > 4) wrong.push(`a page that rests: ${resting} frames in 3 s`)
  for (const id of ['not', 'masked', 'blocked']) if (said_of(id) > 0) wrong.push(`${id}: ${said_of(id)} frames, and none may be sent`)
  bench.flush(true)
  bench.stop()
  await wait(200)
  const bytes = bench.bytes

  /* Replayed. */
  get('page').remove()
  const player = bench.play(get('replay'))
  const [{ timestamp: first }] = bench.events
  /** The picture a canvas shows now, as colours at two places. */
  const shown = async (id) => {
    const element = player.iframe.contentDocument.getElementById(id)
    const box = element.getBoundingClientRect()
    const url = /url\("([^"]+)"\)/.exec(element.style.content)?.[1]
    if (url === undefined) return { box, left: null, right: null }
    const image = new Image()
    image.src = url
    await image.decode()
    const pen = new OffscreenCanvas(40, 20).getContext('2d')
    pen.drawImage(image, 0, 0, 40, 20)
    const at = (x) => [...pen.getImageData(x, 10, 1, 1).data]
    return { box, left: at(8), right: at(32) }
  }
  const near = (one, other) => one !== null && other.every((value, at) => Math.abs(value - one[at]) <= (other[3] === 255 ? 7 : 14))
  let right = 0
  let slowest = 0
  const look = async (what, id, colour, side = 'left') => {
    const from = performance.now()
    let now = await shown(id)
    while (!near(now[side], colour) && performance.now() - from < 1_500) {
      await wait(20)
      now = await shown(id)
    }
    if (near(now[side], colour)) slowest = Math.max(slowest, performance.now() - from)
    if (near(now[side], colour)) right += 1
    else wrong.push(`${what} · ${id} ${side}: ${String(now[side])} for ${String(colour)}`)
    return now
  }
  // Just before the next step, whatever order they are asked in.
  const moments = steps.map(({ at, colour }, step) => ({ step, colour, to: (steps[step + 1]?.at ?? at + 900) - first - 10 }))
  for (const { step, colour, to } of [...moments].sort((a, b) => ((a.step * 5) % 12) - ((b.step * 5) % 12))) {
    player.pause(to)
    for (const id of Object.keys(kinds)) if (id !== 'worker') await look(`step ${step}`, id, id === 'glass' ? [...colour, 128] : [...colour, 255])
    // A worker's is looked at once a second at the least: it may be a step behind.
    const seen = (await shown('worker')).left
    // Blank until then, it is asked again a second later at first.
    if (step < 2 ? seen !== null : steps.slice(step - 2, step + 1).some((one) => near(seen, [...one.colour, 255]))) right += 1
    else wrong.push(`step ${step} · worker: ${String(seen)} for ${String(colour)}`)
    await look(`step ${step}`, 'before', [...COLOURS[2], 255])
    if (kinds.glass) await look(`step ${step}`, 'glass', [0, 0, 0, 0], 'right')
  }
  player.pause(player.total())
  await wait(200)
  await look('at the end', 'late', [...COLOURS[1], 255])
  await look('moved', 'gl', [...COLOURS[5], 255])
  const { box } = await shown('wide')
  if (Math.round(box.width) !== 300 || Math.round(box.height) !== 75) wrong.push(`wide: ${box.width}x${box.height} for 300x75`)
  const not = player.iframe.contentDocument.getElementById('not').getBoundingClientRect()
  if (Math.round(not.width) !== 240 || Math.round(not.height) !== 150) wrong.push(`not: ${not.width}x${not.height} for 240x150`)
  // Played on from the start, at four times the speed.
  player.speed(4)
  player.play(0)
  await wait((moments[4].to + 0) / 4 + 60)
  player.pause()
  await wait(200)
  return { kinds: Object.keys(kinds), right, wrong, missed: bench.missed, frames: frames(), bytes, resting, slowest, after: after.length }
}

/** The same through an Effect UI app's message log: its canvas drawn on, scrolled, taken off the page and put back. */
const in_log = async () => {
  const { bench } = globalThis
  const wait = (ms) => new Promise((ready) => setTimeout(ready, ms))
  document.getElementById('page').innerHTML = ''
  const flush = bench.log_page(document.getElementById('page'))
  while (document.getElementById('map') === null || /\[native code\]/.test(CanvasRenderingContext2D.prototype.fillRect.toString())) await wait(20)
  await wait(100)
  const wrong = []
  const steps = []
  const context = () => document.getElementById('map').getContext('webgl2', { alpha: false })
  let gl = context()
  const step = async (colour, more) => {
    await new Promise(requestAnimationFrame)
    more?.()
    if (colour !== null) {
      gl.clearColor(colour[0] / 255, colour[1] / 255, colour[2] / 255, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
    }
    await wait(700)
    const box = document.getElementById('map')?.getBoundingClientRect()
    steps.push({ at: Date.now(), colour, box: box === undefined ? null : [box.x, box.y, box.width, box.height].map(Math.round) })
  }
  const toggle = () => document.getElementById('toggle').click()
  await step([220, 30, 30])
  await step([30, 200, 60])
  await step([240, 200, 20], () => scrollTo(0, 40))
  await step(null, toggle)
  toggle()
  await wait(200)
  gl = context()
  await step([160, 40, 200])
  flush()
  await wait(300)
  const log = await bench.log_read()
  const board = document.createElement('canvas')
  for (const { at, colour, box } of [...steps, ...steps.toReversed()]) {
    const shown = bench.canvases_at(log, at)
    if (colour === null) {
      if (shown.length > 0) wrong.push('a canvas off the page is still shown')
      continue
    }
    const [one] = shown
    if (shown.length !== 1) {
      wrong.push(`${shown.length} canvases for one, for ${colour.join()}`)
      continue
    }
    const place = [one.x, one.y, one.width, one.height]
    if (place.some((value, side) => Math.abs(value - box[side]) > 1)) wrong.push(`at ${place.join()} for ${String(box)}`)
    let seen = []
    const from = performance.now()
    while (performance.now() - from < 1_500) {
      bench.draw_film(board, one.film, (cause) => wrong.push(String(cause)))
      await wait(20)
      seen = [...board.getContext('2d').getImageData(board.width / 2, board.height / 2, 1, 1).data]
      if (colour.every((value, side) => Math.abs(value - seen[side]) <= 7)) break
    }
    if (!colour.every((value, side) => Math.abs(value - seen[side]) <= 7)) wrong.push(`${seen.join()} for ${colour.join()}`)
  }
  return { wrong, right: steps.length * 2 - wrong.length }
}

/** What it costs a page that draws all the time: 2,000 draws a frame on a canvas of 2,560 by 1,600. */
const in_cost = async (records) => {
  const { bench } = globalThis
  const wait = (ms) => new Promise((ready) => setTimeout(ready, ms))
  document.getElementById('page').innerHTML = '<canvas id=scene width=2560 height=1600 style="width:1280px;height:800px"></canvas>'
  const gl = document.getElementById('scene').getContext('webgl2', { alpha: false })
  const shader = (kind, text) => {
    const made = gl.createShader(kind)
    gl.shaderSource(made, text)
    gl.compileShader(made)
    return made
  }
  const program = gl.createProgram()
  gl.attachShader(program, shader(gl.VERTEX_SHADER, '#version 300 es\nuniform vec4 at;out vec2 uv;void main(){uv=vec2(gl_VertexID&1,gl_VertexID>>1);gl_Position=vec4(at.xy+uv*at.zw,0,1);}'))
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, '#version 300 es\nprecision mediump float;in vec2 uv;uniform vec3 c;out vec4 o;void main(){o=vec4(c*(.6+.4*uv.y),1);}'))
  gl.linkProgram(program)
  gl.useProgram(program)
  gl.viewport(0, 0, 2560, 1600)
  const [at, c] = [gl.getUniformLocation(program, 'at'), gl.getUniformLocation(program, 'c')]
  const DRAWN = 2_000
  let spent = 0
  let count = 0
  let time = 0
  let going = true
  const loop = () => {
    const from = performance.now()
    time += 0.004
    gl.clearColor(0.5, 0.65, 0.5, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    for (let one = 0; one < DRAWN; one += 1) {
      const x = (((one * 37) % 200) / 100 - 1 + time) % 2
      gl.uniform4f(at, x < -1 ? x + 2 : x - (x > 1 ? 2 : 0), ((one * 53) % 200) / 100 - 1, 0.03, 0.05)
      gl.uniform3f(c, (one % 7) / 7, (one % 5) / 5, (one % 3) / 3)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    // What the recorder does once this has ended is this frame's too.
    queueMicrotask(() =>
      queueMicrotask(() => {
        spent += performance.now() - from
        count += 1
      }),
    )
    if (going) requestAnimationFrame(loop)
  }
  if (records) bench.record({ canvas: '#scene' })
  requestAnimationFrame(loop)
  await wait(1_500)
  bench.flush()
  await wait(200)
  const bytes = bench.bytes
  spent = count = 0
  const from = performance.now()
  await wait(6_000)
  const took = performance.now() - from
  const said = { ms_a_frame: +(spent / count).toFixed(3), fps: +((count / took) * 1_000).toFixed(1) }
  bench.flush()
  await wait(300)
  going = false
  const kB = +(((bench.bytes - bytes) / took) * 60).toFixed(0)
  bench.stop?.()
  return records ? { ...said, kB_a_minute: kB, missed: bench.missed } : said
}

let failed = false
const run = async (name) => {
  const browser = await browsers[name].launch(name === 'chromium' ? { args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--ignore-gpu-blocklist'] } : {})
  try {
    const opened = async () => {
      const page = await browser.newPage({ viewport: { width: 1300, height: 900 } })
      page.on('pageerror', (error) => console.log(`${name}: ${error.message}`))
      await page.goto(address)
      await page.waitForFunction(() => 'bench' in globalThis)
      return page
    }
    const page = await opened()
    const said = await page.evaluate(in_page)
    if (SHOT !== undefined) await page.screenshot({ path: join(SHOT, `${name}.png`) })
    await page.close()
    failed ||= said.wrong.length > 0 || said.missed.length > 0
    console.log(`${said.wrong.length === 0 ? '✓' : '✗'} ${name}: ${said.right} right, ${said.wrong.length} wrong (${said.kinds.join(', ')}); ${said.frames} frames, ${(said.bytes / 1000).toFixed(0)} kB; ${said.resting} in 3 s of rest; a jump drawn within ${said.slowest.toFixed(0)} ms`)
    for (const line of [...said.wrong.slice(0, 12), ...said.missed.slice(0, 4)]) console.log(`    ${line}`)
    const other = await opened()
    const log = await other.evaluate(in_log)
    await other.close()
    failed ||= log.wrong.length > 0
    console.log(`${log.wrong.length === 0 ? '✓' : '✗'} ${name}, the message log: ${log.right} right, ${log.wrong.length} wrong`)
    for (const line of log.wrong.slice(0, 8)) console.log(`    ${line}`)
    if (!COST) return
    // One after the other: each has the machine to itself.
    for (const records of [false, true, false, true]) {
      const one = await opened()
      console.log(`  ${name} ${records ? 'recorded' : 'alone   '}`, JSON.stringify(await one.evaluate(in_cost, records)))
      await one.close()
    }
  } finally {
    await browser.close()
  }
}
const wanted = ['chromium', 'webkit'].filter((name) => ONLY === undefined || ONLY === name)
if (COST) for (const name of wanted) await run(name)
else await Promise.all(wanted.map(run))
server.close()
process.exit(failed ? 1 : 0)
