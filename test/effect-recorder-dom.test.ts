/**
 * The DOM recorder on Effect's clock (`src/record-dom`): the capture's waits and beats on `TestClock`
 * (the pointer's last place, its samples each half second, a scroll at rest, the window's size),
 * everything it hears let go as its Scope closes, its events read by the Schemas that say them
 * (`shapes.ts`), the recorder's chunk every 2.5 s and its mark of a page still there, the visit the
 * tab kept read as `DomVisit` reads it, and `record_page` until it is interrupted.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, afterEach, assert, beforeAll, describe, it, vi } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Fiber from 'effect/Fiber'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
import * as Scope from 'effect/Scope'
import { TestClock } from 'effect/testing'

import { ALIVE_TAG, DOM_EVENT, DOM_INTERACTION, DOM_POINTER, DOM_SOURCE, type TDomEvent } from '../src/domain/dom'
import {
  ALIVE_MS,
  DOM_VISIT_KEY,
  ErrorReplayDomSend,
  FLUSH_MS,
  record_page,
  start_dom_recording,
  visit_kept,
  type TDomOptions,
} from '../src/record-dom'
import { ErrorReplayCapture, capture, capture_dom } from '../src/record-dom/capture'
import { DomCustom, DomIncremental, DomMeta, DomOptions, DomSnapshot, DomVisit } from '../src/record-dom/shapes'
import {
  every,
  from_page,
  hearing,
  idle_moment,
  kept_in,
  new_id,
  rested,
  selectors,
  store_in,
  throttled,
  time_zone,
} from '../src/record-dom/tab'
import { ReplayMask, ReplayShare } from '../src/seams'
import { SAMPLE_MASK, sample_seams } from '../src/testing'
import { json, kept_log, until, wait } from './recorders'

const ID = 'c'.repeat(32)

/** What a capture made: every event, and the changes after the picture of one source. */
const kept = () => {
  const events: Array<TDomEvent> = []
  const of = (source: number) =>
    Arr.flatMap(events, (event) =>
      event.type === DOM_EVENT.IncrementalSnapshot && Schema.is(DomIncremental)(event.data) && event.data.source === source
        ? [event.data]
        : [],
    )
  return { events, emit: (event: TDomEvent) => void events.push(event), of }
}

/** Events as the wire carries them. */
const decode_events = Schema.Struct({ data: Schema.Unknown }).pipe(Schema.Array, Schema.fromJsonString, Schema.decodeEffect)

const options = (emit: (event: TDomEvent) => void) => ({
  emit,
  personal: '[data-replay-mask]',
  blocked: '[data-replay-block]',
  now: () => 1_000,
})

const pointer = (type: string, x: number) =>
  document.dispatchEvent(new PointerEvent(type, { pointerType: 'mouse', clientX: x, clientY: 5, bubbles: true }))

beforeAll(() => {
  GlobalRegistrator.register({ url: 'https://sample.test/menu', width: 390, height: 844 })
})
afterAll(() => GlobalRegistrator.unregister())
afterEach(() => sessionStorage.clear())

