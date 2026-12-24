/**
 * The recorder: who is recorded at all, the message log and the stream beside
 * it as a tab sends them, what is never sent, and the owner's tab stopping
 * itself — through the sample product's seams (`src/testing`).
 *
 *   - **the gate** — the rules the first load reads before it mounts: the
 *     owner's browser, machines, a reader who asked not to be followed, a tab
 *     that cannot, a private page;
 *   - **a chunk** — a page mounted with the recorder's log in a happy-dom
 *     document, pressed and typed into, sent through a fake Worker: its head,
 *     its gzip, its frames read back through `MessageLog.Wire` and played to
 *     the same Model by `Story.fromLog`, what was typed never in it;
 *   - **the stream** — a mouse's place at its rate (a finger's never), presses,
 *     the window's size, the scroll;
 *   - **a private page** — nothing kept while the tab is on one;
 *   - **the owner** — told by the product's sign-in (`ReplayIdentity`), the
 *     browser marked and what was sent deleted, nothing sent after.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, afterEach, assert, beforeAll, describe, it } from '@effect/vitest'
import { MessageLog, UiSchema } from '@effect/ui'
import { BrowserHost, Html } from '@effect/ui/html'
import { Story } from '@effect/ui/testing'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Record from 'effect/Record'
import * as Redacted from 'effect/Redacted'
import * as Schema from 'effect/Schema'

import { not_recorded, type TTab } from '../src/gate'
import {
  filled,
  LogChunkJson,
  stand_ins,
  STAND_IN,
  type TLogChunk,
  type TSide,
} from '../src/domain/log'
import {
  opened,
  start_recording as start_with,
  type TTabWindow,
  type TVisit,
  visit_at,
  VISIT_KEY,
} from '../src/record'
import { HEAD_HEADER, LOG_FORMAT, ReplayHead, ReplayId, VISIT_GAP_MS } from '../src/domain/shape'
import { ReplayIdentity } from '../src/seams'
import { SAMPLE_RULES, sample_seams } from '../src/testing'
import { SAME, held_none, marked, size_past, trimmed } from '../src/domain/trim'
import { fake_worker, gunzip, wait } from './recorders'

/** The recorder as the sample product starts it. */
const start_recording = (tab: TTabWindow) => start_with({ tab, build: 'sample-build' }).pipe(Effect.provide(sample_seams()))

/* ── The gate ────────────────────────────────────────────────────────────── */

const READER: TTab = {
  cookie: 'pace_locale=en',
  agent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  brands: undefined,
  automated: false,
  asked_not: false,
  able: true,
  path: '/races/norway',
}

describe('who is recorded (the gate)', () => {
  it('records a reader on a public page', () => assert.isNull(not_recorded(READER, SAMPLE_RULES)))

  it('never records the owner’s browser', () =>
    assert.strictEqual(not_recorded({ ...READER, cookie: 'a=1; sample_replay=off' }, SAMPLE_RULES), 'owner'))

  it('records a browser the owner chose on, as any reader’s', () =>
    assert.isNull(not_recorded({ ...READER, cookie: 'sample_replay=on' }, SAMPLE_RULES)))

  it('never records a machine: automation, a crawler, Lighthouse in either of its guises', () => {
    assert.strictEqual(not_recorded({ ...READER, automated: true }, SAMPLE_RULES), 'machine')
    for (const agent of [
      'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0 Safari/537.36',
      'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
      'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome-Lighthouse',
    ])
      assert.strictEqual(not_recorded({ ...READER, agent }, SAMPLE_RULES), 'machine', agent)
    // PageSpeed's desktop: every Mac's Chrome, its brands told by the tool.
    assert.strictEqual(
      not_recorded({ ...READER, brands: ['Chromium', 'Google Chrome'] }, SAMPLE_RULES),
      'machine',
    )
    assert.isNull(not_recorded({ ...READER, brands: ['Chromium', 'Google Chrome', 'Not)A;Brand'] }, SAMPLE_RULES))
  })

  it('never records a reader who asked not to be followed (GPC, DNT)', () =>
    assert.strictEqual(not_recorded({ ...READER, asked_not: true }, SAMPLE_RULES), 'asked'))

  it('never records a tab that cannot gzip or keep its visit', () =>
    assert.strictEqual(not_recorded({ ...READER, able: false }, SAMPLE_RULES), 'unable'))

  it('never records a tab that opens on a private page', () => {
    for (const path of ['/console', '/console/replays/x', '/account', '/account/plan'])
      assert.strictEqual(not_recorded({ ...READER, path }, SAMPLE_RULES), 'private', path)
    for (const path of ['/', '/races', '/accounts', '/consoles', '/oslo/marathon'])
      assert.isFalse(SAMPLE_RULES.private.test(path), path)
  })
})

