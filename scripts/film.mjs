#!/usr/bin/env node
/**
 * Make the README's films, by the core's own recorder and player:
 *
 *   node scripts/film.mjs [replay|white ...]
 *
 * 1. bundles the stage (`film/stage.ts`) and the visit it records (`film/visit.ts`) with esbuild and
 *    serves them at 127.0.0.1, with a booking that fails (500, no body);
 * 2. opens the stage in Chromium, headed, as an app window 1280×720, and drives the visit as a
 *    person would: a name, a masked phone, Book, then rage taps (`replay`); or a name while the
 *    player is broken under it (`white`, the probe's drill);
 * 3. films the window with scrawl (`scrawl record --window`, silent), beside anything else filming;
 * 4. cuts each with ffmpeg into `docs/<film>.mp4` and `docs/<film>.gif`, the last half second
 *    fading into the first so the loop has no seam.
 *
 * Needs `scrawl` and `ffmpeg` on PATH and Playwright's Chromium (as `probe.mjs` finds it). The
 * timings below are the film's score: change them with the README's films side by side.
 */
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { build } from 'esbuild'

const CORE = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DOCS = join(CORE, 'docs')
const ENGINES = join(homedir(), '.cache', 'pace', 'playwright')
const TITLE = 'replay-core film'
const W = 1280
const H = 720

const films = process.argv.slice(2).length > 0 ? process.argv.slice(2) : ['replay', 'white']
const fail = (why, code = 1) => {
  process.stderr.write(`film: ${why}\n`)
  process.exit(code)
}
for (const tool of ['scrawl', 'ffmpeg']) {
  try {
    execFileSync('which', [tool], { stdio: 'ignore' })
  } catch {
    fail(`${tool} is not on PATH`, 3)
  }
}

/* ── The pages ───────────────────────────────────────────────────────────── */

const bundle = async (entry) =>
  (await build({ entryPoints: [join(CORE, 'scripts', 'film', entry)], bundle: true, write: false, format: 'iife', platform: 'browser', target: 'es2022', logLevel: 'silent' }))
    .outputFiles[0]?.text ?? ''
const STAGE_JS = await bundle('stage.ts')
const VISIT_JS = await bundle('visit.ts')
const RRWEB_CSS = readFileSync(join(CORE, 'node_modules', '@rrweb', 'replay', 'dist', 'style.css'), 'utf8')

const STAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${TITLE}</title><style>${RRWEB_CSS}
*{box-sizing:border-box}
html,body{margin:0;height:100%;overflow:hidden;background:#0f1115;color:#ecebe7;font:500 18px/1.3 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.panes{position:absolute;left:40px;top:26px;display:flex;gap:32px}
.label{display:flex;align-items:center;gap:10px;height:40px;font-size:21px;font-weight:650;color:#b9b7b1}
.label i{width:10px;height:10px;border-radius:50%;background:#56cf86}
.replay .label i{background:#78a6ff}
.frame{position:relative;width:584px;height:430px;border-radius:14px;overflow:hidden;background:#fbfaf7;box-shadow:0 0 0 1px #262a33,0 24px 60px -24px #000;transition:box-shadow .25s}
.frame .page{display:block;border:0;width:584px;height:430px}
.frame>.replayer-mouse{pointer-events:none}
.broke .replay .frame{box-shadow:0 0 0 3px #ff5a52,0 24px 60px -24px #000}
.replay .replayer-wrapper{position:relative}
.replay iframe{border:0;display:block}
.problem{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:#fff;color:#1c1b19;opacity:0;transition:opacity .2s}
.problem strong{font-size:30px;font-weight:700;color:#c8302a}
.problem code{font:600 19px/1.3 ui-monospace,SFMono-Regular,Menlo,monospace;padding:6px 12px;border-radius:8px;background:#f1efe9}
.problem span{font-size:19px;color:#55524c}
.white .problem{opacity:1;transition-delay:.35s}
.white .replay .frame{box-shadow:0 0 0 3px #ff5a52,0 24px 60px -24px #000}
.told-story{position:absolute;left:40px;top:510px}
.told-story i{background:#f0a04b}
.film-white .caption{top:560px}
.film-white .told-story,.film-white .story{display:none}
.story{position:absolute;left:40px;right:40px;top:554px;display:flex;flex-wrap:wrap;gap:12px}
.chip{font-size:24px;padding:9px 18px;border-radius:999px;background:#1c2028;color:#d9d7d1;box-shadow:inset 0 0 0 1px #2d323d;animation:in .24s cubic-bezier(.2,.8,.2,1)}
.chip.bad{background:#3b1716;color:#ffb4ae;box-shadow:inset 0 0 0 1px #6e2521}
.chip b{margin-left:7px;font-weight:750}
@keyframes in{from{opacity:0;transform:translateY(10px) scale(.96)}}
.caption{position:absolute;left:0;right:0;top:640px;text-align:center;font-size:34px;font-weight:680;letter-spacing:-.01em;opacity:0;transform:translateY(6px);transition:opacity .3s,transform .3s cubic-bezier(.2,.8,.2,1)}
.said .caption{opacity:1;transform:none}
</style></head><body><script>${STAGE_JS}</script></body></html>`

const VISIT = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Book a table</title><style>
body{margin:0;background:#fbfaf7;color:#1c1b19;font:16px/1.4 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
main{padding:30px 36px}
h1{font-size:27px;margin:0 0 2px;letter-spacing:-.01em}
p{margin:0 0 22px;color:#7a776f;font-size:16px}
label{display:block;font-size:13px;font-weight:650;color:#55524c;margin:0 0 6px}
input,textarea{display:block;width:100%;box-sizing:border-box;font:inherit;font-size:18px;padding:10px 12px;border:1px solid #d9d6cf;border-radius:10px;background:#fff;color:#1c1b19;margin:0 0 16px;outline:none}
input:focus{border-color:#1c1b19}
textarea{height:52px;resize:none}
.row{display:flex;gap:14px}.row>div{flex:1}
button{font:inherit;font-weight:650;font-size:18px;padding:12px 30px;border:0;border-radius:999px;background:#1c1b19;color:#fff}
</style></head><body><main>
<h1>Book a table</h1><p>Friday · 19:30 · 2 seats</p>
<div class="row"><div><label for="name">Name</label><input id="name" autocomplete="off"></div>
<div><label for="phone">Phone</label><input id="phone" autocomplete="off"></div></div>
<label for="note">Note for the kitchen</label><div data-replay-block><textarea id="note">Peanut allergy, table by the window</textarea></div>
<button id="book">Book</button>
</main><script>${VISIT_JS}</script></body></html>`

const server = createServer((request, response) => {
  if (request.method === 'POST' && request.url === '/admin/replays/film/drawn') {
    process.stdout.write('film: the site was told the replay drew nothing\n')
    return void response.writeHead(204).end()
  }
  if (request.method === 'POST' && request.url === '/api/book') {
    setTimeout(() => response.writeHead(500).end(), 280)
    return
  }
  const page = request.url === '/visit' ? VISIT : request.url?.startsWith('/?') || request.url === '/' ? STAGE : null
  if (page === null) return void response.writeHead(404).end()
  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const address = server.address()
const ORIGIN = `http://127.0.0.1:${typeof address === 'object' && address !== null ? address.port : 0}`

/* ── The browser, as an app window ───────────────────────────────────────── */

if (process.env['PLAYWRIGHT_BROWSERS_PATH'] === undefined && existsSync(ENGINES)) process.env['PLAYWRIGHT_BROWSERS_PATH'] = ENGINES
const { chromium } = await import('playwright-core')

const wait = (ms) => new Promise((done) => setTimeout(done, ms))

/** A pointer that glides, eased out, as a hand moves one; Playwright's own jumps. */
const glide = async (page, from, to, ms) => {
  const steps = Math.max(2, Math.round(ms / 16))
  for (let step = 1; step <= steps; step++) {
    const t = 1 - (1 - step / steps) ** 3
    await page.mouse.move(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t)
    await wait(ms / steps)
  }
  return to
}
/**
 * Where a part of the visit is, in the window's pixels. The stage is zoomed to fill its window and
 * the visit is a frame inside it, so the way in is measured, not worked out: the pointer is put at
 * two places and the visit says where it saw it each time.
 */
const way_in = async (page) => {
  const seen_at = async (x, y) => {
    await page.mouse.move(x, y)
    await wait(80)
    return page.evaluate(() => globalThis.seen())
  }
  const [a, b] = [await seen_at(200, 200), await seen_at(600, 500)]
  const sx = (b.x - a.x) / 400
  const sy = (b.y - a.y) / 300
  return async (selector) => {
    const box = await page.evaluate((selector) => {
      const part = document.querySelector('iframe.page')?.contentDocument?.querySelector(selector)
      const rect = part?.getBoundingClientRect()
      return rect === undefined ? null : { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    }, selector)
    if (box === null) fail(`${selector} is not on the visit`)
    return { x: 200 + (box.x - a.x) / sx, y: 200 + (box.y - a.y) / sy }
  }
}

/** The score of each film, from the moment scrawl is filming: what the hand does, and when. */
const SCORES = {
  replay: async (page, centre, at, zoom) => {
    const name = await centre('#name')
    const phone = await centre('#phone')
    const book = await centre('#book')
    let hand = { x: 330 * zoom, y: 420 * zoom }
    await at(700)
    hand = await glide(page, hand, name, 280)
    await page.mouse.click(hand.x, hand.y)
    await page.keyboard.type('Mali Chen', { delay: 45 })
    await at(1_700)
    hand = await glide(page, hand, phone, 260)
    await page.mouse.click(hand.x, hand.y)
    await page.keyboard.type('081 234 5678', { delay: 35 })
    await at(2_750)
    hand = await glide(page, hand, book, 300)
    await page.mouse.click(hand.x, hand.y)
    await at(3_750)
    for (let tap = 0; tap < 4; tap++) {
      await page.mouse.click(hand.x + (tap % 2) * 3, hand.y - (tap % 2) * 2)
      await wait(95)
    }
    await at(5_000)
    await page.evaluate(() => globalThis.say())
    await at(7_800)
  },
  white: async (page, centre, at, zoom) => {
    const name = await centre('#name')
    const phone = await centre('#phone')
    let hand = { x: 330 * zoom, y: 420 * zoom }
    await at(600)
    hand = await glide(page, hand, name, 280)
    await page.mouse.click(hand.x, hand.y)
    await page.keyboard.type('Mali Chen', { delay: 45 })
    await at(1_900)
    await page.evaluate(() => globalThis.white())
    hand = await glide(page, hand, phone, 260)
    await page.mouse.click(hand.x, hand.y)
    await page.keyboard.type('081 234 5678', { delay: 40 })
    await at(3_200)
    await page.evaluate(() => globalThis.say())
    await at(6_000)
  },
}

/** What each take must end with, or it is not kept: the marks on its story, or the problem named. */
const KEPT = {
  replay: (said) => ['POST /api/book · 500', 'rage tap'].every((words) => said.chips.includes(words)),
  white: (said) => said.named === "drawn_problem → 'blank'",
}

/** Film one score: the window filmed by scrawl from before the hand moves until after it stops. */
const shoot = async (film) => {
  const profile = mkdtempSync(join(tmpdir(), 'replay-film-'))
  const context = await chromium.launchPersistentContext(profile, {
    headless: false,
    viewport: null,
    args: [`--app=${ORIGIN}/?film=${film}`, `--window-size=${W},${H}`, '--window-position=120,90', '--hide-scrollbars'],
  })
  const page = context.pages().find((open) => open.url().includes('film=')) ?? (await context.waitForEvent('page'))
  await page.waitForLoadState('load')
  const cdp = await context.newCDPSession(page)
  const { windowId } = await cdp.send('Browser.getWindowForTarget')
  // Something on this Mac maximizes a new window and parks it in the screen's corner; sizing it
  // while it is filmed makes the film's scale jump. So the window is left to settle, and the stage
  // (W×H) is zoomed to fill whatever page it got, then cut out of the film (`cut`).
  let settled = ''
  for (let tries = 0; tries < 20; tries++) {
    await wait(400)
    const now = JSON.stringify((await cdp.send('Browser.getWindowBounds', { windowId })).bounds)
    if (now === settled) break
    settled = now
  }
  const zoom = await page.evaluate(([w, h]) => {
    const zoom = Math.min(innerWidth / w, innerHeight / h)
    document.documentElement.style.zoom = String(zoom)
    return zoom
  }, [W, H])
  const page_size = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }))
  process.stdout.write(`${film}: window ${settled}, page ${JSON.stringify(page_size)}, zoom ${zoom}\n`)
  await page.bringToFront()
  const frame = page.frameLocator('iframe.page')
  await frame.locator('#book').waitFor()
  // A person's own input proves the visit is theirs; until then the recorder holds it, and the replay is empty.
  const centre = await way_in(page)
  await page.mouse.move(330 * zoom, 420 * zoom)
  await page.waitForFunction(() => document.querySelector('.replay iframe') !== null, null, { timeout: 10_000 })
  await wait(1_200)

  const out = join(mkdtempSync(join(tmpdir(), 'replay-film-raw-')), `${film}.scrawl`)
  const filming = spawn('scrawl', ['record', '--window', TITLE, '--duration', '12', '--out', out], { stdio: ['ignore', 'pipe', 'pipe'] })
  let said = ''
  // scrawl says it is recording once it is: the film's clock starts there (its video, `videoOffsetMs` after).
  let filming_from = 0
  const heard = (chunk) => {
    if (filming_from === 0 && String(chunk).includes('Recording')) filming_from = Date.now()
    said += chunk
  }
  filming.stdout.on('data', heard)
  filming.stderr.on('data', heard)
  const ended = new Promise((done) => filming.on('exit', done))
  await wait(1_500)
  const begun = Date.now()
  const at = async (ms) => wait(Math.max(0, begun - Date.now() + ms))
  await SCORES[film](page, centre, at, zoom)
  const ended_at = Date.now()
  const said_at_end = await page.evaluate(() => ({
    chips: [...document.querySelectorAll('.chip')].map((chip) => chip.dataset.words ?? ''),
    named: document.querySelector('.named')?.textContent ?? '',
  }))
  const window_size = (await cdp.send('Browser.getWindowBounds', { windowId })).bounds
  const code = await ended
  await context.close()
  if (code !== 0) fail(`scrawl ended ${code}: ${said.trim()}`, 4)
  if (!KEPT[film](said_at_end)) fail(`the ${film} take did not show what it is for: ${JSON.stringify(said_at_end)}`)
  if (filming_from === 0) fail('scrawl never said it was recording', 4)
  return { out, begun, ended_at, filming_from, zoom, page_size, window_size }
}

/* ── The cut ─────────────────────────────────────────────────────────────── */

const run = (args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: ['ignore', 'ignore', 'inherit'] })
const even = (n) => 2 * Math.floor(n / 2)

/** The seam: the last half second fades into the first, which is still (each score opens on a hold). */
const SEAM = 0.5

/**
 * Cut a take: from the moment the score began to its end, the stage out of the window (the window's
 * frame and what the zoom left over trimmed), the seam faded in, then an mp4 and a gif of it.
 */
const cut = (film, shot) => {
  const bundle = JSON.parse(readFileSync(join(shot.out, 'scrawl.json'), 'utf8'))
  const filmed_from = shot.filming_from + (bundle.videoOffsetMs ?? 0)
  const from = (shot.begun - filmed_from) / 1000
  const length = (shot.ended_at - shot.begun) / 1000
  const scale = bundle.target.frame.width / shot.window_size.width
  const scaled = 1280 / bundle.target.frame.width
  const f = scale * scaled
  const crop = {
    w: even(W * shot.zoom * f),
    h: even(H * shot.zoom * f),
    x: 0,
    y: Math.round((shot.window_size.height - shot.page_size.h) * f),
  }
  const clip = join(dirname(shot.out), `${film}.clip.mp4`)
  run(['-ss', String(from), '-t', String(length), '-i', join(shot.out, 'recording.mp4'), '-vf', `crop=${crop.w}:${crop.h}:${crop.x}:${crop.y},fps=30,format=yuv420p`, '-c:v', 'libx264', '-crf', '12', clip])
  const mp4 = join(DOCS, `${film}.mp4`)
  run([
    '-i', clip, '-i', clip,
    '-filter_complex', `[0][1]xfade=transition=fade:duration=${SEAM}:offset=${(length - SEAM).toFixed(3)},trim=0:${length.toFixed(3)},setpts=PTS-STARTPTS,format=yuv420p[v]`,
    '-map', '[v]', '-c:v', 'libx264', '-crf', '20', '-preset', 'slow', '-movflags', '+faststart', '-an', mp4,
  ])
  const gif = join(DOCS, `${film}.gif`)
  run([
    '-i', mp4,
    '-filter_complex', 'fps=20,scale=880:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle',
    '-loop', '0', gif,
  ])
  return { mp4, gif, from, length, crop }
}

mkdirSync(DOCS, { recursive: true })
for (const film of films) {
  if (!(film in SCORES)) fail(`no film ${film}: ${Object.keys(SCORES).join(', ')}`, 2)
  const made = cut(film, await shoot(film))
  process.stdout.write(`${film}: ${made.length.toFixed(1)} s from ${made.from.toFixed(2)} s, ${made.crop.w}×${made.crop.h} → ${made.mp4}, ${made.gif}\n`)
}
server.close()