describe('the capture, on Effect’s clock', () => {
  it.effect('takes the picture at once, as its Schemas read it', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<main><p>The menu</p><input value="typed"></main>'
      const made = kept()
      yield* capture(options(made.emit))
      // As the wire carries them: JSON, where a value a browser left undefined is no field.
      const [meta, picture] = yield* decode_events(json(made.events))
      assert.isTrue(Schema.is(DomMeta)(meta?.data))
      assert.isTrue(Schema.is(DomSnapshot)(picture?.data))
      assert.notInclude(json(picture), 'typed')
    }).pipe(Effect.scoped),
  )

  it.effect('sends the pointer’s samples each half second, its last place kept when the time is up', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<p>x</p>'
      const made = kept()
      yield* capture(options(made.emit))
      pointer('pointermove', 10)
      pointer('pointermove', 20)
      assert.lengthOf(made.of(DOM_SOURCE.MouseMove), 0, 'held')
      yield* TestClock.adjust(50)
      yield* TestClock.adjust(450)
      const [moves] = made.of(DOM_SOURCE.MouseMove)
      assert.isTrue(moves !== undefined && 'positions' in moves)
      assert.deepStrictEqual(
        moves !== undefined && 'positions' in moves ? Arr.map(moves.positions, (position) => position.x) : [],
        [10, 20],
      )
    }).pipe(Effect.scoped),
  )

  it.effect('keeps the pointer’s last place as of when its time was up, however late the next move comes', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<p>x</p>'
      const made = kept()
      const clock = { now: 1_000 }
      yield* capture({ ...options(made.emit), now: () => clock.now })
      const moved = (x: number, at: number) => {
        clock.now = at
        pointer('pointermove', x)
      }
      moved(10, 1_000)
      moved(20, 1_020)
      moved(30, 1_030)
      moved(40, 1_300)
      moved(50, 1_310)
      clock.now = 1_500
      yield* TestClock.adjust(500)
      const [moves, more] = made.of(DOM_SOURCE.MouseMove)
      assert.isUndefined(more, 'one event for the half second')
      assert.deepStrictEqual(
        moves !== undefined && 'positions' in moves
          ? Arr.map(moves.positions, (position) => [position.x, 1_500 + position.timeOffset])
          : [],
        [
          [10, 1_000],
          [30, 1_050],
          [40, 1_300],
          [50, 1_350],
        ],
      )
      yield* TestClock.adjust(5_000)
      assert.lengthOf(made.of(DOM_SOURCE.MouseMove), 1, 'and a still pointer says nothing more')
    }).pipe(Effect.scoped),
  )

  it.effect('says a stylesheet’s rules put in, set and taken out by script, and puts the page’s own methods back', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<style>p { color: red; }</style>'
      const style = document.querySelector('style')
      const sheet = style?.sheet ?? assert.fail('no sheet')
      const [paragraph] = sheet.cssRules
      assert.instanceOf(paragraph, CSSStyleRule)
      // What every browser has and happy-dom has not (test/play.test.ts reads a real one's): a sheet's
      // element, a declaration's rule, and the methods on the very prototype a page calls.
      const owned = (proto: object, names: ReadonlyArray<string>) =>
        Arr.forEach(names, (name) => Object.defineProperty(proto, name, { value: Reflect.get(proto, name), configurable: true, writable: true }))
      owned(CSSStyleSheet.prototype, ['insertRule', 'deleteRule'])
      owned(CSSStyleDeclaration.prototype, ['setProperty', 'removeProperty'])
      Object.defineProperty(sheet, 'ownerNode', { value: style })
      Object.defineProperty(paragraph.style, 'parentRule', { value: paragraph })
      const method = () => Object.getOwnPropertyDescriptor(CSSStyleSheet.prototype, 'insertRule')
      const own = method()
      const made = kept()
      yield* capture(options(made.emit)).pipe(
        Effect.andThen(
          Effect.sync(() => {
            sheet.insertRule('h1 { color: blue; }', 1)
            paragraph.style.setProperty('color', 'green', 'important')
            paragraph.style.removeProperty('color')
            sheet.deleteRule(1)
          }),
        ),
        Effect.scoped,
      )
      sheet.insertRule('h2 { color: blue; }', 1)
      assert.deepStrictEqual(method(), own)
      const { StyleSheetRule: source, StyleDeclaration } = DOM_SOURCE
      const [first] = made.of(source)
      const id = first !== undefined && 'id' in first ? first.id : assert.fail('no rule said')
      assert.deepStrictEqual(made.of(source), [
        { source, id, adds: [{ rule: 'h1 { color: blue; }', index: 1 }] },
        { source, id, removes: [{ index: 1 }] },
      ])
      assert.deepStrictEqual(made.of(StyleDeclaration), [
        { source: StyleDeclaration, id, index: [0], set: { property: 'color', value: 'green', priority: 'important' } },
        { source: StyleDeclaration, id, index: [0], remove: { property: 'color' } },
      ])
    }),
  )

  // Real time: the adopted styles are read by the browser's own timer (src/record-dom/capture.ts).
  it.live('says the styles a script adopts, and nothing once its Scope has closed', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<p>x</p>'
      const made = kept()
      const adopt = (css: string) => {
        const sheet = new CSSStyleSheet()
        sheet.replaceSync(css)
        document.adoptedStyleSheets = [sheet]
      }
      yield* capture(options(made.emit)).pipe(
        Effect.andThen(Effect.sync(() => adopt('p { color: red; }'))),
        Effect.andThen(until(() => made.of(DOM_SOURCE.Mutation).length > 0)),
        Effect.scoped,
      )
      adopt('p { color: blue; }')
      yield* wait(150)
      const said = Arr.flatMap(made.of(DOM_SOURCE.Mutation), (data) => ('texts' in data ? data.texts : []))
      assert.deepStrictEqual(Arr.map(said, ({ value }) => value), ['p { color: red; }'])
      document.adoptedStyleSheets = []
    }),
  )

  /** A page with a style its script adopted, and holds: what the page changed has it read again half a second later. */
  const holding = Effect.fnUntraced(function* () {
    // What every browser has and happy-dom has not: a sheet's rules by a getter of its prototype's, and no element for a sheet a script made.
    const rules = new WeakMap<object, CSSRuleList>()
    const own: PropertyDescriptor & ThisType<object> = {
      configurable: true,
      get() {
        return rules.get(this)
      },
      set(put: CSSRuleList) {
        rules.set(this, put)
      },
    }
    yield* Effect.acquireRelease(
      Effect.sync(() => Object.defineProperties(CSSStyleSheet.prototype, { cssRules: own, ownerNode: { configurable: true, value: null } })),
      () =>
        Effect.sync(() => {
          document.adoptedStyleSheets = []
          Reflect.deleteProperty(CSSStyleSheet.prototype, 'cssRules')
          Reflect.deleteProperty(CSSStyleSheet.prototype, 'ownerNode')
        }),
    )
    const adopted = (css: string) => {
      const sheet = new CSSStyleSheet()
      Reflect.deleteProperty(sheet, 'cssRules')
      sheet.replaceSync(css)
      return sheet
    }
    document.body.innerHTML = '<p>x</p>'
    const sheet = adopted('p { color: red; }')
    document.adoptedStyleSheets = [sheet]
    const made = kept()
    const { settle } = yield* capture(options(made.emit))
    const [rule] = sheet.cssRules
    assert.instanceOf(rule, CSSStyleRule)
    yield* wait(0)
    document.body.append(document.createElement('b'))
    yield* wait(0)
    const said = () => Arr.flatMap(made.of(DOM_SOURCE.Mutation), (data) => ('texts' in data ? Arr.map(data.texts, ({ value }) => value) : []))
    assert.deepStrictEqual(said(), [])
    return { adopted, rule, said, settle }
  })

  it.effect('says another style a script adopts at once, though those it holds wait to be read again', () =>
    Effect.gen(function* () {
      const { adopted, said } = yield* holding()
      document.adoptedStyleSheets = [adopted('p { color: black; }')]
      yield* wait(0)
      assert.deepStrictEqual(said(), ['p { color: black; }'])
    }).pipe(Effect.scoped),
  )

  it.effect('says what a script did to a style it holds: half a second after the page changed, and before the page goes', () =>
    Effect.gen(function* () {
      const { rule, said, settle } = yield* holding()
      rule.style.color = 'green'
      yield* TestClock.adjust(500)
      assert.deepStrictEqual(said(), ['p { color: green; }'])
      document.body.append(document.createElement('b'))
      yield* wait(0)
      rule.style.color = 'blue'
      settle(true)
      assert.deepStrictEqual(said(), ['p { color: green; }', 'p { color: blue; }'])
      yield* TestClock.adjust(500)
      assert.lengthOf(said(), 2, 'once')
    }).pipe(Effect.scoped),
  )

  it.effect('sends a big page in parts: the first at once, all of it by the time the page leaves, each node once', () =>
    Effect.gen(function* () {
      // 2,700 nodes: more than a first picture holds, and few enough for this test's own DOM.
      const rows = Arr.makeBy(900, (at) => `<li><b>${at}</b></li>`)
      document.body.innerHTML = `<ul>${Arr.join(rows, '')}</ul>`
      const made = kept()
      const { settle } = yield* capture(options(made.emit))
      const ids: Array<unknown> = []
      const count = (node: unknown): void => {
        if (!Predicate.hasProperty(node, 'id')) return
        ids.push(node.id)
        if (Predicate.hasProperty(node, 'childNodes') && Arr.isArray(node.childNodes)) Arr.forEach(node.childNodes, count)
      }
      const [, picture] = made.events
      count(Predicate.hasProperty(picture?.data, 'node') ? picture.data.node : undefined)
      assert.isBelow(ids.length, 2_100, 'the first picture')
      settle(true)
      for (const data of made.of(DOM_SOURCE.Mutation))
        if ('texts' in data) Arr.forEach(data.adds, ({ node }) => count(node))
      assert.isAbove(ids.length, 2_700)
      assert.strictEqual(new Set(ids).size, ids.length)
      const last = made.events.at(-1)
      assert.strictEqual(last?.timestamp, picture?.timestamp, 'all of the picture’s own moment')
    }).pipe(Effect.scoped),
  )

  // Real time: the rest of a big page is read when the browser is idle.
  it.live('sends the rest of a big page past a part that cannot be read, and what changes after it whole', () =>
    Effect.gen(function* () {
      const rows = Arr.makeBy(900, (at) => `<li><b>row ${at}</b></li>`)
      document.body.innerHTML = `<ul>${Arr.join(rows, '')}</ul><ol></ol>`
      // A page's own element may answer as it likes.
      const odd = document.querySelectorAll('li')[880] ?? assert.fail('no such row')
      Object.defineProperty(odd, 'getAttributeNames', { value: () => assert.fail('not to be read') })
      const made = kept()
      const missed: Array<unknown> = []
      const whole = { said: 0 }
      yield* capture({ ...options(made.emit), missed: (cause) => void missed.push(cause), whole: () => void (whole.said += 1) })
      yield* until(() => whole.said > 0)
      assert.include(json(made.events), 'row 899', 'what stands after it')
      assert.include(String(missed[0]), 'not to be read', 'said, and not thrown at the page')
      const list = document.querySelector('ol') ?? assert.fail('no list')
      list.innerHTML = Arr.join(Arr.makeBy(400, (at) => `<li>more ${at}</li>`), '')
      yield* wait(0)
      assert.include(json(made.events), 'more 399')
    }).pipe(Effect.scoped),
  )

  it.effect('says how large a part left out has become, though another could not be measured before it', () =>
    Effect.gen(function* () {
      const told: Array<(entries: ReadonlyArray<{ readonly target: Element }>) => void> = []
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(then: (typeof told)[number]) {
            told.push(then)
          }
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      )
      document.body.innerHTML = '<p data-replay-block></p><p data-replay-block></p>'
      const [odd = assert.fail(), chat = assert.fail()] = document.querySelectorAll('p')
      const made = kept()
      const missed: Array<unknown> = []
      yield* capture({ ...options(made.emit), missed: (cause) => void missed.push(cause) })
      Object.defineProperty(odd, 'getBoundingClientRect', { value: () => assert.fail('not to be measured') })
      told[0]?.([{ target: odd }])
      yield* TestClock.adjust(100)
      Object.defineProperty(chat, 'getBoundingClientRect', { value: () => ({ width: 320, height: 480 }) })
      told[0]?.([{ target: chat }])
      yield* TestClock.adjust(100)
      assert.include(json(made.of(DOM_SOURCE.Mutation)), '320px')
      assert.include(String(missed[0]), 'not to be measured')
    }).pipe(Effect.scoped, Effect.ensuring(Effect.sync(() => vi.unstubAllGlobals()))),
  )

  it.effect('says a box is ticked, whatever was sent of it in the middle of the page’s own change', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<style>h1 { color: red; }</style><p></p><input id="box" type="checkbox">'
      const made = kept()
      yield* capture(options(made.emit))
      const box = document.querySelector<HTMLInputElement>('#box') ?? assert.fail('no box')
      const style = document.querySelector('style') ?? assert.fail('no style')
      // A browser says whose the sheet is; this test's DOM does not.
      if (style.sheet !== null) Object.defineProperty(style.sheet, 'ownerNode', { value: style })
      box.checked = true
      yield* wait(0)
      // Moved, unticked, and ticked again: the rule between has what changed so far sent, the box unticked.
      box.checked = false
      document.querySelector('p')?.append(box)
      style.sheet?.insertRule('h2 { color: blue; }', 1)
      box.checked = true
      yield* wait(0)
      const sent = Arr.flatMap(made.of(DOM_SOURCE.Input), (data) => ('isChecked' in data ? [data.isChecked] : []))
      assert.deepStrictEqual(sent, [true, true])
    }).pipe(Effect.scoped),
  )

  it.effect('records a part left out before, once it comes back no longer left out', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<main><div id="part" data-replay-block>secret</div></main>'
      const made = kept()
      yield* capture(options(made.emit))
      const part = document.querySelector('#part') ?? assert.fail('no part')
      part.remove()
      yield* wait(0)
      yield* TestClock.adjust(100)
      // Off the page, where the recorder does not watch.
      part.removeAttribute('data-replay-block')
      part.textContent = 'shown'
      document.querySelector('main')?.append(part)
      yield* wait(0)
      yield* TestClock.adjust(100)
      const before = made.of(DOM_SOURCE.Mutation).length
      part.append(document.createElement('b'))
      yield* wait(0)
      yield* TestClock.adjust(100)
      const later = Arr.flatMap(made.of(DOM_SOURCE.Mutation).slice(before), (data) => ('texts' in data ? data.adds : []))
      assert.lengthOf(later, 1, 'what is put in it is recorded')
    }).pipe(Effect.scoped),
  )

  it.effect('says where a part moved since is scrolled, not where it was', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<div id="from"><div id="part">x</div></div><div id="to"></div>'
      const made = kept()
      yield* capture(options(made.emit))
      const part = document.querySelector('#part') ?? assert.fail('no part')
      part.scrollTop = 40
      part.dispatchEvent(new Event('scroll'))
      // A browser starts a part put elsewhere at its top.
      document.querySelector('#to')?.append(part)
      part.scrollTop = 0
      yield* wait(0)
      yield* TestClock.adjust(100)
      assert.lengthOf(made.of(DOM_SOURCE.Scroll), 0)
    }).pipe(Effect.scoped),
  )

  it.effect('lets a page’s own call through, whatever the recorder makes of it', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<style>p { color: red; }</style><p>x</p>'
      const style = document.querySelector('style')
      const sheet = style?.sheet ?? assert.fail('no sheet')
      const { prototype } = CSSStyleSheet
      Object.defineProperty(prototype, 'insertRule', { value: Reflect.get(prototype, 'insertRule'), configurable: true, writable: true })
      Object.defineProperty(sheet, 'ownerNode', { value: style })
      const missed: Array<unknown> = []
      yield* capture({ ...options(() => {}), missed: (cause) => void missed.push(cause) })
      const paragraph = document.querySelector('p') ?? assert.fail('no paragraph')
      paragraph.setAttribute('class', 'a')
      // What changed is read before the rule goes in: this one cannot be.
      Object.defineProperty(paragraph, 'getAttribute', { value: () => assert.fail('not to be read'), configurable: true })
      assert.strictEqual(sheet.insertRule('h1 { color: blue; }', 1), 1)
      assert.lengthOf(sheet.cssRules, 2)
      assert.include(String(missed[0]), 'not to be read', 'said, and not thrown')
      Reflect.deleteProperty(paragraph, 'getAttribute')
    }).pipe(Effect.scoped),
  )

  it.effect('leaves nothing of itself on a page it could not watch', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<input>'
      const own = () => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
      const was = own()
      const refused = vi.spyOn(window, 'addEventListener').mockImplementation(() => assert.fail('no listener here'))
      const error = yield* capture(options(() => {})).pipe(Effect.scoped, Effect.flip)
      refused.mockRestore()
      assert.instanceOf(error, ErrorReplayCapture)
      assert.deepStrictEqual(own(), was)
    }),
  )

  it.effect('says each press as the wire names it, a finger’s apart from a mouse’s', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<p>x</p>'
      const made = kept()
      yield* capture(options(made.emit))
      const pressed = (pointerType: string) =>
        Arr.forEach(['pointerdown', 'pointerup', 'pointercancel', 'click', 'dblclick', 'contextmenu'], (type) =>
          document.dispatchEvent(new PointerEvent(type, { pointerType, bubbles: true })),
        )
      pressed('mouse')
      pressed('touch')
      const { MouseDown, MouseUp, TouchStart, TouchEnd, TouchCancel, Click, DblClick, ContextMenu } = DOM_INTERACTION
      const said = Arr.map(made.of(DOM_SOURCE.MouseInteraction), (data) =>
        'pointerType' in data ? [data.type, data.pointerType] : [],
      )
      assert.deepStrictEqual(said, [
        ...Arr.map([MouseDown, MouseUp, TouchCancel, Click, DblClick, ContextMenu], (type) => [type, DOM_POINTER.Mouse]),
        ...Arr.map([TouchStart, TouchEnd, TouchCancel, Click, DblClick, ContextMenu], (type) => [type, DOM_POINTER.Touch]),
      ])
    }).pipe(Effect.scoped),
  )

  it.effect('says where the pointer was before it says a press', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<p>x</p>'
      const made = kept()
      yield* capture(options(made.emit))
      pointer('pointermove', 10)
      pointer('pointermove', 20)
      pointer('pointerdown', 20)
      const sources = Arr.flatMap(made.events, (event) =>
        event.type === DOM_EVENT.IncrementalSnapshot && Schema.is(DomIncremental)(event.data) ? [event.data.source] : [],
      )
      assert.deepStrictEqual(sources, [DOM_SOURCE.MouseMove, DOM_SOURCE.MouseInteraction])
    }).pipe(Effect.scoped),
  )

  it.effect('says where a scroll came to rest, and the window’s size once it keeps it', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<p>x</p>'
      const made = kept()
      yield* capture(options(made.emit))
      document.dispatchEvent(new Event('scroll'))
      document.dispatchEvent(new Event('scroll'))
      window.dispatchEvent(new Event('resize'))
      yield* TestClock.adjust(100)
      assert.lengthOf(made.of(DOM_SOURCE.Scroll), 1, 'once, at rest')
      window.dispatchEvent(new Event('resize'))
      yield* TestClock.adjust(150)
      assert.lengthOf(made.of(DOM_SOURCE.ViewportResize), 0, 'still resizing')
      yield* TestClock.adjust(50)
      assert.lengthOf(made.of(DOM_SOURCE.ViewportResize), 1)
    }).pipe(Effect.scoped),
  )

  it.effect('hears nothing once its Scope closes: no press, no wait, no beat', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<button>Book</button>'
      const made = kept()
      const scope = yield* Scope.make()
      const { custom } = yield* capture(options(made.emit)).pipe(Scope.provide(scope))
      custom('story', { k: 'step', at: 1_000, name: 'booked' })
      pointer('pointerdown', 3)
      window.dispatchEvent(new Event('resize'))
      yield* Scope.close(scope, Exit.void)
      const count = made.events.length
      pointer('pointerdown', 4)
      pointer('pointermove', 4)
      custom('story', { k: 'step', at: 1_000, name: 'after' })
      yield* TestClock.adjust(1_000)
      assert.strictEqual(made.events.length, count)
      assert.lengthOf(made.of(DOM_SOURCE.MouseInteraction), 1)
      assert.lengthOf(made.of(DOM_SOURCE.ViewportResize), 0, 'the wait went with the Scope')
      const custom_events = Arr.filter(made.events, (event) => event.type === DOM_EVENT.Custom)
      assert.isTrue(Arr.every(custom_events, (event) => Schema.is(DomCustom)(event.data)))
    }),
  )

  it.effect('fails on a selector the browser cannot read, having taken nothing', () =>
    Effect.gen(function* () {
      const made = kept()
      const error = yield* capture({ ...options(made.emit), blocked: '[[nope' }).pipe(Effect.scoped, Effect.flip)
      assert.instanceOf(error, ErrorReplayCapture)
      assert.include(error.blocked, '[[nope', 'which selectors it was given')
      assert.isDefined(error.cause)
      assert.lengthOf(made.events, 0)
    }),
  )

  it('capture_dom: the same, as a plain call, its presses heard until it stops', () => {
    document.body.innerHTML = '<button>Book</button>'
    const made = kept()
    const page = capture_dom(options(made.emit))
    pointer('pointerdown', 1)
    page.stop()
    pointer('pointerdown', 2)
    assert.lengthOf(made.of(DOM_SOURCE.MouseInteraction), 1)
  })
})

