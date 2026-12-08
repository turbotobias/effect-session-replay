/**
 * A visit's story (v0.4.0): its marks and summary as plain values, what a list filters by, what a
 * console says of each; the collector in a happy-dom tab (our errors and nobody else's, the
 * product's steps said before and after it listens, requests failed and slow and never the
 * recorder's own, rage and dead taps); each recorder keeping the marks in its format with the
 * summary beside them; and the store's list filtered by it.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, afterEach, assert, beforeAll, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import { HttpClient, HttpClientResponse } from 'effect/http'

import { HEAD_HEADER, LogChunkJson, ReplayHead, StoryMark, StorySummary, log_chunk_of } from '../src/domain'
import { MarksAddress, events_of } from '../src/marks'
import { story_of_marks } from '../src/player-marks'
import { story_of_log, visit_log_of } from '../src/player'
import { fitted, is_phone, shell_side, story_of_dom } from '../src/player-dom'
import { start_recording, type TTabWindow } from '../src/record'
import { start_marks, type TMarksTab } from '../src/record-marks'
import { listen_said, say_problem, say_step } from '../src/say'
import { NO_ANSWER_WAIT_MS, collect_story, spaced_text } from '../src/story/collect'
import { Replays } from '../src/server'
import {
  STORY_NONE,
  STORY_WORDS_EN,
  cut_path,
  first_problem,
  had_problem,
  is_problem,
  mark_of,
  next_problem,
  story_counted,
  story_filter_of,
  story_filter_said,
  story_matches,
  story_moments,
  story_said,
  story_told,
  summary_of,
  type TStoryMark,
  type TStorySummary,
} from '../src/story'
import { memory_bucket, sample_seams } from '../src/testing'

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

beforeAll(() => {
  GlobalRegistrator.register({ url: 'https://sample.test/book', width: 390, height: 844 })
})
afterAll(() => GlobalRegistrator.unregister())
afterEach(() => {
  sessionStorage.clear()
  document.body.innerHTML = ''
  // What one test said and nobody heard is not the next one's.
  listen_said(() => {})()
})

const AT = 1_700_000_000_000

describe('a mark and a summary', () => {
  it('cuts every part of a path that looks like a key, and never keeps a query', () => {
    assert.strictEqual(cut_path('/api/booking/9f8e7d6c5b4a39281706f5e4/pay?token=abc#x'), '/api/booking/:key/pay')
    assert.strictEqual(cut_path('/api/chat/2b1f0c2e-6a0d-4f27-9d1a-3c4b5a6d7e8f'), '/api/chat/:key')
    assert.strictEqual(cut_path('/guest/0812345678/visits'), '/guest/:key/visits')
    assert.strictEqual(cut_path('/u/kari.nordmann@example.test'), '/u/:key')
    assert.strictEqual(cut_path('/b/aB3dE5gH7jK9mN1pQ3sT'), '/b/:key')
    assert.strictEqual(cut_path('/en/menu/drinks'), '/en/menu/drinks')
    assert.strictEqual(cut_path('/api/v1/tables/12'), '/api/v1/tables/12')
  })

  it('is read back only as a mark, field by field', () => {
    assert.deepStrictEqual(mark_of({ k: 'step', at: AT, name: 'booked' }), { k: 'step', at: AT, name: 'booked' })
    assert.isUndefined(mark_of({ k: 'step', at: AT, name: 'Booked by Kari' }))
    assert.isUndefined(mark_of({ k: 'mystery', at: AT }))
    assert.isUndefined(mark_of({ k: 'error', what: 'no time' }))
    assert.deepStrictEqual(mark_of({ k: 'request', at: AT, path: '/api/x', status: 502.4, ms: 12.6 }), {
      k: 'request',
      at: AT,
      method: 'GET',
      path: '/api/x',
      status: 502,
      ms: 13,
    })
  })

  it('counts a visit: problems, its slowest load, each step once in the order reached', () => {
    const marks: ReadonlyArray<TStoryMark> = [
      { k: 'load', at: AT, path: '/', ms: 1200 },
      { k: 'step', at: AT, name: 'opened' },
      { k: 'request', at: AT, method: 'GET', path: '/api/ok', status: 200, ms: 4000 },
      { k: 'request', at: AT, method: 'POST', path: '/api/book', status: 500, ms: 300 },
      { k: 'request', at: AT, method: 'POST', path: '/api/book', status: 0, ms: 30 },
      { k: 'rage', at: AT, x: 1, y: 1 },
      { k: 'dead', at: AT, x: 1, y: 1, tag: 'button', text: 'Book' },
      { k: 'error', at: AT, what: 'TypeError: x', where: '/app.js:1:2' },
      { k: 'step', at: AT, name: 'deposit-asked' },
      { k: 'step', at: AT, name: 'opened' },
      { k: 'load', at: AT, path: '/pay', ms: 6000 },
    ]
    const summary = marks.reduce(story_counted, STORY_NONE)
    assert.deepStrictEqual(summary, {
      errors: 1,
      failed: 2,
      slow: 1,
      rage: 1,
      dead: 1,
      steps: ['opened', 'deposit-asked'],
      load: 6000,
    })
    // What the Schemas take is what the plain functions make.
    assert.deepStrictEqual(Schema.decodeUnknownSync(StorySummary)(summary), summary)
    for (const mark of marks) assert.deepStrictEqual(Schema.decodeUnknownSync(StoryMark)(mark), mark)
    assert.deepStrictEqual(summary_of(JSON.parse(JSON.stringify(summary))), summary)
    assert.deepStrictEqual(summary_of({ errors: 'many', steps: ['ok', 'Not A Step'] }), { ...STORY_NONE, steps: ['ok'] })
    assert.isTrue(had_problem(summary))
    assert.isFalse(had_problem({ ...STORY_NONE, steps: ['booked'], load: 900 }))
    assert.isFalse(had_problem(undefined))
  })

  it('says each mark in the console’s words, and knows a problem', () => {
    const said = (mark: TStoryMark) => story_said(mark, STORY_WORDS_EN, { 'deposit-asked': 'Deposit asked' })
    assert.strictEqual(said({ k: 'request', at: AT, method: 'POST', path: '/api/book', status: 500, ms: 300 }), 'POST /api/book failed (500)')
    assert.strictEqual(said({ k: 'request', at: AT, method: 'GET', path: '/api/x', status: 0, ms: 30 }), 'GET /api/x got no answer')
    assert.strictEqual(said({ k: 'request', at: AT, method: 'GET', path: '/api/x', status: 200, ms: 4200 }), 'GET /api/x took 4.2 s')
    assert.strictEqual(said({ k: 'dead', at: AT, x: 0, y: 0, tag: 'img', text: '' }), 'Tapped a img, nothing happened')
    assert.strictEqual(said({ k: 'dead', at: AT, x: 0, y: 0, tag: 'button', text: 'Book' }), 'Tapped “Book”, nothing happened')
    assert.strictEqual(said({ k: 'step', at: AT, name: 'deposit-asked' }), 'Deposit asked')
    assert.strictEqual(said({ k: 'step', at: AT, name: 'booked' }), 'booked')
    assert.strictEqual(said({ k: 'load', at: AT, path: '/', ms: 12_400 }), 'Took 12 s to show the page')
    assert.isFalse(is_problem({ k: 'request', at: AT, method: 'GET', path: '/x', status: 200, ms: 100 }))
    assert.isFalse(is_problem({ k: 'load', at: AT, path: '/', ms: 1000 }))
    assert.isTrue(is_problem({ k: 'load', at: AT, path: '/', ms: 9000 }))
  })

  it('skips to the first problem, and on to the next', () => {
    const moments = story_moments([
      { at: 30, mark: { k: 'rage', at: 30, x: 0, y: 0 } },
      { at: 10, mark: { k: 'step', at: 10, name: 'opened' } },
      { at: 50, mark: { k: 'error', at: 50, what: 'x', where: '' } },
    ])
    assert.deepStrictEqual(moments.map((moment) => moment.at), [10, 30, 50])
    assert.strictEqual(first_problem(moments)?.at, 30)
    assert.strictEqual(next_problem(moments, 30)?.at, 50)
    assert.isUndefined(next_problem(moments, 50))
  })

  it('filters a list by what a visit’s summary says, from an address’s word and back', () => {
    const booked: TStorySummary = { ...STORY_NONE, steps: ['opened', 'deposit-asked', 'booked'] }
    const left: TStorySummary = { ...STORY_NONE, steps: ['opened', 'deposit-asked'], rage: 2 }
    for (const word of ['problem', 'error', 'failed', 'slow', 'rage', 'dead', 'reached:booked', 'left:deposit-asked'])
      assert.strictEqual(story_filter_said(story_filter_of(word) ?? assert.fail(word)), word)
    assert.isUndefined(story_filter_of('reached:Booked'))
    assert.isUndefined(story_filter_of('everything'))
    const filter = (word: string) => story_filter_of(word) ?? assert.fail(word)
    assert.isTrue(story_matches(booked, filter('reached:booked')))
    assert.isFalse(story_matches(left, filter('reached:booked')))
    assert.isTrue(story_matches(left, filter('left:deposit-asked')))
    assert.isFalse(story_matches(booked, filter('left:deposit-asked')))
    assert.isTrue(story_matches(left, filter('rage')))
    assert.isTrue(story_matches(left, filter('problem')))
    assert.isFalse(story_matches(booked, filter('problem')))
    assert.isFalse(story_matches(undefined, filter('reached:booked')))
  })
})

/* ── The collector ───────────────────────────────────────────────────────── */

