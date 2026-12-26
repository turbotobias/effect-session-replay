/**
 * The DOM player and its model, export by export, in a happy-dom page: a chunk read, the line,
 * what was kept back drawn as kept back, the check on what was drawn, the phone, and the player
 * itself — its drawing paused at a moment, and its playing on the `TestClock`, each frame waited
 * on `DomPlayerFrame`.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, assert, beforeAll, describe, it, vi } from '@effect/vitest'
import { gzipSync } from 'node:zlib'
import * as Arr from 'effect/Array'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import { constVoid } from 'effect/Function'
import * as Logger from 'effect/Logger'
import * as Option from 'effect/Option'
import * as References from 'effect/References'
import { TestClock } from 'effect/testing'

import {
  BAR,
  CENSORED,
  DomPlayerFrame,
  ErrorReplayChunk,
  QUIET_MS,
  censor_rules,
  censorer,
  chunk_events,
  dom_player,
  drawn_problem,
  events_in,
  fitted,
  is_page,
  is_phone,
  is_tap,
  latest_page_from,
  length_of,
  marks_of,
  page_href,
  shell_side,
  start_dom_player,
  story_of_dom,
  tap_of,
  unzipped,
  visit_events,
  type TDomEvent,
  type TDomPlayer,
} from '../src/player-dom'
import { hoverable } from '../src/player-dom/page'
import { page_corner, shell_draw, shell_of } from '../src/player-dom/shell'

beforeAll(() => {
  GlobalRegistrator.register({ url: 'https://sample.test/', width: 390, height: 844, settings: { enableIframePageLoading: true } })
})
afterAll(() => GlobalRegistrator.unregister())

const T = 1_793_000_000_000

/** A page as the recorder writes it: a heading, a styled card, a field, a script that never runs. */
const PAGE = {
  type: 0,
  id: 1,
  childNodes: [
    { type: 1, id: 2, name: 'html', publicId: '', systemId: '' },
    {
      type: 2,
      id: 3,
      tagName: 'html',
      attributes: {},
      childNodes: [
        {
          type: 2,
          id: 4,
          tagName: 'head',
          attributes: {},
          childNodes: [
            { type: 2, id: 5, tagName: 'style', attributes: { _cssText: '.card{color:red} .card:hover{color:blue}' }, childNodes: [] },
            { type: 2, id: 6, tagName: 'script', attributes: {}, childNodes: [{ type: 3, id: 7, textContent: 'alert(1)' }] },
          ],
        },
        {
          type: 2,
          id: 8,
          tagName: 'body',
          attributes: { onclick: 'steal()' },
          childNodes: [
            { type: 2, id: 9, tagName: 'h1', attributes: { class: 'card' }, childNodes: [{ type: 3, id: 10, textContent: 'Book a table' }] },
            { type: 2, id: 11, tagName: 'input', attributes: { type: 'text', value: 'Ada' }, childNodes: [] },
            { type: 2, id: 12, tagName: 'div', attributes: { class: 'scroller', rr_scrollTop: 40 }, childNodes: [] },
          ],
        },
      ],
    },
  ],
}

const meta = (at: number, width = 390, height = 844): TDomEvent => ({ type: 4, timestamp: T + at, data: { href: 'https://sample.test/book', width, height } })
const full = (at: number): TDomEvent => ({ type: 2, timestamp: T + at, data: { node: PAGE, initialOffset: { left: 0, top: 0 } } })
const added = (at: number, id: number, words: string): TDomEvent => ({
  type: 3,
  timestamp: T + at,
  data: {
    source: 0,
    adds: [{ parentId: 8, nextId: null, node: { type: 2, id, tagName: 'p', attributes: {}, childNodes: [{ type: 3, id: id + 1, textContent: words }] } }],
    removes: [],
    texts: [],
    attributes: [],
  },
})
const click = (at: number, x = 10, y = 20): TDomEvent => ({ type: 3, timestamp: T + at, data: { source: 2, type: 2, id: 9, x, y } })
const typed = (at: number, text: string): TDomEvent => ({ type: 3, timestamp: T + at, data: { source: 5, id: 11, text, isChecked: false } })

/** A visit: a page, a line added half a second in, a click a second in. */
const VISIT: ReadonlyArray<TDomEvent> = [meta(0), full(1), added(500, 20, 'Later'), click(1_000)]

/** Each frame a sixtieth of a second on the TestClock. */
const on_test_frames = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.provideService(effect, DomPlayerFrame, Effect.sleep(Duration.millis(16)))

/** What was logged, each line with its annotations, in place of the console. */
const logged = () => {
  const lines = new Array<{ readonly message: unknown; readonly why: unknown; readonly annotations: object }>()
  const logger = Logger.make(({ fiber, message }) => {
    const [words, why] = Arr.ensure(message)
    lines.push({ message: words, why, annotations: fiber.getRef(References.CurrentLogAnnotations) })
  })
  return { lines, layer: Logger.layer([logger]) }
}

/** A box to draw into, gone after the test. */
const box = () => {
  const root = document.createElement('div')
  document.body.appendChild(root)
  return root
}

const text_of = (player: TDomPlayer): string => player.iframe.contentDocument?.body?.textContent ?? ''

/* ── A chunk ─────────────────────────────────────────────────────────────── */