/* ── The visit and the log, as plain values ──────────────────────────────── */

const visit_of = (started: number, format?: typeof LOG_FORMAT): TVisit => ({
  id: ReplayId.make('0123456789abcdef0123456789abcdef'),
  seq: 3,
  head: ReplayHead.make({
    started,
    last: started,
    pages: ['/'],
    opened: 1,
    events: 0,
    bytes: 0,
    width: 390,
    height: 844,
    signed_in: false,
    referrer: '',
    ...(format === undefined ? {} : { format }),
  }),
})

describe('a visit', () => {
  const fresh = visit_of(9_000_000, LOG_FORMAT)

  it('goes on in the tab within half an hour, and starts again after', () => {
    const kept = visit_of(1_000_000, LOG_FORMAT)
    assert.strictEqual(
      visit_at(Option.some(kept), 1_000_000 + VISIT_GAP_MS - 1, () => fresh),
      kept,
    )
    assert.strictEqual(
      visit_at(Option.some(kept), 1_000_000 + VISIT_GAP_MS, () => fresh),
      fresh,
    )
    assert.strictEqual(
      visit_at(Option.none(), 0, () => fresh),
      fresh,
    )
  })

  it('starts again where the tab kept one in rrweb’s format: a replay is in one format', () =>
    assert.strictEqual(
      visit_at(Option.some(visit_of(1_000_000)), 1_000_001, () => fresh),
      fresh,
    ))

  it('names each page opened once, and counts it', () => {
    const once = opened(fresh, '/oslo/marathon')
    assert.deepStrictEqual(once.head.pages, ['/', '/oslo/marathon'])
    assert.strictEqual(once.head.opened, 2)
    assert.strictEqual(opened(once, '/oslo/marathon'), once)
  })
})