describe('every, and hearing', () => {
  it.effect('beats every so often of Effect’s clock, the first after one wait, until the Scope closes', () =>
    Effect.gen(function* () {
      const beats = { count: 0 }
      const scope = yield* Scope.make()
      yield* every(100, Effect.sync(() => void (beats.count += 1))).pipe(Scope.provide(scope))
      yield* TestClock.adjust(99)
      assert.strictEqual(beats.count, 0)
      yield* TestClock.adjust(1)
      yield* TestClock.adjust(100)
      assert.strictEqual(beats.count, 2)
      yield* Scope.close(scope, Exit.void)
      yield* TestClock.adjust(500)
      assert.strictEqual(beats.count, 2)
    }),
  )

  it.effect('hears each type named with one handler, and none after the Scope closes', () =>
    Effect.gen(function* () {
      const heard: Array<string> = []
      const scope = yield* Scope.make()
      yield* hearing((listen) => listen(window, ['keydown', 'wheel'], (event) => void heard.push(event.type))).pipe(Scope.provide(scope))
      window.dispatchEvent(new Event('keydown'))
      window.dispatchEvent(new Event('wheel'))
      yield* Scope.close(scope, Exit.void)
      window.dispatchEvent(new Event('keydown'))
      assert.deepStrictEqual(heard, ['keydown', 'wheel'])
    }),
  )
})

