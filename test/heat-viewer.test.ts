/**
 * The viewer's heatmaps (`src/viewer/heat.ts`), over a fake `fetch`: a period's pages, a page's visits summed an answer
 * at a time, the page beneath them, and what each says of itself when there are none, when it is refused and when only
 * a part came, whatever is pressed meanwhile. The drawing itself is `heat-page.test.ts`'s, in Chromium.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, afterEach, assert, beforeAll, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as TestClock from 'effect/testing/TestClock'

import type { THeatAnswer, THeatPages } from '../src/heat/api'
import type { THeatSum } from '../src/heat/shape'
import { SUM_NONE } from '../src/heat/sum'
import { viewing, type TViewerOptions } from '../src/viewer'

beforeAll(() => {
  GlobalRegistrator.register({ url: 'https://sample.test/admin', width: 1280, height: 800 })
})
afterAll(() => GlobalRegistrator.unregister())
afterEach(() => document.body.replaceChildren())

const NOW = 1_800_000_000_000
const DAY = 86_400_000

/** So many visits on phones, each of which tapped "Buy" once. */
const sum = (visits: number, w = 390): THeatSum => ({
  taps: Arr.makeBy(visits, () => ({ x: 40, y: 200, top: 0, w, h: 800, page: 2_000, name: 'Buy' })),
  reach: Arr.makeBy(visits, () => ({ y: 800, w, h: 800, page: 2_000 })),
})
const heat = (phone: number, desktop = 0, cursor: string | null = null, unread = 0): THeatAnswer => ({
  heat: { phone: sum(phone), tablet: SUM_NONE, desktop: sum(desktop, 1280) },
  visits: phone + desktop,
  unread,
  cursor,
})
const pages = (...paths: ReadonlyArray<string>): THeatPages => ({ ...PAGES, pages: Arr.map(paths, (path) => ({ path, visits: 2 })) })
const PAGES: THeatPages = { pages: [], visits: 2, whole: true }

const NO = () => Promise.resolve(new Response('no', { status: 500 }))
const yes = (body: object) => Promise.resolve(Response.json(body))
/** An answer that waits to be given. */
const waiting = () => {
  const { promise, resolve } = Promise.withResolvers<Response>()
  return { promise, give: (body: object) => resolve(Response.json(body)), refuse: () => resolve(new Response('no', { status: 500 })) }
}

/** Turns of the real event loop for the fake routes’ promises to settle: several asks, one after another. Turns and not a time, of which a busy machine makes fewer. */
const settle = TestClock.withLive(Effect.sleep(1).pipe(Effect.repeat({ times: 60 })))

/** The viewer with its heatmaps open: `listed` and `summed` answer a period's pages and a page's sum. */
const shown = Effect.fnUntraced(function* (options: {
  readonly listed: (query: URLSearchParams) => Promise<Response>
  readonly summed?: (query: URLSearchParams) => Promise<Response>
}) {
  yield* TestClock.setTime(NOW)
  const asked: Array<string> = []
  const fetch: NonNullable<TViewerOptions['fetch']> = (input) => {
    const { pathname, searchParams } = new URL(input, location.href)
    asked.push(pathname.replace('/api/admin', ''))
    if (pathname.endsWith('/heat/pages')) return options.listed(searchParams)
    if (pathname.endsWith('/heat')) return (options.summed ?? (() => yes(heat(2))))(searchParams)
    return yes({ replays: [], cursor: null })
  }
  const root = document.createElement('div')
  document.body.append(root)
  const viewer = yield* viewing(root, { link: false, fetch })
  yield* settle
  const all = (selector: string) => [...(root.shadowRoot?.querySelectorAll<HTMLElement>(selector) ?? [])]
  const press = (selector: string) => {
    const [button] = all(selector)
    assert.isDefined(button, selector)
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    return settle
  }
  const choose = (label: string, value: string) => {
    const [select] = [...(root.shadowRoot?.querySelectorAll<HTMLSelectElement>(`.heat select[aria-label=${label}]`) ?? [])]
    assert.isDefined(select)
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
    return settle
  }
  yield* press('[data-view=heatmap]')
  const text = (selector: string) => all(selector)[0]?.textContent
  return {
    viewer,
    asked,
    all,
    press,
    choose,
    covers: () => text('.covers'),
    sheet: () => text('.sheet'),
    /** What the map on the sheet is called: whose page it is. */
    maps: () => Arr.map(all('.sheet [role=region]'), (one) => one.getAttribute('aria-label')),
    named: () => Arr.map(all('.named .moment'), (one) => one.textContent),
    pressed: () => Arr.map(all('.heat [aria-pressed=true]'), (one) => one.textContent),
    busy: () => all('.heat')[0]?.getAttribute('aria-busy'),
  }
})

