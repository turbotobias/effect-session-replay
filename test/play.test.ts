/**
 * Every format played in a real browser: the DOM format (v0.3.3), and from v0.4.0 the marks
 * format (turbotobias.com's and Setyang's: today's page in a frame, the marks over it) and the
 * log (Pace's: the chunks read and every part's state drawn), each with its check.
 *
 * The DOM format (v0.3.3): Chromium, rrweb's own `Replayer`, every event
 * through the core's `censorer`, as a product's console draws a visit. What `dom.test.ts` and
 * `frame.test.ts` read as data, drawn: a page is on the screen at every moment, never white.
 * happy-dom cannot run rrweb's player (its `document.open()` keeps the page it should clear), so
 * this is the one check of the drawing itself, and it would have caught Keawloon's white replays
 * (v0.2.0–v0.3.2): the last case draws the frame visit as v0.3.2 did, and sees white.
 *
 * Chromium: `REPLAY_CORE_CHROMIUM`, else Playwright's own engine for this version, from
 * `PLAYWRIGHT_BROWSERS_PATH` or the Mac's `~/.cache/pace/playwright` (Pace's perf lab installs them
 * there; `/Applications/Chromium.app`, 118, dies under Playwright 1.63). A browser that will not
 * start fails the test; it never passes it.
 */
import { build } from 'esbuild'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Browser, Page } from 'playwright-core'
import { afterAll, assert, beforeAll, describe, it } from 'vitest'

import type { TDomEvent } from '../src/domain/dom'
import { story_of_dom } from '../src/player-dom'
import { summary_of } from '../src/story'
import { FRAME_VISIT } from './fixtures/frame'
import { VISIT_CHUNKS } from './fixtures/visit'
import type { TDrawing, TDrawn, TMarksDrawn } from './play/page'

const HERE = dirname(fileURLToPath(import.meta.url))
const MAC_ENGINES = join(homedir(), '.cache', 'pace', 'playwright')
const ORIGIN = 'https://sample.test'

let browser: Browser
let script = ''

beforeAll(async () => {
  const bundled = await build({
    entryPoints: [join(HERE, 'play', 'page.ts')],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    logLevel: 'silent',
  })
  script = bundled.outputFiles[0]?.text ?? ''
  if (process.env['PLAYWRIGHT_BROWSERS_PATH'] === undefined && existsSync(MAC_ENGINES)) process.env['PLAYWRIGHT_BROWSERS_PATH'] = MAC_ENGINES
  const executablePath = process.env['REPLAY_CORE_CHROMIUM']
  // Playwright reads where its engines are as it loads: after the path is set.
  const { chromium } = await import('playwright-core')
  browser = await chromium.launch(executablePath === undefined ? {} : { executablePath })
}, 60_000)

afterAll(async () => {
  await browser?.close()
})

