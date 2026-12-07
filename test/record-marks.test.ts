/**
 * The marks recorder (`tt1`), in a happy-dom tab through a fake Worker: what
 * a chunk's address and events say, what is never in them (what was typed, a
 * field's value, what the product marks), the product's chat as marks, a
 * closing page's last chunk by beacon, a visit carried to the next page, and
 * a private page recording nothing.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, afterEach, assert, beforeAll, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import { HttpClient, HttpClientResponse } from 'effect/http'

import { MARKS_FORMAT, MarksAddress, events_of, type TMarkEvent } from '../src/marks'
import { MARKS_VISIT_KEY, start_marks, type TMarksTab } from '../src/record-marks'
import { ReplayMarksBlocks, ReplayMarksTags } from '../src/seams'
import { sample_seams } from '../src/testing'

type TSent = { readonly url: URL; readonly body: Uint8Array | null; readonly beacon: boolean; readonly text?: string }

/** The Worker, faked: every chunk kept, sent or beaconed. */
const worker = () => {
  const sent: Array<TSent> = []
  const layer = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request, url) =>
      Effect.sync(() => {
        sent.push({ url, body: request.body._tag === 'Uint8Array' ? request.body.body : null, beacon: false })
        return HttpClientResponse.fromWeb(request, new Response(null, { status: 204 }))
      }),
    ),
  )
  return { sent, layer }
}

const gunzip = (body: Uint8Array | null) =>
  Effect.promise(() =>
    new Response(new Blob([new Uint8Array(body ?? [])]).stream().pipeThrough(new DecompressionStream('gzip'))).text(),
  )

const decode_address = Schema.decodeUnknownSync(MarksAddress)

/** What a chunk says: its address, read as the Worker reads it, and its events. */
const read = (chunk: TSent | undefined) =>
  Effect.gen(function* () {
    if (chunk === undefined) return assert.fail('no chunk')
    const text = chunk.text ?? (yield* gunzip(chunk.body))
    return { address: decode_address(Object.fromEntries(chunk.url.searchParams)), events: events_of(JSON.parse(text)), text }
  })

const wait = (ms: number) => Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, ms)))

/**
 * Until `done`, or two seconds: a flush gzips off the test's clock, and under a
 * loaded machine 20 ms was not always enough (a release once failed on it).
 */
const until = (done: () => boolean) =>
  Effect.promise(async () => {
    for (let waited = 0; !done() && waited < 2_000; waited += 5) await new Promise<void>((resolve) => setTimeout(resolve, 5))
  })

/** The tab as the recorder reads it: happy-dom's window, a clock and a path the test moves, a beacon it keeps. */
const tab_of = (sent: Array<TSent>, path = '/en/me') => {
  const state = { now: 1_000_000, path }
  const tab: TMarksTab = {
    window,
    document,
    now: () => state.now,
    path: () => state.path,
    beacon: (url, body) => {
      void body.text().then((text) => sent.push({ url: new URL(url, location.origin), body: null, beacon: true, text }))
      return true
    },
  }
  return { state, tab }
}

/** The sample's seams, with a chat and words of its own: what a product like turbotobias gives. */
const seams = (wrote: { value: boolean }) =>
  Layer.mergeAll(
    sample_seams(),
    Layer.succeed(ReplayMarksBlocks, { unnamed: '[data-replay-block]', chat: { within: '[data-chat]', opened: 'chat-open' } }),
    Layer.succeed(ReplayMarksTags, { language: () => 'nb', wrote: () => wrote.value }),
  )

const click = (element: Element, x: number, y: number) =>
  element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y }))

beforeAll(() => {
  GlobalRegistrator.register({ url: 'https://sample.test/en/me', width: 390, height: 844 })
})
afterAll(() => GlobalRegistrator.unregister())
afterEach(() => {
  sessionStorage.clear()
  document.body.innerHTML = ''
})

