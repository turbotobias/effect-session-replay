/**
 * The marks recorder (`tt1`), in a happy-dom tab through a fake Worker: what
 * a chunk's address and events say, what is never in them (what was typed, a
 * field's value, what the product marks), the product's chat as marks, a
 * closing page's last chunk by beacon, a visit carried to the next page, and
 * a private page recording nothing.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, afterEach, assert, beforeAll, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { MARKS_FORMAT, MarksAddress, events_of, type TMarkEvent, type TMarkOf } from '../src/marks'
import { ErrorReplayMarksSend, MARKS_VISIT_KEY, MarksVisit, start_marks, type TMarksTab } from '../src/record-marks'
import { ReplayMarksBlocks, ReplayMarksTags } from '../src/seams'
import { sample_seams } from '../src/testing'
import { fake_worker, gunzip, json, kept_log, until, wait } from './recorders'

/** A chunk as it came: posted, gzipped, or by beacon, as it is. */
type TSent = { readonly url: URL; readonly body: Uint8Array | string }

const decode_address = Schema.decodeUnknownEffect(MarksAddress)
const address_of = (chunk: TSent) => decode_address(Record.fromEntries(chunk.url.searchParams))
const decode_visit = Schema.decodeUnknownEffect(Schema.fromJsonString(MarksVisit))
const decode_json = Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))

/** What a chunk says: its address, read as the Worker reads it, and its events. */
const read = Effect.fnUntraced(function* (chunk: TSent | undefined) {
  if (chunk === undefined) return assert.fail('no chunk')
  const text = Str.isString(chunk.body) ? chunk.body : yield* gunzip(chunk.body)
  const address = yield* address_of(chunk)
  const events = yield* decode_json(text)
  return { address, events: events_of(events), text }
})

/** The tab as the recorder reads it: happy-dom's window, a clock and a path the test moves, the beacons it was given. */
const tab_of = (path = '/en/me') => {
  const beacons: Array<TSent> = []
  const state = { now: 1_000_000, path }
  const tab: TMarksTab = {
    window,
    document,
    now: () => state.now,
    path: () => state.path,
    beacon: (url, body) => {
      void body.text().then((text) => beacons.push({ url: new URL(url, location.origin), body: text }))
      return true
    },
  }
  return { state, tab, beacons }
}

