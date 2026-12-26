/**
 * A heatmap end to end, in Chromium: a page recorded by `record()` on two widths, its taps and scrolls a person's own,
 * kept by `handler`, asked back, and drawn over the page as the visit had it and as it is today, 400 px longer.
 */
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { assert, layer } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Config from 'effect/Config'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Num from 'effect/Number'
import * as Option from 'effect/Option'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'
import { build } from 'esbuild'
import type { Browser, Page } from 'playwright-core'
import { vi } from 'vitest'

import { memory_bucket } from '../src/handler'
import { heat_counts, type THeatSum } from '../src/heat'
import { HeatAnswer } from '../src/heat/api'
import { middleware } from '../src/node'
import { serving } from './serving'

const HERE = dirname(fileURLToPath(import.meta.url))
const MAC_ENGINES = join(homedir(), '.cache', 'pace', 'playwright')
const ask = <A>(question: () => Promise<A>) => Effect.promise(question)

/** A shop: a bar that stays, a button that answers, one that does not, and 3000 px; 400 more, today, above both. */
const shop = (added: number, record: boolean) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shop</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  * { box-sizing: border-box } body { margin: 0; font: 16px system-ui; height: ${3000 + added}px; position: relative; background: #fffbeb }
  header { position: fixed; top: 0; left: 0; right: 0; height: 56px; background: #111; color: #fff; display: flex; align-items: center; justify-content: space-between; padding: 0 16px; z-index: 1 }
  .hero { height: 600px; padding: 120px 24px; background: #1e3a8a; color: #fff } .new { height: ${added}px; background: #fecaca }
  main > button { position: absolute; left: 24px; width: 160px; height: 48px }
  p { padding: 24px; max-width: 60ch }
</style></head><body>
<header><b>Shop</b><button id="menu">Menu</button></header>
<main><div class="hero"><h1>Everything for the hills</h1></div><div class="new"></div>
${Arr.join(Arr.makeBy(12, (at) => `<p>Paragraph ${at}: the race of many hills starts at dawn, and ends when everybody is home for dinner.</p>`), '')}
<button id="buy" style="top:${1200 + added}px">Buy now</button><button id="more" style="top:${1900 + added}px">Read more</button></main>
<script>
  document.querySelector('#buy').addEventListener('click', (event) => { event.target.dataset.count = String(Number(event.target.dataset.count ?? 0) + 1); event.target.style.background = '#bbf7d0' })
  document.querySelector('#menu').addEventListener('click', () => document.body.classList.toggle('open'))
</script>
${record ? '<script src="/page.js"></script><script>heat_way.record()</script>' : ''}
</body></html>`
/** A page whose name is longer than a visit's head keeps. */
const LONG = `/shop-${'x'.repeat(100)}`
/** A page that says it may not be framed. */
const UNFRAMED = '/unframed'
const CONSOLE = '<!doctype html><html lang="en"><meta charset="utf-8"><title>Console</title><style>html,body{margin:0;height:100%}iframe,canvas{max-width:100%}</style><body><script src="/page.js"></script></body></html>'

/** The shop and its console, on a server, and a browser to open them in. */
class Site extends Context.Service<Site, { readonly origin: string; readonly browser: Browser }>()('test/heat/Site') {
  static readonly layer = Layer.effect(
    Site,
    Effect.gen(function* () {
      const bundled = yield* ask(() =>
        build({ entryPoints: [join(HERE, 'heat', 'page.ts')], bundle: true, write: false, format: 'iife', platform: 'browser', target: 'es2022', logLevel: 'silent' }),
      )
      const script = bundled.outputFiles[0]?.text ?? ''
      const replay = middleware({ bucket: memory_bucket(1000), watch: () => true })
      const pages: Readonly<Record<string, readonly [string, string]>> = {
        '/shop': ['text/html', shop(0, true)],
        [LONG]: ['text/html', shop(0, true)],
        '/today': ['text/html', shop(400, false)],
        [UNFRAMED]: ['text/html', shop(0, false)],
        '/console': ['text/html', CONSOLE],
        '/page.js': ['text/javascript', script],
      }
      const origin = yield* serving((request, response) =>
        Option.match(Record.get(pages, (request.url ?? '/').replace(/\?.*/, '')), {
          onNone: () => {
            // What is sent as a page closes goes past the emulation below, and says it is headless: its visit would be a robot's.
            request.headers['user-agent'] = CHROME
            request.headers['sec-ch-ua'] = '"Google Chrome";v="153", "Chromium";v="153", "Not_A Brand";v="24"'
            return replay(request, response)
          },
          onSome: ([type, body]) =>
            void response
              .writeHead(200, { 'content-type': `${type}; charset=utf-8`, ...(request.url === UNFRAMED ? { 'x-frame-options': 'DENY' } : {}) })
              .end(body),
        }),
      )
      const engines = yield* Config.option(Config.String('PLAYWRIGHT_BROWSERS_PATH'))
      // Playwright reads where its engines are as it is imported.
      if (Option.isNone(engines) && existsSync(MAC_ENGINES)) vi.stubEnv('PLAYWRIGHT_BROWSERS_PATH', MAC_ENGINES)
      const { chromium } = yield* ask(() => import('playwright-core'))
      const own = yield* Config.option(Config.String('EFFECT_SESSION_REPLAY_CHROMIUM'))
      const browser = yield* Effect.acquireRelease(
        ask(() =>
          chromium.launch({
            ...Option.match(own, { onNone: () => ({}), onSome: (executablePath) => ({ executablePath }) }),
            args: ['--disable-blink-features=AutomationControlled'],
          }),
        ),
        (opened) => ask(() => opened.close()),
      )
      return Site.of({ origin, browser })
    }),
  )
}

const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36'
type TSize = { readonly width: number; readonly height: number }
const PHONE: TSize = { width: 390, height: 800 }
const DESKTOP: TSize = { width: 1280, height: 800 }

/** A page of the site's in a window of its own, closed with the test. */
const opened = Effect.fnUntraced(function* (path: string, size: TSize) {
  const { browser, origin } = yield* Site
  const context = yield* Effect.acquireRelease(
    ask(() => browser.newContext({ viewport: size })),
    (one) => ask(() => one.close()),
  )
  const page = yield* ask(() => context.newPage())
  page.setDefaultTimeout(8_000)
  // Headless Chromium says it is a machine, which the gate turns away: told it is the Chrome on a Mac (`easy.test.ts`).
  const cdp = yield* ask(() => context.newCDPSession(page))
  yield* ask(() =>
    cdp.send('Emulation.setUserAgentOverride', {
      userAgent: CHROME,
      userAgentMetadata: { brands: Arr.map(['Google Chrome', 'Chromium', 'Not_A Brand'], (brand) => ({ brand, version: '153' })), platform: 'macOS', platformVersion: '15.0.0', architecture: 'arm', model: '', mobile: false },
    }),
  )
  yield* ask(() => page.goto(`${origin}${path}`))
  return page
})

/** One visit of the shop: Menu tapped, down to "Buy now" and tapped `buys` times, then "Read more", which answers nothing. */
const visited = (size: TSize, buys: number, path = '/shop') =>
  Effect.scoped(
    Effect.gen(function* () {
      const page = yield* opened(path, size)
      yield* ask(() => page.waitForFunction(() => sessionStorage.length > 0))
      const tap = (selector: string) => ask(() => page.click(selector, { position: { x: 20, y: 12 } }))
      const down = (y: number) => ask(() => page.evaluate((to) => scrollTo(0, to), y)).pipe(Effect.andThen(Effect.sleep(250)))
      yield* tap('#menu')
      yield* down(900)
      yield* Effect.forEach(Arr.range(1, buys), () => Effect.andThen(tap('#buy'), Effect.sleep(400)), { concurrency: 1 })
      yield* down(1400)
      yield* tap('#more')
      // A dead tap is watched for a second.
      yield* Effect.sleep(1300)
      // Gone: what is left is sent.
      yield* ask(() => page.goto('about:blank'))
      yield* Effect.sleep(300)
    }),
  )

const answered = Effect.gen(function* () {
  const { origin } = yield* Site
  const until = (yield* Clock.currentTimeMillis) + 1000
  const page = yield* opened('/console', PHONE)
  const text = yield* ask(() => page.request.get(`${origin}/api/admin/heat?path=/shop&since=0&until=${until}`).then((answer) => answer.text()))
  return yield* Schema.decodeEffect(Schema.fromJsonString(HeatAnswer))(text)
})

/** How strong the map's colour is at a place in the map's window, 0 to 255: from `least` to `most`. */
const strong = Effect.fnUntraced(function* (page: Page, [x, y]: readonly [number, number], [least, most]: readonly [number, number]) {
  const strength = yield* ask(() =>
    page.evaluate(
      ([across = 0, down = 0]) => {
        const canvas = document.querySelector('canvas')
        const sharp = canvas === null ? 1 : canvas.width / canvas.clientWidth
        return canvas?.getContext('2d')?.getImageData(Math.round(across * sharp), Math.round(down * sharp), 1, 1).data[3] ?? -1
      },
      [x, y],
    ),
  )
  assert.isTrue(Num.between(strength, { minimum: least, maximum: most }), `${strength} at ${x}, ${y}`)
})
const NONE = [0, 0] as const

/** A picture of each map, kept where `HEAT_SHOTS` says, to look at. */
const shot = Effect.fnUntraced(function* (page: Page, name: string) {
  const kept = yield* Config.option(Config.String('HEAT_SHOTS'))
  if (Option.isSome(kept)) yield* ask(() => page.screenshot({ path: join(kept.value, `${name}.png`) }))
})

layer(Site.layer, { excludeTestServices: true, timeout: '60 seconds' })('a heatmap end to end', (it) => {
  it.effect(
    'two widths recorded, summed apart, and drawn where they were tapped',
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          yield* Effect.all([visited(PHONE, 1), visited(PHONE, 2), visited(DESKTOP, 1)], { concurrency: 3 })
          const { heat, visits, unread } = yield* answered
          assert.deepStrictEqual([visits, unread], [3, 0])
          assert.deepStrictEqual(heat_counts(heat.phone), { visits: 2, taps: 7, rage: 0, dead: 2 })
          assert.deepStrictEqual(heat_counts(heat.desktop), { visits: 1, taps: 3, rage: 0, dead: 1 })
          const at = (sum: THeatSum, name: string) => Arr.dedupe(Arr.map(Arr.filter(sum.taps, (tap) => tap.name === name), (tap) => `${tap.x},${tap.y + tap.top},${tap.page}`))
          assert.deepStrictEqual(at(heat.phone, 'Buy now'), ['46,1214,3000'])
          assert.deepStrictEqual(at(heat.desktop, 'Read more'), ['46,1914,3000'])
          assert.deepStrictEqual(Arr.map(heat.phone.reach, (reach) => [reach.y, reach.page]), [[2200, 3000], [2200, 3000]])

          // Over the page as it is today, 400 px further down.
          const today = yield* opened('/console', { width: 390, height: 800 })
          yield* ask(() => today.evaluate((sum) => void Reflect.get(globalThis, 'heat_way').map_of('/today', sum, 'taps'), heat.phone))
          yield* ask(() => today.waitForFunction(() => document.querySelector('[role=region]')?.getAttribute('aria-busy') === 'false'))
          yield* shot(today, 'today-top')
          // The bar's own button, which stays in the window.
          yield* strong(today, [340, 24], [20, 255])
          yield* ask(() => today.evaluate(() => void (document.querySelector('[role=region]')!.scrollTop = 1200)))
          yield* Effect.sleep(100)
          yield* shot(today, 'today-buy')
          yield* strong(today, [46, 424], [150, 255])
          yield* strong(today, [46, 14], NONE)

          // What is under the pointer: both visits' three taps on it.
          yield* ask(() => today.mouse.move(60, 424))
          const told = yield* ask(() => today.evaluate(() => document.querySelector<HTMLElement>('[role=region] [style*="visibility: visible"]')?.textContent))
          assert.strictEqual(told, '3 0 0 100% Buy now')
          // How far down they got: all of them to 2200 of 3000, and nobody past it.
          yield* ask(() => today.evaluate((sum) => void Reflect.get(globalThis, 'heat_map').draw(sum, 'scroll'), heat.phone))
          yield* ask(() => today.evaluate(() => void (document.querySelector('[role=region]')!.scrollTop = 1800)))
          yield* Effect.sleep(100)
          yield* shot(today, 'today-scroll')
          yield* strong(today, [200, 300], [100, 150])
          yield* strong(today, [200, 500], NONE)
          // In vain: a ring on "Read more", white between its edge and its middle's page.
          yield* ask(() => today.evaluate((sum) => void Reflect.get(globalThis, 'heat_map').draw(sum, 'vain'), heat.phone))
          yield* shot(today, 'today-vain')
          yield* strong(today, [50, 524], [255, 255])
          yield* strong(today, [46, 24], NONE)
          // In a console narrower than the visitors' window the page is drawn smaller, never laid out narrower.
          yield* ask(() => today.setViewportSize({ width: 300, height: 800 }))
          yield* Effect.sleep(100)
          const wide = yield* ask(() => today.evaluate(() => document.querySelector('iframe')?.offsetWidth))
          assert.strictEqual(wide, 390)
          yield* ask(() => today.evaluate(() => void Reflect.get(globalThis, 'heat_map').destroy()))
          const left = yield* ask(() => today.evaluate(() => document.querySelectorAll('[role=region], iframe, canvas').length))
          assert.strictEqual(left, 0)

          // A path a visit made up, of another site: never opened, and the map is drawn without it.
          yield* ask(() => today.evaluate((sum) => void Reflect.get(globalThis, 'heat_way').map_of('//elsewhere.test/shop', sum, 'taps'), heat.phone))
          const alone = yield* ask(() => today.evaluate(() => [document.querySelectorAll('iframe').length, document.querySelectorAll('canvas').length]))
          assert.deepStrictEqual(alone, [0, 1])

          // A page that will not be framed: the map is drawn and scrolled all the same, by what the visits said of it.
          const unframed = yield* opened('/console', PHONE)
          const thrown: Array<string> = []
          unframed.on('pageerror', (error) => void thrown.push(error.message))
          yield* ask(() => unframed.evaluate(([path, sum]) => void Reflect.get(globalThis, 'heat_way').map_of(path, sum, 'taps'), [UNFRAMED, heat.phone] as const))
          yield* ask(() => unframed.waitForFunction(() => document.querySelector('[role=region]')?.getAttribute('aria-busy') === 'false'))
          yield* ask(() => unframed.evaluate(() => void (document.querySelector('[role=region]')!.scrollTop = 800)))
          yield* Effect.sleep(100)
          yield* shot(unframed, 'unframed')
          yield* strong(unframed, [46, 414], [150, 255])
          assert.deepStrictEqual(thrown, [])

          const viewer = yield* opened('/console', { width: 1280, height: 860 })
          yield* ask(() => viewer.evaluate(() => void Reflect.get(globalThis, 'heat_way').viewer()))
          yield* ask(() => viewer.click('text=Heatmap'))
          yield* ask(() => viewer.waitForSelector('canvas'))
          yield* Effect.sleep(500)
          yield* shot(viewer, 'viewer-taps')
          yield* ask(() => viewer.click('text=Scroll'))
          yield* ask(() => viewer.evaluate(() => void (document.querySelector('body')!.shadowRoot!.querySelector('[role=region]')!.scrollTop = 1500)))
          yield* Effect.sleep(200)
          yield* shot(viewer, 'viewer-scroll')
          yield* ask(() => viewer.click('text=In vain'))
          yield* Effect.sleep(200)
          yield* shot(viewer, 'viewer-vain')
          // A period changed while the one before is still read: the last one's map, and no other's.
          const covers = (said: string) =>
            ask(() => viewer.waitForFunction((words) => document.body.shadowRoot?.querySelector('.covers')?.textContent === words, said))
          yield* ask(() => viewer.selectOption('[aria-label=Period]', '30'))
          yield* ask(() => viewer.selectOption('[aria-label=Period]', '1'))
          yield* covers('2 visits')
          yield* Effect.sleep(500)
          yield* covers('2 visits')
          // A long name is cut the same in the list and in the visit.
          yield* visited(PHONE, 1, LONG)
          yield* ask(() => viewer.selectOption('[aria-label=Period]', '7'))
          yield* ask(() => viewer.waitForSelector(`option[value="${LONG.slice(0, 80)}"]`, { state: 'attached' }))
          yield* ask(() => viewer.selectOption('[aria-label=Page]', LONG.slice(0, 80)))
          yield* covers('1 visit')
          yield* ask(() => viewer.waitForSelector('iframe', { state: 'attached' }))
          const small = yield* opened('/console', { width: 390, height: 844 })
          yield* ask(() => small.evaluate(() => void Reflect.get(globalThis, 'heat_way').viewer()))
          yield* ask(() => small.click('text=Heatmap'))
          yield* ask(() => small.waitForSelector('canvas'))
          yield* ask(() => small.click('text=Scroll'))
          yield* Effect.sleep(500)
          yield* shot(small, 'viewer-small')
        }),
      ),
    { timeout: 60_000 },
  )
})
