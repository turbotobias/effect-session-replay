/**
 * The viewer as one Effect in a Scope (`viewing`) and as the plain function a page without Effect
 * calls (`viewer`), in a happy-dom page over a fake `fetch`: the list and what it says when the
 * routes say no, a visit opened by its row and kept in the address, the check that it drew, a
 * visit forgotten, a link opened, and a followed visit asked for every 1.5 s on the TestClock,
 * 4.5 s behind with its Live button, until `destroy` ends it.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, afterEach, assert, beforeAll, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as TestClock from 'effect/testing/TestClock'

import type { TReplay } from '../src/domain/shape'
import type { TDomEvent } from '../src/player-dom'
import { FOLLOW_LAG_MS, clock, viewer, viewing, type TViewerOptions } from '../src/viewer'
import { FRAME_VISIT } from './fixtures/frame'

beforeAll(() => {
  GlobalRegistrator.register({ url: 'https://sample.test/admin', width: 1280, height: 800 })
})
afterAll(() => GlobalRegistrator.unregister())
afterEach(() => {
  document.body.replaceChildren()
  history.replaceState(null, '', '/admin')
})

const T = 1_800_000_000_000
const NAME = `${'0'.repeat(13)}-${'a'.repeat(32)}`
const OTHER = `${'0'.repeat(12)}1-${'b'.repeat(32)}`

const replay = (name: string, more: Partial<TReplay> = {}): TReplay => ({
  name,
  started: T,
  last: T + 65_000,
  pages: ['/book', '/pay'],
  opened: 3,
  events: 40,
  bytes: 4_000,
  width: 390,
  height: 844,
  signed_in: false,
  referrer: '',
  chunks: 1,
  country: 'NO',
  device: 'phone',
  browser: 'Safari',
  ...more,
})

type TAsked = { readonly path: string; readonly method: string; readonly body: string }

/**
 * The routes, as a fake `fetch`: the list, each visit's chunks by number (each its events as JSON,
 * as a recorder that did not zip sends them), and what it was asked, in order.
 */
const routes = (options: {
  readonly status?: number
  readonly replays?: ReadonlyArray<TReplay>
  readonly chunks?: Record<string, Array<ReadonlyArray<TDomEvent>>>
}) => {
  const asked: Array<TAsked> = []
  const chunks = options.chunks ?? { [NAME]: [FRAME_VISIT] }
  const fetch: NonNullable<TViewerOptions['fetch']> = async (input, init) => {
    const path = decodeURIComponent(input.replace(/^\/api\/admin\/replays/, ''))
    asked.push({ path, method: init.method ?? 'GET', body: typeof init.body === 'string' ? init.body : '' })
    if (options.status !== undefined) return new Response('no', { status: options.status })
    if (path === '' || path === '?story=problem') return Response.json({ replays: options.replays ?? [replay(NAME)], cursor: null })
    const [, name = '', rest] = /^\/([^/]+)(?:\/(.+))?$/.exec(path) ?? []
    const kept = chunks[name] ?? []
    if (rest === undefined) return Response.json({ replay: replay(name), chunks: kept.map((_, seq) => seq) })
    if (rest === 'forget' || rest === 'drawn') return new Response(null, { status: 204 })
    return new Response(JSON.stringify(kept[Number(rest)] ?? []))
  }
  return { asked, fetch, chunks, paths: () => asked.map((one) => one.path) }
}

/** Real time for the fake routes' promises to settle: the TestClock moves only what Effect waits for. */
const settle = Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 30)))

const drawn_in = (root: HTMLElement) => {
  const shadow = root.shadowRoot
  assert.isNotNull(shadow)
  const find = <E extends Element = HTMLElement>(selector: string): E => {
    const found = shadow?.querySelector<E>(selector)
    assert.isNotNull(found, selector)
    return found as E
  }
  return { shadow, find, all: (selector: string) => [...(shadow?.querySelectorAll<HTMLElement>(selector) ?? [])] }
}

