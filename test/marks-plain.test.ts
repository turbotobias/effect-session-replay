/**
 * What a page with no Effect runs of the marks recorder: the visit its tab kept, read back with no
 * Schema exactly as its Schema reads it (`src/record-marks/kept.ts`), and `record_marks()` itself
 * (`src/browser/marks.ts`): the gate, a chunk posted, a closing page's by beacon, and what stops it.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, afterEach, assert, beforeAll, describe, it, vi } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'

import { record_marks } from '../src/browser'
import { MarkEvent, MarksAddress } from '../src/marks'
import { MARKS_VISIT_KEY, MarksVisit } from '../src/record-marks'
import { marks_visit_in, marks_visit_read } from '../src/record-marks/kept'
import { RecordMarksOptions } from '../src/record-marks/shapes'
import { gunzip, json, until, wait, wired as parsed } from './recorders'

const decode_visit = Schema.decodeUnknownOption(MarksVisit)
const decode_events = Schema.decodeEffect(MarkEvent.pipe(Schema.Array, Schema.fromJsonString))
const decode_address = Schema.decodeUnknownEffect(MarksAddress)

/** A value none of the visit's fields is, or only by chance. */
const Odd = Schema.Union([
  Schema.Null,
  Schema.String,
  Schema.Int,
  Schema.Finite,
  Schema.Boolean,
  Schema.Array(Schema.Union([Schema.Null, Schema.Int, Schema.String])),
  Schema.Struct({ path: Schema.String }),
])
const Field = Schema.Literals(['id', 'seq', 'startedAt', 'at', 'paths', 'tally', 'chattedBefore', 'openedChat', 'wrote', 'stopped'])
const Counted = Schema.Literals([
  'last',
  'lastActive',
  'clicks',
  'rage',
  'activeMs',
  'copies',
  'hidden',
  'mouse',
  'touch',
  'chat',
  'recent',
  'pages',
  'moments',
  'leftFor',
])

describe('the visit a tab kept, read with no Schema', () => {
  it.prop('reads every visit the Schema does, as it does', [MarksVisit], ([visit]) => {
    const kept = json(visit)
    const decoded = decode_visit(parsed(kept)).pipe(Option.getOrThrow, json, parsed)
    assert.deepStrictEqual(parsed(json(marks_visit_read(kept))), decoded)
  })
  it.prop('and turns away what the Schema does, whichever field is odd', [MarksVisit, Field, Odd], ([visit, field, odd]) => {
    const kept = parsed(json({ ...visit, [field]: odd }))
    assert.strictEqual(marks_visit_in(kept) !== undefined, Option.isSome(decode_visit(kept)), json(kept))
  })
  it.prop('and whichever part of the count is', [MarksVisit, Counted, Odd], ([visit, field, odd]) => {
    const kept = parsed(json({ ...visit, tally: { ...visit.tally, [field]: odd } }))
    assert.strictEqual(marks_visit_in(kept) !== undefined, Option.isSome(decode_visit(kept)), json(kept))
  })
  it('is none for nothing, for what is not JSON, and for what is not a visit', () => {
    assert.isUndefined(marks_visit_read(null))
    assert.isUndefined(marks_visit_read('{'))
    assert.isUndefined(marks_visit_read('null'))
    assert.isUndefined(marks_visit_read('[]'))
  })
})

