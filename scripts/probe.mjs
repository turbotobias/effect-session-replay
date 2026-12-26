#!/usr/bin/env node
/**
 * The nightly probe (v0.5.0): in every product, a visit recorded, sent, kept, read back and played
 * end to end, through production, with nothing of anyone's but its own.
 *
 *   node scripts/probe.mjs [--only <product>] [--break <product>] [--quiet] [--install]
 *
 * For each product in products.json with a `probe`:
 *
 * 1. **Record.** Chromium opens the product's own public page (`probe.page`), or for a product that
 *    records a guest only once they share their visit (Keawloon), an invented page served at its
 *    origin that loads its production recorder (`probe.invented`). The product's gate cookie says
 *    `probe` (`effect-session-replay/gate`): the gate records this machine, and the Worker keeps its visit
 *    apart from every reader's, listed nowhere and told to nothing of the product's. The probe
 *    moves, clicks a heading or a paragraph, scrolls, types nothing, and leaves (the last chunk
 *    goes as the page closes). Every chunk must be answered 2xx.
 * 2. **Read back** its own visit, once (`probe_route` / `marks_probe_route`): every chunk it sent,
 *    gzip that opens.
 * 3. **Play** it in that format's player in Chromium, with the check a console runs
 *    (`scripts/probe/page.ts`): the DOM through the core's player and censorer, marks over today's
 *    page from the product, the log read and drawn. Where the product's own player can be driven
 *    without a sign-in (`probe.player`: Keawloon's app player), there too.
 * 4. **The count**: how many replays the product's consoles found wanting in the last day
 *    (`health_route` / `marks_health_route`).
 *
 * Anything wrong pages a person (ntfy, `ALERT_URL` read by name from Pace's apps/web/.dev.vars,
 * as Pace's ops calendar does; a macOS notification when it cannot), and nothing is said when all
 * is well. Every run is a line in ~/Library/Logs/effect-session-replay/probe.log. `--break <product>` is the
 * drill: that product's visit played deliberately broken (a white page, a page gone, a log of
 * nothing), to prove the page reaches a person. `--quiet` pages nobody (prints only).
 * `--install` writes and loads the LaunchAgent `com.effect-session-replay.probe`, nightly at 04:20.
 *
 * Exit 0 all well, 1 something wrong, 2 the command line.
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { build } from 'esbuild'

const CORE = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const LOGS = join(homedir(), 'Library', 'Logs', 'effect-session-replay')
const ENGINES = join(homedir(), '.cache', 'pace', 'playwright')
const DEV_VARS = join(homedir(), 'code', 'pace', 'apps', 'web', '.dev.vars')
const LABEL = 'com.effect-session-replay.probe'
const HEAD_HEADER = 'x-replay-head'
/** Where the probe's own pages are served, at each product's origin: never a page of the product's. */
const OWN = '/__replay-probe'

/** How many places on a page the probe taps, looking for one where nothing answers. */
const SPOTS_MOST = 5
/** The longest the probe waits for the recorder's first chunk (measured: 5 to 11 s after the load). */
const RECORDER_MS = 20_000

const args = process.argv.slice(2)
const value_of = (flag) => {
  const at = args.indexOf(flag)
  return at === -1 ? undefined : args[at + 1]
}
const only = value_of('--only')
const drill = value_of('--break')
const quiet = args.includes('--quiet')
const say = (line) => process.stdout.write(`${line}\n`)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/* ── Installing ──────────────────────────────────────────────────────────── */

