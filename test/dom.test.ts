/**
 * The DOM format (v0.2.0): the DOM recorder in a happy-dom page — nothing
 * sent until a person's own touch, then gzipped chunks with the head, the
 * product's tags and cut; a closing page's last chunk as it is; a stop at 410
 * and when the product unshares — and the player's model: a chunk's bytes to
 * its events, the line, and what was kept back drawn as kept back.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, assert, beforeAll, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'

import { contacts_masked, masked_text } from '../src/domain/mask'
import { HEAD_HEADER, ReplayHead, tags_of } from '../src/domain/shape'
import {
  BAR,
  CENSORED,
  DOM_EVENT,
  censor_rules,
  censorer,
  chunk_events,
  events_in,
  latest_page_from,
  marks_of,
  unzipped,
  type TDomEvent,
} from '../src/player-dom'
import { DOM_VISIT_KEY, start_dom_recording, visit_for, visit_kept, type TDomOptions, type TDomVisit } from '../src/record-dom'
import { capture_dom } from '../src/record-dom/capture'
import { gzipped } from '../src/record-dom/tab'
import { ReplayMask, ReplayPages, ReplayShare, ReplayTags, type TShareNow } from '../src/seams'
import { SAMPLE_MASK, SAMPLE_RULES, sample_seams } from '../src/testing'
import { json, until, wait } from './recorders'

beforeAll(() => {
  GlobalRegistrator.register({ url: 'https://sample.test/events/oslo', width: 390, height: 844, settings: { disableIframePageLoading: false } })
})
afterAll(() => GlobalRegistrator.unregister())

const ID = 'd'.repeat(32)
/** Real time for what the page tells late: a mutation, a gzip. */
const a_moment = wait(30)
/** Until this many chunks were sent: how long a gzip takes is the machine's to say. */
const sends = (sent: ReadonlyArray<TSent>, count: number) => until(() => sent.length >= count)
const read = (body: RequestInit['body']) =>
  Predicate.isString(body) ? Effect.succeed(body) : unzipped(body instanceof ArrayBuffer ? new Uint8Array(body) : new Uint8Array(0))

type TSent = { readonly url: string; readonly init: RequestInit }

/** A page recorded with the sample's seams, sharing `share`'s visit; what it sent, and how the Worker answers. */
const recorded = (options: { readonly share: () => TShareNow; readonly answer?: () => number; readonly here?: () => string } & TDomOptions) => {
  const sent: Array<TSent> = []
  const listeners: Array<() => void> = []
  const seams = Layer.mergeAll(
    sample_seams(),
    ReplayPages.layer({ private: SAMPLE_RULES.private, here: options.here ?? (() => '/') }),
    Layer.succeed(ReplayShare, {
      now: options.share,
      heard: (then) => {
        listeners.push(then)
        return () => void listeners.splice(listeners.indexOf(then), 1)
      },
    }),
    Layer.succeed(ReplayMask, SAMPLE_MASK),
    Layer.succeed(ReplayTags, { now: () => ({ device: 'one-device', key: 'abcd1234' }) }),
  )
  const start = start_dom_recording({
    build: 'sample-dom',
    person: () => true,
    fetch: (url, init) => {
      sent.push({ url, init })
      return Promise.resolve(new Response(null, { status: options.answer?.() ?? 204 }))
    },
    ...options,
  }).pipe(Effect.provide(seams))
  return { start, sent, tell: () => Arr.forEach(listeners, (then) => then()) }
}

const page = (html: string) => {
  document.body.innerHTML = html
}
const touch = () => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))

