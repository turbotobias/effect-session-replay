/**
 * Every format played in a real browser: the DOM format (v0.3.3), and from v0.5.0 the marks
 * format (turbotobias.com's and Setyang's: today's page in a frame, the marks over it) and the
 * log (Pace's: the chunks read and every part's state drawn), each with its check.
 *
 * The DOM format (v0.3.3): Chromium, the core's own player (v0.6.0; rrweb's `Replayer` before),
 * every event through the core's `censorer`, as a product's console draws a visit. What
 * `dom.test.ts` and `frame.test.ts` read as data, drawn: a page is on the screen at every moment,
 * never white, rrweb's recordings from before v0.6.0 too. And what it is for (v0.6.0): a page
 * recorded here by the core's recorder, at four moments, drawn as the visitor saw it — every part
 * where it stood, its colours, its dialog and popover, its fields and its scrolls.
 *
 * Chromium: `EFFECT_SESSION_REPLAY_CHROMIUM`, else Playwright's own engine for this version, from
 * `PLAYWRIGHT_BROWSERS_PATH` or the Mac's `~/.cache/pace/playwright` (Pace's perf lab installs them
 * there; `/Applications/Chromium.app`, 118, dies under Playwright 1.63). A browser that will not
 * start fails the test; it never passes it.
 */
import { assert, describe, layer } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Config from 'effect/Config'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Record from 'effect/Record'
import * as Schedule from 'effect/Schedule'
import * as Schema from 'effect/Schema'
import { build } from 'esbuild'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Browser, Page } from 'playwright-core'
import { vi } from 'vitest'

import type { TDomEvent } from '../src/domain/dom'
import { story_of_dom } from '../src/player-dom'
import { summary_of } from '../src/story'
import { FRAME_VISIT } from './fixtures/frame'
import { VISIT_CHUNKS } from './fixtures/visit'
import type { TDrawing, TPart } from './play/page'

const HERE = dirname(fileURLToPath(import.meta.url))
const MAC_ENGINES = join(homedir(), '.cache', 'pace', 'playwright')
const ORIGIN = 'https://sample.test'

const Json = Schema.fromJsonString(Schema.Unknown)
const as_json = Schema.encodeEffect(Json)
const from_json = Schema.decodeEffect(Json)

/** The browser, asked: every Promise of its API goes through here, and one it refuses fails the test with what it said. */
const asked = <A>(ask: () => Promise<A>): Effect.Effect<A> => Effect.promise(ask)

/** Chromium, and `play/page.ts` bundled for its pages. */
class Chromium extends Context.Service<Chromium, { readonly browser: Browser; readonly script: string }>()('test/play/Chromium') {
  static readonly layer = Layer.effect(
    Chromium,
    Effect.gen(function* () {
      const bundled = yield* asked(() =>
        build({
          entryPoints: [join(HERE, 'play', 'page.ts')],
          bundle: true,
          write: false,
          format: 'iife',
          platform: 'browser',
          target: 'es2022',
          logLevel: 'silent',
        }),
      )
      const [script] = bundled.outputFiles
      assert.isDefined(script)
      const engines = yield* Config.option(Config.String('PLAYWRIGHT_BROWSERS_PATH'))
      if (Option.isNone(engines) && existsSync(MAC_ENGINES)) vi.stubEnv('PLAYWRIGHT_BROWSERS_PATH', MAC_ENGINES)
      const chosen = yield* Config.option(Config.String('EFFECT_SESSION_REPLAY_CHROMIUM'))
      // Playwright reads where its engines are as it loads: after the path is set.
      const { chromium } = yield* asked(() => import('playwright-core'))
      const browser = yield* Effect.acquireRelease(
        asked(() => chromium.launch(Option.match(chosen, { onNone: () => ({}), onSome: (executablePath) => ({ executablePath }) }))),
        (opened) => asked(() => opened.close()),
      )
      return { browser, script: script.text }
    }),
  )
}