describe('a chunk', () => {
  const said = `[{"type":3,"timestamp":${T + 2},"data":{}},{"nothing":true},{"type":4,"timestamp":${T},"data":{}},"x"]`

  it.effect('is read as it is, or unzipped', () =>
    Effect.gen(function* () {
      const plain = yield* unzipped(new TextEncoder().encode('plain'))
      const from_view = yield* unzipped(gzipSync(said))
      const from_buffer = yield* unzipped(new Uint8Array(gzipSync(said)).buffer)
      assert.deepStrictEqual([plain, from_view, from_buffer], ['plain', said, said])
    }),
  )

  it.effect('that is gzip and does not unzip fails as a chunk that does not read', () =>
    Effect.gen(function* () {
      const failed = yield* Effect.flip(unzipped(new Uint8Array([0x1f, 0x8b, 1, 2, 3, 4])))
      assert.instanceOf(failed, ErrorReplayChunk)
      assert.strictEqual(failed._tag, 'ErrorReplayChunk')
      assert.strictEqual(failed.reason, 'unzip')
      assert.isUndefined(failed.seq)
    }),
  )

  it.effect('that does not read says which chunk, how large, and why, and nothing it holds', () =>
    Effect.gen(function* () {
      const cut = yield* Effect.flip(chunk_events(gzipSync(said).subarray(0, 20), 7))
      assert.deepStrictEqual([cut.reason, cut.seq, cut.bytes], ['unzip', 7, 20])
      assert.isAbove(cut.why.length, 0)
      // Cut short, and JSON that is no list: never a visit with nothing in it.
      for (const text of ['[{"type":4,"data":"Somchai"', '{"name":"Somchai"}']) {
        const failed = yield* Effect.flip(chunk_events(new TextEncoder().encode(text), 8))
        assert.deepInclude(failed, { reason: 'json', seq: 8, bytes: text.length, why: 'no JSON list' })
      }
      const none = yield* chunk_events(new TextEncoder().encode('[]'))
      assert.deepStrictEqual(none, [])
    }),
  )

  it.effect('gives its events in the order they happened, leaving out what is not one', () =>
    Effect.gen(function* () {
      const events = yield* chunk_events(gzipSync(said))
      assert.deepStrictEqual(
        Arr.map(events, (event) => event.timestamp - T),
        [0, 2],
      )
    }),
  )

  it('reads text that is not a JSON array as no events, and keeps the order of events of one moment', () => {
    assert.deepStrictEqual(events_in('not json'), [])
    assert.deepStrictEqual(events_in('{"type":4,"timestamp":1}'), [])
    assert.deepStrictEqual(events_in('[{"type":4,"timestamp":1e400}]'), [])
    const same = events_in('[{"type":5,"timestamp":1,"data":"a"},{"type":5,"timestamp":0},{"type":5,"timestamp":1,"data":"b"}]')
    assert.deepStrictEqual(
      Arr.map(same, (event) => event.data),
      [undefined, 'a', 'b'],
    )
  })

  it('puts a visit’s chunks in one line, of the type they came as', () => {
    const page = meta(5)
    const line = visit_events([[page, click(9)], [full(6)], []])
    assert.deepStrictEqual(
      Arr.map(line, (event) => event.timestamp - T),
      [5, 6, 9],
    )
    assert.strictEqual(line[0], page)
  })
})

/* ── The line ────────────────────────────────────────────────────────────── */

describe('the line', () => {
  it('knows a page, its address, and a tap', () => {
    assert.isTrue(is_page(meta(0)))
    assert.isFalse(is_page(full(1)))
    assert.strictEqual(page_href(meta(0)), 'https://sample.test/book')
    assert.strictEqual(page_href(full(1)), '')
    assert.strictEqual(page_href({ type: 4, timestamp: T, data: { href: 7 } }), '')
    assert.deepStrictEqual(tap_of(click(3, 4, 5)), Option.some({ x: 4, y: 5 }))
    assert.isTrue(is_tap(click(3)))
    // A touch's start is no tap; nor a click that says not where; nor a page.
    assert.isTrue(Option.isNone(tap_of({ type: 3, timestamp: T, data: { source: 2, type: 7, x: 1, y: 1 } })))
    assert.isTrue(Option.isNone(tap_of({ type: 3, timestamp: T, data: { source: 2, type: 2, x: '1', y: 1 } })))
    assert.isFalse(is_tap(meta(0)))
  })

  it('draws each page and each tap at its moment', () => {
    assert.deepStrictEqual(marks_of(VISIT), { pages: [{ at: 0, href: 'https://sample.test/book' }], taps: [{ at: 1_000, x: 10, y: 20 }] })
    assert.deepStrictEqual(marks_of([]), { pages: [], taps: [] })
  })

  it('says how long a visit is, and where a live follow starts: the latest page, from its Meta', () => {
    assert.strictEqual(length_of(VISIT), 1_000)
    assert.strictEqual(length_of([meta(3)]), 0)
    assert.strictEqual(latest_page_from([]), 0)
    assert.strictEqual(latest_page_from([click(0)]), 0)
    assert.strictEqual(latest_page_from([full(0), click(1)]), 0)
    assert.strictEqual(latest_page_from([...VISIT, meta(2_000), full(2_001), click(2_002)]), 4)
    assert.strictEqual(latest_page_from([...VISIT, click(1_500), full(2_001)]), 5)
  })

  it('puts each story mark at its moment from the first event, and leaves out what is not one', () => {
    const story: ReadonlyArray<TDomEvent> = [
      meta(0),
      { type: 5, timestamp: T + 900, data: { tag: 'story', payload: { k: 'dead', at: T + 400, x: 1, y: 2, tag: 'button', text: 'Book' } } },
      { type: 5, timestamp: T + 950, data: { tag: 'story', payload: { k: 'nothing', at: T } } },
      { type: 5, timestamp: T + 960, data: { tag: 'alive' } },
      { type: 5, timestamp: T + 990, data: { tag: 'story', payload: { k: 'rage', at: T - 50, x: 3, y: 4 } } },
    ]
    assert.deepStrictEqual(
      Arr.map(story_of_dom(story), ({ at, mark }) => [at, mark.k]),
      [
        [0, 'rage'],
        [400, 'dead'],
      ],
    )
  })
})

/* ── Kept back ───────────────────────────────────────────────────────────── */