/** A collector over happy-dom's tab, every tap a person's, its `fetch` the test's. */
const collecting = (answer: (path: string) => Promise<Response>) => {
  const marks: Array<{ readonly mark: TStoryMark; readonly kept: boolean }> = []
  const clock = { now: AT }
  window.fetch = (input: RequestInfo | URL) =>
    answer(new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href).pathname)
  const collector = collect_story({
    win: window,
    now: () => clock.now,
    path: () => location.pathname,
    own: ['/api/replay/'],
    unnamed: '[data-replay-mask]',
    trusted: () => true,
    emit: (mark, kept) => void marks.push({ mark, kept }),
  })
  return { marks, clock, collector, kinds: () => marks.filter((each) => each.kept).map((each) => each.mark.k) }
}

const tap = (element: Element, x: number, y: number) =>
  element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y }))

describe('the collector', () => {
  it('hears the product’s steps said before it listens and after, and its own errors only', async () => {
    say_step('opened')
    say_step('Not a step')
    const { marks, collector } = collecting(async () => new Response('ok'))
    say_step('deposit-asked')
    say_problem('payment form did not load for kari@example.test')
    window.dispatchEvent(new ErrorEvent('error', { message: 'TypeError: a is undefined', filename: 'https://sample.test/assets/app-1a2b.js?v=3', lineno: 10, colno: 4 }))
    window.dispatchEvent(new ErrorEvent('error', { message: 'Script error.', filename: '' }))
    window.dispatchEvent(new ErrorEvent('error', { message: 'boom', filename: 'https://ads.example.com/tag.js', lineno: 1, colno: 1 }))
    // What an app's own browser put into the page fails at the page's own address: not ours.
    window.dispatchEvent(
      new ErrorEvent('error', { message: "ReferenceError: Can't find variable: _AutofillCallbackHandler", filename: location.href, lineno: 1, colno: 9 }),
    )
    // Nor what the browser says of its layout, at our own file.
    window.dispatchEvent(
      new ErrorEvent('error', { message: 'ResizeObserver loop completed with undelivered notifications.', filename: 'https://sample.test/assets/app-1a2b.js', lineno: 0, colno: 0 }),
    )
    collector.stop()
    say_step('booked')
    const said = marks.map(({ mark }) => mark)
    assert.deepStrictEqual(
      said.map((mark) => (mark.k === 'step' ? mark.name : mark.k === 'error' ? `${mark.what} @ ${mark.where}` : mark.k)),
      [
        'opened',
        'deposit-asked',
        `payment form did not load for ${'*'.repeat('kari@example.test'.length)} @ `,
        'TypeError: a is undefined @ /assets/app-1a2b.js:10:4',
      ],
    )
    // Said while it listens, a mark is at the collector's own moment; said before, when it was said.
    assert.strictEqual(said[1]?.at, AT)
    await wait(0)
  })

  it('marks a request to our site that failed, went unanswered or was slow, and never the recorder’s own', async () => {
    const { marks, clock, collector } = collecting(async (path) => {
      if (path === '/api/fail') return new Response('no', { status: 503 })
      if (path === '/api/gone') throw new TypeError('Failed to fetch')
      if (path === '/api/slow') clock.now += 3_500
      if (path.startsWith('/api/replay/')) return new Response(null, { status: 500 })
      return new Response('ok')
    })
    await fetch('/api/ok')
    await fetch('/api/slow?token=secret')
    await fetch('/api/fail', { method: 'post' })
    await fetch('/api/gone').catch(() => 'gone')
    await fetch('/api/replay/abc/0', { method: 'POST' })
    await fetch('https://elsewhere.example/api/fail')
    // A beacon, sent to outlive the page, is not waited on.
    await fetch('/api/gone', { method: 'POST', keepalive: true }).catch(() => 'gone')
    // An unanswered one is a mark only once the page is still here a second later.
    await wait(NO_ANSWER_WAIT_MS + 100)
    // One cut off as the page is left: never.
    await fetch('/api/gone').catch(() => 'gone')
    window.dispatchEvent(new Event('pagehide'))
    await wait(NO_ANSWER_WAIT_MS + 100)
    collector.stop()
    assert.deepStrictEqual(
      marks.map(({ mark }) => (mark.k === 'request' ? `${mark.method} ${mark.path} ${mark.status} ${mark.ms >= 3000 ? 'slow' : 'quick'}` : mark.k)),
      ['GET /api/slow 200 slow', 'POST /api/fail 503 quick', 'GET /api/gone 0 quick'],
    )
  })

  it('marks rage on one spot, and a tap on what looks tappable that changed nothing, once a burst', async () => {
    document.body.innerHTML = `
      <button id="dead"><b>Pay</b><span>now</span></button>
      <button id="live">Next</button>
      <p id="text">Words</p>
      <div data-replay-mask><button id="mine">Kari Nordmann</button></div>`
    document.getElementById('live')?.addEventListener('click', () => {
      document.getElementById('text')?.append(' more')
    })
    const { marks, clock, collector, kinds } = collecting(async () => new Response('ok'))
    const element = (id: string) => document.getElementById(id) ?? assert.fail(id)
    tap(element('dead'), 100, 100)
    clock.now += 200
    tap(element('dead'), 102, 101)
    clock.now += 200
    tap(element('dead'), 101, 99)
    clock.now += 2_000
    tap(element('mine'), 10, 700)
    clock.now += 2_000
    tap(element('text'), 50, 500)
    await wait(1_200)
    // A tap that changed the page is not dead.
    tap(element('live'), 200, 300)
    await wait(1_200)
    collector.stop()
    assert.deepStrictEqual(kinds(), ['rage', 'dead', 'dead'])
    const dead = marks.map(({ mark }) => mark).filter((mark) => mark.k === 'dead')
    assert.deepStrictEqual(
      dead.map((mark) => [mark.tag, mark.text, mark.at]),
      [
        ['button', 'Pay now', AT],
        ['button', '', AT + 2_400],
      ],
    )
  }, 8_000)

  it('calls quick taps that change the page each time no rage, and a tap that saves or shares no dead one', async () => {
    document.body.innerHTML = `
      <button id="more">+</button><span id="count">1</span>
      <a id="save" href="/receipt.png" download>Save receipt</a>
      <button id="share">Share</button>`
    const element = (id: string) => document.getElementById(id) ?? assert.fail(id)
    element('more').addEventListener('click', () => {
      element('count').textContent = String(Number(element('count').textContent) + 1)
    })
    const sheet = { opened: 0 }
    Object.assign(navigator, { share: async () => void (sheet.opened += 1) })
    const { clock, collector, kinds } = collecting(async () => new Response('ok'))
    for (const x of [100, 101, 102, 101]) {
      tap(element('more'), x, 100)
      clock.now += 100
    }
    element('share').addEventListener('click', () => void navigator.share({ title: 'Receipt' }))
    clock.now += 2_000
    tap(element('share'), 300, 400)
    await wait(1_200)
    collector.stop()
    assert.deepStrictEqual(kinds(), [])
    assert.strictEqual(sheet.opened, 1)
    Reflect.deleteProperty(navigator, 'share')
  }, 8_000)

  it('reads a tapped control’s words apart, as they read, and no further than its first ones', () => {
    document.body.innerHTML = '<button id="plan"><b>Yearly</b><span>2 months free</span></button>'
    const plan = document.getElementById('plan') ?? assert.fail('plan')
    assert.strictEqual(plan.textContent, 'Yearly2 months free')
    assert.strictEqual(spaced_text(plan).replace(/\s+/g, ' ').trim(), 'Yearly 2 months free')
    document.body.innerHTML = `<div id="card">${'<p>word</p>'.repeat(500)}</div>`
    assert.ok(spaced_text(document.getElementById('card') ?? assert.fail('card'), 40).length < 60)
  })
})

