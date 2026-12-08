/**
 * The DOM format (v0.2.0): the DOM recorder in a happy-dom page — nothing
 * sent until a person's own touch, then gzipped chunks with the head, the
 * product's tags and cut; a closing page's last chunk as it is; a stop at 410
 * and when the product unshares — and the player's model: a chunk's bytes to
 * its events, the line, and what was kept back drawn as kept back.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, assert, beforeAll, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'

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
import { start_dom_recording, visit_for, visit_kept, type TDomOptions, type TDomVisit } from '../src/record-dom'
import { capture_dom } from '../src/record-dom/capture'
import { ReplayMask, ReplayShare, ReplayTags, type TShareNow } from '../src/seams'
import { SAMPLE_MASK, sample_seams } from '../src/testing'
import * as Schema from 'effect/Schema'

beforeAll(() => {
  GlobalRegistrator.register({ url: 'https://sample.test/events/oslo', width: 390, height: 844, settings: { disableIframePageLoading: false } })
})
afterAll(() => GlobalRegistrator.unregister())

const ID = 'd'.repeat(32)
const wait = (ms = 30) => Effect.promise(() => new Promise((resolve) => setTimeout(resolve, ms)))
const gunzip = (body: unknown) =>
  Effect.promise(async () => {
    if (typeof body === 'string') return body
    const bytes = body instanceof ArrayBuffer ? new Uint8Array(body) : new Uint8Array(0)
    return Effect.runPromise(unzipped(bytes))
  })

type TSent = { readonly url: string; readonly init: RequestInit }

/** A page recorded with the sample's seams, sharing `share`'s visit; what it sent, and how the Worker answers. */
const recorded = (options: { readonly share: () => TShareNow; readonly answer?: () => number } & TDomOptions) => {
  const sent: Array<TSent> = []
  const listeners: Array<() => void> = []
  const seams = Layer.mergeAll(
    sample_seams(),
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
    fetch: async (url, init) => {
      sent.push({ url, init })
      return new Response(null, { status: options.answer?.() ?? 204 })
    },
    ...options,
  }).pipe(Effect.provide(seams))
  return { start, sent, tell: () => listeners.forEach((then) => then()) }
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
      const { start, sent } = recorded({ share: () => ({ _tag: 'Shared', id: ID, started: Date.now() - 1_000 }) })
      const recording = yield* start
      yield* wait()
      recording.flush(false)
      yield* wait()
      assert.lengthOf(sent, 0, 'nothing before a person is seen')
      assert.isAbove(recording.pending(), 0)

      touch()
      yield* wait()
      assert.lengthOf(sent, 1)
      const [first] = sent
      assert.strictEqual(first?.url, `/api/replay/${ID}/0`)
      const headers = new Headers(first?.init.headers)
      assert.strictEqual(headers.get('content-type'), 'application/octet-stream')
      const head = Schema.decodeUnknownSync(Schema.fromJsonString(ReplayHead))(headers.get(HEAD_HEADER))
      assert.strictEqual(head.format, 'rrweb')
      assert.strictEqual(head.build, 'sample-dom')
      assert.deepStrictEqual(head.tags, { device: 'one-device', key: 'abcd1234' })
      assert.deepStrictEqual(head.pages, ['/'])
      const text = yield* gunzip(first?.init.body)
      const events = events_in(text)
      assert.isTrue(events.some((event) => event.type === DOM_EVENT.FullSnapshot))
      assert.isTrue(events.some((event) => event.type === DOM_EVENT.Meta))
      // What is never sent: an email, a phone number, what was typed, a key in a link, a left-out part.
      for (const never of ['a.reader@example.com', '081 234 5678', 'typed by them', 'abcd1234', 'secret part'])
        assert.notInclude(text, never)
      assert.include(text, 'Hello')
      assert.include(text, 'rr_width')
      yield* Effect.sync(() => sessionStorage.clear())
    }).pipe(Effect.scoped),
  )

  it.live('sends a closing page’s small last chunk as it is, and stops when the Worker says the visit is over', () =>
    Effect.gen(function* () {
      sessionStorage.clear()
      page('<p>One</p>')
      let status = 204
      const { start, sent } = recorded({ share: () => ({ _tag: 'Shared', id: ID, started: Date.now() }), answer: () => status })
      const recording = yield* start
      touch()
      yield* wait()
      const before = sent.length
      page('<p>Two</p>')
      yield* wait()
      recording.flush(true)
      yield* wait()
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
      yield* wait()
      recording.flush(false)
      yield* wait()
      assert.isTrue(Option.isNone(recording.visit()), 'stopped at 410')
      page('<p>Four</p>')
      yield* wait()
      const after = sent.length
      recording.flush(false)
      yield* wait()
      assert.strictEqual(sent.length, after)
    }).pipe(Effect.scoped),
  )

  it.live('sends a closing page’s last chunk gzipped when it is small in letters but not in bytes', () =>
    Effect.gen(function* () {
      sessionStorage.clear()
      page('<p>One</p>')
      const { start, sent } = recorded({ share: () => ({ _tag: 'Shared', id: ID, started: Date.now() }), answer: () => 204 })
      const recording = yield* start
      touch()
      yield* wait()
      // Thai, three bytes a letter: under the letters' limit, over what a page going away may send.
      page(`<p>${'ก'.repeat(30_000)}</p>`)
      yield* wait()
      recording.flush(true)
      yield* wait()
      const last = sent.at(-1)
      assert.strictEqual(new Headers(last?.init.headers).get('content-type'), 'application/octet-stream')
      const text = yield* gunzip(last?.init.body)
      assert.include(text, 'กกกก')
    }).pipe(Effect.scoped),
  )

  it.live('drops what it holds when the product unshares, and begins again when it shares', () =>
    Effect.gen(function* () {
      sessionStorage.clear()
      page('<p>Shared</p>')
      let share: TShareNow = { _tag: 'Shared', id: ID, started: Date.now() }
      const { start, sent, tell } = recorded({ share: () => share })
      const recording = yield* start
      yield* wait()
      share = { _tag: 'Off' }
      tell()
      touch()
      recording.flush(false)
      yield* wait()
      assert.lengthOf(sent, 0)
      assert.isTrue(Option.isNone(recording.visit()))
      share = { _tag: 'Shared', id: 'e'.repeat(32), started: Date.now() }
      tell()
      assert.strictEqual(Option.map(recording.visit(), (visit) => visit.id).pipe(Option.getOrUndefined), 'e'.repeat(32))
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
    assert.isTrue(Option.isSome(visit_kept(JSON.stringify(Option.getOrThrow(kept)))))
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
    assert.lengthOf(Object.keys(tags_of(Object.fromEntries(Array.from({ length: 12 }, (_, at) => [`t${at}`, 'v']))) ?? {}), 8)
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
      const json = JSON.stringify([...visit, { nothing: true }, 7])
      const zipped = yield* Effect.promise(() => new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())
      assert.lengthOf(yield* chunk_events(zipped), visit.length)
      assert.lengthOf(yield* chunk_events(new TextEncoder().encode(json)), visit.length)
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
    const drawn = visit.map(censorer())
    const snapshot = JSON.stringify(drawn[1])
    assert.include(snapshot, `Hi ${BAR.repeat(5)}`)
    assert.include(snapshot, `"value":"${BAR.repeat(4)}"`)
    assert.include(snapshot, `"class":"chat ${CENSORED}"`)
    assert.include(snapshot, '"tagName":"div"')
    const changed = JSON.stringify(drawn[3])
    assert.include(changed, `Bye ${BAR.repeat(3)}`)
    assert.include(changed, `chat open ${CENSORED}`)
    assert.include(JSON.stringify(drawn[4]), BAR.repeat(5))
    // The recorded events stay as they came.
    assert.include(JSON.stringify(visit[1]), 'Hi *****')
    assert.include(censor_rules({ hidden: 'Hidden for privacy\nซ่อน' }).join(''), 'Hidden for privacy \\A ซ่อน')
  })
})