describe('what was kept back', () => {
  it('is drawn hatched, in the product’s words', () => {
    const rules = censor_rules({ hidden: 'Not "here"\nsorry' })
    assert.lengthOf(rules, 2)
    assert.include(rules[0], `.${CENSORED}{`)
    assert.include(rules[1], String.raw`content:"Not \"here\" \A sorry"`)
    assert.include(censor_rules()[1], 'Hidden for privacy')
  })

  it('bars every masked letter, makes a left-out part a panel, and keeps it one: a copy, of the type it came as', () => {
    const censor = censorer()
    const picture: TDomEvent = {
      type: 2,
      timestamp: T,
      data: {
        node: {
          type: 0,
          id: 1,
          childNodes: [
            { type: 3, id: 2, textContent: 'Call **** ***' },
            { type: 3, id: 3, textContent: 'a{b:*}', isStyle: true },
            { type: 2, id: 4, tagName: 'input', attributes: { value: '***' }, childNodes: [] },
            { type: 2, id: 5, tagName: 'iframe', attributes: { class: 'chat', rr_width: '9px' }, childNodes: [{ type: 3, id: 6, textContent: 'x' }] },
          ],
        },
      },
    }
    const drawn = censor(picture)
    assert.notStrictEqual(drawn, picture)
    const children = Reflect.get(Reflect.get(Object(drawn.data), 'node'), 'childNodes')
    assert.deepStrictEqual(children, [
      { type: 3, id: 2, textContent: `Call ${BAR.repeat(4)} ${BAR.repeat(3)}` },
      { type: 3, id: 3, textContent: 'a{b:*}', isStyle: true },
      { type: 2, id: 4, tagName: 'input', attributes: { value: BAR.repeat(3) }, childNodes: [] },
      { type: 2, id: 5, tagName: 'div', isSVG: false, attributes: { class: `chat ${CENSORED}`, rr_width: '9px' }, childNodes: [] },
    ])
    // A field typed into, a class changed on the panel, a page put into the panel: barred, kept a panel, emptied.
    assert.deepStrictEqual(censor({ type: 3, timestamp: T + 1, data: { source: 5, id: 4, text: '**' } }).data, { source: 5, id: 4, text: BAR.repeat(2) })
    assert.deepStrictEqual(
      censor({ type: 3, timestamp: T + 2, data: { source: 0, adds: [], removes: [], texts: [{ id: 2, value: '*' }], attributes: [{ id: 5, attributes: { class: 'chat open' } }] } }).data,
      { source: 0, adds: [], removes: [], texts: [{ id: 2, value: BAR }], attributes: [{ id: 5, attributes: { class: `chat open ${CENSORED}` } }] },
    )
    const attach: TDomEvent = {
      type: 3,
      timestamp: T + 3,
      data: { source: 0, isAttachIframe: true, adds: [{ parentId: 5, node: { type: 0, id: 7, childNodes: [] } }], removes: [], texts: [], attributes: [] },
    }
    assert.deepStrictEqual(censor(attach).data, { source: 0, adds: [], removes: [], texts: [], attributes: [] })
    const other: TDomEvent = { type: 5, timestamp: T + 4, data: { tag: 'alive' } }
    assert.deepStrictEqual(censor(other), other)
    assert.notStrictEqual(censor(other), other)
  })
})

/* ── Did it draw ─────────────────────────────────────────────────────────── */

describe('the check on what was drawn', () => {
  const body = (childNodes: ReadonlyArray<object>): TDomEvent => ({
    type: 2,
    timestamp: T,
    data: { node: { type: 0, id: 1, childNodes: [{ type: 2, id: 2, tagName: 'html', attributes: {}, childNodes: [{ type: 2, id: 3, tagName: 'body', attributes: {}, childNodes }] }] } },
  })
  const page = (html: string) => {
    const doc = document.implementation.createHTMLDocument('')
    doc.body.innerHTML = html
    return doc
  }

  it('says there was no picture, no page, a white page, or nothing wrong', () => {
    assert.strictEqual(drawn_problem(page('<p>x</p>'), [meta(0)]), 'no-picture')
    assert.strictEqual(drawn_problem(null, [body([{ type: 2, id: 4, tagName: 'p', attributes: {}, childNodes: [] }])]), 'no-page')
    assert.strictEqual(drawn_problem(page(''), [body([{ type: 2, id: 4, tagName: 'p', attributes: {}, childNodes: [] }])]), 'blank')
    // A page that was white when recorded is no failure to draw it.
    assert.isUndefined(drawn_problem(page(''), [body([{ type: 3, id: 4, textContent: 'text alone' }])]))
    assert.isUndefined(drawn_problem(page('<p>x</p>'), [body([{ type: 2, id: 4, tagName: 'p', attributes: {}, childNodes: [] }])]))
  })
})

/* ── The phone ───────────────────────────────────────────────────────────── */

describe('the phone a visit on a phone is drawn in', () => {
  it('is built once, drawn round a phone’s window, and hidden round any other', () => {
    const shell = shell_of(document)
    assert.strictEqual(shell.root.className, 'replayer-shell')
    assert.strictEqual(shell.root.firstElementChild, shell.screen)
    assert.lengthOf(shell.buttons, 5)
    assert.deepStrictEqual(
      Arr.map(shell.buttons, (button) => button.side),
      ['left', 'left', 'left', 'right', 'right'],
    )
    shell_draw(shell, Option.some({ width: 402, height: 874 }))
    assert.strictEqual(shell.root.style.display, 'block')
    assert.strictEqual(shell.root.style.left, `${-14}px`)
    assert.strictEqual(shell.buttons[0]?.knob.style.top, '182px')
    shell_draw(shell, Option.some({ width: 1280, height: 800 }))
    assert.strictEqual(shell.root.style.display, 'none')
    shell_draw(shell, Option.none())
    assert.strictEqual(shell.root.style.display, 'none')
  })

  it('rounds a page as tall as its screen, and leaves a browser’s as it is', () => {
    assert.strictEqual(page_corner({ width: 402, height: 874 }), 62)
    assert.closeTo(page_corner({ width: 201, height: 437 }), 31, 1e-9)
    assert.strictEqual(page_corner({ width: 402, height: 720 }), 0)
    assert.strictEqual(page_corner({ width: 1280, height: 800 }), 0)
    assert.strictEqual(page_corner({ width: 0, height: 0 }), 0)
  })

  it('stands beside the page, and a page is fitted in a box with it', () => {
    assert.isTrue(is_phone({ width: 390, height: 844 }))
    assert.isFalse(is_phone({ width: 0, height: 0 }))
    assert.strictEqual(shell_side({ width: 402, height: 874 }), 14)
    const fit = fitted({ width: 402, height: 874 }, { width: 430, height: 874 }, true)
    assert.deepStrictEqual(fit, { scale: 1, left: 14, top: 0 })
    assert.deepStrictEqual(fitted({ width: 0, height: 0 }, { width: 1, height: 1 }, true), { scale: 1, left: 0, top: 0 })
  })
})