const mounted = () => {
  const root = document.createElement('div')
  document.body.append(root)
  return root
}

const click = (element: Element) => element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))

describe('clock', () => {
  it('says a length of time as a clock does', () => {
    assert.deepStrictEqual([0, 999, 65_000, 3_725_000, -5].map(clock), ['0:00', '0:01', '1:05', '1:02:05', '0:00'])
    assert.strictEqual(FOLLOW_LAG_MS, 4_500)
  })
})

describe('viewing', () => {
  it.effect('lists the visits, newest first, with what went wrong in each, and finds them by what they hold', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(T + 5 * 60_000)
      const { fetch, paths } = routes({
        replays: [replay(NAME, { story: { errors: 2, failed: 1, slow: 0, rage: 0, dead: 0, steps: [], load: 0 } }), replay(OTHER, { pages: ['/'], opened: 1, browser: 'Firefox' })],
      })
      const root = mounted()
      const viewer = yield* viewing(root, { fetch, link: false })
      yield* Effect.promise(() => viewer.refresh())
      const { find, all } = drawn_in(root)
      assert.deepStrictEqual(
        all('.row').map((row) => row.dataset['name']),
        [NAME, OTHER],
      )
      assert.strictEqual(find('.count, .top .muted').textContent, '2')
      assert.include(all('.row')[0]?.textContent ?? '', '/book +2 · phone · Safari')
      assert.include(all('.row')[0]?.textContent ?? '', '2 errors')
      assert.include(all('.row')[0]?.textContent ?? '', '1 failed')
      assert.include(all('.row')[0]?.textContent ?? '', '1:05')
      assert.include(all('.row')[0]?.textContent ?? '', '5 min')
      const find_box = find<HTMLInputElement>('input.find')
      find_box.value = 'firefox'
      find_box.dispatchEvent(new Event('input'))
      yield* settle
      assert.deepStrictEqual(
        all('.row').map((row) => row.hidden),
        [true, false],
      )
      const only = find<HTMLInputElement>('input[type=checkbox]')
      only.checked = true
      only.dispatchEvent(new Event('change'))
      yield* settle
      assert.include(paths(), '?story=problem')
      viewer.destroy()
      assert.strictEqual(root.shadowRoot?.childNodes.length, 0)
    }),
  )

  it.effect('says when the routes said no, and when there is nothing yet', () =>
    Effect.gen(function* () {
      const denied = mounted()
      const no = yield* viewing(denied, { fetch: routes({ status: 403 }).fetch })
      yield* Effect.promise(() => no.refresh())
      assert.include(drawn_in(denied).find('.list').textContent ?? '', 'Not signed in')
      const broken = mounted()
      const down = yield* viewing(broken, { fetch: routes({ status: 500 }).fetch })
      yield* Effect.promise(() => down.refresh())
      assert.include(drawn_in(broken).find('.list').textContent ?? '', 'could not be read')
      const empty = mounted()
      const none = yield* viewing(empty, { fetch: routes({ replays: [] }).fetch })
      yield* Effect.promise(() => none.refresh())
      assert.include(drawn_in(empty).find('.list').textContent ?? '', 'No visits yet')
    }),
  )

  it.effect('opens a visit by its row, keeps it in the address, and forgets it once asked', () =>
    Effect.gen(function* () {
      const { fetch, asked, paths } = routes({})
      const root = mounted()
      const viewer = yield* viewing(root, { fetch })
      yield* Effect.promise(() => viewer.refresh())
      const { find, all } = drawn_in(root)
      // A tap on what the row holds is a tap on the row.
      click(find('.row .meta'))
      yield* settle
      assert.includeMembers(paths(), [`/${NAME}`, `/${NAME}/0`])
      assert.strictEqual(all('.row')[0]?.getAttribute('aria-current'), 'true')
      assert.strictEqual(location.hash, `#replay=${NAME}`)
      assert.isNotNull(root.shadowRoot?.querySelector('.fit'))
      window.confirm = () => false
      click(find('button[title="Delete this visit for good"]'))
      yield* settle
      assert.notInclude(paths(), `/${NAME}/forget`)
      window.confirm = () => true
      click(find('button[title="Delete this visit for good"]'))
      yield* settle
      assert.deepInclude(asked, { path: `/${NAME}/forget`, method: 'POST', body: '' })
      assert.include(find('.screen').textContent ?? '', 'Forgotten.')
      viewer.destroy()
    }),
  )

  it.effect('says a visit that kept nothing, and one that could not be read', () =>
    Effect.gen(function* () {
      const root = mounted()
      const viewer = yield* viewing(root, { fetch: routes({ chunks: { [NAME]: [[]] } }).fetch, link: false })
      yield* Effect.promise(() => viewer.open(NAME))
      assert.include(drawn_in(root).find('.screen').textContent ?? '', 'Nothing of this visit was kept.')
      const down = mounted()
      const broken = yield* viewing(down, { fetch: routes({ status: 500 }).fetch, link: false })
      yield* Effect.promise(() => broken.open(NAME))
      assert.include(drawn_in(down).find('.screen').textContent ?? '', 'This visit could not be read.')
      assert.strictEqual(location.hash, '')
    }),
  )

  it.effect('checks the replay drew once it has had its time, and tells the routes once when it did not', () =>
    Effect.gen(function* () {
      // A page and no picture of it: nothing to draw.
      const meta: TDomEvent = { type: 4, timestamp: T, data: { href: 'https://sample.test/', width: 390, height: 844 } }
      const { fetch, asked } = routes({ chunks: { [NAME]: [[meta]] } })
      const root = mounted()
      const viewer = yield* viewing(root, { fetch, link: false })
      yield* Effect.promise(() => viewer.open(NAME))
      yield* TestClock.adjust(2_499)
      assert.isNull(root.shadowRoot?.querySelector('.note') ?? null)
      yield* TestClock.adjust(1)
      yield* settle
      assert.include(drawn_in(root).find('.note').textContent ?? '', 'This replay drew nothing (no-picture)')
      assert.deepStrictEqual(
        asked.filter((one) => one.path.endsWith('/drawn')),
        [{ path: `/${NAME}/drawn`, method: 'POST', body: JSON.stringify({ player: 'viewer', problem: 'no-picture' }) }],
      )
      yield* TestClock.adjust(10_000)
      assert.lengthOf(
        asked.filter((one) => one.path.endsWith('/drawn')),
        1,
      )
    }),
  )

  it.effect('follows a visit as it comes, asking every 1.5 s for what it has not got, until destroyed', () =>
    Effect.gen(function* () {
      const later: ReadonlyArray<TDomEvent> = [{ type: 3, timestamp: T + 9_000, data: { source: 2, type: 2, id: 6, x: 10, y: 20 } }]
      const { fetch, chunks, paths } = routes({})
      const root = mounted()
      const viewer = yield* viewing(root, { fetch, link: false })
      yield* Effect.promise(() => viewer.follow(NAME))
      const { find } = drawn_in(root)
      const live = find('button.live')
      assert.isTrue(live.classList.contains('on'))
      assert.strictEqual(live.getAttribute('aria-pressed'), 'true')
      const asked_visit = () => paths().filter((path) => path === `/${NAME}`).length
      assert.strictEqual(asked_visit(), 1)
      // Nothing new: asked again after 1.5 s, and nothing more is fetched.
      yield* TestClock.adjust(1_499)
      assert.strictEqual(asked_visit(), 1)
      yield* TestClock.adjust(1)
      yield* settle
      assert.strictEqual(asked_visit(), 2)
      assert.notInclude(paths(), `/${NAME}/0`.replace('/0', '/1'))
      // A chunk landed: only it is fetched, and its moments join the story.
      chunks[NAME]?.push(later)
      yield* TestClock.adjust(1_500)
      yield* settle
      assert.strictEqual(asked_visit(), 3)
      assert.strictEqual(paths().filter((path) => path === `/${NAME}/0`).length, 1)
      assert.include(paths(), `/${NAME}/1`)
      // Play leaves the live edge; Live goes back to it.
      click(find('button.play'))
      yield* settle
      assert.strictEqual(live.getAttribute('aria-pressed'), 'false')
      click(live)
      yield* settle
      assert.strictEqual(live.getAttribute('aria-pressed'), 'true')
      // Destroyed: nothing asked again, nothing drawn.
      viewer.destroy()
      yield* settle
      const before = paths().length
      yield* TestClock.adjust(15_000)
      yield* settle
      assert.strictEqual(paths().length, before)
      assert.strictEqual(root.shadowRoot?.childNodes.length, 0)
    }),
  )

  it.effect('follows the newest visit, waiting for a first one when there is none yet', () =>
    Effect.gen(function* () {
      const replays: Array<TReplay> = []
      const { fetch, paths } = routes({ replays })
      const root = mounted()
      const viewer = yield* viewing(root, { fetch, link: false })
      const following = viewer.follow()
      yield* settle
      assert.include(drawn_in(root).find('.screen').textContent ?? '', 'Waiting for a visit…')
      const lists = () => paths().filter((path) => path === '').length
      const first = lists()
      yield* TestClock.adjust(1_500)
      yield* settle
      assert.strictEqual(lists(), first + 1)
      replays.push(replay(NAME))
      yield* TestClock.adjust(1_500)
      yield* Effect.promise(() => following)
      assert.include(paths(), `/${NAME}`)
      assert.isTrue(drawn_in(root).find('button.live').classList.contains('on'))
      viewer.destroy()
    }),
  )

  it.effect('closes with its Scope: what it started ends with it', () =>
    Effect.gen(function* () {
      const { fetch, paths } = routes({})
      const root = mounted()
      yield* Effect.scoped(
        Effect.gen(function* () {
          const viewer = yield* viewing(root, { fetch, link: false })
          yield* Effect.promise(() => viewer.follow(NAME))
        }),
      )
      const before = paths().length
      yield* TestClock.adjust(15_000)
      yield* settle
      assert.strictEqual(paths().length, before)
      assert.strictEqual(root.shadowRoot?.childNodes.length, 0)
    }),
  )
})