describe('the DOM recorder', () => {
  it.live('holds the page until a person’s own touch, then sends it gzipped, its head and tags with it', () =>
    Effect.gen(function* () {
      sessionStorage.clear()
      page('<main><h1>Hello</h1><p>Write to a.reader@example.com or 081 234 5678</p><a href="/key/abcd1234">Your key</a><input value="typed by them"><div data-replay-block>secret part</div></main>')
      const now = yield* Clock.currentTimeMillis
      const { start, sent } = recorded({ share: () => ({ _tag: 'Shared', id: ID, started: now - 1_000 }) })
      const recording = yield* start
      yield* a_moment
      recording.flush(false)
      yield* a_moment
      assert.lengthOf(sent, 0, 'nothing before a person is seen')
      assert.isAbove(recording.pending(), 0)

      touch()
      yield* sends(sent, 1)
      assert.lengthOf(sent, 1)
      const [first] = sent
      assert.strictEqual(first?.url, `/api/replay/${ID}/0`)
      const headers = new Headers(first?.init.headers)
      assert.strictEqual(headers.get('content-type'), 'application/octet-stream')
      const head = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(ReplayHead))(headers.get(HEAD_HEADER))
      assert.strictEqual(head.format, 'rrweb')
      assert.strictEqual(head.build, 'sample-dom')
      assert.deepStrictEqual(head.tags, { device: 'one-device', key: 'abcd1234' })
      assert.deepStrictEqual(head.pages, ['/'])
      const text = yield* read(first?.init.body)
      const events = events_in(text)
      assert.isTrue(Arr.some(events, (event) => event.type === DOM_EVENT.FullSnapshot))
      assert.isTrue(Arr.some(events, (event) => event.type === DOM_EVENT.Meta))
      // What is never sent: an email, a phone number, what was typed, a key in a link, a left-out part.
      for (const never of ['a.reader@example.com', '081 234 5678', 'typed by them', 'abcd1234', 'secret part'])
        assert.notInclude(text, never)
      assert.include(text, 'Hello')
      assert.include(text, 'rr_width')
      yield* Effect.sync(() => sessionStorage.clear())
    }).pipe(Effect.scoped),
  )

  it.live('sends the rest of a big page as soon as it is read, before a chunk’s time is up', () =>
    Effect.gen(function* () {
      sessionStorage.clear()
      page(`<ul>${Arr.join(Arr.makeBy(900, (at) => `<li><b>${at}</b></li>`), '')}</ul>`)
      const started = yield* Clock.currentTimeMillis
      const { start, sent } = recorded({ share: () => ({ _tag: 'Shared', id: ID, started }) })
      yield* start
      touch()
      yield* sends(sent, 2)
      assert.lengthOf(sent, 2, 'the picture, then its rest')
      assert.isBelow((yield* Clock.currentTimeMillis) - started, 2_000)
      const [first, rest] = yield* Effect.forEach(sent, ({ init }) => read(init.body), { concurrency: 1 })
      assert.notInclude(first ?? '', '"899"')
      assert.include(rest ?? '', '"899"')
    }).pipe(Effect.scoped),
  )

  it.live('sends a closing page’s small last chunk as it is, and stops when the Worker says the visit is over', () =>
    Effect.gen(function* () {
      sessionStorage.clear()
      page('<p>One</p>')
      let status = 204
      const started = yield* Clock.currentTimeMillis
      const { start, sent } = recorded({ share: () => ({ _tag: 'Shared', id: ID, started }), answer: () => status })
      const recording = yield* start
      touch()
      yield* sends(sent, 1)
      const before = sent.length
      page('<p>Two</p>')
      yield* a_moment
      recording.flush(true)
      yield* sends(sent, before + 1)
      const last = sent.at(-1)
      assert.strictEqual(sent.length, before + 1)
      assert.strictEqual(new Headers(last?.init.headers).get('content-type'), 'application/json')
      assert.strictEqual(last?.init.keepalive, true)
      const body = last?.init.body
      if (typeof body !== 'string') assert.fail('the chunk goes as text')
      assert.include(body, 'Two')
      assert.strictEqual(last?.url, `/api/replay/${ID}/${before}`)

      status = 410
      page('<p>Three</p>')
      yield* a_moment
      recording.flush(false)
      yield* until(() => Option.isNone(recording.visit()))
      assert.isTrue(Option.isNone(recording.visit()), 'stopped at 410')
      page('<p>Four</p>')
      yield* a_moment
      const after = sent.length
      recording.flush(false)
      yield* a_moment
      assert.strictEqual(sent.length, after)
    }).pipe(Effect.scoped),
  )

  it.live('sends a closing page’s last chunk gzipped when it is small in letters but not in bytes', () =>
    Effect.gen(function* () {
      sessionStorage.clear()
      page('<p>One</p>')
      const started = yield* Clock.currentTimeMillis
      const { start, sent } = recorded({ share: () => ({ _tag: 'Shared', id: ID, started }), answer: () => 204 })
      const recording = yield* start
      touch()
      yield* sends(sent, 1)
      // Thai, three bytes a letter: under the letters' limit, over what a page going away may send.
      page(`<p>${'ก'.repeat(30_000)}</p>`)
      yield* a_moment
      recording.flush(true)
      yield* sends(sent, 2)
      const last = sent.at(-1)
      assert.strictEqual(new Headers(last?.init.headers).get('content-type'), 'application/octet-stream')
      const text = yield* read(last?.init.body)
      assert.include(text, 'กกกก')
    }).pipe(Effect.scoped),
  )

  it.live('drops what it holds when the product unshares, and begins again when it shares', () =>
    Effect.gen(function* () {
      sessionStorage.clear()
      page('<p>Shared</p>')
      const started = yield* Clock.currentTimeMillis
      let share: TShareNow = { _tag: 'Shared', id: ID, started }
      const { start, sent, tell } = recorded({ share: () => share })
      const recording = yield* start
      yield* a_moment
      share = { _tag: 'Off' }
      tell()
      touch()
      recording.flush(false)
      yield* a_moment
      assert.lengthOf(sent, 0)
      assert.isTrue(Option.isNone(recording.visit()))
      share = { _tag: 'Shared', id: 'e'.repeat(32), started }
      tell()
      assert.strictEqual(Option.map(recording.visit(), (visit) => visit.id).pipe(Option.getOrUndefined), 'e'.repeat(32))
    }).pipe(Effect.scoped),
  )

  it.live('never begins again, whatever the product says, a visit the Worker called over', () =>
    Effect.gen(function* () {
      sessionStorage.clear()
      page('<p>Shared</p>')
      const started = yield* Clock.currentTimeMillis
      let share: TShareNow = { _tag: 'Shared', id: ID, started }
      const { start, sent, tell } = recorded({ share: () => share, answer: () => 410 })
      const recording = yield* start
      touch()
      yield* until(() => sent.length === 1 && Option.isNone(recording.visit()))
      tell()
      assert.isTrue(Option.isNone(recording.visit()), 'the same visit is still over')
      yield* a_moment
      assert.lengthOf(sent, 1, 'and its page is not sent again')
      share = { _tag: 'Shared', id: 'e'.repeat(32), started }
      tell()
      assert.isTrue(Option.isSome(recording.visit()), 'another is another')
    }).pipe(Effect.scoped),
  )

  it.live('takes the visit up where another page left it, once back from the back-forward cache', () =>
    Effect.gen(function* () {
      sessionStorage.clear()
      page('<p>One</p>')
      const first = recorded({ share: () => ({ _tag: 'Own' }) })
      const one = yield* first.start
      touch()
      yield* sends(first.sent, 1)
      window.dispatchEvent(new Event('pagehide'))
      const back = () => window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
      const as_left = one.visit()
      back()
      assert.strictEqual(Option.getOrThrow(one.visit()), Option.getOrThrow(as_left), 'nothing else recorded meanwhile: it goes on')
      const second = recorded({ share: () => ({ _tag: 'Own' }) })
      yield* second.start.pipe(Effect.scoped)
      yield* sends(second.sent, 1)
      const before = first.sent.length
      back()
      page('<p>Back again</p>')
      yield* a_moment
      one.flush(false)
      yield* sends(first.sent, before + 1)
      const numbers = Arr.map([...first.sent, ...second.sent], ({ url }) => url)
      assert.strictEqual(new Set(numbers).size, numbers.length, Arr.join(numbers, ' '))
      const text = yield* read(first.sent[before]?.init.body)
      assert.isTrue(Arr.some(events_in(text), (event) => event.type === DOM_EVENT.FullSnapshot), 'with a picture of its own page')
    }).pipe(Effect.scoped),
  )

  it.live('records nothing of a private page a script turned to, and a new picture of the next', () =>
    Effect.gen(function* () {
      sessionStorage.clear()
      page('<p>Shop</p>')
      const at = { path: '/shop' }
      const { start, sent } = recorded({ share: () => ({ _tag: 'Own' }), here: () => at.path })
      const recording = yield* start
      touch()
      yield* sends(sent, 1)
      const turned = (path: string, html: string) => {
        at.path = path
        page(html)
        return a_moment
      }
      yield* turned('/account', '<p>What they owe</p>')
      yield* turned('/account/plan', '<p>What they pay</p>')
      assert.strictEqual(recording.pending(), 0)
      assert.isTrue(Option.isNone(recording.visit()), 'nothing is recorded there')
      window.dispatchEvent(new Event('pagehide'))
      yield* turned('/shop/shoes', '<p>Shoes</p>')
      recording.flush(false)
      // Its head names the page.
      yield* until(() => Arr.some(sent, ({ init }) => new Headers(init.headers).get(HEAD_HEADER)?.includes('/shop/shoes') ?? false))
      const texts = yield* Effect.forEach(sent, ({ init }) => read(init.body), { concurrency: 1 })
      const next = Arr.findFirst(texts, (text) => text.includes('Shoes')).pipe(Option.map(events_in), Option.getOrThrow)
      assert.isTrue(Arr.some(next, (event) => event.type === DOM_EVENT.FullSnapshot), 'the next, as it is')
      for (const never of ['/account', 'What they']) assert.notInclude(Arr.join(texts, ''), never)
    }).pipe(Effect.scoped),
  )

  it.live('says nowhere that a private page was opened, though a tap that led there is told as it opens', () =>
    Effect.gen(function* () {
      sessionStorage.clear()
      page('<a>Account</a>')
      const at = { path: '/shop' }
      const { start, sent } = recorded({ share: () => ({ _tag: 'Own' }), here: () => at.path })
      yield* start
      touch()
      yield* sends(sent, 1)
      document.querySelector('a')?.dispatchEvent(new PointerEvent('click', { bubbles: true, clientX: 1, clientY: 1 }))
      at.path = '/account/reset/a-key'
      page('<p>What they owe</p>')
      yield* sends(sent, 2)
      window.dispatchEvent(new Event('pagehide'))
      yield* a_moment
      for (const { init } of sent) assert.notInclude(new Headers(init.headers).get(HEAD_HEADER), 'account')
      const kept = sessionStorage.getItem(DOM_VISIT_KEY) ?? ''
      assert.include(kept, '/shop')
      assert.notInclude(kept, 'a-key')
    }).pipe(Effect.scoped),
  )

  it.live('leaves out what a private page put there until it is gone, though the address says the next page already', () =>
    Effect.gen(function* () {
      sessionStorage.clear()
      page('<header><b>Shop</b> <i>Sign in</i></header><main><h1>Shop</h1><img alt="A shoe" src="/shoe.png"></main>')
      const at = { path: '/shop' }
      const { start, sent } = recorded({ share: () => ({ _tag: 'Own' }), here: () => at.path })
      const recording = yield* start
      touch()
      yield* sends(sent, 1)
      const [heading, name, main, image] = Arr.map(['h1', 'i', 'main', 'img'], (selector) => document.querySelector(selector))
      const owed = document.createElement('section')
      owed.innerHTML = '<p>Owes 1,234,567</p><ul><li>Kari</li></ul>'
      // The router: the address, then the page, some of it in the parts that were there.
      at.path = '/account'
      heading?.firstChild?.replaceWith('Account of Kari')
      for (const text of name?.childNodes ?? []) text.nodeValue = 'Kari Nordmann'
      image?.setAttribute('src', '/codes/kari.png')
      image?.setAttribute('alt', 'The code of Kari')
      main?.append(owed)
      yield* a_moment
      owed.append(Object.assign(document.createElement('p'), { textContent: 'Paid by Kari' }))
      yield* a_moment
      // Away from it: the address says so first, and the page stands until the next has come.
      at.path = '/shop/shoes'
      document.body.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 5, clientY: 5 }))
      const bar = document.body.appendChild(Object.assign(document.createElement('div'), { textContent: 'Loading the shoes' }))
      yield* a_moment
      // The next, in the same parts, the private page's own among them.
      bar.remove()
      heading?.firstChild?.replaceWith('Shoes')
      image?.setAttribute('src', '/boot.png')
      image?.setAttribute('alt', 'A boot')
      owed.querySelector('p')?.remove()
      owed.append(Object.assign(document.createElement('p'), { textContent: 'Boots, brown' }))
      yield* a_moment
      const before = sent.length
      recording.flush(false)
      yield* sends(sent, before + 1)
      const chunks = yield* Effect.forEach(sent, ({ init }) => read(init.body), { concurrency: 1 })
      const texts = Arr.join(chunks, '')
      for (const never of ['Kari', 'kari', '1,234', '/account']) assert.notInclude(texts, never)
      for (const shown of ['Loading the shoes', 'Shoes', '/boot.png', 'A boot', 'Boots, brown', '**** ********']) assert.include(texts, shown)
    }).pipe(Effect.scoped),
  )

  it.live('goes on after a private page, though the product was heard from while it was open', () =>
    Effect.gen(function* () {
      sessionStorage.clear()
      page('<p>Shop</p>')
      const at = { path: '/shop' }
      const { start, sent, tell } = recorded({ share: () => ({ _tag: 'Own' }), here: () => at.path })
      const recording = yield* start
      touch()
      yield* sends(sent, 1)
      at.path = '/account'
      tell()
      assert.isTrue(Option.isNone(recording.visit()))
      page('<p>What they owe</p>')
      yield* a_moment
      at.path = '/shop/shoes'
      page('<p>Shoes</p>')
      yield* a_moment
      assert.isTrue(Option.isSome(recording.visit()))
      const before = sent.length
      recording.flush(false)
      yield* sends(sent, before + 1)
      const chunks = yield* Effect.forEach(sent, ({ init }) => read(init.body), { concurrency: 1 })
      const texts = Arr.join(chunks, '')
      assert.include(texts, 'Shoes')
      assert.notInclude(texts, 'What they owe')
    }).pipe(Effect.scoped),
  )

  it.live('records nothing on a browser the owner marked, nor on a private page', () =>
    Effect.gen(function* () {
      sessionStorage.clear()
      document.cookie = 'sample_replay=off; path=/'
      const marked = yield* recorded({ share: () => ({ _tag: 'Own' }) }).start
      assert.isTrue(Option.isNone(marked.visit()))
      document.cookie = 'sample_replay=; max-age=0; path=/'
      const own = yield* recorded({ share: () => ({ _tag: 'Own' }) }).start
      assert.isTrue(Option.isSome(own.visit()))
    }).pipe(Effect.scoped),
  )

  it('keeps a visit across pages, and begins another after half an hour, or past two hours', () => {
    const fresh = (id: string, started: number): TDomVisit => ({
      id,
      seq: 0,
      proved: false,
      head: { started, last: started, pages: [], opened: 0, events: 0, bytes: 0, width: 1, height: 1, signed_in: false, referrer: '', format: 'rrweb', build: '' },
    })
    const kept = Option.some({ ...fresh(ID, 1_000), seq: 4, proved: true })
    assert.strictEqual(Option.getOrUndefined(visit_for({ _tag: 'Shared', id: ID, started: 1_000 }, kept, 2_000, fresh))?.seq, 4)
    assert.strictEqual(Option.getOrUndefined(visit_for({ _tag: 'Shared', id: 'f'.repeat(32), started: 1_000 }, kept, 2_000, fresh))?.seq, 0)
    assert.isTrue(Option.isNone(visit_for({ _tag: 'Shared', id: 'not-an-id', started: 1_000 }, kept, 2_000, fresh)))
    assert.notStrictEqual(Option.getOrUndefined(visit_for({ _tag: 'Own' }, kept, 1_000 + 31 * 60_000, fresh))?.id, ID)
    assert.isTrue(Option.isNone(visit_for({ _tag: 'Shared', id: ID, started: 1_000 }, kept, 1_000 + 2 * 3_600_000 + 1, fresh)))
    // What the tab kept, read back only as the recorder wrote it.
    assert.isTrue(kept.pipe(Option.getOrThrow, json, visit_kept, Option.isSome))
    assert.isTrue(Option.isNone(visit_kept('{"id":"x","seq":1}')))
    assert.isTrue(Option.isNone(visit_kept('not json')))
  })
})

