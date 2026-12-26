/**
 * The funnel in the core's own viewer, over the real routes and a bucket in memory: the steps the
 * visits have said when none are named, a line and a drop for each, the drop's visits in the list and
 * the way back to all of them, a long drop a page at a time, one device, another period, steps that
 * are none, a door that says no; and what is said of the numbers.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, afterEach, assert, beforeAll, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import { TestClock } from 'effect/testing'

import { funnel_of, type TFunnelAnswer } from '../src/funnel'
import { FUNNEL_STYLE, covers_said, funnel_lines, wait_said } from '../src/funnel/draw'
import { handler } from '../src/handler'
import type { memory_bucket } from '../src/testing/bucket'
import { viewing, type TViewerOptions } from '../src/viewer'
import { keeping, type TKept } from './fixtures/heads'

beforeAll(() => {
  GlobalRegistrator.register({ url: 'https://sample.test/admin', width: 1280, height: 800 })
})
afterAll(() => GlobalRegistrator.unregister())
afterEach(() => document.body.replaceChildren())

const NOW = 1_800_000_000_000
const HOUR = 3_600_000
const WEEK: ReadonlyArray<TKept> = [
  { started: NOW - 50 * HOUR, steps: ['price-tried'] },
  { started: NOW - 5 * HOUR, steps: ['price-tried'], device: 'desktop' },
  { started: NOW - 4 * HOUR, steps: ['price-tried', 'booked'] },
  { started: NOW - 3 * HOUR, steps: [] },
  { started: NOW - 2 * HOUR, steps: [], bot: true },
  { started: NOW - HOUR },
]

/** Real time for the routes' promises to settle: the TestClock moves only what Effect waits for. */
const settle = TestClock.withLive(Effect.sleep(40))
const click = (element: Element) => element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
const text = (element: Element) => element.textContent

/** The viewer over the product's own routes, with its funnel open, what its door is told to say, and what each answer waits for. */
const shown = Effect.fnUntraced(function* (bucket: ReturnType<typeof memory_bucket>, options: TViewerOptions = {}, held: (asked: string) => Promise<void> = () => Promise.resolve()) {
  yield* TestClock.setTime(NOW)
  const door = { open: true }
  const asked: Array<string> = []
  const replay = handler({ bucket, watch: () => door.open })
  const fetch: NonNullable<TViewerOptions['fetch']> = (input, init) => {
    asked.push(input)
    return held(input)
      .then(() => replay(new Request(`https://sample.test${input}`, init)))
      .then((response) => response ?? new Response('', { status: 404 }))
  }
  const root = document.createElement('div')
  document.body.append(root)
  yield* viewing(root, { link: false, ...options, fetch })
  yield* settle
  const all = (selector: string) => [...(root.shadowRoot?.querySelectorAll<HTMLElement>(selector) ?? [])]
  const press = Effect.fnUntraced(function* (selector: string) {
    const [button] = all(selector)
    if (button === undefined) return assert.fail(`nothing there: ${selector}`)
    click(button)
    yield* settle
  })
  /** The hours ago the visits listed began, from their names: a name counts down from the last moment there is (`replay_name`). */
  const listed = () => Arr.map(all('.row'), (row) => (NOW - (9_999_999_999_999 - Number(row.dataset['name']?.slice(0, 13)))) / HOUR)
  yield* press('[data-view=funnel]')
  return { all, press, listed, asked, door, said: (selector: string) => Arr.map(all(selector), text) }
})