describe('what the page starts (from_page)', () => {
  it.effect('goes on by itself with `run`, and ends with the Scope with `during` and `later`', () =>
    Effect.gen(function* () {
      const done: Array<string> = []
      const scope = yield* Scope.make()
      const { run, during, later } = yield* from_page().pipe(Scope.provide(scope))
      const after = (name: string) => Effect.sync(() => void done.push(name)).pipe(Effect.delay(100))
      run(Effect.sync(() => void done.push('at once')))
      assert.deepStrictEqual(done, ['at once'], 'before `run` returns')
      run(after('run'))
      during(after('during'))
      later(100, () => void done.push('later'))
      later(50, () => void done.push('sooner'))
      yield* TestClock.adjust(50)
      yield* Scope.close(scope, Exit.void)
      yield* TestClock.adjust(50)
      assert.deepStrictEqual(done, ['at once', 'sooner', 'run'])
      later(10, () => void done.push('too late'))
      yield* TestClock.adjust(10)
      assert.lengthOf(done, 3, 'nothing waits on a closed Scope')
    }),
  )

  it.effect('throttled: at once, then once more after the last call', () =>
    Effect.gen(function* () {
      const clock = { now: 0, said: Arr.empty<number>() }
      const { later } = yield* from_page()
      const say = throttled(() => clock.now, later, 100, () => void clock.said.push(clock.now))
      say()
      clock.now = 30
      say()
      clock.now = 60
      say()
      assert.deepStrictEqual(clock.said, [0])
      clock.now = 100
      yield* TestClock.adjust(70)
      assert.deepStrictEqual(clock.said, [0, 100])
      yield* TestClock.adjust(1_000)
      assert.lengthOf(clock.said, 2)
    }).pipe(Effect.scoped),
  )

  it.effect('rested: once, when nothing called for that long', () =>
    Effect.gen(function* () {
      const said = { count: 0 }
      const { later } = yield* from_page()
      const say = rested(later, 100, () => void (said.count += 1))
      say()
      yield* TestClock.adjust(60)
      say()
      yield* TestClock.adjust(60)
      assert.strictEqual(said.count, 0, 'called again since')
      yield* TestClock.adjust(40)
      assert.strictEqual(said.count, 1)
    }).pipe(Effect.scoped),
  )
})