describe('an entry, trimmed before it is encoded', () => {
  const results = { opening: 'a large value' }
  const props = { races: ['a', 'b'] }
  const update = (instance: number, queries: unknown) => ({ _tag: 'Update', instance, queries })

  it('sends an instance’s query results again only when they are a new value', () => {
    const held = held_none()
    assert.strictEqual(trimmed(held, update(1, results))[0].queries, results)
    assert.isUndefined(trimmed(held, update(1, results))[0].queries)
    assert.strictEqual(trimmed(held, update(2, results))[0].queries, results)
    trimmed(held, { _tag: 'Unmounted', instance: 1 })
    assert.strictEqual(trimmed(held, update(1, results))[0].queries, results)
    // A mount always carries them: it is where a player starts from.
    assert.strictEqual(
      trimmed(held, { _tag: 'Mounted', instance: 1, queries: results })[0].queries,
      results,
    )
  })

  it('says an update’s props are the same when they are the props the instance was given', () => {
    const held = held_none()
    const mounted = trimmed(held, { _tag: 'Mounted', instance: 3, props })
    assert.strictEqual(mounted[0].props, props)
    assert.deepStrictEqual(mounted[1], {})
    const [kept, marks] = trimmed(held, { _tag: 'Update', instance: 3, props })
    assert.isUndefined(kept.props)
    assert.deepStrictEqual(marks, { props: SAME })
    const moved = { races: ['c'] }
    assert.strictEqual(
      trimmed(held, { _tag: 'PropsChanged', instance: 3, props: moved })[0].props,
      moved,
    )
    assert.deepStrictEqual(trimmed(held, { _tag: 'Update', instance: 3, props: moved })[1], {
      props: SAME,
    })
  })

  it('sends a value past the most as the size it had reached, never encoding it', () => {
    const big = { races: Array.from({ length: 500 }, (_, at) => `race ${at}`) }
    const [kept, marks] = trimmed(
      held_none(),
      { _tag: 'Mounted', instance: 1, props: big, model: big },
      1_000,
    )
    assert.isUndefined(kept.props)
    assert.isUndefined(kept.model)
    assert.isAbove(
      marks.props === undefined || !('~truncated' in marks.props) ? 0 : marks.props['~truncated'],
      1_000,
    )
    const frame = marked({ _tag: 'Mounted', props: null, model: null }, marks)
    assert.deepStrictEqual(Record.keys(frame.props ?? {}), ['~truncated'])
    assert.deepStrictEqual(Record.keys(frame.model ?? {}), ['~truncated'])
  })

  it('cuts a mount’s args where an update says them', () => {
    const args = { lines: Array.from({ length: 500 }, (_, at) => at) }
    const [kept, marks] = trimmed(
      held_none(),
      { _tag: 'Update', instance: 1, source: { _tag: 'Mount', name: 'Map', args } },
      1_000,
    )
    assert.isUndefined(Reflect.get(kept.source, 'args'))
    assert.strictEqual(kept.source.name, 'Map')
    const frame = marked(
      { _tag: 'Update', source: { _tag: 'Mount', name: 'Map', args: null } },
      marks,
    )
    assert.deepStrictEqual(Record.keys(Reflect.get(frame.source, 'args') ?? {}), ['~truncated'])
  })

  it('is read whole again: a `~same` is the props its instance last had', () => {
    const given = { races: ['a'] }
    const frames = filled([
      { _tag: 'Mounted', instance: 4, props: given },
      { _tag: 'Update', instance: 4, props: SAME },
      { _tag: 'Unmounted', instance: 4 },
      { _tag: 'Update', instance: 4, props: SAME },
    ])
    assert.strictEqual(Reflect.get(Object(frames[1]), 'props'), given)
    assert.deepStrictEqual(Reflect.get(Object(frames[3]), 'props'), SAME)
  })

  it('counts a value only until it passes the most, and a value that holds itself stops', () => {
    assert.isNull(size_past({ a: [1, 'two', null] }, 100))
    const loop: Record<string, unknown> = {}
    loop['self'] = loop
    assert.isAbove(size_past(loop, 500) ?? 0, 500)
  })
})

describe('a redacted value, for a player', () => {
  it('is drawn as a stand-in, and nothing else is touched', () =>
    assert.deepStrictEqual(
      stand_ins({
        a: { '~redacted': true },
        b: [{ '~redacted': true }, 1],
        c: { '~truncated': 9 },
      }),
      { a: STAND_IN, b: [STAND_IN, 1], c: { '~truncated': 9 } },
    ))
})

/* ── A page, recorded ────────────────────────────────────────────────────── */

const ProbeMessage = UiSchema.TaggedEnum({
  Counted: {},
  Typed: { value: Schema.Redacted(Schema.String) },
})