/** A page at the sample origin: a heading, a same-origin frame with its own page, a left-out part. */
const PAGE = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<h1>Hello</h1>
<iframe srcdoc="<p>inside the frame</p>" style="width:200px;height:80px"></iframe>
<div data-replay-block>secret part</div>
</body></html>`

/** A page the site no longer has: its own error page, which draws something. */
const GONE = '<!doctype html><html><body><h1>Not found</h1></body></html>'

/** A page that loads and draws nothing. */
const WHITE = '<!doctype html><html><head></head><body></body></html>'

const open = async (): Promise<Page> => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await page.route(`${ORIGIN}/**`, (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/gone') return route.fulfill({ status: 404, contentType: 'text/html', body: GONE })
    if (path === '/white') return route.fulfill({ status: 200, contentType: 'text/html', body: WHITE })
    return route.fulfill({ status: 200, contentType: 'text/html', body: PAGE })
  })
  await page.goto(`${ORIGIN}/`)
  await page.addScriptTag({ content: script })
  return page
}

const play = (page: Page, events: ReadonlyArray<TDomEvent>, drawing: TDrawing, moments: ReadonlyArray<number>) =>
  page.evaluate(
    ([events, drawing, moments]) =>
      // The test page's own function, put on the window by `play/page.ts`.
      (Reflect.get(globalThis, 'rp_play') as (e: unknown, d: unknown, m: unknown) => ReadonlyArray<TDrawn>)(events, drawing, moments),
    [events, drawing, moments] as const,
  )

describe('a visit played in Chromium', () => {
  it('whose frame’s page was recorded (before v0.3.3) is drawn at every moment, the frame a panel', async () => {
    const page = await open()
    // From just after its first full picture, 1 ms in: rrweb draws an event once the moment is past it.
    const moments = [2, 56, 58, 59, 301, 450, 2_001]
    for (const drawn of await play(page, FRAME_VISIT, 'censored', moments)) {
      assert.isNull(drawn.problem, `at ${drawn.at} ms`)
      assert.include(drawn.text, 'Hello', `at ${drawn.at} ms`)
      assert.notInclude(drawn.text, 'inside the frame')
      assert.strictEqual(drawn.panels, 2, `the frame and the chat, at ${drawn.at} ms`)
      if (drawn.at > 300) assert.include(drawn.text, 'Beside it')
    }
    // rrweb's own drawing, uncensored, has a frame to put the frame's page in.
    for (const drawn of await play(page, FRAME_VISIT, 'as-recorded', moments)) assert.isNull(drawn.problem, `as recorded, at ${drawn.at} ms`)
    await page.close()
  }, 30_000)

  it('as v0.3.2 drew it is white from the frame’s page on, and the check says so', async () => {
    const page = await open()
    const [before, after] = await play(page, FRAME_VISIT, 'as-v0.3.2', [10, 300])
    assert.isDefined(before)
    assert.isNull(before?.problem)
    // rrweb built the frame's page into the replay's own: the page itself is gone.
    assert.strictEqual(after?.problem, 'no-page')
    await page.close()
  }, 30_000)

  it('recorded here by the core’s recorder, with a same-origin frame, sends nothing of the frame and plays drawn', async () => {
    const page = await open()
    await page.evaluate(() => Reflect.set(globalThis, 'rp_recording', (Reflect.get(globalThis, 'rp_record') as () => unknown)()))
    await page.waitForTimeout(200)
    await page.mouse.click(5, 5)
    await page.evaluate(() => {
      const frame = document.querySelector('iframe')
      const inside = frame?.contentDocument?.createElement('p')
      if (inside !== undefined && inside !== null) {
        inside.textContent = 'typed inside later'
        frame?.contentDocument?.body.append(inside)
      }
      const beside = document.createElement('p')
      beside.textContent = 'Beside it'
      document.body.append(beside)
    })
    await page.waitForTimeout(200)
    const events = await page.evaluate(async () => {
      const recording = Reflect.get(globalThis, 'rp_recording') as { flush: (leaving: boolean) => void; events: () => Promise<unknown> }
      recording.flush(false)
      await new Promise((resolve) => setTimeout(resolve, 200))
      return recording.events()
    })
    const recorded = events as ReadonlyArray<TDomEvent>
    const said = JSON.stringify(recorded)
    assert.isAbove(recorded.length, 2)
    assert.include(said, 'Hello')
    assert.include(said, 'rr_width')
    for (const never of ['isAttachIframe', 'inside the frame', 'typed inside later', 'secret part']) assert.notInclude(said, never)
    const offset = (event: TDomEvent | undefined) => (event?.timestamp ?? 0) - (recorded[0]?.timestamp ?? 0)
    const pictured = offset(recorded.find((event) => event.type === 2))
    for (const drawn of await play(page, recorded, 'censored', [pictured + 1, offset(recorded.at(-1)) + 1])) {
      assert.isNull(drawn.problem, `at ${drawn.at} ms`)
      assert.include(drawn.text, 'Hello')
    }
    await page.close()
  }, 30_000)

  it('keeps a visit’s story (v0.4.0): real taps, our own error, a failed request, a step — and nothing else’s', async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
    const STORY_PAGE = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<h1>Book a table</h1>
<button id="dead" style="padding:30px">Pay now</button>
<button id="boom" style="padding:30px">Confirm</button>
<button id="live" style="padding:30px">Next</button>
<p id="out"></p>
<script src="/app.js"></script>
<script src="https://ads.example/tag.js"></script>
</body></html>`
    await page.route(`${ORIGIN}/**`, (route) => {
      const path = new URL(route.request().url()).pathname
      if (path === '/app.js')
        return route.fulfill({
          status: 200,
          contentType: 'text/javascript',
          body: `document.getElementById('boom').addEventListener('click', () => { throw new Error('the booking broke') })
document.getElementById('live').addEventListener('click', () => { document.getElementById('out').textContent = 'next' })`,
        })
      if (path === '/api/book') return route.fulfill({ status: 502, body: 'down' })
      return route.fulfill({ status: 200, contentType: 'text/html', body: STORY_PAGE })
    })
    await page.route('https://ads.example/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/javascript', body: `setTimeout(() => { throw new Error('not ours') })` }),
    )
    await page.goto(`${ORIGIN}/book`)
    await page.addScriptTag({ content: script })
    await page.evaluate(() => Reflect.set(globalThis, 'rp_recording', (Reflect.get(globalThis, 'rp_record') as () => unknown)()))
    await page.waitForTimeout(100)
    const centre = async (selector: string) => {
      const box = (await page.locator(selector).boundingBox()) ?? assert.fail(selector)
      return [box.x + box.width / 2, box.y + box.height / 2] as const
    }
    const [dx, dy] = await centre('#dead')
    for (let i = 0; i < 3; i += 1) await page.mouse.click(dx, dy, { delay: 20 })
    // Any change to the page within its second is a reaction, whatever made it: a dead tap is watched alone.
    await page.waitForTimeout(1_200)
    await page.mouse.click(...(await centre('#boom')))
    await page.mouse.click(...(await centre('#live')))
    await page.evaluate(() => fetch('/api/book', { method: 'POST' }).then((response) => response.status))
    await page.evaluate(() => (Reflect.get(globalThis, 'rp_say') as (name: string) => void)('deposit-asked'))
    await page.waitForTimeout(1_300)
    const { events, heads } = await page.evaluate(async () => {
      const recording = Reflect.get(globalThis, 'rp_recording') as {
        flush: (leaving: boolean) => void
        events: () => Promise<unknown>
        heads: () => ReadonlyArray<string>
      }
      recording.flush(false)
      await new Promise((resolve) => setTimeout(resolve, 200))
      return { events: await recording.events(), heads: recording.heads() }
    })
    const story = story_of_dom(events as ReadonlyArray<TDomEvent>)
    const said = story.map(({ mark }) =>
      mark.k === 'error'
        ? `error ${mark.what} ${mark.where.replace(/:\d+:\d+$/, '')}`
        : mark.k === 'request'
          ? `request ${mark.method} ${mark.path} ${mark.status}`
          : mark.k === 'dead'
            ? `dead ${mark.text}`
            : mark.k === 'step'
              ? `step ${mark.name}`
              : mark.k,
    )
    for (const expected of ['rage', 'dead Pay now', 'error Uncaught Error: the booking broke /app.js', 'request POST /api/book 502', 'step deposit-asked'])
      assert.include(said, expected, said.join(' | '))
    assert.isFalse(said.some((line) => line.includes('not ours')), said.join(' | '))
    assert.isFalse(said.some((line) => line.includes('Next')), 'a tap that changed the page is not dead')
    assert.isTrue(story.find((moment) => moment.mark.k === 'rage')?.problem)
    const head = JSON.parse(heads.at(-1) ?? assert.fail('no head')) as unknown
    const summary = summary_of(typeof head === 'object' && head !== null ? Reflect.get(head, 'story') : undefined)
    assert.deepInclude(summary, { errors: 1, failed: 1, rage: 1, steps: ['deposit-asked'] })
    assert.isAtLeast(summary?.dead ?? 0, 1)
    await page.close()
  }, 30_000)
})

describe('a marks visit played in Chromium (v0.4.0)', () => {
  it('recorded here by the core’s marks recorder plays over today’s page, its marks placed', async () => {
    const page = await open()
    await page.evaluate(() => Reflect.set(globalThis, 'rp_marking', (Reflect.get(globalThis, 'rp_record_marks') as () => unknown)()))
    await page.waitForTimeout(200)
    for (const [x, y] of [[40, 60], [120, 200], [200, 300]] as const) await page.mouse.move(x, y, { steps: 3 })
    await page.mouse.click(200, 300)
    await page.mouse.wheel(0, 200)
    await page.waitForTimeout(200)
    const texts = await page.evaluate(async () => {
      const marking = Reflect.get(globalThis, 'rp_marking') as { flush: (leaving: boolean) => void; chunks: () => Promise<ReadonlyArray<string>> }
      marking.flush(true)
      await new Promise((resolve) => setTimeout(resolve, 200))
      return marking.chunks()
    })
    assert.isAbove(texts.length, 0)
    assert.notInclude(texts.join(), 'secret part')
    const play_marks = (instead?: string) =>
      page.evaluate(
        ([texts, instead]) =>
          (Reflect.get(globalThis, 'rp_play_marks') as (t: unknown, i: unknown) => Promise<ReadonlyArray<TMarksDrawn>>)(texts, instead),
        [texts, instead] as const,
      )
    const drawn = await play_marks()
    assert.isAbove(drawn.length, 0)
    for (const one of drawn) {
      assert.isNull(one.problem, one.path)
      assert.isTrue(one.placed, one.path)
    }
    // Today's page gone (the site's own error page drew), or white: the check says so.
    for (const one of await play_marks('/gone')) assert.strictEqual(one.problem, 'no-page')
    for (const one of await play_marks('/white')) assert.strictEqual(one.problem, 'blank')
    await page.close()
  }, 30_000)
})

describe('a log visit played in Chromium (v0.4.0)', () => {
  type TLogPlayed = { readonly problem: string | null; readonly moments: number; readonly parts: number }
  const play_log = (page: Page, texts: ReadonlyArray<string>) =>
    page.evaluate((texts) => (Reflect.get(globalThis, 'rp_play_log') as (t: unknown) => TLogPlayed)(texts), texts)

  it('reads every chunk, draws every part’s state at every moment, and says nothing is wrong', async () => {
    const page = await open()
    const played = await play_log(page, VISIT_CHUNKS.map((chunk) => JSON.stringify(chunk)))
    assert.isNull(played.problem)
    assert.isAbove(played.moments, 3)
    assert.isAbove(played.parts, 2)
    await page.close()
  }, 30_000)

  it('names a chunk that does not read, and a log with nothing in it', async () => {
    const page = await open()
    const [first] = VISIT_CHUNKS.map((chunk) => JSON.stringify(chunk))
    assert.strictEqual((await play_log(page, [first ?? '', '{"format":"eui-log","wire":'])).problem, 'unreadable')
    const empty = JSON.stringify({ ...VISIT_CHUNKS[0], frames: [], side: [] })
    assert.strictEqual((await play_log(page, [empty])).problem, 'no-log')
    await page.close()
  }, 30_000)
})
