/**
 * The marks player's model: a visit read from its chunks, the frame at any
 * moment (the page, the window, the scroll, the pointer gliding or the finger
 * pressing, the ripples, away), playing over idle stretches, the visit's line,
 * and a moment in the player's words.
 */
import { describe, expect, it } from 'vitest'
import * as Arr from 'effect/Array'

import type { TMarkEvent } from '../src/marks'
import {
  SKIP_MS,
  TOUCH_MS,
  frame_at,
  last_at,
  line_of,
  marks_visit_of,
  moment_said,
  played_to,
  rrweb_visit_of,
  stage_of,
  summary_pages,
} from '../src/player-marks'
import { MARKS_WORDS_EN } from '../src/seams'

const page = (t: number, path: string, w = 390, h = 844): TMarkEvent => ({ t, k: 'page', path, title: path, w, h, dh: h * 3 })

const visit: ReadonlyArray<TMarkEvent> = [
  { t: 0, k: 'start', format: 'tt1' },
  page(0, '/'),
  { t: 100, k: 'move', x: 10, y: 20 },
  { t: 200, k: 'move', x: 30, y: 60 },
  { t: 400, k: 'scroll', x: 0, y: 300 },
  { t: 500, k: 'click', x: 30, y: 60, tag: 'button', text: 'Buy it' },
  { t: 1000, k: 'hidden' },
  { t: 9000, k: 'visible' },
  page(9100, '/en/me', 800, 600),
  { t: 9200, k: 'touch', x: 5, y: 6 },
]