/** A page with a count and a field whose words are redacted, as the plan's form is. */
const Probe = Html.component({
  name: 'ReplayProbe',
  props: Schema.Struct({}),
  model: Schema.Struct({ count: Schema.Int, words: Schema.Redacted(Schema.String) }),
  message: ProbeMessage,
}).make({
  init: () => ({ count: 0, words: Redacted.make('') }),
  update: ($, message) =>
    ProbeMessage.match(message, {
      Counted: () => $.evolve({ count: (count) => count + 1 }),
      Typed: ({ value }) => $.evolve({ words: value }),
    }),
  view: (h, model) =>
    h.div.children(
      h.button
        .attrs({ id: 'count', type: 'button' })
        .on('click', ProbeMessage.Counted())
        .children(String(model.count)),
      h.input
        .attr('id', 'words')
        .on('input', ({ value }) => ProbeMessage.Typed({ value: Redacted.make(value) })),
    ),
})

/** An address a test types into a field: nothing a log may carry. */
const TYPED = 'kari.nordmann@example.test'

/** The Worker, faked, and the chunks among what it was sent. */
const worker_for = () => {
  const { sent, layer } = fake_worker()
  const chunks = () => Arr.filter(sent, ({ url }) => /^\/api\/replay\/[0-9a-f]{32}\/\d+$/.test(url.pathname))
  return { sent, chunks, layer }
}

const decode_chunk = Schema.decodeUnknownEffect(LogChunkJson)
const decode_frame = Schema.decodeUnknownOption(MessageLog.Wire)
const read_frame = Schema.decodeUnknownEffect(MessageLog.Wire)
const decode_head = Schema.decodeUnknownEffect(Schema.fromJsonString(ReplayHead))

/** A chunk's frames, each read through the Wire: one that does not read is left out. */
const frames_of = (chunk: TLogChunk) =>
  Arr.flatMap(chunk.frames, (frame) => Option.toArray(decode_frame(frame)))

const settle = wait(20)

/** The tab as the recorder reads it: happy-dom's window, a clock and a path the test moves. */
const tab_of = () => {
  const state = { now: 1_000_000, path: '/oslo/marathon' }
  const tab: TTabWindow = { window, document, now: () => state.now, path: () => state.path }
  return { state, tab }
}

/** A box on the page, for a mount. */
const box = Effect.acquireRelease(
  Effect.sync(() => document.body.appendChild(document.createElement('div'))),
  (container) => Effect.sync(() => container.remove()),
)

const find = (container: Element, selector: string): HTMLElement => {
  const found = container.querySelector(selector)
  return found instanceof HTMLElement ? found : assert.fail(`nothing at ${selector}`)
}

/** The probe mounted with the recording's log, as the client mounts a page with it (`recorded`). */
const probe_mounted = (recording: {
  readonly log: MessageLog.MessageLog
  readonly told: (owner: boolean) => void
}) =>
  Effect.gen(function* () {
    const container = yield* box
    yield* BrowserHost.mountEffect(Probe, {}, container, { head: false }).pipe(
      Effect.provideService(MessageLog.MessageLog, recording.log),
      Effect.provideService(ReplayIdentity, { told: recording.told }),
    )
    yield* settle
    return container
  })