if (args.includes('--install')) {
  const plist = join(homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`)
  mkdirSync(LOGS, { recursive: true })
  const string = (value) => `<string>${value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</string>`
  // The runtime manager's shim, not this run's own path: an upgrade of Node would leave a versioned
  // path behind, and the night's run would fail where nobody reads.
  const shim = join(homedir(), '.vite-plus', 'bin', 'node')
  const node = existsSync(shim) ? shim : process.execPath
  writeFileSync(
    plist,
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>${string(LABEL)}
  <key>ProgramArguments</key>
  <array>${string(node)}${string(join(CORE, 'scripts', 'probe.mjs'))}</array>
  <key>WorkingDirectory</key>${string(CORE)}
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key>${string(`${dirname(node)}:/usr/bin:/bin:/usr/sbin:/sbin`)}</dict>
  <key>StartCalendarInterval</key>
  <dict><key>Hour</key><integer>4</integer><key>Minute</key><integer>20</integer></dict>
  <key>StandardOutPath</key>${string(join(LOGS, 'launchd.log'))}
  <key>StandardErrorPath</key>${string(join(LOGS, 'launchd.log'))}
</dict>
</plist>
`,
  )
  const domain = `gui/${userInfo().uid}`
  try {
    execFileSync('launchctl', ['bootout', `${domain}/${LABEL}`], { stdio: 'ignore' })
  } catch {}
  execFileSync('launchctl', ['bootstrap', domain, plist])
  say(`installed ${LABEL}: nightly at 04:20 (and at wake, when it was asleep then); its runs in ${join(LOGS, 'probe.log')}`)
  process.exit(0)
}

/* ── What to probe ───────────────────────────────────────────────────────── */

const products = JSON.parse(readFileSync(join(CORE, 'products.json'), 'utf8')).products.filter(
  (product) => product.probe !== undefined && (only === undefined || product.name === only),
)
if (products.length === 0) {
  process.stderr.write(`probe: products.json names no product with a probe${only === undefined ? '' : ` called "${only}"`}\n`)
  process.exit(2)
}
if (drill !== undefined && !products.some((product) => product.name === drill)) {
  process.stderr.write(`probe: --break names "${drill}", which is not probed here\n`)
  process.exit(2)
}

/** A secret from the keychain, by its item's name: never printed. */
const keychain = (item) => execFileSync('security', ['find-generic-password', '-s', item, '-w'], { encoding: 'utf8' }).trim()

/** A value of Pace's apps/web/.dev.vars, by name: never printed. */
const dev_var = (name) => {
  if (!existsSync(DEV_VARS)) return undefined
  for (const line of readFileSync(DEV_VARS, 'utf8').split('\n')) {
    const match = /^\s*([A-Z_]+)\s*=\s*"?([^"]*)"?\s*$/.exec(line)
    if (match?.[1] === name && match[2] !== '') return match[2]
  }
  return undefined
}

/* ── The browser and the players ─────────────────────────────────────────── */

const bundled = await build({
  entryPoints: [join(CORE, 'scripts', 'probe', 'page.ts')],
  bundle: true,
  write: false,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  logLevel: 'silent',
})
const PLAYERS = bundled.outputFiles[0]?.text ?? ''
if (process.env['PLAYWRIGHT_BROWSERS_PATH'] === undefined && existsSync(ENGINES)) process.env['PLAYWRIGHT_BROWSERS_PATH'] = ENGINES
// Playwright reads where its engines are as it loads: after the path is set.
const { chromium } = await import('playwright-core')
const browser = await chromium.launch(process.env['EFFECT_SESSION_REPLAY_CHROMIUM'] === undefined ? {} : { executablePath: process.env['EFFECT_SESSION_REPLAY_CHROMIUM'] })

/** The probe's own pages, served at the product's origin. */
const PLAY_PAGE = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>replay probe</title></head><body></body></html>'
const GONE_PAGE = '<!doctype html><html><body><h1>Not found</h1></body></html>'

/** An invented page (a product that records only a visit a guest shares): its recorder from production. */
const invented_page = (recorder, session) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>A page the replay probe made up</title></head>
<body>
<header><h1>The replay probe</h1></header>
<main>
<p>An invented page, recorded by this product's own recorder every night, sent, read back and played.</p>
<iframe title="a frame of the page's own" srcdoc="<p>inside a frame</p>" style="width:240px;height:90px"></iframe>
<section data-chat><p>A chat panel, left out as the product leaves its chat out.</p><input aria-label="nothing" value=""></section>
<p>More of the page, to scroll to.</p><div style="height:1400px"></div><p>The end of the page.</p>
</main>
<script>${Object.entries(session)
  .map(([key, value]) => `sessionStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(JSON.stringify(value))});`)
  .join('')}</script>