describe('the masks', () => {
  it('masks every email and phone number anywhere, and every letter of a personal part', () => {
    assert.strictEqual(contacts_masked('mail me@site.co.th now'), 'mail ************* now')
    assert.strictEqual(contacts_masked('call +66 81 234 5678'), 'call *** ** *** ****')
    assert.strictEqual(contacts_masked('a party of 12 on 2026-12-05'), 'a party of 12 on 2026-12-05')
    page('<p data-replay-mask><span>Somchai</span></p>')
    const span = document.querySelector('span')
    assert.strictEqual(masked_text('[data-replay-mask]')('Somchai', span), '*******')
  })

  it('keeps only tags a head may carry', () => {
    assert.deepStrictEqual(tags_of({ device: 'x', 'Bad Name': 'y', empty: '', lang: 'th' }), { device: 'x', lang: 'th' })
    assert.isUndefined(tags_of({}))
    const twelve = Record.fromIterableWith(Arr.range(1, 12), (at) => [`t${at}`, 'v'])
    assert.strictEqual(Record.size(tags_of(twelve) ?? {}), 8)
  })
})

describe('the DOM player’s model', () => {
  const T = 1_800_000_000_000
  const visit: ReadonlyArray<TDomEvent> = [
    { type: 4, timestamp: T, data: { href: 'https://sample.test/', width: 390, height: 844 } },
    {
      type: 2,
      timestamp: T + 1,
      data: {
        node: {
          type: 0,
          id: 1,
          childNodes: [
            { type: 2, id: 2, tagName: 'p', attributes: {}, childNodes: [{ type: 3, id: 3, textContent: 'Hi *****' }] },
            { type: 2, id: 4, tagName: 'section', attributes: { class: 'chat', rr_width: '300px', rr_height: '200px' }, childNodes: [] },
            { type: 2, id: 5, tagName: 'input', attributes: { value: '****' }, childNodes: [] },
          ],
        },
        initialOffset: { top: 0, left: 0 },
      },
    },
    { type: 3, timestamp: T + 500, data: { source: 2, type: 2, id: 2, x: 40, y: 80 } },
    { type: 3, timestamp: T + 600, data: { source: 0, adds: [], removes: [], texts: [{ id: 3, value: 'Bye ***' }], attributes: [{ id: 4, attributes: { class: 'chat open' } }] } },
    { type: 3, timestamp: T + 700, data: { source: 5, id: 5, text: '*****', isChecked: false } },
    { type: 4, timestamp: T + 2_000, data: { href: 'https://sample.test/next', width: 390, height: 844 } },
    { type: 2, timestamp: T + 2_001, data: { node: { type: 0, id: 1, childNodes: [] }, initialOffset: { top: 0, left: 0 } } },
  ]

  it.effect('reads a chunk gzipped or as it is, leaving out what is not an event', () =>
    Effect.gen(function* () {
      const text = json([...visit, { nothing: true }, 7])
      const zipped = yield* Effect.promise(() => gzipped(text))
      const from_zipped = yield* chunk_events(zipped)
      const as_it_is = yield* chunk_events(new TextEncoder().encode(text))
      assert.lengthOf(from_zipped, visit.length)
      assert.lengthOf(as_it_is, visit.length)
      assert.lengthOf(events_in('not json'), 0)
    }),
  )

  it('draws the line: each page and each tap, and where a live follow starts', () => {
    const marks = marks_of(visit)
    assert.deepStrictEqual(marks.pages, [
      { at: 0, href: 'https://sample.test/' },
      { at: 2_000, href: 'https://sample.test/next' },
    ])
    assert.deepStrictEqual(marks.taps, [{ at: 500, x: 40, y: 80 }])
    assert.strictEqual(latest_page_from(visit), 5)
  })

  it('draws what was kept back as kept back: a hatched panel, every masked letter a bar, a hidden part kept hidden', () => {
    const drawn = Arr.map(visit, censorer())
    const snapshot = json(drawn[1])
    assert.include(snapshot, `Hi ${BAR.repeat(5)}`)
    assert.include(snapshot, `"value":"${BAR.repeat(4)}"`)
    assert.include(snapshot, `"class":"chat ${CENSORED}"`)
    assert.include(snapshot, '"tagName":"div"')
    const changed = json(drawn[3])
    assert.include(changed, `Bye ${BAR.repeat(3)}`)
    assert.include(changed, `chat open ${CENSORED}`)
    assert.include(json(drawn[4]), BAR.repeat(5))
    // The recorded events stay as they came.
    assert.include(json(visit[1]), 'Hi *****')
    assert.include(Arr.join(censor_rules({ hidden: 'Hidden for privacy\nซ่อน' }), ''), 'Hidden for privacy \\A ซ่อน')
  })
})