describe('the viewer’s heatmaps', () => {
  it.effect('draws a page’s map an answer at a time, on the device most of its visits had, and says how many it is of', () =>
    Effect.gen(function* () {
      const second = waiting()
      const { covers, maps, named, pressed, busy, press, all } = yield* shown({
        listed: () => yes(pages('/', '/pay')),
        summed: (query) => (query.has('cursor') ? second.promise : yes(heat(1, 3, 'on'))),
      })
      assert.deepStrictEqual(
        Arr.map(all('.pages option'), (one) => one.textContent),
        ['/ (2)', '/pay (2)'],
      )
      assert.deepStrictEqual([covers(), busy(), maps(), named(), pressed()], ['3 visits, reading on…', 'true', ['Taps, /'], ['3Buy'], ['Desktop', 'Taps']])
      second.give(heat(4, 1, null, 1))
      yield* settle
      assert.deepStrictEqual([covers(), busy(), named()], ['4 visits · 1 could not be read', 'false', ['4Buy']])
      // Another device: its own visits, over its own page.
      yield* press('[data-device=phone]')
      assert.deepStrictEqual([covers(), maps(), named(), pressed()], ['5 visits · 1 could not be read', ['Taps, /'], ['5Buy'], ['Phone', 'Taps']])
      yield* press('[data-kind=scroll]')
      assert.deepStrictEqual([named()[0], pressed()], ['75%got 40% of the way down', ['Phone', 'Scroll']])
    }),
  )

  it.effect('keeps the device picked by hand for the next page, and the page chosen for the next period', () =>
    Effect.gen(function* () {
      const { choose, press, pressed, maps, covers, all } = yield* shown({
        listed: (query) => yes(Number(query.get('until')) - Number(query.get('since')) === DAY ? pages('/pay', '/') : pages('/', '/pay')),
        summed: (query) => yes(query.get('path') === '/' ? heat(2, 5) : heat(1, 4)),
      })
      assert.deepStrictEqual(pressed(), ['Desktop', 'Taps'])
      yield* press('[data-device=phone]')
      yield* choose('Page', '/pay')
      assert.deepStrictEqual([pressed(), maps(), covers()], [['Phone', 'Taps'], ['Taps, /pay'], '1 visit'])
      yield* choose('Page', '/')
      yield* choose('Period', '1')
      const [select] = all('.pages')
      assert.deepStrictEqual([select instanceof HTMLSelectElement ? select.value : '', maps(), covers()], ['/', ['Taps, /'], '2 visits'])
    }),
  )

  it.effect('says a map could not be read for as long as it is not, whatever is pressed on what came of it', () =>
    Effect.gen(function* () {
      const { covers, named, press, choose, busy } = yield* shown({
        listed: () => yes(pages('/', '/pay')),
        summed: (query) => (query.get('path') === '/pay' ? yes(heat(1)) : query.has('cursor') ? NO() : yes(heat(2, 0, 'on'))),
      })
      assert.deepStrictEqual([covers(), named(), busy()], ['The heatmap could not be read.', ['2Buy'], 'false'])
      yield* press('[data-kind=vain]')
      assert.strictEqual(covers(), 'The heatmap could not be read.')
      yield* press('[data-device=desktop]')
      assert.strictEqual(covers(), 'The heatmap could not be read.')
      yield* press('[data-device=phone]')
      yield* choose('Page', '/pay')
      assert.strictEqual(covers(), '1 visit')
    }),
  )

  it.effect('shows no other page beneath one whose map could not be read', () =>
    Effect.gen(function* () {
      const { covers, maps, choose, sheet } = yield* shown({
        listed: () => yes(pages('/', '/pay')),
        summed: (query) => (query.get('path') === '/pay' ? NO() : yes(heat(2))),
      })
      assert.deepStrictEqual(maps(), ['Taps, /'])
      yield* choose('Page', '/pay')
      assert.deepStrictEqual([covers(), maps(), sheet()], ['The heatmap could not be read.', [], ''])
    }),
  )

  it.effect('says a period without visits, or whose pages could not be read, though a device is pressed there', () =>
    Effect.gen(function* () {
      const none = yield* shown({ listed: () => yes(PAGES) })
      assert.deepStrictEqual([none.sheet(), none.covers()], ['No visits in this period.', ''])
      const before = none.asked.length
      yield* none.press('[data-device=desktop]')
      yield* none.press('[data-kind=scroll]')
      assert.deepStrictEqual([none.sheet(), none.covers(), none.maps()], ['No visits in this period.', '', []])
      assert.strictEqual(none.asked.length, before)
      assert.deepStrictEqual(none.pressed(), ['Desktop', 'Scroll'])

      const refused = yield* shown({ listed: NO })
      yield* refused.press('[data-device=tablet]')
      assert.deepStrictEqual([refused.sheet(), refused.covers(), refused.maps()], ['The pages could not be read.', '', []])
    }),
  )

  it.effect('says nothing of the period before while the next is asked for, whatever is pressed', () =>
    Effect.gen(function* () {
      const next = waiting()
      const sums = waiting()
      const { covers, sheet, press, choose } = yield* shown({
        listed: (query) => (Number(query.get('until')) - Number(query.get('since')) === DAY ? next.promise : yes(PAGES)),
        summed: () => sums.promise,
      })
      assert.strictEqual(sheet(), 'No visits in this period.')
      yield* choose('Period', '1')
      yield* press('[data-kind=scroll]')
      assert.deepStrictEqual([covers(), sheet()], ['Loading…', ''])
      next.give(pages('/'))
      yield* settle
      assert.deepStrictEqual([covers(), sheet()], ['0 visits, reading on…', ''])
      sums.refuse()
      yield* settle
      assert.deepStrictEqual([covers(), sheet()], ['The heatmap could not be read.', ''])
    }),
  )

  it.effect('draws the page chosen last, though the one before answers after it, and nothing once destroyed', () =>
    Effect.gen(function* () {
      const slow = waiting()
      const { viewer, covers, choose, maps, asked } = yield* shown({
        listed: () => yes(pages('/', '/pay')),
        summed: (query) => (query.get('path') === '/' ? slow.promise : yes(heat(1, 0, query.has('cursor') ? null : 'on'))),
      })
      assert.strictEqual(covers(), '0 visits, reading on…')
      yield* choose('Page', '/pay')
      slow.give(heat(9))
      yield* settle
      assert.deepStrictEqual([covers(), maps()], ['2 visits', ['Taps, /pay']])
      viewer.destroy()
      const before = asked.length
      yield* settle
      assert.strictEqual(asked.length, before)
    }),
  )
})