<script src="${recorder}"></script>
</body></html>`

/** A context for one product: its own pages served, the pass on every request to its origin and none elsewhere. */
const context_for = async (probe, pass, pages, cookie) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
  if (cookie) await context.addCookies([{ name: probe.cookie, value: 'probe', url: probe.origin }])
  await context.route(`${probe.origin}/**`, (route) => {
    const url = new URL(route.request().url())
    const own = pages[url.pathname]
    if (own !== undefined) return route.fulfill({ status: own.status ?? 200, contentType: 'text/html', body: own.body })
    return pass === undefined ? route.continue() : route.continue({ headers: { ...route.request().headers(), [pass.header]: pass.value } })
  })
  return context
}

/** A chunk the recorder sent, by its address: dom and log `<base>/replay/<id>/<seq>`, marks `<base>/replays?id=…&seq=…`. */
const chunk_of = (probe, href) => {
  const url = new URL(href)
  if (url.origin !== probe.origin) return null
  if (probe.format === 'marks') {
    if (url.pathname !== `${probe.base}/replays`) return null
    const id = url.searchParams.get('id')
    const seq = Number(url.searchParams.get('seq'))
    return id === null ? null : { id, seq }
  }
  const match = new RegExp(`^${probe.base}/replay/([0-9a-f]{32})/(\\d+)$`).exec(url.pathname)
  return match === null ? null : { id: match[1], seq: Number(match[2]) }
}

/* ── One product ─────────────────────────────────────────────────────────── */