describe('the marks recorder', () => {
  it.effect('sends a chunk that says what the reader did, and nothing they typed', () => {
    const fake = worker()
    const wrote = { value: false }
    return Effect.gen(function* () {
      document.title = 'Me'
      document.body.innerHTML = `
        <button id="buy">Buy it</button>
        <input id="email" value="kari.nordmann@example.test" />
        <div data-replay-block><span id="secret">Kari Nordmann</span></div>
        <div data-chat><button id="bubble">Chat</button></div>
        <a id="out" href="https://example.com/a">Example</a>`
      // A link followed would take happy-dom's window away with it.
      document.getElementById('out')?.addEventListener('click', (event) => event.preventDefault())
      const { state, tab } = tab_of(fake.sent)
      const recording = yield* start_marks({ tab }).pipe(Effect.provide(seams(wrote)))
      state.now += 100
      window.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', clientX: 10, clientY: 20 }))
      state.now += 200
      click(document.getElementById('buy') ?? assert.fail('no button'), 30, 40)
      click(document.getElementById('email') ?? assert.fail('no field'), 31, 41)
      click(document.getElementById('secret') ?? assert.fail('no block'), 32, 42)
      click(document.getElementById('bubble') ?? assert.fail('no chat'), 300, 800)
      click(document.getElementById('out') ?? assert.fail('no link'), 50, 60)
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }))
      wrote.value = true
      recording.flush(false)
      yield* until(() => fake.sent.length >= 1)
      yield* wait(20)

      assert.lengthOf(fake.sent, 1)
      const { address, events, text } = yield* read(fake.sent[0])
      assert.strictEqual(fake.sent[0]?.url.pathname, '/api/replays')
      assert.strictEqual(address.id, recording.id())
      assert.strictEqual(address.seq, 0)
      assert.strictEqual(address.f, MARKS_FORMAT)
      assert.strictEqual(address.lang, 'nb')
      assert.strictEqual(address.e?.chatted_before, false)
      assert.strictEqual(address.e?.landing, '/en/me')
      assert.deepStrictEqual(address.s?.clicks, 4)
      assert.notInclude(text, 'kari.nordmann')
      assert.notInclude(text, 'Nordmann')
      const kinds = events.map((event) => event.k)
      assert.deepStrictEqual(kinds.slice(0, 2), ['start', 'page'])
      assert.include(kinds, 'chat')
      assert.include(kinds, 'link')
      const clicks = events.filter((event): event is Extract<TMarkEvent, { k: 'click' }> => event.k === 'click')
      assert.deepStrictEqual(
        clicks.map((each) => [each.tag, each.text]),
        [
          ['button', 'Buy it'],
          ['input', ''],
          ['span', ''],
          ['a', 'Example'],
        ],
      )
      recording.stop()
    }).pipe(Effect.provide(fake.layer))
  })

  it.effect('keeps what was copied from the page, never from a field, a marked part or the chat', () => {
    const fake = worker()
    const wrote = { value: false }
    return Effect.gen(function* () {
      document.body.innerHTML = `
        <p id="page">Plans from 750 baht a month</p>
        <div data-replay-block><span id="secret">kari.nordmann@example.test</span></div>
        <div data-chat><p id="said">Call me on 0812345678</p></div>`
      const { tab } = tab_of(fake.sent)
      const recording = yield* start_marks({ tab }).pipe(Effect.provide(seams(wrote)))
      const copy = (id: string) => {
        const range = document.createRange()
        range.selectNodeContents(document.getElementById(id) ?? assert.fail(`no ${id}`))
        const selection = window.getSelection() ?? assert.fail('no selection')
        selection.removeAllRanges()
        selection.addRange(range)
        window.dispatchEvent(new Event('copy'))
      }
      copy('page')
      copy('secret')
      copy('said')
      recording.flush(false)
      yield* until(() => fake.sent.length >= 1)
      const { events, text } = yield* read(fake.sent[0])
      const copies = events.filter((event): event is Extract<TMarkEvent, { k: 'copy' }> => event.k === 'copy')
      assert.deepStrictEqual(
        copies.map((each) => each.text),
        ['Plans from 750 baht a month', undefined, undefined],
      )
      assert.notInclude(text, 'nordmann')
      assert.notInclude(text, '0812345678')
      recording.stop()
    }).pipe(Effect.provide(fake.layer))
  })

  it.effect('says once that they wrote in the chat, and sends a closing page’s last chunk by beacon', () => {
    const fake = worker()
    const wrote = { value: false }
    return Effect.gen(function* () {
      const { state, tab } = tab_of(fake.sent)
      const recording = yield* start_marks({ tab }).pipe(Effect.provide(seams(wrote)))
      state.now += 1_000
      wrote.value = true
      yield* wait(5_100)
      state.now += 1_000
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }))
      window.dispatchEvent(new Event('pagehide'))
      yield* until(() => fake.sent.some((each) => each.beacon))
      const beaconed = fake.sent.filter((each) => each.beacon)
      assert.isAtLeast(beaconed.length, 1)
      const all: Array<TMarkEvent> = []
      for (const chunk of fake.sent) all.push(...(yield* read(chunk)).events)
      assert.lengthOf(
        all.filter((event) => event.k === 'wrote'),
        1,
      )
      recording.stop()
    }).pipe(Effect.provide(fake.layer))
  }, 10_000)

  it.effect('carries the visit to the next page, and records nothing on a private one', () => {
    const fake = worker()
    const wrote = { value: false }
    return Effect.gen(function* () {
      const first = tab_of(fake.sent)
      const one = yield* start_marks({ tab: first.tab }).pipe(Effect.provide(seams(wrote)))
      one.flush(false)
      one.stop()
      // A page load later: the stop above was the page going, so the tab's visit is written as stopped; a page
      // that loads after a visit that only went quiet takes it up.
      const kept = JSON.parse(sessionStorage.getItem(MARKS_VISIT_KEY) ?? '{}')
      sessionStorage.setItem(MARKS_VISIT_KEY, JSON.stringify({ ...kept, stopped: false }))
      const second = tab_of(fake.sent, '/en/work')
      second.state.now += 60_000
      const two = yield* start_marks({ tab: second.tab }).pipe(Effect.provide(seams(wrote)))
      assert.strictEqual(two.id(), one.id())
      // The first page's own send may still be landing: wait for the second page's chunk itself.
      const second_chunk = () => fake.sent.find((chunk) => decode_address(Object.fromEntries(chunk.url.searchParams)).seq === 2)
      two.flush(false)
      yield* until(() => second_chunk() !== undefined)
      const last = yield* read(second_chunk())
      assert.strictEqual(last.address.seq, 2)
      assert.deepStrictEqual(last.address.paths.split(','), ['/en/me', '/en/work'])
      assert.isUndefined(last.address.e)
      two.stop()

      const hidden = tab_of(fake.sent, '/console/replays')
      const none = yield* start_marks({ tab: hidden.tab, visit_key: 'other' }).pipe(Effect.provide(seams(wrote)))
      assert.isNull(none.id())
    }).pipe(Effect.provide(fake.layer))
  })
})