/* ── Each recorder keeps them in its format ─────────────────────────────── */

describe('the marks recorder (tt1)', () => {
  it.effect('keeps them as its own kinds, and the summary in each chunk’s address', () =>
    Effect.gen(function* () {
      const sent: Array<{ readonly url: URL; readonly body: Uint8Array | null }> = []
      const client = Layer.succeed(
        HttpClient.HttpClient,
        HttpClient.make((request, url) =>
          Effect.sync(() => {
            sent.push({ url, body: request.body._tag === 'Uint8Array' ? request.body.body : null })
            return HttpClientResponse.fromWeb(request, new Response(null, { status: 204 }))
          }),
        ),
      )
      const state = { now: AT }
      const tab: TMarksTab = { window, document, now: () => state.now, path: () => '/book', beacon: () => false }
      const recording = yield* start_marks({ tab }).pipe(Effect.provide(Layer.mergeAll(sample_seams(), client)))
      state.now += 500
      say_step('opened')
      say_problem('the menu did not load')
      recording.flush(false)
      yield* Effect.promise(() => wait(30))
      recording.stop()
      const first = sent[0] ?? assert.fail('no chunk')
      const address = Schema.decodeUnknownSync(MarksAddress)(Object.fromEntries(first.url.searchParams))
      assert.deepStrictEqual(address.s?.story, { ...STORY_NONE, errors: 1, steps: ['opened'] })
      const text = yield* Effect.promise(() =>
        new Response(new Blob([new Uint8Array(first.body ?? [])]).stream().pipeThrough(new DecompressionStream('gzip'))).text(),
      )
      const events = events_of(JSON.parse(text))
      assert.deepStrictEqual(events.slice(0, 2).map((event) => event.k), ['start', 'page'])
      const story = story_of_marks(events)
      assert.deepStrictEqual(
        story.map((moment) => [moment.at, moment.mark.k]),
        [
          [500, 'step'],
          [500, 'error'],
        ],
      )
    }),
  )

  it('reads rage from the clicks themselves, as the tally does', () => {
    const click = (t: number, x: number) => ({ k: 'click' as const, t, x, y: 10, tag: 'button', text: '' })
    const story = story_of_marks([click(100, 10), click(300, 12), click(500, 11), click(2_000, 300)])
    assert.deepStrictEqual(story.map((moment) => [moment.at, moment.mark.k]), [[500, 'rage']])
  })
})