const probe_one = async (product) => {
  const probe = product.probe
  const broken = drill === product.name
  const problems = []
  const pass = probe.pass === undefined ? undefined : { header: probe.pass.header, value: keychain(probe.pass.keychain) }
  const headers = { 'user-agent': 'effect-session-replay-probe (+https://github.com/turbotobias/effect-session-replay)', ...(pass === undefined ? {} : { [pass.header]: pass.value }) }

  // 1. Record.
  const pages = { [`${OWN}/play`]: { body: PLAY_PAGE }, [`${OWN}/gone`]: { status: 404, body: GONE_PAGE } }
  let visit_path = probe.page
  if (probe.invented !== undefined) {
    const home = await (await fetch(`${probe.origin}/`, { headers })).text()
    const recorder = new RegExp(`${probe.invented.recorder}="([^"]+)"`).exec(home)?.[1]
    if (recorder === undefined) return [`its home page names no recorder (${probe.invented.recorder})`]
    // What the product's page keeps for a visit its guest shares, made up: `$uuid` a new id, `$now` this moment.
    const id = crypto.randomUUID()
    const now = Date.now()
    const made_up = (value) =>
      value === '$uuid' ? id : value === '$now' ? now : typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, made_up(inner)])) : value
    const session = made_up(probe.invented.session)
    visit_path = `${OWN}/visit`
    pages[visit_path] = { body: invented_page(recorder, session) }
  }
  // Every chunk as it goes out: the request event always fires. An answer is read where the browser reports
  // one; a chunk sent as the page goes, or one whose answer the core's fetch client aborts once it has it
  // (Playwright then calls it failed), has none, and the read-back below decides whether the door kept it.
  const sent = []
  const answers = []
  const recording = await context_for(probe, pass, pages, true)
  recording.on('request', (request) => {
    const chunk = chunk_of(probe, request.url())
    if (chunk === null || request.method() !== 'POST') return
    // What the visit's story says so far (v0.4.0) goes with every chunk: the head's `story`, a marks address's `s`.
    const summary = probe.format === 'marks' ? new URL(request.url()).searchParams.get('s') : request.headers()[HEAD_HEADER]
    sent.push({ ...chunk, head: request.headers()[HEAD_HEADER], summary })
  })
  recording.on('response', (response) => {
    const chunk = chunk_of(probe, response.url())
    if (chunk !== null && response.request().method() === 'POST') answers.push({ ...chunk, status: response.status() })
  })
  const page = await recording.newPage()
  let tapped = false
  /** What the page did while it was tapped, at each spot tried. */
  const answered = []
  try {
    await page.goto(`${probe.origin}${visit_path}`, { waitUntil: 'load', timeout: 30_000 })
    // Nothing done before the recorder is there: its first chunk says so. One that came later than the probe's taps was
    // reported as a story without them (v0.16.0, the first visit after a deploy). Keawloon's sends none while a page rests.
    for (let waited = 0; waited < RECORDER_MS && sent.length === 0; waited += 100) await wait(100)
    for (const [x, y] of [[60, 120], [180, 260], [240, 420], [120, 360]]) await page.mouse.move(x, y, { steps: 4 })
    // Clicks a person might make on nothing in particular: a heading or a paragraph, never a link or a control. A
    // card with a link in it may open wherever it is pressed (Pace's race cards), so a card's words are tried last.
    const spots = await page.evaluate(() =>
      [...document.querySelectorAll('h1, h2, p')].flatMap((element) => {
        if (element.closest('a, button, label, input, select, textarea, summary, [role="button"], [onclick]') !== null) return []
        const box = element.getBoundingClientRect()
        if (box.width <= 20 || box.height <= 8 || box.top < 0 || box.bottom > innerHeight) return []
        const spot = { x: box.left + Math.min(10, box.width / 2), y: box.top + box.height / 2 }
        return element.contains(document.elementFromPoint(spot.x, spot.y)) ? [{ ...spot, card: element.closest('article, li')?.querySelector('a[href]') != null }] : []
      }).toSorted((one, other) => Number(one.card) - Number(other.card)),
    )
    // Three on the same spot within a second: the story's rage (v0.4.0), on something that does nothing. A page that
    // changed as it was tapped answered, and is no rage (v0.8.3), so the next spot is tried, further than a burst away.
    for (const spot of spots.slice(0, SPOTS_MOST)) {
      await page.evaluate(() => {
        globalThis.__probe_seen = []
        globalThis.__probe_watch = new MutationObserver((changes) => {
          for (const { type, attributeName, target } of changes)
            globalThis.__probe_seen.push(`${type}${attributeName === null ? '' : ` ${attributeName}`} on <${(target.nodeType === 1 ? target : target.parentElement)?.localName}>`)
        })
        globalThis.__probe_watch.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true })
      })
      for (let tap = 0; tap < 3; tap += 1) await page.mouse.click(spot.x, spot.y, { delay: 40 })
      const changed = await page.evaluate(() => {
        globalThis.__probe_watch.disconnect()
        return [...new Set(globalThis.__probe_seen)].slice(0, 3)
      })
      tapped = changed.length === 0
      if (tapped) break
      answered.push(changed.join(', '))
      await wait(1_100)
    }
    // A request to the product's own origin that fails: the probe's own missing page, answered here, never the product.
    await page.evaluate((path) => fetch(path).then(() => undefined, () => undefined), `${OWN}/gone`)
    await page.mouse.wheel(0, 500)
    await wait(1_000)
    await page.mouse.wheel(0, -250)
    await wait(2_500)
    // The tab hidden, as a reader switching away: each recorder sends what it holds while the page is still
    // here, so its answer is seen. Then leaving sends anything after, as a closing tab does.
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
      Object.defineProperty(document, 'hidden', { value: true, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await wait(2_500)
    await page.goto('about:blank')
    await wait(3_000)
  } catch (error) {
    problems.push(`the page did not open or play along: ${String(error).split('\n')[0]}`)
  }
  await recording.close()

  if (sent.length === 0) return [...problems, 'the recorder sent nothing (is the gate on v0.5.0, and the cookie its own?)']
  const refused = answers.filter((answer) => answer.status < 200 || answer.status > 299)
  if (refused.length > 0) problems.push(`the door answered ${refused.map((answer) => answer.status).join(', ')}`)
  const id = sent[0].id
  const seqs = [...new Set(sent.filter((chunk) => chunk.id === id).map((chunk) => chunk.seq))]
  const started = (() => {
    try {
      return JSON.parse(sent.find((chunk) => chunk.head !== undefined)?.head ?? '{}').started
    } catch {
      return undefined
    }
  })()

  // 2. Read back.
  await wait(1_000)
  const read_url =
    probe.format === 'marks' ? `${probe.origin}${probe.base}/replays/probe?id=${id}` : `${probe.origin}${probe.base}/replay/${id}/probe?started=${started}`
  const read = await fetch(read_url, { method: 'POST', headers })
  if (!read.ok) return [...problems, `reading its visit back was answered ${read.status}`]
  const taken = await read.json()
  const texts = []
  for (const chunk of taken.chunks ?? []) {
    try {
      texts.push(gunzipSync(Buffer.from(chunk, 'base64')).toString('utf8'))
    } catch {
      problems.push('a chunk read back is not gzip')
    }
  }
  if (texts.length < seqs.length) problems.push(`it kept ${texts.length} of the ${seqs.length} chunks the recorder sent`)

  // 3. Play, in the format's player: on the probe's own page at the product's origin.
  const playing = await context_for(probe, pass, pages, false)
  const player = await playing.newPage()
  try {
    await player.goto(`${probe.origin}${OWN}/play`)
    await player.addScriptTag({ content: PLAYERS })
    const heard =
      probe.format === 'marks'
        ? await player.evaluate(([texts, instead]) => globalThis.probe_marks(texts, instead), [texts, broken ? `${OWN}/gone` : null])
        : await player.evaluate(([format, texts, broken]) => globalThis[format === 'dom' ? 'probe_dom' : 'probe_log'](texts, broken), [probe.format, texts, broken])
    for (const one of heard) if (one.problem !== null) problems.push(`the ${probe.format} player: ${one.problem} at ${one.at}`)
  } catch (error) {
    problems.push(`the ${probe.format} player did not play: ${String(error).split('\n')[0]}`)
  }

  // The visit's story (v0.4.0): what the probe did comes back, as the format's player reads it, and counted in
  // the summary that went with the chunks (and, for a DOM or log visit, the head the Worker kept).
  try {
    const story = await player.evaluate(([format, texts]) => globalThis.probe_story(format, texts), [probe.format, texts])
    const kinds = new Set(story.map((mark) => mark.k))
    if (!story.some((mark) => mark.k === 'request' && mark.path === `${OWN}/gone` && mark.status === 404))
      problems.push(`its story is missing the failed request (it holds: ${[...kinds].join(', ') || 'nothing'})`)
    if (tapped && !kinds.has('rage')) problems.push(`its story is missing the three taps (it holds: ${[...kinds].join(', ') || 'nothing'})`)
    if (!tapped)
      problems.push(`the probe found nothing plain to tap, so the story’s taps went unchecked${answered.length === 0 ? '' : ` (the page changed under each: ${answered.join('; ')})`}`)
    const said = (() => {
      try {
        return JSON.parse(sent.filter((chunk) => chunk.id === id).at(-1)?.summary ?? '{}').story
      } catch {
        return undefined
      }
    })()
    const kept = probe.format === 'marks' ? said : taken.replay?.story
    if (kept === undefined) problems.push(`its story's summary did not ${probe.format === 'marks' ? 'go with the chunks' : 'reach the kept head'}`)
    else if (kept.failed < 1 || (tapped && kept.rage < 1)) problems.push(`its story's summary counts ${kept.failed} failed and ${kept.rage} rage`)
  } catch (error) {
    problems.push(`its story did not read: ${String(error).split('\n')[0]}`)
  }

  // …and in the product's own player, where one can be driven without a sign-in.
  if (probe.player !== undefined) {
    const own = await playing.newPage()
    try {
      await own.addInitScript(() => {
        const told = []
        Object.assign(window, { __probe_told: told, webkit: { messageHandlers: { rp: { postMessage: (said) => told.push(said) } } } })
      })
      await own.goto(`${probe.origin}${probe.player}`, { waitUntil: 'load', timeout: 30_000 })
      // The drill breaks the format's player above; the product's own plays what was kept.
      await own.evaluate((texts) => {
        const rp = Reflect.get(window, 'rp')
        for (const text of texts) rp.add(text)
        rp.start(0, true)
      }, texts)
      await wait(4_000)
      const told = await own.evaluate(() => Reflect.get(window, '__probe_told'))
      const failed = told.find((said) => typeof said === 'object' && said !== null && 'failed' in said)
      const body = await own.evaluate(() => document.querySelector('iframe')?.contentDocument?.body?.childElementCount ?? -1)
      if (failed !== undefined) problems.push(`its own player (${probe.player}) said ${failed.failed}`)
      else if (body <= 0) problems.push(`its own player (${probe.player}) drew ${body < 0 ? 'no page' : 'a white page'}`)
    } catch (error) {
      problems.push(`its own player (${probe.player}) did not play: ${String(error).split('\n')[0]}`)
    }
  }
  await playing.close()

  // 4. The count.
  const health_url = probe.format === 'marks' ? `${probe.origin}${probe.base}/replays/health` : `${probe.origin}${probe.base}/replay/health`
  const health = await fetch(health_url, { headers })
  if (!health.ok) problems.push(`the count was answered ${health.status}`)
  else {
    const counted = await health.json()
    if (counted.undrawn > 0) problems.push(`its consoles could not draw ${counted.undrawn} replay${counted.undrawn === 1 ? '' : 's'} in the last day`)
  }
  return problems
}