/** A page at the sample origin: a heading, a same-origin frame with its own page, a left-out part. */
const PAGE = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<h1>Hello</h1>
<iframe srcdoc="<p>inside the frame</p>" style="width:200px;height:80px"></iframe>
<div data-replay-block>secret part</div>
</body></html>`

/** A booking page with everything a page does: what the visitor saw is what the player must draw. */
const RICH = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="/site.css">
<style>.hot{background:rgb(200,30,30)} .card:hover{background:rgb(0,0,255)}</style>
</head><body>
<h1 data-k="title">Book a table</h1>
<p data-k="note" class="note">Party of 6, <span data-replay-mask data-k="name">Somchai</span></p>
<input data-k="field" type="text" placeholder="Your name">
<label data-k="label"><input data-k="tick" type="checkbox"> Window seat</label>
<div data-k="card" class="card">A card</div>
<ul data-k="list"><li data-k="item-0">First</li></ul>
<div data-k="scroller" class="scroller"><div style="height:600px">tall</div></div>
<svg data-k="svg" width="40" height="20"><defs><linearGradient id="g"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient></defs><rect width="40" height="20" fill="url(#g)"/></svg>
<div data-k="pill" class="pill">pill</div>
<dialog data-k="dialog"><p>Sure?</p></dialog>
<div data-k="pop" popover>Map</div>
<div data-replay-block data-k="chat" class="chat">secret chat</div>
<div style="height:1200px"></div>
</body></html>`

const SITE_CSS = `body{margin:0;font:16px/1.4 sans-serif;color:rgb(20,20,20)}
h1{margin:12px 16px;color:rgb(10,120,80)} .note{margin:0 16px} input[type=text]{width:200px;margin:0 16px}
.card{margin:8px 16px;padding:12px;background:rgb(230,230,230)} ul{margin:8px 16px}
.scroller{height:80px;overflow:auto;margin:8px 16px;background:rgb(240,240,200)}
.pill{width:60px;height:20px;background:rgb(1,2,3);color:rgb(250,250,250)} .chat{height:90px;margin:8px 16px}`

/** A stylesheet a page adds as it goes (a route's own, as Vite adds one): loaded after it was added. */
const LATE_CSS = `.card{border:3px solid rgb(9,90,9);padding:16px}`

/** A page the site no longer has: its own error page, which draws something. */
const GONE = '<!doctype html><html><body><h1>Not found</h1></body></html>'

/** A page that loads and draws nothing. */
const WHITE = '<!doctype html><html><head></head><body></body></html>'

/** A page with a tap that does nothing, one that breaks, one that works, and a script of someone else's. */
const STORY_PAGE = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<h1>Book a table</h1>
<button id="dead" style="padding:30px">Pay now</button>
<button id="boom" style="padding:30px">Confirm</button>
<button id="live" style="padding:30px">Next</button>
<p id="out"></p>
<script src="/app.js"></script>
<script src="https://ads.example/tag.js"></script>
</body></html>`

const STORY_JS = `document.getElementById('boom').addEventListener('click', () => { throw new Error('the booking broke') })
document.getElementById('live').addEventListener('click', () => { document.getElementById('out').textContent = 'next' })
globalThis.book = () => fetch('/api/book', { method: 'POST' }).then((response) => response.status)`

/** What a site answers at one address. */
type TAnswer = { readonly status?: number; readonly contentType?: string; readonly body: string }
const html = (body: string, status = 200): TAnswer => ({ status, contentType: 'text/html', body })
const css = (body: string): TAnswer => ({ contentType: 'text/css', body })
const js = (body: string): TAnswer => ({ contentType: 'text/javascript', body })

/** Someone else's script, whose errors are not the site's. */
const ADS = js(`setTimeout(() => { throw new Error('not ours') })`)

/** The sample's site, but for its home page, which is anywhere else on it. */
const SITE: Readonly<Record<string, TAnswer>> = {
  '/gone': html(GONE, 404),
  '/white': html(WHITE),
  '/rich': html(RICH),
  '/site.css': css(SITE_CSS),
  '/late.css': css(LATE_CSS),
  '/book': html(STORY_PAGE),
  '/app.js': js(STORY_JS),
  '/api/book': { status: 502, body: 'down' },
}

/** A tab at this address, `rp_page` in it, closed with the scope. */
const open = Effect.fnUntraced(function* (path = '/') {
  const { browser, script } = yield* Chromium
  const page = yield* Effect.acquireRelease(
    asked(() => browser.newPage({ viewport: { width: 390, height: 844 } })),
    (opened) => asked(() => opened.close()),
  )
  yield* asked(() =>
    page.route(`${ORIGIN}/**`, (route) => route.fulfill({ status: 200, ...(SITE[new URL(route.request().url()).pathname] ?? html(PAGE)) })),
  )
  yield* asked(() => page.route('https://ads.example/**', (route) => route.fulfill({ status: 200, ...ADS })))
  yield* asked(() => page.goto(`${ORIGIN}${path}`))
  yield* asked(() => page.addScriptTag({ content: script }))
  return page
})

/** What the recorder sent, its last chunk ended now. */
const recorded_in = Effect.fnUntraced(function* (page: Page) {
  // The last change of all, so what is read holds every one before it, however long the machine takes to pack them.
  yield* asked(() => page.evaluate(() => document.documentElement.setAttribute(rp_page.ENDED, '')))
  yield* asked(() => page.evaluate(() => rp_page.flush(false)))
  return yield* asked(() => page.evaluate(() => rp_page.recorded())).pipe(Effect.repeat({ until: ({ ended }) => ended, schedule: Schedule.spaced('50 millis') }))
})