describe('what a tab says and keeps', () => {
  it('names a visit by 32 hex digits, on a page that is not https too', () => {
    const random_uuid = Object.getOwnPropertyDescriptor(Crypto.prototype, 'randomUUID')
    Reflect.deleteProperty(Crypto.prototype, 'randomUUID')
    const ids = [new_id(), new_id()]
    if (random_uuid !== undefined) Object.defineProperty(Crypto.prototype, 'randomUUID', random_uuid)
    for (const id of ids) assert.match(id, /^[0-9a-f]{32}$/)
    assert.notStrictEqual(ids[0], ids[1])
  })

  it('joins selectors, the empty ones left out: a browser refuses them', () => {
    assert.strictEqual(selectors(['.me', '', '.chat']), '.me, .chat')
    assert.strictEqual(selectors(['', '']), '')
  })

  it('keeps nothing, and throws nothing, where the browser refuses its storage', () => {
    store_in(window, 'k', 'v')
    assert.deepStrictEqual(kept_in(window, 'k'), Option.some('v'))
    const refusing = Object.create(window, {
      sessionStorage: {
        get: () => {
          throw new DOMException('refused', 'SecurityError')
        },
      },
    })
    assert.isTrue(Option.isNone(kept_in(refusing, 'k')))
    assert.isTrue(Option.isNone(store_in(refusing, 'k', 'v')))
  })

  it('says its time zone as `Intl` names it, with `Temporal` or without, and none where the browser throws', () => {
    const own = { intl: Intl.DateTimeFormat, temporal: globalThis.Temporal }
    const by_intl = (value: unknown) => Object.defineProperty(Intl, 'DateTimeFormat', { configurable: true, writable: true, value })
    const by_temporal = (value: unknown) => Object.defineProperty(globalThis, 'Temporal', { configurable: true, writable: true, value })
    const says = (zone: string) => ({ Now: { timeZoneId: () => zone } })
    const resolves = (timeZone: string) => () => ({ resolvedOptions: () => ({ timeZone }) })
    const throws = () => assert.fail('no zone')
    assert.deepStrictEqual(time_zone(), Option.some(own.intl().resolvedOptions().timeZone))

    by_temporal(says('Asia/Bangkok'))
    by_intl(throws)
    const quick = time_zone()
    by_intl(resolves('+00:00'))
    by_temporal(says('UTC'))
    const at_utc = time_zone()
    by_temporal(undefined)
    const without = time_zone()
    by_intl(throws)
    const none = time_zone()
    by_intl(own.intl)
    by_temporal(own.temporal)

    assert.deepStrictEqual(quick, Option.some('Asia/Bangkok'))
    assert.deepStrictEqual(at_utc, Option.some('+00:00'))
    assert.deepStrictEqual(without, Option.some('+00:00'))
    assert.isTrue(Option.isNone(none))
  })

  it.effect('waits a moment where the browser cannot say it has one to spare', () =>
    Effect.gen(function* () {
      const own = globalThis.requestIdleCallback
      Reflect.set(globalThis, 'requestIdleCallback', undefined)
      const fiber = yield* Effect.forkChild(idle_moment(3_000), { startImmediately: true })
      Reflect.set(globalThis, 'requestIdleCallback', own)
      yield* TestClock.adjust(199)
      assert.isUndefined(fiber.pollUnsafe())
      yield* TestClock.adjust(1)
      const said = yield* Fiber.join(fiber)
      assert.isTrue(Option.isNone(said))
    }),
  )
})