/* ── Every product, then the page ────────────────────────────────────────── */

mkdirSync(LOGS, { recursive: true })
const results = []
for (const product of products) {
  let problems
  try {
    problems = await probe_one(product)
  } catch (error) {
    problems = [`the probe itself failed: ${String(error).split('\n')[0]}`]
  }
  results.push({ name: product.name, problems })
  say(`${problems.length === 0 ? '✓' : '✗'} ${product.name}${problems.map((problem) => `\n    ${problem}`).join('')}`)
  appendFileSync(join(LOGS, 'probe.log'), `${new Date().toISOString()}\t${product.name}\t${problems.length === 0 ? 'pass' : 'fail'}${drill === product.name ? '\tdrill' : ''}\t${problems.join('; ')}\n`)
}
await browser.close()

const failing = results.filter((result) => result.problems.length > 0)
if (failing.length > 0 && !quiet) {
  const drilled = failing.every((result) => result.name === drill)
  const title = `Replay probe: ${failing.map((result) => result.name).join(', ')}${drilled ? ' (a drill)' : ''}`
  const body = `${failing.map((result) => `${result.name}: ${result.problems.join('; ')}`).join('\n')}\n\nRun again: node ~/code/effect-session-replay/scripts/probe.mjs${failing.length === 1 ? ` --only ${failing[0].name}` : ''}`
  const alert_url = dev_var('ALERT_URL')
  let paged = false
  if (alert_url !== undefined) {
    try {
      const response = await fetch(alert_url, {
        method: 'POST',
        headers: { Title: title, Priority: drilled ? 'default' : 'urgent', Tags: drilled ? 'test_tube' : 'rotating_light' },
        body,
      })
      paged = response.ok
    } catch {}
  }
  if (!paged) {
    try {
      execFileSync('osascript', ['-e', `display notification ${JSON.stringify(body.split('\n')[0])} with title ${JSON.stringify(title)}`])
    } catch {}
  }
  say(paged ? 'paged.' : 'the page did not go out: a notification on this Mac instead.')
}
process.exit(failing.length > 0 ? 1 : 0)