const play = (page: Page, events: ReadonlyArray<TDomEvent>, drawing: TDrawing, moments: ReadonlyArray<number>) =>
  asked(() => page.evaluate(([events, drawing, moments]) => rp_page.play(events, drawing, moments), [events, drawing, moments] as const))

layer(Chromium.layer, { timeout: '60 seconds', excludeTestServices: true })((it) => {
  describe('a visit played in Chromium', () => {
    it.effect(
      'whose frame’s page was recorded (before v0.3.3) is drawn at every moment, the frame a panel',
      () =>
        Effect.gen(function* () {
          const page = yield* open()
          // From just after its first full picture, 1 ms in: a player draws an event once the moment is past it.
          const moments = [2, 56, 58, 59, 301, 450, 2_001]
          const censored = yield* play(page, FRAME_VISIT, 'censored', moments)
          assert.lengthOf(censored, moments.length)
          for (const drawn of censored) {
            assert.isNull(drawn.problem, `at ${drawn.at} ms`)
            assert.include(drawn.text, 'Hello', `at ${drawn.at} ms`)
            assert.notInclude(drawn.text, 'inside the frame')
            assert.strictEqual(drawn.panels, 2, `the frame and the chat, at ${drawn.at} ms`)
            if (drawn.at > 300) assert.include(drawn.text, 'Beside it')
          }
          // Uncensored, the frame is a frame, and nothing is ever loaded in it.
          const uncensored = yield* play(page, FRAME_VISIT, 'as-recorded', moments)
          for (const drawn of uncensored) assert.isNull(drawn.problem, `as recorded, at ${drawn.at} ms`)
        }),
      30_000,
    )

    it.effect(
      'as v0.3.2 drew it, still drawn: a frame’s page never takes the replay’s own (v0.6.0)',
      () =>
        Effect.gen(function* () {
          const page = yield* open()
          // rrweb's player built the frame's page into the replay's own and the page went white (`no-page`,
          // v0.2.0–v0.3.2). The core's player puts what is added into a node where that node is, a panel
          // included, and the page stays.
          const said = yield* play(page, FRAME_VISIT, 'as-v0.3.2', [10, 300, 2_001])
          for (const drawn of said) {
            assert.isNull(drawn.problem, `at ${drawn.at} ms`)
            assert.include(drawn.text, 'Hello', `at ${drawn.at} ms`)
          }
        }),
      30_000,
    )

    it.effect(
      'recorded here by the core’s recorder, with a same-origin frame, sends nothing of the frame and plays drawn',
      () =>
        Effect.gen(function* () {
          const page = yield* open()
          yield* asked(() => page.evaluate(() => rp_page.record()))
          yield* Effect.sleep('200 millis')
          yield* asked(() => page.mouse.click(5, 5))
          yield* asked(() =>
            page.evaluate(() => {
              const frame = document.querySelector('iframe')
              const inside = frame?.contentDocument?.createElement('p')
              if (inside !== undefined && inside !== null) {
                inside.textContent = 'typed inside later'
                frame?.contentDocument?.body.append(inside)
              }
              const beside = document.createElement('p')
              beside.textContent = 'Beside it'
              document.body.append(beside)
            }),
          )
          yield* Effect.sleep('200 millis')
          const { events } = yield* recorded_in(page)
          const said = yield* as_json(events)
          assert.isAbove(events.length, 2)
          assert.include(said, 'Hello')
          assert.include(said, 'rr_width')
          for (const never of ['isAttachIframe', 'inside the frame', 'typed inside later', 'secret part']) assert.notInclude(said, never)
          const [first] = events
          const pictured = yield* Effect.fromOption(Arr.findFirst(events, (event) => event.type === 2))
          const last = events.at(-1)
          assert.isDefined(first)
          assert.isDefined(last)
          const drawn = yield* play(page, events, 'censored', [pictured.timestamp - first.timestamp + 1, last.timestamp - first.timestamp + 1])
          for (const one of drawn) {
            assert.isNull(one.problem, `at ${one.at} ms`)
            assert.include(one.text, 'Hello')
          }
        }),
      30_000,
    )

    it.effect(
      'draws what the visitor saw (v0.6.0): every part where it stood, its colours, its dialog, popover, fields and scrolls',
      () =>
        Effect.gen(function* () {
          const page = yield* open('/rich')
          yield* asked(() => page.evaluate(() => rp_page.record()))
          yield* Effect.sleep('200 millis')
          const look = asked(() => page.evaluate(() => rp_page.look()))
          const at_first = yield* look

          // Typed, ticked, hovered; the list grows, a class is set, a script adopts a style, both scroll.
          yield* asked(() => page.click('input[type=text]'))
          yield* asked(() => page.keyboard.type('Somchai Jaidee'))
          yield* asked(() => page.click('input[type=checkbox]'))
          const card = yield* asked(() => page.locator('.card').boundingBox())
          assert.isNotNull(card)
          yield* asked(() => page.mouse.move(card.x + 20, card.y + 10))
          yield* asked(() =>
            page.evaluate(() => {
              const list = document.querySelector('ul')
              for (const word of ['Second', 'Third']) {
                const item = document.createElement('li')
                item.textContent = word
                item.setAttribute('data-k', `item-${word}`)
                list?.append(item)
              }
              document.querySelector('.note')?.classList.add('hot')
              // A class set on what the pointer is over: still hovered.
              document.querySelector('.card')?.classList.add('lit')
              // Rules a script writes into a sheet (CSS-in-JS), one inside an @media, one changed in place.
              const own = document.querySelector('style')?.sheet
              if (own !== undefined && own !== null) {
                own.insertRule('h1{background:rgb(5,6,7)}', own.cssRules.length)
                const media = own.cssRules[own.insertRule('@media (min-width:1px){}', own.cssRules.length)]
                if (media instanceof CSSMediaRule) media.insertRule('.note{color:rgb(7,8,9)}', 0)
                const hot = own.cssRules[0]
                if (hot instanceof CSSStyleRule) hot.style.setProperty('background', 'rgb(200,30,31)')
              }
              const late = document.createElement('link')
              late.rel = 'stylesheet'
              late.href = '/late.css'
              document.head.append(late)
              const sheet = new CSSStyleSheet()
              sheet.replaceSync('.pill{transform:translateX(40px)}')
              document.adoptedStyleSheets = [sheet]
              const scroller = document.querySelector('.scroller')
              if (scroller !== null) scroller.scrollTop = 120
              scrollTo(0, 50)
            }),
          )
          yield* Effect.sleep('700 millis')
          const changed = yield* look

          // A modal dialog and a popover shown, the adopted rule changed in place, the field emptied by script.
          yield* asked(() => page.mouse.move(380, 830))
          yield* asked(() =>
            page.evaluate(() => {
              document.querySelector('dialog')?.showModal()
              document.querySelector<HTMLElement>('[popover]')?.showPopover()
              const rule = document.adoptedStyleSheets[0]?.cssRules[0]
              if (rule instanceof CSSStyleRule) rule.style.transform = 'translateX(80px)'
              const field = document.querySelector<HTMLInputElement>('input[type=text]')
              if (field !== null) field.value = ''
            }),
          )
          yield* Effect.sleep('700 millis')
          const shown = yield* look

          // Both closed, the first item gone.
          yield* asked(() =>
            page.evaluate(() => {
              document.querySelector('dialog')?.close()
              document.querySelector<HTMLElement>('[popover]')?.hidePopover()
              document.querySelector('li')?.remove()
            }),
          )
          yield* Effect.sleep('700 millis')
          const truth = [at_first, changed, shown, yield* look]

          const { events } = yield* recorded_in(page)
          const said = yield* as_json(events)
          for (const never of ['Somchai', 'secret chat']) assert.notInclude(said, never)
          const [first] = events
          assert.isDefined(first)
          const moments = Arr.map(truth, (seen) => seen.at - first.timestamp)
          const drawn = yield* asked(() =>
            page.evaluate(([events, moments]) => rp_page.play_look(events, moments), [events, moments] as const),
          )
          for (const [at, seen] of truth.entries()) {
            const played = drawn[at]
            assert.isDefined(played)
            assert.deepStrictEqual(played.state, seen.state, `the states at moment ${at}`)
            for (const [key, part] of Record.toEntries(seen.parts)) {
              // Her name is masked: stars are not her letters' width. The chat is a panel of its size.
              if (key === 'name') continue
              const stands: TPart | undefined = played.parts[key]
              assert.isDefined(stands, `${key} at moment ${at}`)
              if (key === 'chat') assert.deepStrictEqual([stands.w, stands.h], [part.w, part.h], `the chat's size at moment ${at}`)
              else assert.deepStrictEqual(stands, part, `${key} at moment ${at}`)
            }
          }
        }),
      60_000,
    )

    it.effect(
      'draws by its own styles whatever policy the page had, however its `<meta>` was written',
      () =>
        Effect.gen(function* () {
          const page = yield* open()
          const policy = "default-src 'none'"
          for (const attributes of [
            { 'http-equiv': 'Content-Security-Policy', content: policy },
            { content: policy, 'http-equiv': 'Content-Security-Policy' },
          ]) {
            const element = (id: number, tagName: string, childNodes: ReadonlyArray<object>, own: object = {}) => ({ type: 2, id, tagName, attributes: own, childNodes })
            const node = {
              type: 0,
              id: 1,
              childNodes: [element(2, 'html', [element(3, 'head', [element(4, 'meta', [], attributes)]), element(5, 'body', [element(6, 'h1', [])])])],
            }
            const events: ReadonlyArray<TDomEvent> = [
              { type: 4, timestamp: 1, data: { href: ORIGIN, width: 390, height: 844 } },
              { type: 2, timestamp: 2, data: { node, initialOffset: { left: 0, top: 0 } } },
            ]
            const colour = yield* asked(() => page.evaluate((events) => rp_page.play_colour(events, ['h1{color:rgb(1,2,3)}'], 'h1'), events))
            assert.strictEqual(colour, 'rgb(1, 2, 3)', Arr.join(Record.keys(attributes), ', then '))
          }
        }),
      30_000,
    )

    it.effect(
      'shows a popover again that a dialog over it had closed, however the moment is come to',
      () =>
        Effect.gen(function* () {
          const page = yield* open()
          const element = (id: number, tagName: string, childNodes: ReadonlyArray<object>, own: object = {}) => ({ type: 2, id, tagName, attributes: own, childNodes })
          const node = {
            type: 0,
            id: 1,
            childNodes: [element(2, 'html', [element(3, 'head', []), element(4, 'body', [element(5, 'div', [], { popover: '' }), element(6, 'dialog', [])])])],
          }
          const set = (timestamp: number, id: number, attributes: object): TDomEvent => ({
            type: 3,
            timestamp,
            data: { source: 0, texts: [], removes: [], adds: [], attributes: [{ id, attributes }] },
          })
          const events: ReadonlyArray<TDomEvent> = [
            { type: 4, timestamp: 1_000, data: { href: ORIGIN, width: 390, height: 844 } },
            { type: 2, timestamp: 1_000, data: { node, initialOffset: { left: 0, top: 0 } } },
            set(1_010, 5, { rr_popover_open: '' }),
            set(1_020, 6, { open: '', rr_open_mode: 'modal' }),
            set(1_025, 5, { rr_popover_open: null }),
            set(1_030, 6, { open: null, rr_open_mode: null }),
            set(1_035, 5, { rr_popover_open: '' }),
            // Opened over it once more, the popover not yet said to have closed; then the dialog is taken away.
            set(1_040, 6, { open: '', rr_open_mode: 'modal' }),
            set(1_050, 5, { rr_popover_open: '' }),
            set(1_060, 6, { open: '', rr_open_mode: 'modal' }),
            { type: 3, timestamp: 1_070, data: { source: 0, texts: [], attributes: [], adds: [], removes: [{ parentId: 4, id: 6 }] } },
            set(1_080, 5, {}),
          ]
          const looks = yield* asked(() => page.evaluate(([events, moments]) => rp_page.play_look(events, moments), [events, [10, 20, 36, 40, 51, 61, 71, 61, 51, 10]] as const))
          assert.deepStrictEqual(Arr.map(looks, ({ state }) => [state.popover, state.modal]), [
            [true, false],
            [false, true],
            [true, false],
            [false, true],
            [true, true],
            [false, true],
            [true, false],
            [false, true],
            [true, true],
            [true, false],
          ])
        }),
      30_000,
    )

    it.effect(
      'scrolls a part that was hidden once it is shown, be it by one pixel',
      () =>
        Effect.gen(function* () {
          const page = yield* open()
          const element = (id: number, tagName: string, childNodes: ReadonlyArray<object>, own: object = {}) => ({ type: 2, id, tagName, attributes: own, childNodes })
          const tall = element(7, 'div', [], { style: 'height:500px' })
          const scroller = element(6, 'div', [tall], { 'data-k': 'scroller', style: 'height:50px;overflow:auto', rr_scrollTop: 1 })
          const node = {
            type: 0,
            id: 1,
            childNodes: [element(2, 'html', [element(3, 'head', []), element(4, 'body', [element(5, 'div', [scroller], { style: 'display:none' })])])],
          }
          const events: ReadonlyArray<TDomEvent> = [
            { type: 4, timestamp: 1_000, data: { href: ORIGIN, width: 390, height: 844 } },
            { type: 2, timestamp: 1_000, data: { node, initialOffset: { left: 0, top: 0 } } },
            { type: 3, timestamp: 1_010, data: { source: 0, texts: [], removes: [], adds: [], attributes: [{ id: 5, attributes: { style: '' } }] } },
          ]
          const looks = yield* asked(() => page.evaluate((events) => rp_page.play_look(events, [5, 10]), events))
          assert.deepStrictEqual(Arr.map(looks, ({ state }) => state.scroller), [0, 1])
        }),
      30_000,
    )

    it.effect(
      'keeps a visit’s story (v0.4.0): real taps, our own error, a failed request, a step — and nothing else’s',
      () =>
        Effect.gen(function* () {
          const page = yield* open('/book')
          yield* asked(() => page.evaluate(() => rp_page.record()))
          yield* Effect.sleep('100 millis')
          const centre = Effect.fnUntraced(function* (selector: string) {
            const box = yield* asked(() => page.locator(selector).boundingBox())
            assert.isNotNull(box, selector)
            return [box.x + box.width / 2, box.y + box.height / 2] as const
          })
          const tap = Effect.fnUntraced(function* (selector: string) {
            const [x, y] = yield* centre(selector)
            yield* asked(() => page.mouse.click(x, y))
          })
          const [dx, dy] = yield* centre('#dead')
          yield* Effect.repeat(asked(() => page.mouse.click(dx, dy, { delay: 20 })), { times: 2 })
          // Any change to the page within its second is a reaction, whatever made it: a dead tap is watched alone.
          yield* Effect.sleep('1200 millis')
          yield* tap('#boom')
          yield* tap('#live')
          // The page's own script asks, by the `fetch` the recorder listens to.
          const answered = yield* asked(() => page.evaluate('book()'))
          assert.strictEqual(answered, 502)
          yield* asked(() => page.evaluate(() => rp_page.say('deposit-asked')))
          yield* Effect.sleep('1300 millis')
          const { events, heads } = yield* recorded_in(page)
          const story = story_of_dom(events)
          const said = Arr.map(story, ({ mark }) =>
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
          const all = Arr.join(said, ' | ')
          for (const expected of ['rage', 'dead Pay now', 'error Uncaught Error: the booking broke /app.js', 'request POST /api/book 502', 'step deposit-asked'])
            assert.include(said, expected, all)
          assert.notInclude(all, 'not ours')
          assert.notInclude(all, 'Next', 'a tap that changed the page is not dead')
          assert.isTrue(Option.exists(Arr.findFirst(story, (moment) => moment.mark.k === 'rage'), (moment) => moment.problem))
          const last = heads.at(-1)
          assert.isDefined(last, 'no head')
          const head = yield* from_json(last)
          const summary = summary_of(Predicate.hasProperty(head, 'story') ? head.story : undefined)
          assert.deepInclude(summary, { errors: 1, failed: 1, rage: 1, steps: ['deposit-asked'] })
          assert.isAtLeast(summary?.dead ?? 0, 1)
        }),
      30_000,
    )
  })

  describe('a marks visit played in Chromium (v0.5.0)', () => {
    it.effect(
      'recorded here by the core’s marks recorder plays over today’s page, its marks placed',
      () =>
        Effect.gen(function* () {
          const page = yield* open()
          yield* asked(() => page.evaluate(() => rp_page.record_marks()))
          yield* Effect.sleep('200 millis')
          for (const [x, y] of [[40, 60], [120, 200], [200, 300]] as const) yield* asked(() => page.mouse.move(x, y, { steps: 3 }))
          yield* asked(() => page.mouse.click(200, 300))
          yield* asked(() => page.mouse.wheel(0, 200))
          yield* Effect.sleep('200 millis')
          yield* asked(() => page.evaluate(() => rp_page.flush(true)))
          yield* Effect.sleep('200 millis')
          const texts = yield* asked(() => page.evaluate(() => rp_page.texts()))
          assert.isAbove(texts.length, 0)
          assert.notInclude(Arr.join(texts, ','), 'secret part')
          const play_marks = (instead?: string) =>
            asked(() => page.evaluate(([texts, instead]) => rp_page.play_marks(texts, instead), [texts, instead] as const))
          const drawn = yield* play_marks()
          assert.isAbove(drawn.length, 0)
          for (const one of drawn) {
            assert.isNull(one.problem, one.path)
            assert.isTrue(one.placed, one.path)
          }
          // Today's page gone (the site's own error page drew), or white: the check says so.
          const gone = yield* play_marks('/gone')
          const white = yield* play_marks('/white')
          assert.lengthOf(gone, drawn.length)
          assert.lengthOf(white, drawn.length)
          for (const one of gone) assert.strictEqual(one.problem, 'no-page')
          for (const one of white) assert.strictEqual(one.problem, 'blank')
        }),
      30_000,
    )
  })

  describe('a log visit played in Chromium (v0.5.0)', () => {
    const play_log = (page: Page, texts: ReadonlyArray<string>) => asked(() => page.evaluate((texts) => rp_page.play_log(texts), texts))
    const chunks = Effect.forEach(VISIT_CHUNKS, (chunk) => as_json(chunk), { concurrency: 1 })

    it.effect(
      'reads every chunk, draws every part’s state at every moment, and says nothing is wrong',
      () =>
        Effect.gen(function* () {
          const page = yield* open()
          const texts = yield* chunks
          const played = yield* play_log(page, texts)
          assert.isNull(played.problem)
          assert.isAbove(played.moments, 3)
          assert.isAbove(played.parts, 2)
        }),
      30_000,
    )

    it.effect(
      'names a chunk that does not read, and a log with nothing in it',
      () =>
        Effect.gen(function* () {
          const page = yield* open()
          const [first] = yield* chunks
          assert.isDefined(first)
          const cut = yield* play_log(page, [first, '{"format":"eui-log","wire":'])
          assert.strictEqual(cut.problem, 'unreadable')
          const empty = yield* as_json({ ...VISIT_CHUNKS[0], frames: [], side: [] })
          const nothing = yield* play_log(page, [empty])
          assert.strictEqual(nothing.problem, 'no-log')
        }),
      30_000,
    )
  })
})