describe('viewer', () => {
  it.effect('opens the visit a link names, and leaves the hash alone when told to', () =>
    Effect.gen(function* () {
      history.replaceState(null, '', `/admin#replay=${encodeURIComponent(NAME)}`)
      const linked = routes({})
      const root = mounted()
      const opened = viewer(root, { fetch: linked.fetch })
      yield* settle
      assert.include(linked.paths(), `/${NAME}`)
      opened.destroy()
      // A hash that does not read as a name opens nothing.
      history.replaceState(null, '', '/admin#replay=%E0%A4%A')
      const odd = routes({})
      const other = viewer(mounted(), { fetch: odd.fetch })
      yield* settle
      assert.deepStrictEqual(odd.paths(), [''])
      other.destroy()
      history.replaceState(null, '', `/admin#replay=${encodeURIComponent(NAME)}`)
      const unlinked = routes({})
      const alone = viewer(mounted(), { fetch: unlinked.fetch, link: false })
      yield* settle
      assert.deepStrictEqual(unlinked.paths(), [''])
      alone.destroy()
    }),
  )

  it('draws one visit alone, without the list, when told to', () => {
    const root = mounted()
    const solo = viewer(root, { fetch: routes({}).fetch, list: false })
    assert.isNotNull(root.shadowRoot?.querySelector('.app.solo'))
    solo.destroy()
    const both = mounted()
    viewer(both, { fetch: routes({}).fetch }).destroy()
    assert.strictEqual(both.shadowRoot?.childNodes.length, 0)
  })
})