/* ── The player ──────────────────────────────────────────────────────────── */

describe('the player', () => {
  it.effect('is built with its settings: as fast as asked, a trail, and no phone when told not', () =>
    Effect.gen(function* () {
      const root = box()
      const player = yield* start_dom_player(VISIT, { root, speed: 2, tail: { color: 'red', width: 3, duration: 600 }, shell: false })
      assert.isNotNull(player.wrapper.querySelector('canvas.replayer-mouse-tail'))
      player.play(0)
      yield* TestClock.adjust('300 millis')
      assert.strictEqual(player.time(), 601)
      // A phone's window, drawn in no phone.
      assert.notStrictEqual(player.wrapper.querySelector<HTMLElement>('.replayer-shell')?.style.display, 'block')
      const plain = yield* start_dom_player(VISIT, { root: box() })
      plain.pause(0)
      assert.isNull(plain.wrapper.querySelector('canvas'))
      assert.strictEqual(plain.wrapper.querySelector<HTMLElement>('.replayer-shell')?.style.display, 'block')
    }).pipe(on_test_frames, Effect.scoped),
  )

  it.effect('draws a finger’s trail anew from where it lands, never from where the last one lifted', () =>
    Effect.gen(function* () {
      const finger = (at: number, type: number, x: number): TDomEvent => ({ type: 3, timestamp: T + at, data: { source: 2, type, id: 8, x, y: 5, pointerType: 2 } })
      const slid = (at: number, x: number): TDomEvent => ({ type: 3, timestamp: T + at, data: { source: 6, positions: [{ x, y: 5, id: 8, timeOffset: 0 }] } })
      const visit = [meta(0), full(1), finger(100, 7, 10), slid(200, 40), finger(210, 9, 40), finger(300, 7, 300), slid(400, 330), finger(410, 9, 330), added(900, 20, 'Later')]
      const lines = new Array<string>()
      const pen = { clearRect: () => lines.splice(0), beginPath: constVoid, stroke: constVoid, moveTo: (x: number) => lines.push(`from ${x}`), lineTo: (x: number) => lines.push(`to ${x}`) }
      const drawing = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(pen as never)
      yield* Effect.addFinalizer(() => Effect.sync(() => drawing.mockRestore()))
      const player = yield* start_dom_player(visit, { root: box(), tail: { color: 'red', width: 3, duration: 5_000 } })
      player.play(0)
      yield* TestClock.adjust('600 millis')
      assert.deepStrictEqual(lines, ['from 10', 'to 40', 'from 40', 'to 40', 'from 300', 'to 330', 'from 330', 'to 330'])
    }).pipe(on_test_frames, Effect.scoped),
  )

  it('draws the page as it was at a moment, nothing of it run, and goes back to any moment', () => {
    const root = box()
    const player = dom_player(VISIT, { root, rules: ['.mine{color:red}'] })
    const heard: Array<string> = []
    player.on('resize', (size) => heard.push(`resize ${size.width}`))
    player.on('drawn', () => heard.push('drawn'))
    const off = player.on('cast', (event) => heard.push(`cast ${event.timestamp - T}`))
    assert.strictEqual(player.total(), 1_000)
    player.pause(600)
    const doc = player.iframe.contentDocument
    assert.include(text_of(player), 'Later')
    assert.deepStrictEqual(player.size(), { width: 390, height: 844 })
    assert.strictEqual(player.iframe.getAttribute('width'), '390')
    assert.deepStrictEqual(heard, ['resize 390', 'cast 0', 'drawn', 'cast 1', 'cast 500'])
    // A script is a noscript, a handler never set, the player's own rules put in, the hover copied for its class.
    assert.isNull(doc?.querySelector('script') ?? null)
    assert.isNotNull(doc?.querySelector('noscript') ?? null)
    assert.isNull(doc?.body.getAttribute('onclick') ?? null)
    assert.include(doc?.querySelector('style[data-rp-player]')?.textContent ?? '', '.mine{color:red}')
    const sheet = [...(doc?.styleSheets ?? [])][0]
    assert.include(Arr.join(Arr.map([...(sheet?.cssRules ?? [])], (rule) => rule.cssText), ' '), '.card.rp-hover')
    assert.strictEqual(Reflect.get(doc?.querySelector('input') ?? {}, 'value'), 'Ada')
    assert.strictEqual(doc?.querySelector('.scroller')?.scrollTop, 40)
    off()
    player.pause(100)
    assert.notInclude(text_of(player), 'Later')
    assert.strictEqual(player.time(), 100)
    assert.isFalse(player.playing())
    assert.notInclude(heard, 'cast 1000')
    // A phone's window: its sides beside it, in the box.
    player.fit({ width: 195, height: 422 })
    const { scale, left, top } = fitted(player.size(), { width: 195, height: 422 }, true)
    assert.isBelow(scale, 0.5)
    assert.strictEqual(player.wrapper.style.transform, `translate(${left}px, ${top}px) scale(${scale})`)
    player.destroy()
    assert.isNull(player.wrapper.parentNode)
    root.remove()
  })

  it('jumps about a page without drawing it again: what stays is kept, what came and went is never drawn', () => {
    // A list drawn anew three hundred times, a text written as often.
    const busy = Arr.flatMap(Arr.makeBy(300, (nth) => nth), (nth): ReadonlyArray<TDomEvent> => {
      const base = added(10 + nth, 100 + nth * 2, `Row ${nth}`)
      const removes = nth === 0 ? [] : [{ parentId: 8, id: 98 + nth * 2 }]
      return [{ ...base, data: { ...Object(base.data), removes, texts: [{ id: 10, value: `Table ${nth}` }] } }]
    })
    const player = dom_player([meta(0), full(1), ...busy, click(1_000)], { root: box() })
    player.pause(1)
    const page = player.iframe.contentDocument ?? assert.fail('no page')
    const heading = page.querySelector('h1')
    const made = vi.spyOn(page, 'createElement')
    player.pause(500)
    assert.include(text_of(player), 'Table 299')
    assert.include(text_of(player), 'Row 299')
    player.pause(110)
    assert.include(text_of(player), 'Table 100')
    assert.include(text_of(player), 'Row 100')
    assert.notInclude(text_of(player), 'Row 299')
    player.pause(5)
    assert.include(text_of(player), 'Book a table')
    assert.notInclude(text_of(player), 'Row')
    assert.strictEqual(page.querySelector('h1'), heading)
    assert.strictEqual(made.mock.calls.length, 2, 'one row each time it stood still')
    player.destroy()
  })

  it('puts a late change in its place: what was changed after it stays as it was left', () => {
    const player = dom_player([meta(0), full(1), typed(50, 'Beatrice'), click(100)], { root: box() })
    player.pause(100)
    player.add(typed(20, 'Cy'))
    const field = () => Reflect.get(player.iframe.contentDocument?.querySelector('input') ?? {}, 'value')
    assert.strictEqual(field(), 'Beatrice')
    player.pause(30)
    assert.strictEqual(field(), 'Cy')
    player.pause(10)
    assert.strictEqual(field(), 'Ada')
    player.destroy()
  })

  it('shows the pointer where it was last by that moment, and none before it came', () => {
    const player = dom_player([meta(0), full(1), click(300, 30, 40), click(600, 50, 60), click(1_000)], { root: box() })
    const mouse = player.wrapper.querySelector<HTMLElement>('.replayer-mouse') ?? assert.fail('no pointer')
    const card = () => player.iframe.contentDocument?.querySelector('h1')?.classList.contains('rp-hover')
    player.pause(700)
    assert.deepStrictEqual([mouse.style.display, mouse.style.transform, card()], ['block', 'translate(50px, 60px)', true])
    player.pause(400)
    assert.strictEqual(mouse.style.transform, 'translate(30px, 40px)')
    player.pause(100)
    assert.deepStrictEqual([mouse.style.display, card()], ['none', false])
    player.destroy()
  })

  it('takes a sheet’s rules back as they were put in, one set many times over among them', () => {
    const rules = (at: number, data: object): TDomEvent => ({ type: 3, timestamp: T + at, data: { source: 8, id: 5, ...data } })
    const set = (at: number, property: string, value: string): TDomEvent => ({
      type: 3,
      timestamp: T + at,
      data: { source: 13, id: 5, index: [0], set: { property, value, priority: '' } },
    })
    const visit = [
      meta(0),
      full(1),
      rules(10, { adds: [{ rule: 'h1{margin:1px}', index: 0 }] }),
      ...Arr.makeBy(50, (nth) => set(20 + nth, 'top', `${nth}px`)),
      set(80, 'left', '5px'),
      set(90, 'top', '99px'),
      rules(100, { removes: [{ index: 1 }] }),
      rules(110, { adds: [{ rule: 'no rule at all', index: 0 }, { rule: 'h2{color:red}', index: 1 }] }),
    ]
    const player = dom_player(visit, { root: box() })
    const said = (at: number) => {
      player.pause(at)
      const [sheet] = [...(player.iframe.contentDocument?.styleSheets ?? [])]
      return Arr.map([...(sheet?.cssRules ?? [])], (rule) => rule.cssText.replace(/\s+/g, ' '))
    }
    const at_first = ['.card { color: red; }', '.card.rp-hover { color: blue; }']
    const moments = [5, 15, 40, 85, 95, 105, 115]
    const forward = Arr.map(moments, said)
    assert.deepStrictEqual(forward[0], at_first)
    assert.lengthOf(forward[1] ?? [], 3)
    assert.include(forward[2]?.[0], 'top: 20px')
    assert.include(forward[3]?.[0], 'top: 49px')
    assert.include(forward[4]?.[0], 'top: 99px')
    assert.lengthOf(forward[5] ?? [], 2)
    // One this browser cannot read keeps its place, so the next goes where it was put.
    assert.include(forward[6]?.[1], 'h2')
    assert.deepStrictEqual(Arr.reverse(Arr.map(Arr.reverse(moments), said)), forward)
    assert.deepStrictEqual(said(85), forward[3], 'from its middle')
    assert.deepStrictEqual(said(5), at_first)
    player.destroy()
  })

  it('hovers by a class of its own, and only where a page says hover', () => {
    assert.deepStrictEqual(
      Arr.map(
        ['.a:hover>b', '.hover\\:red:hover{x:y}', '@media (hover:hover){.a:hover{x:y}}', '@media (any-hover: hover){}', '.a:not(:hover)', '.a:hover-card', '.a'],
        hoverable,
      ),
      ['.a.rp-hover>b', '.hover\\:red.rp-hover{x:y}', '@media (hover:hover){.a.rp-hover{x:y}}', '@media (any-hover: hover){}', '.a:not(.rp-hover)', '.a:hover-card', '.a'],
    )
  })

  it.effect('plays on the clock, frame by frame, and says when it has played to the end', () =>
    Effect.gen(function* () {
      const root = box()
      const player = yield* start_dom_player(VISIT, { root })
      const finished: Array<number> = []
      player.on('finish', () => finished.push(player.time()))
      player.play(0)
      assert.isTrue(player.playing())
      yield* TestClock.adjust('400 millis')
      assert.strictEqual(player.time(), 401)
      assert.notInclude(text_of(player), 'Later')
      yield* TestClock.adjust('200 millis')
      assert.include(text_of(player), 'Later')
      // Twice as fast from here.
      player.speed(2)
      yield* TestClock.adjust('100 millis')
      assert.strictEqual(player.time(), 801)
      assert.deepStrictEqual(finished, [])
      yield* TestClock.adjust('200 millis')
      assert.isFalse(player.playing())
      assert.deepStrictEqual(finished, [1_000])
      assert.strictEqual(player.time(), 1_000)
      // From the start again; paused, nothing more is drawn as time goes by.
      player.play(0)
      yield* TestClock.adjust('100 millis')
      player.pause()
      const at = player.time()
      yield* TestClock.adjust('1 second')
      assert.strictEqual(player.time(), at)
      assert.isFalse(player.playing())
      assert.deepStrictEqual(finished, [1_000])
    }).pipe(on_test_frames, Effect.scoped),
  )

  it.effect('passes over a quiet stretch when asked, to just before what comes next', () =>
    Effect.gen(function* () {
      const root = box()
      const player = yield* start_dom_player([meta(0), full(1), click(QUIET_MS * 4)], { root, skip: true })
      player.play(0)
      yield* TestClock.adjust('16 millis')
      assert.strictEqual(player.time(), QUIET_MS * 4 - 800)
      player.skip(false)
      yield* TestClock.adjust('900 millis')
      assert.isFalse(player.playing())
    }).pipe(on_test_frames, Effect.scoped),
  )

  it.effect('follows a visit live: each event drawn as its moment passes, a late one too', () =>
    Effect.gen(function* () {
      const root = box()
      const player = yield* start_dom_player([meta(0), full(1)], { root })
      const cast: Array<number> = []
      player.on('cast', (event) => cast.push(event.timestamp - T))
      player.live(T + 1)
      yield* TestClock.adjust('100 millis')
      assert.deepStrictEqual(cast, [0, 1])
      player.add(added(150, 30, 'Coming'))
      player.add(typed(50, 'Bea'))
      yield* TestClock.adjust('16 millis')
      assert.deepStrictEqual(cast, [0, 1, 50])
      assert.notInclude(text_of(player), 'Coming')
      assert.strictEqual(Reflect.get(player.iframe.contentDocument?.querySelector('input') ?? {}, 'value'), 'Bea')
      yield* TestClock.adjust('50 millis')
      assert.include(text_of(player), 'Coming')
      assert.isTrue(player.playing())
      // An event older than what is drawn is drawn at once, in its place.
      player.add(typed(20, 'Cy'))
      assert.deepStrictEqual(cast, [0, 1, 50, 150, 20])
    }).pipe(on_test_frames, Effect.scoped),
  )

  it.effect('keeps the page drawn when a page before it comes late, tells of it, and draws it when gone back to', () =>
    Effect.gen(function* () {
      const player = yield* start_dom_player([meta(0), full(1), added(2, 30, 'The first page'), full(500)], { root: box() })
      const cast: Array<number> = []
      player.on('cast', (event) => cast.push(event.timestamp - T))
      player.live(T + 500)
      yield* TestClock.adjust('16 millis')
      assert.notInclude(text_of(player), 'The first page')
      for (const late of [full(100), added(200, 40, 'The page between')]) player.add(late)
      assert.notInclude(text_of(player), 'The page between')
      assert.deepStrictEqual(cast, [0, 1, 2, 500, 100, 200])
      player.add(added(500, 50, 'After it'))
      yield* TestClock.adjust('16 millis')
      assert.include(text_of(player), 'After it')
      player.pause(300)
      assert.include(text_of(player), 'The page between')
      assert.notInclude(text_of(player), 'After it')
    }).pipe(on_test_frames, Effect.scoped),
  )

  it('draws a page with a field of files, its value one no browser takes', () => {
    const files = { type: 2, id: 60, tagName: 'input', attributes: { type: 'file', value: '***' }, childNodes: [] }
    const with_files: TDomEvent = {
      type: 3,
      timestamp: T + 2,
      data: { source: 0, adds: [{ parentId: 8, nextId: null, node: files }], removes: [], texts: [], attributes: [] },
    }
    const chosen: TDomEvent = { type: 3, timestamp: T + 3, data: { source: 5, id: 60, text: '****', isChecked: false } }
    const player = dom_player([meta(0), full(1), with_files, chosen, added(4, 70, 'Beside it')], { root: box() })
    const page = player.iframe.contentDocument
    const refuse = () => {
      throw new DOMException('a field of files takes no value', 'InvalidStateError')
    }
    const made = page?.createElement.bind(page)
    vi.spyOn(page!, 'createElement').mockImplementation((tag: string) => {
      const element = made!(tag)
      if (tag === 'input') Object.defineProperty(element, 'value', { get: () => '', set: refuse })
      return element
    })
    player.pause(4)
    assert.isNotNull(player.iframe.contentDocument?.querySelector('input[type=file]') ?? null)
    assert.include(text_of(player), 'Beside it')
    player.destroy()
  })

  it.effect('says once what it could not draw, when and what kind, and draws the rest', () => {
    const { lines, layer } = logged()
    return Effect.gen(function* () {
      const player = yield* start_dom_player([...VISIT, meta(1_200, 400), added(1_300, 40, 'After')], { root: box() })
      player.on('resize', ({ width }) => {
        if (width === 400) throw new RangeError('no room')
      })
      player.pause(1_300)
      assert.include(text_of(player), 'After')
      // Drawn again on the way back to it: said already.
      player.pause(0)
      player.pause(1_300)
      yield* Effect.yieldNow
      assert.lengthOf(lines, 1)
      assert.strictEqual(lines[0]?.message, 'player-dom: an event could not be drawn')
      assert.deepStrictEqual(lines[0]?.annotations, { 'replay.at': 1_200, 'replay.type': 4, 'replay.source': undefined })
      assert.instanceOf(lines[0]?.why, RangeError)
    }).pipe(Effect.scoped, Effect.provide(layer))
  })

  it.effect('says at which event a frame failed', () => {
    const { lines, layer } = logged()
    return Effect.gen(function* () {
      const player = yield* start_dom_player(VISIT, { root: box() })
      player.on('cast', (event) => {
        if (event.timestamp === T + 500) throw new RangeError('the console broke')
      })
      player.play(0)
      yield* TestClock.adjust('600 millis')
      assert.lengthOf(lines, 1)
      assert.strictEqual(lines[0]?.message, 'player-dom: a frame could not be drawn')
      assert.deepInclude(lines[0]?.annotations, { 'replay.type': 3, 'replay.source': 0 })
      assert.instanceOf(lines[0]?.why, RangeError)
    }).pipe(on_test_frames, Effect.scoped, Effect.provide(layer))
  })

  it.effect('says what a listener threw as it stopped the player, and what one threw at the end', () => {
    const { lines, layer } = logged()
    return Effect.gen(function* () {
      const player = yield* start_dom_player(VISIT, { root: box() })
      const off = player.on('cast', (event) => {
        if (event.timestamp !== T + 500) return
        player.pause()
        throw new RangeError('it stopped it')
      })
      player.on('finish', () => {
        throw new RangeError('it heard the end')
      })
      player.play(0)
      yield* TestClock.adjust('600 millis')
      assert.isFalse(player.playing())
      off()
      player.play()
      yield* TestClock.adjust('1 second')
      assert.deepStrictEqual([player.playing(), player.time()], [false, 1_000])
      assert.deepStrictEqual(Arr.map(lines, ({ why }) => String(why)), ['RangeError: it stopped it', 'RangeError: it heard the end'])
    }).pipe(on_test_frames, Effect.scoped, Effect.provide(layer))
  })

  it('leaves out a node of a kind it does not know, and draws what is beside it', () => {
    const change: TDomEvent = {
      type: 3,
      timestamp: T + 2,
      data: {
        source: 0,
        adds: [
          { parentId: 8, nextId: null, node: { type: 2, id: 50, tagName: 'ul', attributes: {}, childNodes: [{ type: 9, id: 51 }, 'x', { type: 3, id: 52, textContent: 'Known' }] } },
          { parentId: 8, nextId: null, node: { type: 9, id: 53 } },
        ],
        removes: [],
        texts: [],
        attributes: [],
      },
    }
    const player = dom_player([meta(0), full(1), change], { root: box() })
    player.pause(2)
    assert.strictEqual(player.iframe.contentDocument?.querySelector('ul')?.childNodes.length, 1)
    assert.include(text_of(player), 'Known')
    player.destroy()
  })

  it('changes a style by its properties alone, as rrweb wrote it: set, set as important, taken away, the rest kept', () => {
    const styled = (at: number, style: unknown): TDomEvent => ({
      type: 3,
      timestamp: T + at,
      data: { source: 0, adds: [], removes: [], texts: [], attributes: [{ id: 9, attributes: { style } }] },
    })
    const player = dom_player(
      [meta(0), full(1), styled(2, 'color: red; top: 1px; left: 2px;'), styled(3, { color: 'blue', left: false, width: ['9px', 'important'] })],
      { root: box() },
    )
    player.pause(3)
    const style = player.iframe.contentDocument?.querySelector('h1')?.style
    assert.deepStrictEqual(
      [style?.color, style?.top, style?.left, style?.width, style?.getPropertyPriority('width')],
      ['blue', '1px', '', '9px', 'important'],
    )
    player.destroy()
  })

  it.effect('built before its visit has an event stands at its start once it has', () =>
    Effect.gen(function* () {
      for (const begin of ['play', 'pause'] as const) {
        const player = yield* start_dom_player([], { root: box() })
        assert.deepStrictEqual([player.total(), player.time(), player.size()], [0, 0, { width: 0, height: 0 }])
        player[begin]()
        yield* TestClock.adjust('100 millis')
        for (const event of VISIT) player.add(event)
        assert.deepStrictEqual([player.total(), player.time()], [1_000, 0])
        player.play()
        yield* TestClock.adjust('100 millis')
        assert.strictEqual(player.time(), 101)
        assert.include(text_of(player), 'Book a table')
        assert.notInclude(text_of(player), 'Later')
      }
    }).pipe(on_test_frames, Effect.scoped),
  )

  it.effect('is never moved once it is destroyed, asked to or not', () => {
    let asked = 0
    const counted = Effect.andThen(
      Effect.sync(() => (asked += 1)),
      Effect.sleep(Duration.millis(16)),
    )
    return Effect.gen(function* () {
      const player = yield* start_dom_player(VISIT, { root: box() })
      player.pause(600)
      player.destroy()
      player.play()
      player.live(T)
      player.add(click(2_000))
      yield* TestClock.adjust('1 second')
      assert.deepStrictEqual([asked, player.playing(), player.time(), player.total()], [0, false, 600, 1_000])
    }).pipe(Effect.provideService(DomPlayerFrame, counted), Effect.scoped)
  })

  it.effect('does not begin to play when what hears its first picture destroys it', () =>
    Effect.gen(function* () {
      const player = yield* start_dom_player(VISIT, { root: box() })
      player.on('drawn', () => player.destroy())
      player.play(0)
      assert.isFalse(player.playing())
    }).pipe(on_test_frames, Effect.scoped),
  )

  it.effect('plays on from where it followed to, however fast it plays', () =>
    Effect.gen(function* () {
      const player = yield* start_dom_player(VISIT, { root: box(), speed: 4 })
      player.live(T)
      yield* TestClock.adjust('200 millis')
      assert.strictEqual(player.time(), 200)
      player.play()
      assert.strictEqual(player.time(), 200)
      yield* TestClock.adjust('100 millis')
      assert.strictEqual(player.time(), 600)
    }).pipe(on_test_frames, Effect.scoped),
  )

  it.effect('plays as fast as it happened when it is told no speed there is', () =>
    Effect.gen(function* () {
      const player = yield* start_dom_player(VISIT, { root: box(), speed: 0 })
      player.play(0)
      yield* TestClock.adjust('200 millis')
      assert.strictEqual(player.time(), 201)
      player.speed(Number.NaN)
      yield* TestClock.adjust('100 millis')
      assert.strictEqual(player.time(), 301)
    }).pipe(on_test_frames, Effect.scoped),
  )

  it.effect('follows from a moment before what it has drawn: gone back to, and drawn again as it passes', () =>
    Effect.gen(function* () {
      const player = yield* start_dom_player(VISIT, { root: box() })
      player.pause(1_000)
      assert.include(text_of(player), 'Later')
      player.live(T + 300)
      yield* TestClock.adjust('100 millis')
      assert.strictEqual(player.time(), 400)
      assert.notInclude(text_of(player), 'Later')
      yield* TestClock.adjust('200 millis')
      assert.include(text_of(player), 'Later')
    }).pipe(on_test_frames, Effect.scoped),
  )

  it.effect('stands still where a frame failed, and plays on from there when asked', () =>
    Effect.gen(function* () {
      const player = yield* start_dom_player(VISIT, { root: box() })
      const heard: Array<number | 'finish'> = []
      player.on('cast', (event) => {
        heard.push(event.timestamp - T)
        if (event.timestamp === T + 500) throw new RangeError('the console broke')
      })
      player.on('finish', () => heard.push('finish'))
      player.play(0)
      yield* TestClock.adjust('700 millis')
      const at = player.time()
      assert.isFalse(player.playing())
      assert.isBelow(at, 520)
      yield* TestClock.adjust('5 seconds')
      assert.strictEqual(player.time(), at)
      assert.deepStrictEqual(heard, [0, 1, 500])
      player.play()
      yield* TestClock.adjust('1 second')
      assert.deepStrictEqual(heard, [0, 1, 500, 1_000, 'finish'])
    }).pipe(on_test_frames, Effect.scoped, Effect.provide(logged().layer)),
  )

  it.effect('following, draws on from the next event after a frame that failed', () => {
    const { lines, layer } = logged()
    return Effect.gen(function* () {
      const player = yield* start_dom_player([meta(0), full(1), click(50)], { root: box() })
      player.on('cast', (event) => {
        if (event.timestamp === T + 50) throw new RangeError('the console broke')
      })
      player.live(T)
      yield* TestClock.adjust('100 millis')
      assert.lengthOf(lines, 1)
      assert.deepStrictEqual([player.playing(), player.time()], [true, 50])
      player.add(added(150, 30, 'Coming'))
      yield* TestClock.adjust('100 millis')
      assert.include(text_of(player), 'Coming')
      assert.lengthOf(lines, 1)
    }).pipe(on_test_frames, Effect.scoped, Effect.provide(layer))
  })

  it('draws what comes late of the moment it stands at, and its first picture once that has come', () => {
    const player = dom_player([meta(0), full(1), click(1_000)], { root: box() })
    player.pause(700)
    player.add(added(600, 30, 'Before'))
    assert.include(text_of(player), 'Before')
    player.add(added(800, 40, 'After'))
    assert.notInclude(text_of(player), 'After')
    player.destroy()
    const waiting = dom_player([meta(0)], { root: box() })
    waiting.pause(0)
    waiting.add(full(1))
    assert.include(text_of(waiting), 'Book a table')
    assert.strictEqual(waiting.time(), 0)
    waiting.destroy()
  })

  it.effect('says it has played to the end only when it has, not when it was stopped at its last event', () =>
    Effect.gen(function* () {
      const player = yield* start_dom_player(VISIT, { root: box() })
      const finished: Array<number> = []
      player.on('finish', () => finished.push(player.time()))
      const off = player.on('cast', (event) => {
        if (event.timestamp === T + 1_000) player.pause()
      })
      player.play(500)
      yield* TestClock.adjust('1 second')
      assert.deepStrictEqual([player.playing(), player.time(), finished], [false, 1_000, []])
      off()
      player.play(500)
      yield* TestClock.adjust('1 second')
      assert.deepStrictEqual(finished, [1_000])
    }).pipe(on_test_frames, Effect.scoped),
  )

  it.effect('is destroyed with its scope: its wrapper gone, and nothing more drawn', () =>
    Effect.gen(function* () {
      const root = box()
      const cast: Array<number> = []
      yield* Effect.scoped(
        Effect.gen(function* () {
          const player = yield* start_dom_player(VISIT, { root })
          player.on('cast', (event) => cast.push(event.timestamp - T))
          player.play(0)
          yield* TestClock.adjust('100 millis')
          assert.strictEqual(root.childElementCount, 1)
        }),
      )
      assert.strictEqual(root.childElementCount, 0)
      yield* TestClock.adjust('2 seconds')
      assert.deepStrictEqual(cast, [0, 1])
    }).pipe(on_test_frames),
  )
})
