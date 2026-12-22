/**
 * The story, the marks and the players' models as Schemas and Effects: a page's story collected
 * in a Scope that ends it, `say`'s early ear on a test's tab, the read-back of marks and summaries
 * at their edges, the tally's and the players' shapes each its Schema's, an rrweb event read as
 * leniently as by hand, and the search and the line without loops.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, assert, beforeAll, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Order from 'effect/Order'
import * as Schema from 'effect/Schema'

import { MarkEvent, PageMark, ClickMark, events_of, type TMarkEvent } from '../src/marks/format'
import { MarksMoment, MarksPage, MarksTallyState, RrwebEvent, new_tally, rrweb_time, tally_rrweb } from '../src/marks/tally'
import { MarksSummary } from '../src/marks/visit'
import { MomentKind, Part, PartState, Stage, VisitLog, drawn_or_problem, moments_of, parts_of, span_of, stage_at, state_at, visit_log_of } from '../src/player'
import {
  MarksFrame,
  MarksLineItem,
  MarksStage,
  MarksVisit,
  RrwebVisit,
  SKIP_MS,
  frame_at,
  last_at,
  marks_problem,
  marks_visit_of,
  played_to,
  rrweb_visit_of,
  stage_of,
  story_of_marks,
  summary_pages,
} from '../src/player-marks'
import { error_said, hear_early, listen_said, type TEarlyTab, type TSaid } from '../src/say'
import { collecting_story } from '../src/story/collect'
import { summary_of, type TStoryMark } from '../src/story/mark'
import { mark_of } from '../src/story/read'
import { VISIT_CHUNKS, VISIT_LOG } from './fixtures/visit'

beforeAll(() => {
  GlobalRegistrator.register({ url: 'https://sample.test/book', width: 390, height: 844 })
})
afterAll(() => GlobalRegistrator.unregister())

const T = 1_800_000_000_000

describe('collecting_story', () => {
  it.effect('collects while its Scope is open, and the Scope’s end takes every listener off and gives fetch back', () =>
    Effect.gen(function* () {
      const marks: Array<TStoryMark> = []
      const answer = () => Promise.resolve(new Response('no', { status: 500 }))
      window.fetch = answer
      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* collecting_story({
            win: window,
            now: () => T,
            path: () => location.pathname,
            own: ['/api/replay/'],
            unnamed: '[data-replay-mask]',
            trusted: () => true,
            emit: (mark) => void marks.push(mark),
          })
          assert.notStrictEqual(window.fetch, answer)
          window.dispatchEvent(new ErrorEvent('error', { message: 'TypeError: a is undefined', filename: 'https://sample.test/app.js', lineno: 3, colno: 7 }))
          yield* Effect.promise(() => window.fetch('/api/pay', { method: 'POST' }))
        }),
      )
      assert.strictEqual(window.fetch, answer)
      window.dispatchEvent(new ErrorEvent('error', { message: 'after', filename: 'https://sample.test/app.js', lineno: 1, colno: 1 }))
      assert.deepStrictEqual(
        Arr.map(marks, (mark) => mark.k),
        ['error', 'request'],
      )
      assert.deepInclude(marks, { k: 'request', at: T, method: 'POST', path: '/api/pay', status: 500, ms: 0 })
    }),
  )
})

describe('say', () => {
  it('hears a page’s own errors early on a test’s tab, and nothing once stopped', () => {
    const heard: Array<(event: never) => void> = []
    const tab: TEarlyTab = {
      location: { origin: 'https://sample.test', href: 'https://sample.test/book' },
      addEventListener: (_type, then) => void heard.push(then),
      removeEventListener: (_type, then) => void heard.splice(heard.indexOf(then), 1),
    }
    const stop = hear_early(tab)
    assert.lengthOf(heard, 2)
    Arr.forEach(heard, (then) => then({ message: 'boom', filename: 'https://sample.test/app.js', lineno: 1, colno: 2 } as never))
    stop()
    assert.lengthOf(heard, 0)
    const said: Array<TSaid> = []
    const done = listen_said((one) => void said.push(one))
    done()
    assert.isTrue(Arr.some(said, (one) => one.k === 'error' && one.where === '/app.js:1:2'))
    assert.strictEqual(hear_early(undefined)(), undefined)
  })

  it('says an error is ours by its file or its stack, and never the page’s own address', () => {
    const origin = 'https://sample.test'
    assert.deepStrictEqual(error_said({ message: 'x', filename: `${origin}/a.js?v=1`, lineno: 2, colno: 3 }, origin, T), {
      k: 'error',
      at: T,
      what: 'x',
      where: '/a.js:2:3',
    })
    assert.isNull(error_said({ message: 'x', filename: 'https://ads.example.com/a.js' }, origin, T))
    assert.isNull(error_said({ message: 'x', filename: `${origin}/book` }, origin, T, `${origin}/book`))
    const reason = new TypeError('no')
    reason.stack = `TypeError: no\n    at go (${origin}/b.js:4:5)`
    assert.deepStrictEqual(error_said({ reason }, origin, T), { k: 'error', at: T, what: 'TypeError: no', where: '/b.js:4:5' })
    assert.isNull(error_said({ reason: 'a string' }, origin, T))
  })
})

describe('marks and summaries read back', () => {
  it('reads what a recording kept and leaves out what it cannot', () => {
    assert.deepStrictEqual(mark_of({ k: 'step', at: T, name: 'booked' }), { k: 'step', at: T, name: 'booked' })
    assert.deepStrictEqual(mark_of({ k: 'rage', at: T, x: 1.6, y: 2.4 }), { k: 'rage', at: T, x: 2, y: 2 })
    assert.isUndefined(mark_of(null))
    assert.isUndefined(mark_of([]))
    assert.isUndefined(mark_of({ k: 'step', at: 'soon', name: 'booked' }))
    assert.isUndefined(mark_of({ k: 'unknown', at: T }))
    assert.isUndefined(summary_of('a summary'))
    assert.deepStrictEqual(summary_of({ errors: 1, failed: 0, slow: 0, rage: 0, dead: 0, steps: ['booked'], load: 0 })?.steps, ['booked'])
  })
})

describe('the marks’ Schemas', () => {
  const events: ReadonlyArray<TMarkEvent> = [
    { k: 'start', t: 0, format: 'tt1' },
    { k: 'page', t: 0, path: '/', title: 'Home', w: 390, h: 844, dh: 2_000 },
    { k: 'click', t: 100, x: 10, y: 10, tag: 'button', text: 'Go' },
    { k: 'click', t: 300, x: 12, y: 11, tag: 'button', text: 'Go' },
    { k: 'click', t: 500, x: 11, y: 12, tag: 'button', text: 'Go' },
    { k: 'scroll', t: 6_000, x: 0, y: 400 },
    { k: 'page', t: 9_000, path: '/pay', title: 'Pay', w: 390, h: 844, dh: 1_000 },
  ]

  it('names the events a player tracks, each one of MarkEvent’s', () => {
    assert.isTrue(Schema.is(PageMark)(events[1]))
    assert.isTrue(Schema.is(ClickMark)(events[2]))
    assert.isFalse(Schema.is(ClickMark)(events[1]))
    assert.isTrue(Arr.every(events, Schema.is(MarkEvent)))
    assert.deepStrictEqual(events_of('not a chunk'), [])
    assert.deepStrictEqual(events_of([...events.slice(2, 3), { k: 'odd', t: 1 }, 7]), events.slice(2, 3))
  })

  it('counts into a state each part of which is its Schema’s', () => {
    const tally = new_tally()
    Arr.forEach(events, tally.add)
    assert.isTrue(Schema.is(MarksTallyState)(tally.state()))
    assert.isTrue(Arr.every(tally.pages(), Schema.is(MarksPage)))
    assert.isTrue(Arr.every(tally.moments(), Schema.is(MarksMoment)))
    assert.isTrue(Schema.is(MarksSummary)(tally.summary()))
    assert.strictEqual(tally.summary().rage, 1)
    // Counted on from its own state, it says the same.
    const again = new_tally(tally.state())
    assert.deepStrictEqual(again.summary(), tally.summary())
  })

  it('reads an rrweb event as leniently as by hand: a field it cannot read is none, not the event', () => {
    assert.isTrue(Option.isSome(Schema.decodeUnknownOption(RrwebEvent)({ timestamp: T, type: 'meta', data: 7 })))
    assert.isTrue(Option.isNone(Schema.decodeUnknownOption(RrwebEvent)({ type: 4 })))
    assert.strictEqual(rrweb_time({ timestamp: T }), T)
    assert.strictEqual(rrweb_time('nothing'), 0)
    const rr = [
      { type: 4, timestamp: T, data: { href: 'https://sample.test/', width: 390, height: 844 } },
      'not an event',
      { type: 3, timestamp: T + 500, data: { source: 2, type: 2, x: 5, y: 6 } },
    ]
    assert.strictEqual(tally_rrweb(rr).summary().clicks, 1)
    const visit = rrweb_visit_of([rr, 'not a chunk'])
    assert.isTrue(Schema.is(RrwebVisit)(visit))
    assert.lengthOf(visit.events, 3)
  })

  it('lays a visit out on Schemas’ tracks, finds a moment by halving, and says its line', () => {
    const visit = marks_visit_of([events.slice(3), events.slice(0, 3)])
    assert.isTrue(Schema.is(MarksVisit)(visit))
    const stage = stage_of(visit.events)
    assert.isTrue(Schema.is(MarksStage)(stage))
    const times = [0, 100, 100, 300, 900]
    const linear = (t: number) => Option.getOrElse(Arr.findLastIndex(times, (at) => at <= t), () => -1)
    for (const t of [-1, 0, 50, 100, 200, 300, 899, 900, 5_000]) assert.strictEqual(last_at(times, t), linear(t), `at ${t}`)
    assert.strictEqual(last_at([], 10), -1)
    const frame = frame_at(stage, 90, 120)
    assert.isTrue(Schema.is(MarksFrame)(frame))
    assert.deepStrictEqual(frame.ripples, [{ x: 10, y: 10 }])
    assert.strictEqual(frame_at(stage, 6_500, 6_500).scroll.y, 400)
    assert.strictEqual(frame_at(stage, 9_500, 9_500).scroll.y, 0)
    // A quiet stretch is passed over when skipping: to a moment before what comes next.
    assert.strictEqual(played_to(stage, 600, 16, false), 616)
    assert.isAbove(played_to(stage, 600, 16, true), 616)
    assert.isAbove(6_000 - 600, SKIP_MS)
    assert.strictEqual(played_to(stage, 8_990, 1_000, false), 9_000)
    assert.isUndefined(marks_problem(stage))
    assert.strictEqual(marks_problem(stage_of([])), 'no-marks')
    assert.strictEqual(marks_problem(stage_of([{ k: 'scroll', t: 1, x: 0, y: 0 }])), 'unplaced')
    assert.deepStrictEqual(
      Arr.map(summary_pages({ ...visit.summary, pages: [['/', 4_000], ['/pay', 1_000]] }), ({ path, at, ms }) => [path, at, ms]),
      [['/', 0, 4_000], ['/pay', 4_000, 1_000]],
    )
    assert.deepStrictEqual(summary_pages(null), [])
    assert.deepStrictEqual(
      Arr.map(story_of_marks(visit.events), (moment) => moment.mark.k),
      ['rage'],
    )
    assert.isTrue(Schema.is(MarksLineItem)({ type: 'page', at: 0, page: visit.pages[0] }))
  })
})

describe('the log player’s Schemas', () => {
  it('reads a visit’s log into Schemas’ shapes, field by field', () => {
    assert.isTrue(Schema.is(VisitLog)(VISIT_LOG))
    assert.deepStrictEqual(visit_log_of([]), { frames: [], side: [], build: '' })
    assert.deepStrictEqual(span_of(visit_log_of([])), { start: 0, end: 0 })
    const span = span_of(VISIT_LOG)
    assert.isBelow(span.start, span.end)
    const parts = parts_of(VISIT_LOG)
    assert.isTrue(Arr.every(parts, Schema.is(Part)))
    assert.strictEqual(new Set(Arr.map(parts, (part) => part.path)).size, parts.length)
    const at = Arr.map(parts, (part) => part.at)
    assert.deepStrictEqual(at, Arr.sort(at, Order.Number))
    const first = parts[0]
    assert.isDefined(first)
    const state = state_at(VISIT_LOG, first?.path ?? '', span.end)
    assert.isTrue(Schema.is(PartState)(state))
    assert.isNull(state_at(VISIT_LOG, '/Nowhere', span.end))
    assert.isNull(state_at(VISIT_LOG, first?.path ?? '', span.start - 1))
    assert.isTrue(Arr.every(moments_of(VISIT_LOG), (moment) => Schema.is(MomentKind)(moment.kind)))
    assert.isTrue(Schema.is(Stage)(stage_at(VISIT_LOG, span.end)))
    assert.strictEqual(stage_at(visit_log_of([]), 0).width, 1280)
    assert.lengthOf(VISIT_CHUNKS, 2)
  })

  it('draws, or says it threw', () => {
    assert.deepStrictEqual(
      drawn_or_problem(() => 7),
      { drawn: 7 },
    )
    assert.deepStrictEqual(
      drawn_or_problem(() => {
        throw new Error('no')
      }),
      { problem: 'throws' },
    )
  })
})