describe('the viewer’s funnel', () => {
  it.effect('starts with the steps the visits have said, a line each and a drop between', () =>
    Effect.gen(function* () {
      const bucket = yield* keeping(WEEK)
      const { all, said } = yield* shown(bucket)
      assert.strictEqual(all('.app')[0]?.getAttribute('data-view'), 'funnel')
      assert.deepStrictEqual(said('.step .name'), ['Every recorded visit', 'price-tried', 'booked'])
      assert.deepStrictEqual(said('.step .got'), ['4', '75% 3 of 4', '25% 1 of 4'])
      assert.deepStrictEqual(said('.drop'), ['1 left before the first step', '2 left after price-tried', '1 got all the way'])
      assert.deepStrictEqual(said('.set [data-device]'), ['All 4', 'Phone 3', 'Tablet 0', 'Desktop 1'])
      assert.include(said('.unsaid')[0], 'recorded visits, not all visitors')
    }),
  )

  it.effect('opens the very visits that left, says which they are, and goes back to all', () =>
    Effect.gen(function* () {
      const bucket = yield* keeping(WEEK)
      const { all, press, listed, said } = yield* shown(bucket, { funnel: ['price-tried', 'booked'] })
      assert.lengthOf(listed(), 6)
      assert.isTrue(all('.which')[0]?.hidden)
      yield* press('[data-far="1"]')
      assert.deepStrictEqual(listed(), [5, 50])
      assert.deepStrictEqual(said('.which span'), ['Left after price-tried'])
      assert.deepStrictEqual([all('[data-far="1"]')[0]?.getAttribute('aria-pressed'), all('[data-far="1"]')[0]?.getAttribute('aria-busy')], ['true', 'false'])
      yield* press('.which button')
      assert.lengthOf(listed(), 6)
      assert.isTrue(all('.which')[0]?.hidden)
      yield* press('[data-far="1"]')
      yield* press('.row')
      assert.strictEqual(all('.app')[0]?.hasAttribute('data-view'), false)
    }),
  )

  it.effect('counts one device alone, lists its visits, and counts again for another period', () =>
    Effect.gen(function* () {
      const bucket = yield* keeping(WEEK)
      const { press, listed, said, all } = yield* shown(bucket, { funnel: ['price-tried', 'booked'] })
      yield* press('[data-device="phone"]')
      assert.deepStrictEqual(said('.step .got'), ['3', '67% 2 of 3', '33% 1 of 3'])
      yield* press('[data-far="1"]')
      assert.deepStrictEqual(listed(), [50])
      yield* press('[data-device="tablet"]')
      assert.deepStrictEqual([said('.step'), said('.counted > p')[0]], [[], 'No visits recorded in this time.'])
      yield* press('[data-device="phone"]')
      yield* press('[data-days="1"]')
      assert.deepStrictEqual(said('.step .got'), ['2', '50% 1 of 2', '50% 1 of 2'])
      assert.deepStrictEqual(
        Arr.map(all('.set [aria-pressed=true]'), text),
        ['24 hours', 'Phone 2'],
      )
    }),
  )

  it.effect('hands a long drop over a page at a time', () =>
    Effect.gen(function* () {
      const bucket = yield* keeping(Arr.makeBy(70, (at) => ({ started: NOW - (at + 1) * 1000, steps: ['price-tried'] })))
      const { press, listed, all } = yield* shown(bucket, { funnel: ['price-tried', 'booked'] })
      yield* press('[data-far="1"]')
      assert.lengthOf(listed(), 50)
      yield* press('.more')
      assert.lengthOf(Arr.dedupe(listed()), 70)
      assert.lengthOf(all('.more'), 0)
    }),
  )

  it.effect('says how to name steps when what is written is none, and when it could not count', () =>
    Effect.gen(function* () {
      const bucket = yield* keeping(WEEK)
      const { all, said, asked, door, press } = yield* shown(bucket, { funnel: ['price-tried'] })
      const [steps] = all('.ask input')
      const before = asked.length
      if (!(steps instanceof HTMLInputElement)) return assert.fail('no steps to write')
      steps.value = 'Not One!'
      steps.dispatchEvent(new Event('change', { bubbles: true }))
      yield* settle
      assert.include(said('.counted')[0], 'Name the steps, in order')
      assert.strictEqual(asked.length, before)
      door.open = false
      steps.value = 'booked'
      steps.dispatchEvent(new Event('change', { bubbles: true }))
      yield* settle
      assert.deepStrictEqual(said('.counted'), ['The funnel could not be counted.'])
      door.open = true
      yield* press('[data-days="7"]')
      assert.deepStrictEqual(said('.step .name'), ['Every recorded visit', 'booked'])
    }),
  )

  it.effect('draws no other period’s numbers under a period that could not be counted', () =>
    Effect.gen(function* () {
      const bucket = yield* keeping(WEEK)
      const { all, said, door, press } = yield* shown(bucket, { funnel: ['price-tried', 'booked'] })
      yield* press('[data-device="phone"]')
      door.open = false
      yield* press('[data-days="1"]')
      assert.deepStrictEqual(said('.counted'), ['The funnel could not be counted.'])
      // What was counted of the period before is nowhere to be picked from.
      const [phone] = all('[data-device="phone"]')
      if (phone !== undefined) click(phone)
      yield* settle
      assert.deepStrictEqual([said('.counted'), said('.set [data-device]')], [['The funnel could not be counted.'], []])
      // The device picked stays picked for the next that can be.
      door.open = true
      yield* press('[data-days="7"]')
      assert.deepStrictEqual(
        Arr.map(all('.set [aria-pressed=true]'), text),
        ['7 days', 'Phone 3'],
      )
    }),
  )

  it.effect('counts by the steps the visits have said, though it was opened before they were listed', () =>
    Effect.gen(function* () {
      const bucket = yield* keeping(WEEK)
      const list = Promise.withResolvers<void>()
      const { said } = yield* shown(bucket, {}, (asked) => (asked.endsWith('/replays') ? list.promise : Promise.resolve()))
      assert.include(said('.counted')[0], 'Name the steps, in order')
      list.resolve()
      yield* settle
      yield* settle
      assert.deepStrictEqual(said('.step .name'), ['Every recorded visit', 'price-tried', 'booked'])
    }),
  )

  it.effect('keeps what was counted, dimmed, until the next is, and draws the answer asked for last', () =>
    Effect.gen(function* () {
      const bucket = yield* keeping(WEEK)
      const waits: Array<PromiseWithResolvers<void>> = []
      const { said, press, all, listed } = yield* shown(bucket, { funnel: ['price-tried', 'booked'] }, (asked) => {
        if (!asked.includes('/funnel?') || waits.length > 2) return Promise.resolve()
        const wait = Promise.withResolvers<void>()
        waits.push(wait)
        // The first is answered at once.
        if (waits.length === 1) wait.resolve()
        return wait.promise
      })
      const busy = () => all('.counted')[0]?.getAttribute('aria-busy')
      assert.deepStrictEqual([said('.step .got')[0], busy()], ['4', 'false'])
      yield* press('[data-days="1"]')
      assert.deepStrictEqual([said('.step .got')[0], busy()], ['4', 'true'])
      // Still those counted before: a drop pressed lists the visits it is of.
      yield* press('[data-far="1"]')
      assert.deepStrictEqual(listed(), [5, 50])
      yield* press('[data-days="7"]')
      waits[2]?.resolve()
      yield* settle
      waits[1]?.resolve()
      yield* settle
      assert.deepStrictEqual([said('.step .got')[0], busy()], ['4', 'false'])
      assert.deepStrictEqual(
        Arr.map(all('.set [aria-pressed=true]'), text),
        ['7 days', 'All 4'],
      )
    }),
  )
})