const type_into = (field: HTMLElement, value: string) => {
  if (field instanceof HTMLInputElement) field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

const pointer = (kind: string, type: string, x: number, y: number) =>
  window.dispatchEvent(new PointerEvent(type, { pointerType: kind, clientX: x, clientY: y }))

beforeAll(() => {
  GlobalRegistrator.register({ url: 'https://sample.test/oslo/marathon', width: 390, height: 844 })
})
afterAll(() => GlobalRegistrator.unregister())
afterEach(() => {
  document.cookie = 'sample_replay=; Max-Age=0; Path=/'
  sessionStorage.clear()
})

describe('a chunk', () => {
  it.live('carries the log and the stream, gzipped, under a head that says its format', () => {
    const worker = worker_for()
    return Effect.gen(function* () {
      const { state, tab } = tab_of()
      const recording = yield* start_recording(tab)
      const page = yield* probe_mounted(recording)
      find(page, '#count').click()
      yield* settle
      find(page, '#count').click()
      type_into(find(page, '#words'), TYPED)
      yield* settle
      // A mouse's moves at its rate, a finger's never; a press, whatever pressed; the size.
      state.now += 1_000
      pointer('mouse', 'pointermove', 10, 20)
      state.now += 40
      pointer('mouse', 'pointermove', 11, 21)
      state.now += 100
      pointer('mouse', 'pointermove', 12, 22)
      pointer('touch', 'pointermove', 50, 50)
      pointer('touch', 'pointerdown', 60, 70)
      window.dispatchEvent(new Event('resize'))
      yield* wait(300)
      yield* recording.flush(false)

      const chunks = worker.chunks()
      assert.lengthOf(chunks, 1)
      const [chunk] = chunks
      assert.match(chunk?.url.pathname ?? '', /\/0$/)
      const head = yield* decode_head(chunk?.headers[HEAD_HEADER])
      assert.strictEqual(head.format, LOG_FORMAT)
      assert.isString(head.build)
      assert.deepStrictEqual(head.pages, ['/oslo/marathon'])

      const text = yield* gunzip(chunk?.body ?? new Uint8Array(0))
      assert.notInclude(text, TYPED)
      assert.notInclude(text, 'nordmann')
      const read = yield* decode_chunk(text)
      assert.strictEqual(read.wire, MessageLog.wireVersion)
      const frames = frames_of(read)
      assert.strictEqual(frames.length, read.frames.length, 'every frame reads as the Wire')
      const updates = Arr.filter(frames, (frame) => frame._tag === 'Update')
      const tag_of = (value: unknown): unknown => Reflect.get(Object(value), '_tag')
      assert.deepStrictEqual(
        Arr.map(updates, (frame) => tag_of(frame.message)),
        ['Counted', 'Counted', 'Typed'],
      )
      // What was typed is the placeholder, in the message and in the Model after it.
      const typed = updates[2]
      assert.deepStrictEqual(Reflect.get(Object(typed?.message), 'value'), { '~redacted': true })
      // The Model says only what moved: the words, not the count.
      assert.deepStrictEqual(typed?.model, { '~moved': { words: { '~redacted': true } } })

      // A player's way: the state after each press, from the frames alone, the words stood in.
      const played = yield* Effect.forEach(filled(frames), (frame) => read_frame(stand_ins(frame)), { concurrency: 1 })
      const replayed = Story.fromLog(Probe, played)
      assert.strictEqual(replayed.model.count, 2)
      assert.strictEqual(Redacted.value(replayed.model.words), STAND_IN)
      assert.isUndefined(replayed.divergence)

      const kinds = (tag: TSide['_tag']) => Arr.filter(read.side, (item) => item._tag === tag)
      assert.lengthOf(kinds('Page'), 1)
      assert.deepStrictEqual(
        Arr.flatMap(read.side, (item) => (item._tag === 'Pointer' ? [[item.x, item.y]] : [])),
        [
          [10, 20],
          [12, 22],
        ],
      )
      assert.deepStrictEqual(
        Arr.flatMap(read.side, (item) => (item._tag === 'Press' ? [[item.x, item.y]] : [])),
        [[60, 70]],
      )
      assert.lengthOf(kinds('Viewport'), 2, 'as the visit starts, and once after the resize')
      assert.lengthOf(kinds('Scroll'), 1)
      // Sent, the next chunk is numbered after it, and nothing is sent of nothing.
      yield* recording.flush(false)
      assert.lengthOf(worker.chunks(), 1)
      find(page, '#count').click()
      yield* settle
      yield* recording.flush(false)
      assert.match(worker.chunks()[1]?.url.pathname ?? '', /\/1$/)
    }).pipe(Effect.scoped, Effect.provide(worker.layer))
  })

  it.live('says a tap stays in the window only on what stays there: what is sticky, once it is stuck', () => {
    const worker = worker_for()
    return Effect.gen(function* () {
      const recording = yield* start_recording(tab_of().tab)
      const held = yield* box
      const button = held.appendChild(document.createElement('button'))
      const tapped = (style: string, top: number) => {
        held.style.cssText = style
        held.getBoundingClientRect = () => new DOMRect(0, top, 390, 50)
        button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: 5, clientY: top + 5 }))
      }
      tapped('position: sticky; top: 0px', 500)
      tapped('position: sticky; top: 0px', 0)
      tapped('position: sticky; bottom: 0px', window.innerHeight - 50)
      tapped('position: fixed; top: 60px', 60)
      tapped('position: static', 0)
      yield* recording.flush(false)
      const text = yield* gunzip(worker.chunks()[0]?.body ?? new Uint8Array(0))
      const read = yield* decode_chunk(text)
      assert.deepStrictEqual(
        Arr.flatMap(read.side, (item) => (item._tag === 'Tap' ? [item.fixed] : [])),
        [false, true, true, true, false],
      )
    }).pipe(Effect.scoped, Effect.provide(worker.layer))
  })

  it.live('keeps nothing while the tab is on a private page, and goes on after', () => {
    const worker = worker_for()
    return Effect.gen(function* () {
      const { state, tab } = tab_of()
      const recording = yield* start_recording(tab)
      const page = yield* probe_mounted(recording)
      yield* recording.flush(false)
      const before = worker.chunks().length
      state.path = '/account'
      find(page, '#count').click()
      pointer('mouse', 'pointerdown', 5, 5)
      yield* settle
      assert.deepStrictEqual(recording.pending(), { frames: 0, side: 0 })
      yield* recording.flush(false)
      assert.lengthOf(worker.chunks(), before)
      state.path = '/races'
      find(page, '#count').click()
      yield* settle
      yield* recording.flush(false)
      const text = yield* gunzip(worker.chunks().at(-1)?.body ?? new Uint8Array(0))
      const read = yield* decode_chunk(text)
      assert.deepStrictEqual(
        Arr.flatMap(read.side, (item) => (item._tag === 'Page' ? [item.path] : [])),
        ['/races'],
      )
      assert.notInclude(text, '/account')
    }).pipe(Effect.scoped, Effect.provide(worker.layer))
  })
})

