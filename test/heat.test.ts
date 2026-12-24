/** The heatmap's sums: made-up visits whose answer is known, in all three formats, at two page heights. */
import { describe, expect, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Num from 'effect/Number'
import * as Option from 'effect/Option'
import * as Record from 'effect/Record'
import * as Ref from 'effect/Ref'

import type { TSide } from '../src/domain/log'
import {
  HEAT_ANSWERS,
  HEAT_NONE,
  TAPS_MOST,
  heat_counts,
  heat_depths,
  heat_device,
  heat_device_most,
  heat_far,
  heat_fold,
  heat_named,
  heat_of,
  heat_of_dom,
  heat_of_log,
  heat_of_marks,
  heat_path,
  heat_place,
  heat_read,
  heat_seen,
  heat_shown_at,
  heat_sum,
  heat_window,
  type THeatPart,
  type THeatTap,
} from '../src/heat'
import type { THeatAnswer } from '../src/heat/api'
import { heat_parts } from '../src/heat/follow'
import { heat_grid, type THeatGrid } from '../src/heat/grid'
import { heat_snapped } from '../src/heat/page'
import { Heat } from '../src/heat/shape'
import * as Schema from 'effect/Schema'
import * as Struct from 'effect/Struct'
import type { TMarkEvent } from '../src/marks/format'
import { as_dom, as_marks, as_side, type TDid } from './heats'

const FORMATS = [
  ['marks', (did: ReadonlyArray<TDid>) => heat_of_marks(as_marks(did)), true],
  ['the message log', (did: ReadonlyArray<TDid>) => heat_of_log(as_side(did)), false],
  ['the DOM format', (did: ReadonlyArray<TDid>) => heat_of_dom(as_dom(did)), true],
] as const

/** A phone on a page 3,000 high: a tap at the top, scrolled 1,000, "Buy" tapped, scrolled back up. */
const PHONE: ReadonlyArray<TDid> = [
  { did: 'open', at: 0, path: '/pricing', w: 390, h: 800, page: 3000 },
  { did: 'tap', at: 1000, x: 30, y: 40, on: 'Menu' },
  { did: 'scroll', at: 2000, y: 1000 },
  { did: 'tap', at: 3000, x: 200, y: 500, on: 'Buy' },
  { did: 'scroll', at: 4000, y: 0 },
]
/** The same page a week on, 4,500 high: the same button, lower down, tapped five times in vain. */
const LATER: ReadonlyArray<TDid> = [
  { did: 'open', at: 0, path: '/pricing', w: 390, h: 800, page: 4500 },
  { did: 'scroll', at: 500, y: 2500 },
  { did: 'tap', at: 5000, x: 200, y: 500, on: 'Buy' },
  { did: 'tap', at: 5200, x: 201, y: 500, on: 'Buy' },
  { did: 'tap', at: 5400, x: 200, y: 501, on: 'Buy' },
  { did: 'rage', at: 5400, x: 200, y: 501 },
  { did: 'tap', at: 5600, x: 200, y: 500, on: 'Buy' },
  { did: 'tap', at: 5800, x: 200, y: 500, on: 'Buy' },
]
/** A desktop, which reads another page first, and taps on what does nothing. */
const DESK: ReadonlyArray<TDid> = [
  { did: 'open', at: 0, path: '/', w: 1440, h: 900, page: 900 },
  { did: 'tap', at: 900, x: 700, y: 450, on: 'Send' },
  { did: 'open', at: 1000, path: '/pricing', w: 1440, h: 900, page: 2000 },
  { did: 'scroll', at: 1500, y: 1100 },
  { did: 'tap', at: 2000, x: 720, y: 300, on: 'Buy' },
  { did: 'dead', at: 2000, x: 720, y: 300, on: 'Buy' },
]

const bare = (tap: THeatTap) => Struct.omit(tap, ['name'])
const placed = (parts: ReadonlyArray<THeatPart>, path: string, device: THeatPart['device']) =>
  Arr.map(heat_of(parts, path)[device].taps, (tap) => ({ x: tap.x, y: tap.top + tap.y, vain: tap.vain }))

describe.each(FORMATS)('a visit in %s', (_, read, names) => {
  it('gives each tap its place on the page, scrolled or not', () => {
    const { phone, tablet, desktop } = heat_of(read(PHONE), '/pricing')
    expect(Arr.map(phone.taps, bare)).toEqual([
      { x: 30, y: 40, top: 0, w: 390, h: 800, page: 3000 },
      { x: 200, y: 500, top: 1000, w: 390, h: 800, page: 3000 },
    ])
    expect(phone.reach).toEqual([{ y: 1800, w: 390, h: 800, page: 3000 }])
    expect([tablet, desktop]).toEqual([HEAT_NONE.tablet, HEAT_NONE.desktop])
    if (names) expect(Arr.map(phone.taps, (tap) => tap.name)).toEqual(['Menu', 'Buy'])
  })

  it('knows a page of another height, and every tap of a burst in vain', () => {
    const heat = heat_of(read(LATER), '/pricing')
    expect(Arr.map(heat.phone.taps, (tap) => [tap.top + tap.y, tap.page, tap.vain])).toEqual([
      [3000, 4500, 'rage'],
      [3000, 4500, 'rage'],
      [3000, 4500, 'rage'],
      [3000, 4500, 'rage'],
      [3001, 4500, 'rage'],
    ])
    expect(heat.phone.reach).toEqual([{ y: 3300, w: 390, h: 800, page: 4500 }])
  })

  it('keeps each page apart, and a dead tap is one tap, not two', () => {
    const parts = read(DESK)
    expect(placed(parts, '/', 'desktop')).toEqual([{ x: 700, y: 450, vain: undefined }])
    expect(placed(parts, '/pricing', 'desktop')).toEqual([{ x: 720, y: 1400, vain: 'dead' }])
    expect(heat_of(parts, '/pricing').desktop.reach).toEqual([{ y: 2000, w: 1440, h: 900, page: 2000 }])
    expect(heat_of(parts, '/nowhere')).toEqual(HEAT_NONE)
  })

  it('sums to the answer counted by hand, in whatever order and however it is split', () => {
    const heats = Arr.map([PHONE, LATER, DESK, PHONE], (did) => heat_of(read(did), '/pricing'))
    const all = heat_sum(heats)
    expect(heat_counts(all.phone)).toEqual({ visits: 3, taps: 9, rage: 5, dead: 0 })
    expect(heat_counts(all.desktop)).toEqual({ visits: 1, taps: 1, rage: 0, dead: 1 })
    expect(heat_counts(all.tablet)).toEqual({ visits: 0, taps: 0, rage: 0, dead: 0 })
    expect(heat_sum(Arr.reverse(heats))).toEqual(all)
    expect(heat_sum([heat_sum(heats.slice(0, 1)), HEAT_NONE, heat_sum(heats.slice(1))])).toEqual(all)
    // What goes over the wire is what was summed.
    const wire = Schema.toCodecJson(Heat)
    expect(Option.flatMap(Schema.encodeOption(wire)(all), Schema.decodeOption(wire))).toEqual(Option.some(all))

    // On the page as three of the four had it: 390 wide, 3,000 high.
    const on = { width: 390, height: 800, page: 3000 }
    const depths = heat_depths(all.phone, on)
    expect(depths).toEqual([1800, 1800, 3000])
    expect(Arr.map([0, 1800, 1801, 3000], (y) => heat_seen(depths, y))).toEqual([1, 1, 1 / 3, 1 / 3])
    expect(Arr.map([1, 0.5, 0.25], (share) => heat_fold(depths, share))).toEqual([Option.some(1800), Option.some(1800), Option.some(3000)])
  })
})

describe('where a tap goes on the page drawn', () => {
  const tap: THeatTap = { x: 100, y: 400, top: 1100, w: 400, h: 800, page: 3000 }

  it('on a page as wide: the same line, whatever its height', () => {
    expect(heat_place(tap, { width: 400, height: 800, page: 6000 })).toEqual({ x: 100, y: 1500, fixed: false })
    expect(heat_place(tap, { width: 400, height: 700, page: 1200 })).toEqual({ x: 100, y: 1200, fixed: false })
  })
  it('on one of another width: as far down and across in proportion, and from the middle on a desktop', () => {
    expect(heat_place(tap, { width: 320, height: 800, page: 3600 })).toEqual({ x: 80, y: 1800, fixed: false })
    const desk: THeatTap = { x: 1000, y: 100, top: 0, w: 1400, h: 900, page: 2000 }
    expect(heat_place(desk, { width: 1200, height: 900, page: 2000 })).toEqual({ x: 900, y: 100, fixed: false })
    const { page: _, ...unsaid } = tap
    expect(heat_place(unsaid, { width: 320, height: 800, page: 3600 }).y).toBe(1500)
  })
  it('one on a bar stays in the window: from its top, or from its bottom', () => {
    expect(heat_place({ ...tap, y: 30, fixed: true }, { width: 400, height: 700, page: 3000 })).toEqual({ x: 100, y: 30, fixed: true })
    expect(heat_place({ ...tap, y: 780, fixed: true }, { width: 400, height: 700, page: 3000 })).toEqual({ x: 100, y: 680, fixed: true })
  })
})

describe('what a sum says', () => {
  it('draws in the window most visits had, the widest of those as common', () => {
    const reach = (w: number, h: number, page: number) => ({ y: h, w, h, page })
    const sum = { taps: [], reach: [reach(390, 700, 2000), reach(390, 800, 2400), reach(390, 760, 2200), reach(430, 900, 1900)] }
    expect(heat_window(sum)).toEqual(Option.some({ width: 390, height: 760, page: Option.some(2200) }))
    expect(heat_window({ taps: [], reach: [reach(390, 700, 1), reach(430, 900, 2)] })).toEqual(
      Option.some({ width: 430, height: 900, page: Option.some(2) }),
    )
    expect(heat_window(HEAT_NONE.phone)).toEqual(Option.none())
  })
  it('names what was tapped most, and what was tapped in vain', () => {
    const { phone } = heat_sum(Arr.map([PHONE, LATER, PHONE], (did) => heat_of(heat_of_marks(as_marks(did)), '/pricing')))
    expect(heat_named(phone)).toEqual([
      { name: 'Buy', taps: 7, vain: 5 },
      { name: 'Menu', taps: 2, vain: 0 },
    ])
    expect(heat_named(phone, 'vain')).toEqual([{ name: 'Buy', taps: 7, vain: 5 }])
  })
  it('tells a device by its window, and a page by its path', () => {
    expect(Arr.map([390, 599, 600, 1023, 1024], heat_device)).toEqual(['phone', 'phone', 'tablet', 'tablet', 'desktop'])
    expect(Arr.map(['https://a.test/x?y=1#z', 'https://a.test', '/x#top', '/x/'], heat_path)).toEqual(['/x', '/', '/x', '/x/'])
  })
})

describe('a map read whole', () => {
  const heat = (did: ReadonlyArray<TDid>) => heat_of(heat_of_marks(as_marks(did)), '/pricing')
  const ANSWERS: Readonly<Record<string, THeatAnswer>> = {
    first: { heat: heat(PHONE), visits: 1, unread: 1, cursor: 'second' },
    second: { heat: heat(LATER), visits: 1, unread: 0, cursor: 'third' },
    third: { heat: heat(DESK), visits: 1, unread: 0, cursor: null },
  }
  const ask = (cursor: string | null) => Effect.fromOption(Record.get(ANSWERS, cursor ?? 'first'))

  it.effect('adds each answer to the last, and says so as it lands', () =>
    Effect.gen(function* () {
      const heard = yield* Ref.make<ReadonlyArray<string>>([])
      const read = yield* heat_read(ask, (now) => Ref.update(heard, Arr.append(`${now.visits}${now.more ? '…' : ''}`)))
      const said = yield* Ref.get(heard)
      expect(said).toEqual(['1…', '2…', '3'])
      expect(read.unread).toBe(1)
      expect(heat_counts(read.heat.phone)).toMatchObject({ visits: 2, taps: 7 })
      expect(heat_device_most(read.heat)).toBe('phone')
      // Drawn on the page 3,000 high: one got 1,800 down it, and the other 3,300 down a longer one, so past its end.
      expect(Arr.map(heat_far(read.heat.phone), ({ share, down }) => [share, Num.round(down, 2)])).toEqual([
        [0.75, 0.6],
        [0.5, 1],
        [0.25, 1],
      ])
    }),
  )

  it.effect('stops at the most one map asks for, and ends as an answer does not come', () =>
    Effect.gen(function* () {
      const asked = yield* Ref.make(0)
      const again = asked.pipe(Ref.update(Num.increment), Effect.as({ heat: HEAT_NONE, visits: 1, unread: 0, cursor: 'on' }))
      const read = yield* heat_read(() => again, () => Effect.void)
      const times = yield* Ref.get(asked)
      expect([times, read.visits, read.more]).toEqual([HEAT_ANSWERS, HEAT_ANSWERS, false])
      const failed = yield* Effect.flip(heat_read(() => Effect.fail('gone'), () => Effect.void))
      expect(failed).toBe('gone')
    }),
  )
})

describe('what each format holds of its own', () => {
  const page = (dh: number): TMarkEvent => ({ k: 'page', t: 0, path: '/a', title: '', w: 400, h: 800, dh })

  it('marks: a page that grew after it opened, by how much of it they had seen', () => {
    const parts = heat_of_marks([page(1000), { k: 'scroll', t: 10, x: 0, y: 1200 }, { k: 'depth', t: 20, path: '/a', pct: 50 }])
    expect(heat_of(parts, '/a').phone.reach).toEqual([{ y: 2000, w: 400, h: 800, page: 4000 }])
    // Seen to its end, it is as high as they got.
    const end = heat_of_marks([page(1000), { k: 'scroll', t: 10, x: 0, y: 1200 }, { k: 'depth', t: 20, path: '/a', pct: 100 }])
    expect(heat_of(end, '/a').phone.reach).toEqual([{ y: 2000, w: 400, h: 800, page: 2000 }])
  })
  it('marks: quick taps on a canvas are no rage', () => {
    const taps = Arr.makeBy(4, (n): TMarkEvent => ({ k: 'click', t: 100 + n * 100, x: 50, y: 50, tag: 'canvas', text: '' }))
    expect(heat_counts(heat_of(heat_of_marks([page(800), ...taps]), '/a').phone)).toMatchObject({ taps: 4, rage: 0 })
  })
  it('the log and the DOM: quick taps the page answered are no rage: only the story says so', () => {
    const counted = Arr.filter(LATER, (one) => one.did !== 'rage')
    expect(heat_counts(heat_of(heat_of_log(as_side(counted)), '/pricing').phone).rage).toBe(0)
    expect(heat_counts(heat_of(heat_of_dom(as_dom(counted)), '/pricing').phone).rage).toBe(0)
  })
  it('a visit turned on its side is a phone, and a desktop window made narrow, each its own', () => {
    const parts = heat_parts(
      [
        { k: 'page', at: 0, path: '/a', w: 1200, h: 800, page: 2000 },
        { k: 'tap', at: 1, x: 5, y: 5 },
        { k: 'view', at: 2, w: 500, h: 800, page: 4000 },
        { k: 'tap', at: 3, x: 6, y: 6 },
      ],
      'said',
    )
    const heat = heat_of(parts, '/a')
    expect([heat.desktop.taps[0]?.x, heat.phone.taps[0]?.x]).toEqual([5, 6])
    expect([heat.desktop.reach.length, heat.phone.reach.length]).toEqual([1, 1])
  })
  it('one person tapping all day is no more than a hundred taps', () => {
    const taps = Arr.makeBy(500, (n) => ({ k: 'tap', at: n * 2000, x: n % 390, y: 5 }) as const)
    const parts = heat_parts([{ k: 'page', at: 0, path: '/a', w: 390, h: 800 }, ...taps], 'said')
    expect(heat_of(parts, '/a').phone.taps.length).toBe(TAPS_MOST)
  })

  const old = (side: ReadonlyArray<TSide>) =>
    heat_of(heat_of_log([{ _tag: 'Page', at: 0, path: '/a' }, { _tag: 'Viewport', at: 0, width: 390, height: 800 }, ...side]), '/a').phone
  it('the log before v0.14.0: a press the page scrolled after was a swipe, on a phone alone', () => {
    const presses: ReadonlyArray<TSide> = [
      { _tag: 'Scroll', at: 1, x: 0, y: 0 },
      { _tag: 'Press', at: 100, x: 10, y: 10 },
      { _tag: 'Press', at: 2000, x: 20, y: 700 },
      { _tag: 'Scroll', at: 2200, x: 0, y: 400 },
      { _tag: 'Press', at: 5000, x: 30, y: 30 },
      { _tag: 'Page', at: 5100, path: '/b' },
    ]
    expect(Arr.map(old(presses).taps, (tap) => [tap.x, tap.top + tap.y])).toEqual([
      [10, 10],
      [30, 430],
    ])
    expect(old([{ _tag: 'Pointer', at: 1, x: 1, y: 1 }, ...presses]).taps.length).toBe(3)
  })
  it('the log: a tap on a bar is said to stay in place', () => {
    const { taps } = old([
      { _tag: 'Scroll', at: 1, x: 0, y: 900, height: 5000 },
      { _tag: 'Tap', at: 2, x: 40, y: 780, height: 5000, fixed: true },
    ])
    expect(taps).toEqual([{ x: 40, y: 780, top: 900, w: 390, h: 800, page: 5000, fixed: true }])
  })
  it('a key’s click, which is nowhere, is no tap', () => {
    const none = (parts: ReturnType<typeof heat_of_dom>) => heat_of(parts, '/pricing').phone.taps.length
    const pressed: ReadonlyArray<TDid> = [...Arr.filter(PHONE, (one) => one.did === 'open').slice(0, 1), { did: 'tap', at: 50, x: 0, y: 0, on: 'Buy' }]
    expect([none(heat_of_marks(as_marks(pressed))), none(heat_of_log(as_side(pressed))), none(heat_of_dom(as_dom(pressed)))]).toEqual([0, 0, 0])
  })
  it('the DOM before v0.14.0: its pictures say their pages, and a changed page its words', () => {
    const now = Arr.filter(as_dom(PHONE), (event) => event.type !== 5)
    const renamed = [
      ...now.slice(0, 2),
      { type: 3, timestamp: 500, data: { source: 0, removes: [], adds: [], attributes: [], texts: [{ id: 21, value: 'Close' }] } },
      ...now.slice(2),
    ]
    const { phone } = heat_of(heat_of_dom(renamed), '/pricing')
    expect(Arr.map(phone.taps, (tap) => tap.name)).toEqual(['Close', 'Buy'])
  })
  it('the DOM: a page a script turned to is its own', () => {
    const turned = [
      ...as_dom(PHONE),
      { type: 5, timestamp: 6000, data: { tag: 'page', payload: { path: '/about' } } },
      { type: 3, timestamp: 6100, data: { source: 2, type: 2, id: 11, x: 9, y: 9, pointerType: 2 } },
    ]
    expect(placed(heat_of_dom(turned), '/about', 'phone')).toEqual([{ x: 9, y: 9, vain: undefined }])
    expect(heat_of(heat_of_dom(turned), '/pricing').phone.taps.length).toBe(2)
  })
})

describe('what a map is drawn from', () => {
  it('a grid: thickest where the taps are, nothing past a blot, and none lost at the page’s edge', () => {
    const at = (grid: THeatGrid, x: number, y: number) => grid.heat[Math.floor(y / grid.cell) * grid.cols + Math.floor(x / grid.cell)] ?? 0
    const page = { width: 390, height: 3000 }
    const grid = heat_grid([{ x: 100, y: 1200 }, { x: 101, y: 1201 }, { x: 390, y: 3000 }], page, 20)
    expect([grid.cols, grid.rows, grid.most]).toEqual([98, 750, 2])
    expect(at(grid, 100, 1200)).toBe(2)
    expect(at(grid, 110, 1200)).toBeGreaterThan(0)
    expect(at(grid, 125, 1200)).toBe(0)
    expect(at(grid, 389, 2999)).toBe(1)
    expect(heat_grid([], page, 20).most).toBe(0)
  })

  it('a tap on a control the page has since moved is on it still, and one on no control where it was', () => {
    const on = { width: 390, height: 800, page: 3400 }
    const tap: THeatTap = { x: 50, y: 200, top: 1000, w: 390, h: 800, page: 3000, name: 'Buy' }
    const control = { name: 'Buy', fixed: false, left: 24, top: 1590, width: 160, height: 48 }
    const far = { ...control, top: 3000 }
    const controls = new Map([['Buy', [far, control]], ['Menu', [{ name: 'Menu', fixed: true, left: 300, top: 10, width: 80, height: 40 }]]])
    expect(heat_snapped(tap, on, controls)).toEqual({ x: 50, y: 1614, fixed: false })
    expect(heat_snapped({ ...tap, name: 'About' }, on, controls)).toEqual({ x: 50, y: 1200, fixed: false })
    // On a bar that stays, however far down the page they were.
    expect(heat_snapped({ ...tap, x: 320, y: 30, name: 'Menu' }, on, controls)).toEqual({ x: 320, y: 30, fixed: true })
  })

  it('a page as a visit last had it: just before it turned to another', () => {
    const events = as_dom([
      { did: 'open', at: 1000, path: '/', w: 390, h: 800, page: 3000 },
      { did: 'open', at: 5000, path: '/pricing', w: 390, h: 800, page: 3000 },
      { did: 'scroll', at: 9000, y: 100 },
    ])
    expect(heat_shown_at(events, '/')).toEqual(Option.some(3999))
    expect(heat_shown_at(events, '/pricing')).toEqual(Option.some(8000))
    expect(heat_shown_at(events, '/about')).toEqual(Option.none())
    // From before v0.14.0: its pictures say where they were drawn.
    const older = Arr.filter(events, (event) => event.type !== 5)
    expect(heat_shown_at(older, '/pricing')).toEqual(Option.some(8000))
  })
})