describe('the log recorder', () => {
  it.live('samples them beside the log as `Story`, and counts them on the head', () =>
    Effect.gen(function* () {
      const sent: Array<{ readonly head: string | undefined; readonly body: Uint8Array | null }> = []
      const client = Layer.succeed(
        HttpClient.HttpClient,
        HttpClient.make((request) =>
          Effect.sync(() => {
            sent.push({ head: request.headers[HEAD_HEADER], body: request.body._tag === 'Uint8Array' ? request.body.body : null })
            return HttpClientResponse.fromWeb(request, new Response(null, { status: 204 }))
          }),
        ),
      )
      const state = { now: AT }
      const tab: TTabWindow = { window, document, now: () => state.now, path: () => '/book' }
      yield* Effect.scoped(
        Effect.gen(function* () {
          const recording = yield* start_recording({ tab })
          state.now += 1_000
          say_step('opened')
          say_step('booked')
          yield* recording.flush(false)
        }),
      ).pipe(Effect.provide(Layer.mergeAll(sample_seams(), client)))
      const chunk = sent.find((each) => each.body !== null) ?? assert.fail('no chunk')
      const head = Schema.decodeUnknownSync(Schema.fromJsonString(ReplayHead))(chunk.head)
      assert.deepStrictEqual(head.story?.steps, ['opened', 'booked'])
      const text = yield* Effect.promise(() =>
        new Response(new Blob([new Uint8Array(chunk.body ?? [])]).stream().pipeThrough(new DecompressionStream('gzip'))).text(),
      )
      const read = Schema.decodeUnknownSync(LogChunkJson)(text)
      const story = story_of_log(visit_log_of([read]))
      assert.deepStrictEqual(story.map((moment) => [moment.at, moment.mark.k]), [
        [AT + 1_000, 'step'],
        [AT + 1_000, 'step'],
      ])
    }),
  )

  it('is read by a player that leaves out a side sample it does not know, never the chunk', () => {
    const chunk = {
      format: 'eui-log',
      wire: 1,
      build: 'b',
      frames: [],
      side: [
        { _tag: 'Press', at: AT, x: 1, y: 2 },
        { _tag: 'Hologram', at: AT },
        { _tag: 'Story', at: AT, mark: { k: 'rage', at: AT, x: 1, y: 2 } },
      ],
    }
    const read = log_chunk_of(chunk)
    assert.isTrue(read._tag === 'Some')
    if (read._tag === 'Some') assert.deepStrictEqual(read.value.side.map((item) => item._tag), ['Press', 'Story'])
    assert.strictEqual(log_chunk_of({ format: 'rrweb' })._tag, 'None')
  })
})