/** A recorder on the sample's seams, sharing one visit: what it sent. */
const recorder = (more: TDomOptions = {}, answer: () => number = () => 204, blocked = SAMPLE_MASK.blocked) => {
  const sent: Array<{ readonly url: string; readonly init: RequestInit }> = []
  const seams = Layer.mergeAll(
    sample_seams(),
    Layer.succeed(ReplayShare, { now: () => ({ _tag: 'Shared', id: ID, started: 1_000 }), heard: () => () => {} }),
    Layer.succeed(ReplayMask, { ...SAMPLE_MASK, blocked }),
  )
  const fetch = (url: string, init: RequestInit) => {
    sent.push({ url, init })
    return Promise.resolve(new Response(null, { status: answer() }))
  }
  return { sent, start: start_dom_recording({ person: () => true, fetch, now: () => 2_000, ...more }).pipe(Effect.provide(seams)) }
}

/** Until `count` sends: a gzip is off the test's clock. */
const until_sent = (sent: ReadonlyArray<unknown>, count: number) => until(() => sent.length >= count)

describe('the DOM recorder, on Effect’s clock', () => {
  it.effect('sends what a person’s page did every 2.5 seconds, and says a still page is there', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<p>The menu</p>'
      const { sent, start } = recorder()
      const recording = yield* start
      window.dispatchEvent(new Event('keydown'))
      yield* until_sent(sent, 1)
      assert.lengthOf(sent, 1, 'a person proved: what was held goes')
      document.body.append('more')
      yield* Effect.yieldNow
      yield* TestClock.adjust(FLUSH_MS)
      yield* until_sent(sent, 2)
      assert.lengthOf(sent, 2, 'the beat')
      assert.match(sent[1]?.url ?? '', /\/1$/)
      yield* TestClock.adjust(ALIVE_MS - FLUSH_MS - 1)
      const before = recording.pending()
      yield* TestClock.adjust(1)
      yield* until_sent(sent, 3)
      const text = sent.at(-1)?.init.body
      if (!Predicate.isString(text)) return assert.fail('a few words go as they are, not gzipped')
      assert.strictEqual(before, 0)
      assert.include(text, `"tag":"${ALIVE_TAG}"`, 'a page still there says so')
    }).pipe(Effect.scoped),
  )

  it.effect('starts a closing page’s last chunk before the page’s handler returns', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<p>The menu</p>'
      const { sent, start } = recorder()
      yield* start
      window.dispatchEvent(new Event('keydown'))
      yield* until_sent(sent, 1)
      document.body.append('the last of it')
      yield* Effect.yieldNow
      window.dispatchEvent(new Event('pagehide'))
      assert.lengthOf(sent, 2, 'on its way already')
      assert.strictEqual(new Headers(sent[1]?.init.headers).get('content-type'), 'application/json')
      assert.isTrue(sent[1]?.init.keepalive)
    }).pipe(Effect.scoped),
  )

  it.effect('says where the pointer was in a closing page’s last chunk', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<p>The menu</p>'
      const { sent, start } = recorder()
      yield* start
      window.dispatchEvent(new Event('keydown'))
      yield* until_sent(sent, 1)
      pointer('pointermove', 10)
      pointer('pointermove', 20)
      window.dispatchEvent(new Event('pagehide'))
      assert.lengthOf(sent, 2, 'before its half second is up')
      const body = sent[1]?.init.body
      if (!Predicate.isString(body)) return assert.fail('a small last chunk goes as it is')
      const last = yield* decode_events(body)
      const places = Arr.flatMap(last, ({ data }) => (Schema.is(DomIncremental)(data) && data.source === DOM_SOURCE.MouseMove ? data.positions : []))
      assert.deepStrictEqual(Arr.map(places, (place) => place.x), [10, 20])
    }).pipe(Effect.scoped),
  )

  it.effect('sends what is left as its Scope closes, and starts nothing after', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<p>The menu</p>'
      const { sent, start } = recorder()
      const scope = yield* Scope.make()
      const recording = yield* start.pipe(Scope.provide(scope))
      window.dispatchEvent(new Event('keydown'))
      yield* until_sent(sent, 1)
      document.body.append('the last of it')
      yield* Effect.yieldNow
      yield* Scope.close(scope, Exit.void)
      assert.lengthOf(sent, 2, 'the last chunk, started as the Scope closed')
      recording.sync()
      window.dispatchEvent(new Event('keydown'))
      assert.isTrue(Option.isNone(recording.visit()))
      assert.lengthOf(sent, 2)
    }),
  )

  it.effect('keeps the visit that began while the last one’s chunk was gzipped', () =>
    Effect.gen(function* () {
      document.body.innerHTML = `<p>${'The menu. '.repeat(500)}</p>`
      const shared = { id: ID, changed: () => {} }
      const sent: Array<string> = []
      yield* start_dom_recording({
        person: () => true,
        now: () => 2_000,
        fetch: (url) => {
          sent.push(url)
          return Promise.resolve(new Response(null, { status: 204 }))
        },
      }).pipe(
        Effect.provide([
          sample_seams(),
          Layer.succeed(ReplayMask, SAMPLE_MASK),
          Layer.succeed(ReplayShare, {
            now: () => ({ _tag: 'Shared', id: shared.id, started: 1_000 }),
            heard: (then) => {
              shared.changed = then
              return () => {}
            },
          }),
        ]),
      )
      window.dispatchEvent(new Event('keydown'))
      const next = 'd'.repeat(32)
      shared.id = next
      shared.changed()
      yield* until_sent(sent, 1)
      assert.include(sent[0], ID)
      const kept_now = visit_kept(sessionStorage.getItem(DOM_VISIT_KEY))
      assert.strictEqual(Option.map(kept_now, ({ id }) => id).pipe(Option.getOrUndefined), next)
    }).pipe(Effect.scoped),
  )

  it.effect('says which chunk the Worker refused, and what it answered', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<p>The menu</p>'
      const refused = kept_log()
      const first = recorder({}, () => 503)
      yield* first.start.pipe(Effect.provide(refused.layer))
      window.dispatchEvent(new Event('keydown'))
      yield* until(() => refused.said.length > 0)
      const [, error] = refused.said
      assert.instanceOf(error, ErrorReplayDomSend)
      assert.deepInclude(error, { reason: 'refused', status: 503, url: `/api/replay/${ID}/0` })
    }).pipe(Effect.scoped),
  )

  it.effect('says a chunk nothing answered, with what the browser threw', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<p>The menu</p>'
      const log = kept_log()
      const offline = new TypeError('offline')
      const { start } = recorder({ fetch: () => Promise.reject(offline) })
      yield* start.pipe(Effect.provide(log.layer))
      window.dispatchEvent(new Event('keydown'))
      yield* until(() => log.said.length > 0)
      const [, error] = log.said
      assert.instanceOf(error, ErrorReplayDomSend)
      assert.deepInclude(error, { reason: 'unreachable', cause: offline })
    }).pipe(Effect.scoped),
  )

  it.effect('says a page it could not capture, with the selectors it was given, and records nothing', () =>
    Effect.gen(function* () {
      const log = kept_log()
      const { sent, start } = recorder({}, () => 204, '[[nope')
      const recording = yield* start.pipe(Effect.provide(log.layer))
      const [, error] = log.said
      assert.instanceOf(error, ErrorReplayCapture)
      assert.include(error.blocked, '[[nope')
      assert.isTrue(Option.isNone(recording.visit()))
      window.dispatchEvent(new Event('keydown'))
      assert.lengthOf(sent, 0)
    }).pipe(Effect.scoped),
  )

  it.effect('keeps the visit it records as DomVisit reads it, and reads back only that', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<p>x</p>'
      const { start } = recorder({ build: 'b-2' })
      yield* start
      const text = sessionStorage.getItem(DOM_VISIT_KEY)
      const visit = visit_kept(text)
      assert.isTrue(Option.isSome(visit))
      assert.isTrue(Option.exists(visit, Schema.is(DomVisit)))
      assert.strictEqual(Option.getOrUndefined(visit)?.head.build, 'b-2')
    }).pipe(Effect.scoped),
  )

  it.effect('record_page records until it is interrupted', () =>
    Effect.gen(function* () {
      document.body.innerHTML = '<p>x</p>'
      const seams = Layer.mergeAll(
        sample_seams(),
        Layer.succeed(ReplayShare, { now: () => ({ _tag: 'Shared', id: ID, started: 1_000 }), heard: () => () => {} }),
      )
      const fiber = yield* record_page({ now: () => 2_000 }).pipe(Effect.provide(seams), Effect.forkChild)
      yield* Effect.yieldNow
      assert.isTrue(Option.isSome(visit_kept(sessionStorage.getItem(DOM_VISIT_KEY))))
      assert.isUndefined(fiber.pollUnsafe())
      yield* Fiber.interrupt(fiber)
    }),
  )
})