/** The sample's seams, with a chat and words of its own: what a product like turbotobias gives. */
const seams = (wrote: { value: boolean }, unnamed = '[data-replay-block]') =>
  Layer.mergeAll(
    sample_seams(),
    Layer.succeed(ReplayMarksBlocks, { unnamed, chat: { within: '[data-chat]', opened: 'chat-open' } }),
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
    const fake = fake_worker()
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
      const { state, tab } = tab_of()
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
      const kinds = Arr.map(events, (event) => event.k)
      assert.deepStrictEqual(kinds.slice(0, 2), ['start', 'page'])
      assert.include(kinds, 'chat')
      assert.include(kinds, 'link')
      const clicks = Arr.filter(events, (event): event is TMarkOf<'click'> => event.k === 'click')
      assert.deepStrictEqual(
        Arr.map(clicks, (each) => [each.tag, each.text]),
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
    const fake = fake_worker()
    const wrote = { value: false }
    return Effect.gen(function* () {
      document.body.innerHTML = `
        <p id="page">Plans from 750 baht a month</p>
        <div data-replay-block><span id="secret">kari.nordmann@example.test</span></div>
        <div data-chat><p id="said">Call me on 0812345678</p></div>`
      const { tab } = tab_of()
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
      const copies = Arr.filter(events, (event): event is TMarkOf<'copy'> => event.k === 'copy')
      assert.deepStrictEqual(
        Arr.map(copies, (each) => each.text),
        ['Plans from 750 baht a month', undefined, undefined],
      )
      assert.notInclude(text, 'nordmann')
      assert.notInclude(text, '0812345678')
      recording.stop()
    }).pipe(Effect.provide(fake.layer))
  })

  it.effect('says once that they wrote in the chat, and sends a closing page’s last chunk by beacon', () => {
    const fake = fake_worker()
    const wrote = { value: false }
    return Effect.gen(function* () {
      const { state, tab, beacons } = tab_of()
      const recording = yield* start_marks({ tab }).pipe(Effect.provide(seams(wrote)))
      state.now += 1_000
      wrote.value = true
      yield* wait(5_100)
      state.now += 1_000
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }))
      window.dispatchEvent(new Event('pagehide'))
      yield* until(() => beacons.length > 0)
      assert.isAtLeast(beacons.length, 1)
      const chunks = yield* Effect.forEach([...fake.sent, ...beacons], read, { concurrency: 1 })
      const all: ReadonlyArray<TMarkEvent> = Arr.flatMap(chunks, ({ events }) => events)
      assert.lengthOf(
        Arr.filter(all, (event) => event.k === 'wrote'),
        1,
      )
      recording.stop()
    }).pipe(Effect.provide(fake.layer))
  }, 10_000)

  it.effect('carries the visit to the next page, and records nothing on a private one', () => {
    const fake = fake_worker()
    const wrote = { value: false }
    return Effect.gen(function* () {
      const first = tab_of()
      const one = yield* start_marks({ tab: first.tab }).pipe(Effect.provide(seams(wrote)))
      one.flush(false)
      one.stop()
      // A page load later: the stop above was the page going, so the tab's visit is written as stopped; a page
      // that loads after a visit that only went quiet takes it up.
      const kept = yield* decode_visit(sessionStorage.getItem(MARKS_VISIT_KEY))
      sessionStorage.setItem(MARKS_VISIT_KEY, json({ ...kept, stopped: false }))
      const second = tab_of('/en/work')
      second.state.now += 60_000
      const two = yield* start_marks({ tab: second.tab }).pipe(Effect.provide(seams(wrote)))
      assert.strictEqual(two.id(), one.id())
      // The first page's own send may still be landing: wait for the second page's chunk itself.
      const second_chunk = () => Option.getOrUndefined(Arr.findFirst(fake.sent, ({ url }) => url.searchParams.get('seq') === '2'))
      two.flush(false)
      yield* until(() => second_chunk() !== undefined)
      const last = yield* read(second_chunk())
      assert.strictEqual(last.address.seq, 2)
      assert.deepStrictEqual(Str.split(last.address.paths, ','), ['/en/me', '/en/work'])
      assert.isUndefined(last.address.e)
      two.stop()

      const hidden = tab_of('/console/replays')
      const none = yield* start_marks({ tab: hidden.tab, visit_key: 'other' }).pipe(Effect.provide(seams(wrote)))
      assert.isNull(none.id())
    }).pipe(Effect.provide(fake.layer))
  })

  it.effect('says no path of a private page a script turned to, though they left it and came back', () => {
    const fake = fake_worker()
    return Effect.gen(function* () {
      const { state, tab } = tab_of('/en/me')
      const recording = yield* start_marks({ tab }).pipe(Effect.provide(seams({ value: false })))
      state.path = '/console/replays'
      window.dispatchEvent(new Event('pagehide'))
      state.now += 1_000
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
      state.path = '/en/work'
      window.dispatchEvent(new PointerEvent('pointerdown', { clientX: 7, clientY: 8 }))
      recording.flush(false)
      yield* until(() => fake.sent.length >= 1)
      for (const { url } of fake.sent) assert.notInclude(url.search, 'console')
      assert.notInclude(sessionStorage.getItem(MARKS_VISIT_KEY) ?? '', 'console')
      recording.stop()
    }).pipe(Effect.provide(fake.layer))
  })

  it.effect('says where the pointer came to rest before it stops', () => {
    const fake = fake_worker()
    return Effect.gen(function* () {
      const { state, tab, beacons } = tab_of()
      const recording = yield* start_marks({ tab }).pipe(Effect.provide(seams({ value: false })))
      const moved = (x: number) => window.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', clientX: x, clientY: 5 }))
      // How far down they got is said once, and settles the pointer: said here, before it moves.
      window.dispatchEvent(new Event('pagehide'))
      moved(10)
      state.now += 20
      moved(20)
      state.now += 900
      recording.stop()
      yield* until(() => beacons.length > 1)
      const { events } = yield* read(beacons[1])
      assert.deepStrictEqual(Arr.flatMap(events, (event) => (event.k === 'move' ? [event.x] : [])), [10, 20])
    }).pipe(Effect.provide(fake.layer))
  })

  it.effect('says neither the words nor the link of what names nothing, clicked or inside what was', () => {
    const fake = fake_worker()
    return Effect.gen(function* () {
      document.body.innerHTML = `<p data-replay-block><a id="theirs" href="https://kari.example/kari-nordmann">Kari Nordmann</a></p>
        <a id="ours" href="https://maps.example/oslo">Map for <span data-replay-block>Kari</span></a>
        <button id="call">Call <b data-replay-block>Kari</b> back</button>`
      const { tab } = tab_of()
      const recording = yield* start_marks({ tab }).pipe(Effect.provide(seams({ value: false })))
      for (const id of ['theirs', 'ours', 'call']) click(document.getElementById(id) ?? assert.fail(id), 30, 40)
      recording.flush(false)
      yield* until(() => fake.sent.length > 0)
      const { events, text } = yield* read(fake.sent[0])
      assert.notInclude(text, 'Kari')
      assert.notInclude(text, 'kari')
      assert.deepStrictEqual(
        Arr.flatMap(events, (event) => (event.k === 'click' ? [event.text] : event.k === 'link' ? [event.href, event.text] : [])),
        ['', 'Map for', 'https://maps.example/oslo', 'Map for', 'Call back'],
      )
      recording.stop()
    }).pipe(Effect.provide(fake.layer))
  })

  it.effect('keeps a click where the product marks nothing: an empty selector is no selector', () => {
    const fake = fake_worker()
    return Effect.gen(function* () {
      document.body.innerHTML = '<button id="buy">Buy it</button><input id="email" value="kari" />'
      const { tab } = tab_of()
      const recording = yield* start_marks({ tab }).pipe(Effect.provide(seams({ value: false }, '')))
      click(document.getElementById('buy') ?? assert.fail('no button'), 30, 40)
      click(document.getElementById('email') ?? assert.fail('no field'), 31, 41)
      recording.flush(false)
      yield* until(() => fake.sent.length > 0)
      const { events } = yield* read(fake.sent[0])
      const clicks = Arr.filter(events, (event): event is TMarkOf<'click'> => event.k === 'click')
      assert.deepStrictEqual(
        Arr.map(clicks, (each) => each.text),
        ['Buy it', ''],
      )
      recording.stop()
    }).pipe(Effect.provide(fake.layer))
  })

  it.effect('says which chunk the Worker refused, and what it answered', () => {
    const fake = fake_worker(() => 503)
    const log = kept_log()
    return Effect.gen(function* () {
      const { tab } = tab_of()
      const recording = yield* start_marks({ tab }).pipe(Effect.provide(seams({ value: false })))
      recording.flush(false)
      yield* until(() => log.said.length > 0)
      const [, error] = log.said
      assert.instanceOf(error, ErrorReplayMarksSend)
      assert.deepInclude(error, { reason: 'refused', status: 503, seq: 0, visit: recording.id() ?? '' })
      recording.stop()
    }).pipe(Effect.provide(Layer.merge(fake.layer, log.layer)))
  })
})