describe('the DOM player', () => {
  it('reads each story custom event onto the line, in ms from the first event', () => {
    const story = story_of_dom([
      { type: 4, timestamp: AT, data: { href: 'https://sample.test/book' } },
      { type: 5, timestamp: AT + 1_400, data: { tag: 'story', payload: { k: 'dead', at: AT + 400, x: 1, y: 2, tag: 'button', text: 'Pay' } } },
      { type: 5, timestamp: AT + 1_500, data: { tag: 'alive', payload: {} } },
      { type: 5, timestamp: AT + 1_600, data: { tag: 'story', payload: { k: 'nonsense' } } },
    ])
    assert.deepStrictEqual(story.map((moment) => [moment.at, moment.mark.k, moment.problem]), [[400, 'dead', true]])
  })
})

/* ── The store's list, filtered ─────────────────────────────────────────── */

describe('the list', () => {
  it.effect('filters by a visit’s story, newest first, reading on past what it leaves out', () =>
    Effect.gen(function* () {
      const replays = yield* Replays
      const head = (started: number, story?: TStorySummary) => ({
        started,
        last: started + 1,
        pages: ['/'],
        opened: 1,
        events: 1,
        bytes: 1,
        width: 390,
        height: 844,
        signed_in: false,
        referrer: '',
        format: 'rrweb' as const,
        ...(story === undefined ? {} : { story }),
        chunks: 1,
        browser: 'Chrome',
        device: 'phone' as const,
        country: 'TH',
      })
      const name = (started: number) => `${String(9_999_999_999_999 - started).padStart(13, '0')}-${'a'.repeat(31)}${started % 10}`
      const visits: ReadonlyArray<readonly [number, TStorySummary | undefined]> = [
        [1, undefined],
        [2, { ...STORY_NONE, steps: ['opened', 'booked'] }],
        [3, { ...STORY_NONE, steps: ['opened'], rage: 1 }],
        [4, { ...STORY_NONE, errors: 2 }],
        [5, { ...STORY_NONE, steps: ['opened', 'booked'] }],
      ]
      for (const [started, story] of visits)
        yield* replays.put({ name: name(started), seq: 0, body: new ArrayBuffer(1), head: head(started, story) })
      const filter = (word: string) => story_filter_of(word) ?? assert.fail(word)
      const booked = yield* replays.list(null, 50, filter('reached:booked'))
      assert.deepStrictEqual(booked.replays.map((row) => row.started), [5, 2])
      const problems = yield* replays.list(null, 1, filter('problem'))
      assert.deepStrictEqual(problems.replays.map((row) => row.started), [4])
      const more = yield* replays.list(problems.cursor, 1, filter('problem'))
      assert.deepStrictEqual(more.replays.map((row) => row.started), [3])
      const left = yield* replays.list(null, 50, filter('left:opened'))
      assert.deepStrictEqual(left.replays.map((row) => row.started), [3])
      const all = yield* replays.list(null, 50)
      assert.lengthOf(all.replays, 5)
    }).pipe(Effect.provide(Replays.layerTest(memory_bucket()))),
  )
})