describe('record_marks(), on a page with no Effect', () => {
  beforeAll(() => {
    GlobalRegistrator.register({ url: 'https://sample.test/plans', width: 390, height: 844 })
  })
  afterAll(() => GlobalRegistrator.unregister())
  afterEach(() => {
    sessionStorage.clear()
    vi.restoreAllMocks()
    document.cookie = 'rp_marks=; max-age=0; path=/'
  })
  /** What the page sent: posted, or by beacon. */
  const sending = (status = 204) => {
    const posted: Array<{ readonly url: string; readonly body: Uint8Array }> = []
    const beacons: Array<{ readonly url: string; readonly body: Promise<string> }> = []
    vi.spyOn(window, 'fetch').mockImplementation((input, init) => {
      const body = init?.body
      posted.push({ url: input instanceof Request ? input.url : `${input}`, body: body instanceof ArrayBuffer ? new Uint8Array(body) : new Uint8Array(0) })
      return Promise.resolve(new Response(null, { status }))
    })
    const beacon = (url: string, body: Blob) => {
      beacons.push({ url, body: body.text() })
      return true
    }
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true })
    return { posted, beacons }
  }
  const begun = until(() => sessionStorage.getItem(MARKS_VISIT_KEY) !== null)
  const address_of = (url: string) => decode_address(Record.fromEntries(new URL(url, location.origin).searchParams))

  it.live('fetches nothing for a tab the gate turns away', () =>
    Effect.gen(function* () {
      const { posted, beacons } = sending()
      // happy-dom says so in its user agent: a machine.
      record_marks()()
      document.cookie = 'rp_marks=off; path=/'
      record_marks({ cookie: 'rp_marks' })()
      document.cookie = 'rp_marks=probe; path=/'
      record_marks({ cookie: 'rp_marks', private: /^\/plans/ })()
      yield* wait(300)
      assert.isNull(sessionStorage.getItem(MARKS_VISIT_KEY))
      assert.lengthOf([...posted, ...beacons], 0)
    }),
  )

  it.live('marks what they did, sends it as the page goes, and what is posted reads as a chunk', () =>
    Effect.gen(function* () {
      const { posted, beacons } = sending()
      document.cookie = 'rp_marks=probe; path=/'
      document.body.innerHTML = '<button id="buy">Buy it</button><div class="chat"><button id="said">Hello</button></div>'
      const stop = record_marks({
        cookie: 'rp_marks',
        endpoint: '/door',
        language: () => 'nb',
        chat: { within: '.chat', opened: 'chat-open' },
        here: () => '/plans/:key',
      })
      yield* begun
      document.getElementById('buy')?.click()
      document.getElementById('said')?.click()
      window.dispatchEvent(new Event('pagehide'))
      assert.lengthOf(beacons, 1, 'gone before the event is over')
      const [first] = beacons
      const address = yield* address_of(first?.url ?? '')
      const events = yield* Effect.promise(() => first?.body ?? Promise.resolve('[]')).pipe(Effect.flatMap(decode_events))
      assert.match(first?.url ?? '', /^\/door\/replays\?/)
      assert.strictEqual(address.lang, 'nb')
      assert.strictEqual(address.paths, '/plans/:key')
      const kinds = Arr.map(events, (event) => event.k)
      assert.deepStrictEqual(kinds.slice(0, 2), ['start', 'page'])
      assert.include(kinds, 'chat')
      assert.lengthOf(Arr.filter(kinds, (kind) => kind === 'click'), 1)
      // A browser that will not take a beacon: posted, gzipped, and stopped for good.
      Object.defineProperty(navigator, 'sendBeacon', { value: () => assert.fail('a policy refuses it'), configurable: true })
      document.getElementById('buy')?.click()
      stop()
      yield* until(() => posted.length > 0)
      const second = yield* gunzip(posted[0]?.body ?? new Uint8Array(0)).pipe(Effect.flatMap(decode_events))
      assert.include(
        Arr.map(second, (event) => event.k),
        'click',
      )
      document.getElementById('buy')?.click()
      window.dispatchEvent(new Event('pagehide'))
      yield* wait(20)
      assert.lengthOf(posted, 1)
      assert.lengthOf(beacons, 1)
    }),
  )

  it.live('says a chunk the server refused, and stopped before it began records nothing', () =>
    Effect.gen(function* () {
      const { posted } = sending(403)
      Object.defineProperty(navigator, 'sendBeacon', { value: () => false, configurable: true })
      const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
      document.cookie = 'rp_marks=probe; path=/'
      record_marks({ cookie: 'rp_marks' })()
      yield* wait(300)
      assert.isNull(sessionStorage.getItem(MARKS_VISIT_KEY))
      const stop = record_marks({ cookie: 'rp_marks', visit_key: 'mine' })
      yield* until(() => sessionStorage.getItem('mine') !== null)
      stop()
      yield* until(() => warned.mock.calls.length > 0)
      assert.lengthOf(posted, 1)
      const [said, why] = warned.mock.calls[0] ?? []
      assert.strictEqual(said, 'replay: a chunk was refused')
      assert.propertyVal(why, 'status', 403)
    }),
  )

  it('reads its options as a Schema: a function where it asks for one', () => {
    const is = Schema.is(RecordMarksOptions)
    assert.isTrue(is({}))
    assert.isTrue(is({ endpoint: '/api', private: /^\/a/, wrote: () => true, language: () => 'en', cut: (path: string) => path, chat: null }))
    assert.isFalse(is({ endpoint: 'api' }))
    assert.isFalse(is({ language: 'en' }))
  })
})