/* ── The owner, as the product's sign-in tells it ────────────────────────── */

describe('the owner', () => {
  it.live('told: the browser marked, what was sent deleted, nothing sent after', () => {
    const worker = worker_for()
    return Effect.gen(function* () {
      const { tab } = tab_of()
      const recording = yield* start_recording(tab)
      const page = yield* probe_mounted(recording)
      find(page, '#count').click()
      yield* settle
      yield* recording.flush(false)
      assert.lengthOf(worker.chunks(), 1)
      recording.told(true)
      yield* settle
      assert.include(document.cookie, 'sample_replay=off')
      assert.isTrue(
        Arr.some(worker.sent, ({ url }) => /^\/api\/replay\/[0-9a-f]{32}\/forget\?started=\d+$/.test(`${url.pathname}${url.search}`)),
        'what the tab sent is deleted',
      )
      find(page, '#count').click()
      yield* settle
      yield* recording.flush(false)
      assert.lengthOf(worker.chunks(), 1, 'nothing is sent after')
      assert.isNull(sessionStorage.getItem(VISIT_KEY))
    }).pipe(Effect.scoped, Effect.provide(worker.layer))
  })

  it.live('a reader signed in is said on the head, and never who they are', () => {
    const worker = worker_for()
    return Effect.gen(function* () {
      const { tab } = tab_of()
      const recording = yield* start_recording(tab)
      yield* probe_mounted(recording)
      recording.told(false)
      yield* recording.flush(false)
      const [chunk] = worker.chunks()
      const head = yield* decode_head(chunk?.headers[HEAD_HEADER])
      assert.isTrue(head.signed_in)
      assert.strictEqual(head.build, 'sample-build')
      assert.notInclude(document.cookie, 'sample_replay=off')
    }).pipe(Effect.scoped, Effect.provide(worker.layer))
  })
})