describe('what the capture never sends (v0.6.0)', () => {
  /** What a mutation observer is told, told. */
  const tick = wait(0)
  /** A page captured with the sample's masks: what it sent, as text, and how to stop it. */
  const captured = (body: string) => {
    document.body.innerHTML = body
    const events: Array<TDomEvent> = []
    const capture = capture_dom({ emit: (event) => events.push(event), personal: '[data-replay-mask]', blocked: '[data-replay-block]', now: Date.now })
    return { said: () => json(events), events, stop: capture.stop }
  }

  it.live('leaves out a part that becomes left out, and everything put in it after', () =>
    Effect.gen(function* () {
      const page = captured('<div id="x" class="tip">hi</div>')
      const part = document.getElementById('x')
      part?.setAttribute('data-replay-block', '')
      part?.append(' Jane Doe')
      yield* tick
      part?.append(' Mali Sukjai')
      part?.setAttribute('title', 'Mali')
      yield* tick
      page.stop()
      assert.notInclude(page.said(), 'Jane')
      assert.notInclude(page.said(), 'Mali')
      // Sent again as its size: its old self removed, a panel added in its place.
      const mutation = Option.getOrUndefined(Arr.findFirst(page.events, (event) => json(event.data).includes('rr_width')))
      assert.isDefined(mutation)
      assert.include(json(mutation?.data), '"removes":[{')
    }),
  )

  it('refuses a selector it cannot read: nothing captured, never a page sent unmasked', () => {
    const events: Array<TDomEvent> = []
    const pairs: ReadonlyArray<readonly [string, string]> = [
      ['[data-replay-mask]', '[[nope'],
      ['[[nope', '[data-replay-block]'],
    ]
    for (const [personal, blocked] of pairs)
      assert.throws(() => capture_dom({ emit: (event) => events.push(event), personal, blocked, now: Date.now }))
    assert.lengthOf(events, 0)
  })

  it.live('says no option a page chose, nor a typed value a type change copies into the page', () =>
    Effect.gen(function* () {
      const page = captured('<select><option>Mr</option><option id="mrs" selected>Mrs</option></select><input id="f" type="text"><input id="b" type="submit" value="Book">')
      document.getElementById('mrs')?.setAttribute('selected', '')
      const field = document.getElementById('f') as HTMLInputElement
      field.value = 'Jane Doe'
      field.type = 'button'
      // What a browser does on that change: the value it held becomes the attribute.
      field.setAttribute('value', 'Jane Doe')
      yield* tick
      page.stop()
      assert.notInclude(page.said(), '"selected"')
      assert.notInclude(page.said(), 'Jane')
      assert.include(page.said(), '"value":"Book"', "a button's own words are the page's")
    }),
  )

  it.live('masks every letter of a personal part in its attributes too, and a contact link however it is written', () =>
    Effect.gen(function* () {
      const page = captured(
        '<div data-replay-mask data-tip="Jane Doe" aria-description="Jane"><span title="Jane" data-state="Jane">x</span></div>' +
          '<a href="mailto:jane%40example.com">write</a><a href="tel:+66%2081%20234%205678">call</a><a href="/menu">menu</a>',
      )
      document.querySelector('[data-tip]')?.setAttribute('data-tip', 'Jane again')
      yield* tick
      page.stop()
      for (const never of ['Jane', 'jane', '5678']) assert.notInclude(page.said(), never)
      assert.include(page.said(), 'mailto:')
      assert.include(page.said(), 'https://sample.test/menu', 'a page address stays whole')
    }),
  )
})
