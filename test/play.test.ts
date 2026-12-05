/**
 * The DOM format played in a real browser (v0.3.3): Chromium, rrweb's own `Replayer`, every event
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
import { FRAME_VISIT } from './fixtures/frame'
import type { TDrawing, TDrawn } from './play/page'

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

const open = async (): Promise<Page> => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await page.route(`${ORIGIN}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: PAGE }))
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
})