describe('the visit a tab kept (visit_kept)', () => {
  const head = { started: 5, last: 9, format: 'rrweb', pages: ['/a', 7, '/b'], referrer: 'r'.repeat(100), build: 'b' }

  it('reads what the recorder wrote, field by field, and nothing else', () => {
    const read = visit_kept(json({ id: ID, seq: 2, proved: true, head: { ...head, events: 4, extra: 'x' }, extra: 1 }))
    assert.isTrue(Option.isSome(read))
    const visit = Option.getOrThrow(read)
    assert.isTrue(Schema.is(DomVisit)(visit))
    assert.deepStrictEqual(visit.head.pages, ['/a', '/b'])
    assert.lengthOf(visit.head.referrer, 80)
    assert.strictEqual(visit.head.events, 4)
    assert.strictEqual(visit.head.opened, 0)
    assert.notProperty(visit.head, 'extra')
  })

  it('refuses one that is not the recorder’s: no id, a bad count, another format, not JSON', () => {
    for (const text of [
      null,
      'not json',
      'null',
      json({ seq: 0, head }),
      json({ id: 'x', seq: 0, head }),
      json({ id: ID, seq: -1, head }),
      json({ id: ID, seq: 1.5, head }),
      json({ id: ID, seq: 0, head: { ...head, format: 'tt1' } }),
      json({ id: ID, seq: 0, head: { ...head, started: '5' } }),
      json({ id: ID, seq: 0 }),
    ])
      assert.isTrue(Option.isNone(visit_kept(text)), String(text))
    const unproved = visit_kept(json({ id: ID, seq: 0, proved: 'yes', head }))
    assert.isTrue(Option.exists(unproved, (visit) => !visit.proved))
  })

  it('reads the recorder’s options as a Schema: a fetch, a test of a person and a clock are functions', () => {
    assert.isTrue(Schema.is(DomOptions)({ build: 'b', fetch: () => Promise.resolve(new Response()), now: () => 1 }))
    assert.isFalse(Schema.is(DomOptions)({ now: 1 }))
  })
})