describe('a problem said whole, and the phone it is drawn in', () => {
  it('says what each problem means, in the product’s words where it gives them', () => {
    const gone: TStoryMark = { k: 'request', at: AT, method: 'GET', path: '/api/pay/:key', status: 0, ms: 504 }
    assert.include(story_told(gone), 'GET /api/pay/:key, and no answer came back (0.5 s)')
    assert.include(story_told({ k: 'load', at: AT, path: '/', ms: 5_300 }), '5.3 s')
    assert.strictEqual(story_told({ k: 'step', at: AT, name: 'booked' }), '')
    const thai = { ...STORY_WORDS_EN, told: { rage: 'แตะซ้ำ' } }
    assert.strictEqual(story_told({ k: 'rage', at: AT, x: 1, y: 1 }, thai), 'แตะซ้ำ')
    assert.include(story_told({ k: 'dead', at: AT, x: 1, y: 1, tag: 'a', text: '' }, thai), 'nothing changed')
  })

  it('draws a phone’s visit in a phone, its sides beside it and nothing above or below', () => {
    const phone = { width: 402, height: 720 }
    assert.isTrue(is_phone(phone))
    assert.isFalse(is_phone({ width: 1280, height: 800 }))
    assert.strictEqual(shell_side({ width: 1280, height: 800 }), 0)
    assert.strictEqual(shell_side(phone), 14)
    // A wide room: the page as tall as the room, its phone's sides beside it.
    const wide = fitted(phone, { width: 740, height: 720 }, true)
    assert.strictEqual(wide.scale, 1)
    assert.strictEqual(wide.top, 0)
    // A narrow one: the page and its sides together as wide as the room.
    const narrow = fitted(phone, { width: 215, height: 720 }, true)
    assert.closeTo(narrow.scale, 0.5, 1e-9)
    assert.closeTo(narrow.left, 7, 1e-9)
    assert.closeTo(fitted(phone, { width: 201, height: 720 }, false).scale, 0.5, 1e-9)
  })
})