describe('what is said of the numbers', () => {
  const visit = (steps: ReadonlyArray<string>, when?: ReadonlyArray<number>) => ({ pages: ['/'], story: { steps, ...(when === undefined ? {} : { when }) } })

  it('says a wait as a person would', () => {
    assert.deepStrictEqual(Arr.map([0, 89, 90, 3_000, 5_400, 100_000, 200_000], wait_said), ['0 s', '89 s', '2 min', '50 min', '2 h', '28 h', '2 days'])
  })

  it('says who skipped a step, the time to it, and nobody where nobody left', () => {
    const lines = Arr.map(funnel_lines(funnel_of([visit(['b']), visit(['a', 'b'], [100, 40])], ['a', 'b'])), text)
    assert.deepStrictEqual(lines, [
      'Every recorded visit2',
      'Nobody left here',
      'a100% 2 of 21 skipped it',
      'Nobody left here',
      'b100% 2 of 2usually 40 s after the step before (1 visit)',
      '2 got all the way',
    ])
    assert.deepStrictEqual(Arr.map(funnel_lines(funnel_of([], ['a'])), text), ['Every recorded visit0', 'Nobody left here', 'a 0 of 0', ''])
    assert.include(FUNNEL_STYLE, '.board')
  })

  it('says when it was not all of them, and which it left out', () => {
    const all = funnel_of([visit(['a']), { pages: ['/'] }], ['a'])
    const answer: TFunnelAnswer = { since: NOW, until: NOW, whole: false, robots: 2, all, devices: { phone: all, tablet: all, desktop: all } }
    const said = covers_said(answer, all)
    assert.match(said[1] ?? '', /^The newest 1 visit only, since /)
    assert.deepStrictEqual(said.slice(2), ['Left out: 2 visits from known robots’ networks.', 'Left out: 1 visit recorded before steps were.'])
    assert.match(covers_said({ ...answer, whole: true, robots: 0 }, all)[1] ?? '', /^All 1 visit since /)
    // On a tablet nobody came, and still one visit was read.
    assert.match(covers_said(answer, funnel_of([], ['a']))[1] ?? '', /^The newest 1 visit only, since /)
  })
})