describe('what the capture never sends (v0.6.0)', () => {
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
  /** A page captured with the sample's masks: what it sent, as text, and how to stop it. */
  const captured = (body: string) => {
    document.body.innerHTML = body
    const events: Array<TDomEvent> = []
    const capture = capture_dom({ emit: (event) => events.push(event), personal: '[data-replay-mask]', blocked: '[data-replay-block]', now: Date.now })
    return { said: () => JSON.stringify(events), events, stop: capture.stop }
  }

  it('leaves out a part that becomes left out, and everything put in it after', async () => {
    const page = captured('<div id="x" class="tip">hi</div>')
    const part = document.getElementById('x')
    part?.setAttribute('data-replay-block', '')
    part?.append(' Jane Doe')
    await tick()
    part?.append(' Mali Sukjai')
    part?.setAttribute('title', 'Mali')
    await tick()
    page.stop()
    assert.notInclude(page.said(), 'Jane')
    assert.notInclude(page.said(), 'Mali')
    // Sent again as its size: its old self removed, a panel added in its place.
    const mutation = page.events.find((event) => JSON.stringify(event.data).includes('rr_width'))
    assert.isDefined(mutation)
    assert.include(JSON.stringify(mutation?.data), '"removes":[{')
  })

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

  it('says no option a page chose, nor a typed value a type change copies into the page', async () => {
    const page = captured('<select><option>Mr</option><option id="mrs" selected>Mrs</option></select><input id="f" type="text"><input id="b" type="submit" value="Book">')
    document.getElementById('mrs')?.setAttribute('selected', '')
    const field = document.getElementById('f') as HTMLInputElement
    field.value = 'Jane Doe'
    field.type = 'button'
    // What a browser does on that change: the value it held becomes the attribute.
    field.setAttribute('value', 'Jane Doe')
    await tick()
    page.stop()
    assert.notInclude(page.said(), '"selected"')
    assert.notInclude(page.said(), 'Jane')
    assert.include(page.said(), '"value":"Book"', "a button's own words are the page's")
  })

  it('masks every letter of a personal part in its attributes too, and a contact link however it is written', async () => {
    const page = captured(
      '<div data-replay-mask data-tip="Jane Doe" aria-description="Jane"><span title="Jane" data-state="Jane">x</span></div>' +
        '<a href="mailto:jane%40example.com">write</a><a href="tel:+66%2081%20234%205678">call</a><a href="/menu">menu</a>',
    )
    document.querySelector('[data-tip]')?.setAttribute('data-tip', 'Jane again')
    await tick()
    page.stop()
    for (const never of ['Jane', 'jane', '5678']) assert.notInclude(page.said(), never)
    assert.include(page.said(), 'mailto:')
    assert.include(page.said(), 'https://sample.test/menu', 'a page address stays whole')
  })
})