describe('the marks player', () => {
  it('reads a visit from its chunks, in time’s order, and counts it', () => {
    const read = marks_visit_of([visit.slice(5), visit.slice(0, 5), 'not a chunk'])
    expect(Arr.map(read.events, (event) => event.t)).toEqual(Arr.map(visit, (event) => event.t))
    expect(Arr.map(read.pages, (each) => each.path)).toEqual(['/', '/en/me'])
    expect(read.summary.clicks).toBe(1)
    expect(Arr.map(read.moments, (moment) => moment.kind)).toEqual(['hidden', 'back'])
  })

  it('finds the last time at or before a moment', () => {
    expect(last_at([0, 100, 100, 300], -1)).toBe(-1)
    expect(last_at([0, 100, 100, 300], 100)).toBe(2)
    expect(last_at([0, 100, 100, 300], 299)).toBe(2)
    expect(last_at([0, 100, 100, 300], 1e9)).toBe(3)
    expect(last_at([], 5)).toBe(-1)
  })

  it('draws the page, the window and the scroll at a moment', () => {
    const stage = stage_of(visit, 12_000)
    expect(stage.duration).toBe(12_000)
    const early = frame_at(stage, 450, 450)
    expect(early.page?.path).toBe('/')
    expect(early.page_index).toBe(0)
    expect(early.view).toEqual({ w: 390, h: 844 })
    expect(early.scroll).toEqual({ x: 0, y: 300 })
    const later = frame_at(stage, 9150, 9150)
    expect(later.page?.path).toBe('/en/me')
    expect(later.page_index).toBe(1)
    expect(later.view).toEqual({ w: 800, h: 600 })
    // The scroll was on the page before: this one is at the top.
    expect(later.scroll).toEqual({ x: 0, y: 0 })
  })

  it('glides the pointer between two places close in time, and shows a finger while it presses', () => {
    const stage = stage_of(visit)
    expect(frame_at(stage, 50, 50).pointer).toBeUndefined()
    expect(frame_at(stage, 150, 150).pointer).toEqual({ x: 20, y: 40, touch: false, pressing: false })
    expect(frame_at(stage, 9200 + TOUCH_MS / 2, 9200 + TOUCH_MS / 2).pointer).toEqual({
      x: 5,
      y: 6,
      touch: true,
      pressing: true,
    })
    expect(frame_at(stage, 9200 + TOUCH_MS + 1, 9200 + TOUCH_MS + 1).pointer?.pressing).toBe(false)
  })

  it('ripples a click when the player moved on a little, not when it jumped', () => {
    const stage = stage_of(visit)
    expect(frame_at(stage, 450, 520).ripples).toEqual([{ x: 30, y: 60 }])
    expect(frame_at(stage, 520, 600).ripples).toEqual([])
    expect(frame_at(stage, 0, 5000).ripples).toEqual([])
    expect(frame_at(stage, 520, 520).ripples).toEqual([])
  })

  it('says they were away while in another tab', () => {
    const stage = stage_of(visit)
    expect(frame_at(stage, 900, 900).away).toBe(false)
    expect(frame_at(stage, 5000, 5000).away).toBe(true)
    expect(frame_at(stage, 9050, 9050).away).toBe(false)
  })

  it('skips an idle stretch when asked, to just before the next thing, and never past the end', () => {
    const stage = stage_of(visit)
    expect(played_to(stage, 1000, 16, false)).toBe(1016)
    const skipped = played_to(stage, 1000, 16, true)
    expect(skipped).toBeGreaterThan(1000 + SKIP_MS)
    expect(skipped).toBeLessThan(9000)
    expect(played_to(stage, 100, 16, true)).toBe(116)
    expect(played_to(stage, 9190, 1000, true)).toBe(9200)
  })

  it('lays the pages and moments on one line, a page before a moment at the same time', () => {
    const read = marks_visit_of([visit])
    const line = line_of(read.pages, read.moments)
    expect(Arr.map(line, (item) => item.type)).toEqual(['page', 'moment', 'moment', 'page'])
    const at_once = line_of([{ path: '/', at: 3000, ms: 1, depth: null }], [{ at: 3000, kind: 'chat' }])
    expect(Arr.map(at_once, (item) => item.type)).toEqual(['page', 'moment'])
  })

  it('keeps pages passed through at one moment in the order they came', () => {
    const passed = Arr.map(['/a', '/b', '/c'], (path) => ({ path, at: 3000, ms: 0, depth: null }))
    const line = line_of(passed, [{ at: 3000, kind: 'chat' }, { at: 100, kind: 'copy' }])
    expect(Arr.map(line, (item) => (item.type === 'page' ? item.page.path : item.moment.kind))).toEqual(['copy', '/a', '/b', '/c', 'chat'])
  })

  it('reads the pages from the summary until the recording loads', () => {
    expect(summary_pages(null)).toEqual([])
    const summary = marks_visit_of([visit]).summary
    expect(
      Arr.map(summary_pages({ ...summary, pages: [['/', 3000], ['/en/me', 2000]] }), (each) => [each.path, each.at, each.ms]),
    ).toEqual([
      ['/', 0, 3000],
      ['/en/me', 3000, 2000],
    ])
  })

  it('says a moment in the player’s words', () => {
    expect(moment_said({ at: 0, kind: 'link', href: 'https://www.github.com/x', text: 'Code' })).toBe(
      'Left for github.com (“Code”)',
    )
    expect(moment_said({ at: 0, kind: 'link', href: 'mailto:a@b.c' })).toBe('Left for a@b.c')
    expect(moment_said({ at: 0, kind: 'copy' })).toBe(MARKS_WORDS_EN.copied_plain)
    expect(moment_said({ at: 0, kind: 'copy', text: 'hi' })).toBe('Copied “hi”')
    expect(moment_said({ at: 0, kind: 'hidden' }, { ...MARKS_WORDS_EN, left_tab: 'Borte' })).toBe('Borte')
  })

  it('reads what an rrweb visit says the reader did', () => {
    const read = rrweb_visit_of([
      [{ type: 4, timestamp: 1000, data: { href: 'https://x.test/', width: 390, height: 844 } }],
      [{ type: 3, timestamp: 1500, data: { source: 2, type: 2, x: 1, y: 2 } }],
      'not a chunk',
    ])
    expect(read.events).toHaveLength(2)
    expect(read.summary.clicks).toBeGreaterThanOrEqual(0)
  })
})
