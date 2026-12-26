/**
 * The viewer as one Effect in a Scope (`viewing`) and as the plain function a page without Effect
 * calls (`viewer`), in a happy-dom page over a fake `fetch`: the list and what it says when the
 * routes say no, a visit opened by its row and kept in the address, the check that it drew, a
 * visit forgotten, a link opened, and a followed visit asked for every 1.5 s on the TestClock,
 * 4.5 s behind with its Live button, until `destroy` ends it; and why an ask got nothing.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, afterEach, assert, beforeAll, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Logger from 'effect/Logger'
import * as TestClock from 'effect/testing/TestClock'

import type { TReplay } from '../src/domain/shape'
import { ErrorReplayChunk, type TDomEvent } from '../src/player-dom'
import { ErrorReplayViewer, FOLLOW_LAG_MS, clock, viewer, viewing, type TViewerOptions } from '../src/viewer'
import { asking } from '../src/viewer/ask'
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
  /** What a path is answered with instead, where it says: called once for each request. */
  readonly instead?: (path: string) => Promise<Response> | undefined
}) => {
  const asked: Array<TAsked> = []
  const chunks = options.chunks ?? { [NAME]: [FRAME_VISIT] }
  const answer = (path: string): Response => {
    if (options.status !== undefined) return new Response('no', { status: options.status })
    if (path === '' || path === '?story=problem') return Response.json({ replays: options.replays ?? [replay(NAME)], cursor: null })
    const [, name = '', rest] = /^\/([^/]+)(?:\/(.+))?$/.exec(path) ?? []
    const kept = chunks[name] ?? []
    if (rest === undefined) return Response.json({ replay: replay(name), chunks: Arr.map(kept, (_, seq) => seq) })
    if (rest === 'forget' || rest === 'drawn') return new Response(null, { status: 204 })
    return Response.json(kept[Number(rest)] ?? [])
  }
  const fetch: NonNullable<TViewerOptions['fetch']> = (input, init) => {
    const path = decodeURIComponent(input.replace(/^\/api\/admin\/replays/, ''))
    asked.push({ path, method: init.method ?? 'GET', body: typeof init.body === 'string' ? init.body : '' })
    return options.instead?.(path) ?? Promise.resolve(answer(path))
  }
  return { asked, fetch, chunks, paths: () => Arr.map(asked, (one) => one.path) }
}

/** Real time for the fake routes' promises to settle: the TestClock moves only what Effect waits for. */
const settle = TestClock.withLive(Effect.sleep(30))
/** How many of some paths are this one. */
const times = (paths: ReadonlyArray<string>, path: string) => Arr.filter(paths, (one) => one === path).length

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
    assert.deepStrictEqual(Arr.map([0, 999, 65_000, 3_725_000, -5], clock), ['0:00', '0:01', '1:05', '1:02:05', '0:00'])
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
        Arr.map(all('.row'), (row) => row.dataset['name']),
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
        Arr.map(all('.row'), (row) => row.hidden),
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
        Arr.filter(asked, (one) => one.path.endsWith('/drawn')),
        [{ path: `/${NAME}/drawn`, method: 'POST', body: '{"player":"viewer","problem":"no-picture"}' }],
      )
      yield* TestClock.adjust(10_000)
      assert.lengthOf(
        Arr.filter(asked, (one) => one.path.endsWith('/drawn')),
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
      const asked_visit = () => times(paths(), `/${NAME}`)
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
      assert.strictEqual(times(paths(), `/${NAME}/0`), 1)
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
      const lists = () => times(paths(), '')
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

  it.effect('says why there is no visit to follow, and stops waiting for one once a visit is opened', () =>
    Effect.gen(function* () {
      const { fetch, paths } = routes({ instead: (path) => (path === '' ? Promise.resolve(new Response('no', { status: 403 })) : undefined) })
      const root = mounted()
      const viewer = yield* viewing(root, { fetch, link: false })
      const following = viewer.follow()
      yield* settle
      assert.include(drawn_in(root).find('.screen').textContent ?? '', 'Not signed in')
      yield* Effect.promise(() => viewer.open(NAME))
      yield* Effect.promise(() => following)
      const lists = times(paths(), '')
      yield* TestClock.adjust(6_000)
      yield* settle
      assert.strictEqual(times(paths(), ''), lists)
      assert.isNotNull(root.shadowRoot?.querySelector('.fit'))
      viewer.destroy()
    }),
  )

  it.effect('follows a visit with nothing yet: no word of a replay that drew nothing until something came', () =>
    Effect.gen(function* () {
      const kept: Array<ReadonlyArray<TDomEvent>> = []
      const { fetch, paths } = routes({ chunks: { [NAME]: kept } })
      const root = mounted()
      const viewer = yield* viewing(root, { fetch, link: false })
      yield* Effect.promise(() => viewer.follow(NAME))
      const reports = () => times(paths(), `/${NAME}/drawn`)
      for (const _ of Arr.range(1, 4)) {
        yield* TestClock.adjust(1_500)
        yield* settle
      }
      assert.strictEqual(reports(), 0)
      assert.isNull(root.shadowRoot?.querySelector('.note') ?? null)
      // A page and no picture of it came: played from the live edge, and checked once it had its time.
      kept.push([{ type: 4, timestamp: T, data: { href: 'https://sample.test/', width: 390, height: 844 } }])
      yield* TestClock.adjust(1_500)
      yield* settle
      assert.strictEqual(drawn_in(root).find('button.live').getAttribute('aria-pressed'), 'true')
      assert.strictEqual(reports(), 0)
      yield* TestClock.adjust(2_500)
      yield* settle
      assert.strictEqual(reports(), 1)
      viewer.destroy()
    }),
  )

  it.effect('asks again for a chunk of a followed visit it did not get, and once only for one it did', () =>
    Effect.gen(function* () {
      const down = { is: true }
      const { fetch, paths } = routes({
        instead: (path) => (path === `/${NAME}/0` && down.is ? Promise.resolve(new Response('no', { status: 503 })) : undefined),
      })
      const root = mounted()
      const viewer = yield* viewing(root, { fetch, link: false })
      yield* Effect.promise(() => viewer.follow(NAME))
      const chunk = () => times(paths(), `/${NAME}/0`)
      assert.strictEqual(chunk(), 1)
      down.is = false
      yield* TestClock.adjust(1_500)
      yield* settle
      assert.strictEqual(chunk(), 2)
      yield* TestClock.adjust(1_500)
      yield* settle
      assert.strictEqual(chunk(), 2)
      assert.include(drawn_in(root).find('.time').textContent ?? '', '/ 0:02')
      viewer.destroy()
    }),
  )

  it.effect('asks once for a chunk of a followed visit that is gone, and says part of it could not be read', () =>
    Effect.gen(function* () {
      const { fetch, paths } = routes({
        instead: (path) => (path === `/${NAME}/0` ? Promise.resolve(new Response('no', { status: 404 })) : undefined),
      })
      const root = mounted()
      const viewer = yield* viewing(root, { fetch, link: false })
      yield* Effect.promise(() => viewer.follow(NAME))
      yield* TestClock.adjust(4_500)
      yield* settle
      assert.strictEqual(times(paths(), `/${NAME}/0`), 1)
      assert.include(drawn_in(root).find('.note').textContent ?? '', 'could not be read.')
      viewer.destroy()
    }),
  )

  it.effect('says when part of a visit could not be read, until another is opened', () =>
    Effect.gen(function* () {
      const { fetch } = routes({
        chunks: { [NAME]: [FRAME_VISIT, []], [OTHER]: [FRAME_VISIT] },
        instead: (path) => (path === `/${NAME}/1` ? Promise.resolve(new Response('no', { status: 503 })) : undefined),
      })
      const root = mounted()
      const viewer = yield* viewing(root, { fetch, link: false })
      yield* Effect.promise(() => viewer.open(NAME))
      assert.include(drawn_in(root).find('.note').textContent ?? '', 'Part of this visit could not be read.')
      yield* Effect.promise(() => viewer.open(OTHER))
      assert.isNull(root.shadowRoot?.querySelector('.note') ?? null)
      assert.isNotNull(root.shadowRoot?.querySelector('.fit'))
      viewer.destroy()
    }),
  )

  it.effect('says a visit none of whose chunks reads, opened or followed, and plays nothing for it', () =>
    Effect.gen(function* () {
      const { fetch, paths } = routes({
        chunks: { [NAME]: [[], []] },
        instead: (path) => (path.startsWith(`/${NAME}/`) ? Promise.resolve(new Response('not JSON')) : undefined),
      })
      const root = mounted()
      const viewer = yield* viewing(root, { fetch, link: false })
      yield* Effect.promise(() => viewer.open(NAME))
      assert.strictEqual(drawn_in(root).find('.screen').textContent, 'This visit could not be read.')
      assert.isNull(root.shadowRoot?.querySelector('.fit') ?? null)
      yield* Effect.promise(() => viewer.follow(NAME))
      assert.include(drawn_in(root).find('.note').textContent ?? '', 'could not be read.')
      // What was got and does not read is not asked for again.
      const asked_chunks = () => times(paths(), `/${NAME}/0`)
      const before = asked_chunks()
      yield* TestClock.adjust(3_000)
      yield* settle
      assert.strictEqual(asked_chunks(), before)
      viewer.destroy()
    }),
  )

  it.effect('says a visit nobody can draw as one that could not be read, waits no longer for it, and logs why', () => {
    const said: Array<string> = []
    // Thousands of parts, each in the one before: no browser makes such a page, and anybody can post one.
    const deep = `${'{"type":2,"id":1,"tagName":"div","childNodes":['.repeat(20_000)}${']}'.repeat(20_000)}`
    const page = `[{"type":4,"timestamp":${T},"data":{"href":"https://a.test/","width":390,"height":844}},{"type":2,"timestamp":${T + 1},"data":{"node":${deep}}}]`
    return Effect.gen(function* () {
      const { fetch } = routes({ instead: (path) => (path === `/${NAME}/0` ? Promise.resolve(new Response(page)) : undefined) })
      const root = mounted()
      const viewer = yield* viewing(root, { fetch, link: false })
      yield* Effect.promise(() => viewer.refresh())
      yield* Effect.promise(() => viewer.open(NAME))
      const { find } = drawn_in(root)
      assert.include(find('.screen').textContent, 'could not be read')
      assert.notStrictEqual(find('.row').getAttribute('aria-busy'), 'true')
      assert.lengthOf(said, 1)
      viewer.destroy()
    }).pipe(Effect.scoped, Effect.provide(Logger.layer([Logger.make(({ message }) => void said.push(String(message)))])))
  })

  it.effect('keeps playing the chunks that read, and says one that does not as it is followed, once', () =>
    Effect.gen(function* () {
      const { fetch, chunks } = routes({
        instead: (path) => (/\/[12]$/.test(path) ? Promise.resolve(new Response('not JSON')) : undefined),
      })
      const root = mounted()
      const viewer = yield* viewing(root, { fetch, link: false })
      yield* Effect.promise(() => viewer.follow(NAME))
      const notes = () => Arr.map(drawn_in(root).all('.note'), (one) => one.textContent)
      assert.deepStrictEqual(notes(), [])
      for (const _ of Arr.range(1, 2)) {
        chunks[NAME]?.push([])
        yield* TestClock.adjust(1_500)
        yield* settle
        assert.deepStrictEqual(notes(), ['Part of this visit could not be read.'])
      }
      assert.isNotNull(root.shadowRoot?.querySelector('.fit'))
      viewer.destroy()
    }),
  )

  it.effect('draws the list last asked for, though one asked for before answers after it', () =>
    Effect.gen(function* () {
      const late = Promise.withResolvers<Response>()
      const lists = { asked: 0 }
      const { fetch } = routes({
        replays: [replay(OTHER)],
        instead: (path) => {
          if (path !== '') return undefined
          lists.asked += 1
          return lists.asked === 1 ? late.promise : undefined
        },
      })
      const root = mounted()
      const viewer = yield* viewing(root, { fetch, link: false })
      yield* settle
      assert.strictEqual(lists.asked, 1)
      yield* Effect.promise(() => viewer.refresh())
      late.resolve(Response.json({ replays: [replay(NAME)], cursor: null }))
      yield* settle
      assert.strictEqual(lists.asked, 2)
      const { find, all } = drawn_in(root)
      assert.deepStrictEqual(
        Arr.map(all('.row'), (row) => row.dataset['name']),
        [OTHER],
      )
      const button = find('.top button')
      assert.deepStrictEqual([button.textContent, button.getAttribute('aria-busy')], ['Refresh', 'false'])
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

describe('what the stage and the list say, whatever comes when', () => {
  const forget = 'button[title="Delete this visit for good"]'
  const forgets = (paths: ReadonlyArray<string>) => Arr.filter(paths, (one) => one.endsWith('/forget'))
  /** The viewer with its confirmations and alerts heard, and a visit opened. */
  const opened = Effect.fnUntraced(function* (options: Parameters<typeof routes>[0], name = NAME) {
    const alerts: Array<string> = []
    const confirms = { asked: 0 }
    window.confirm = () => {
      confirms.asked += 1
      return true
    }
    window.alert = (said?: unknown) => void alerts.push(String(said))
    const { fetch, paths } = routes(options)
    const root = mounted()
    const viewer = yield* viewing(root, { fetch, link: false })
    yield* Effect.promise(() => viewer.refresh())
    yield* Effect.promise(() => viewer.open(name))
    return { viewer, paths, alerts, confirms, ...drawn_in(root) }
  })

  it.effect('forgets no visit that is off the stage: none while the next to follow is waited for', () =>
    Effect.gen(function* () {
      const replays: Array<TReplay> = [replay(NAME)]
      const { viewer, paths, confirms, find, all } = yield* opened({ replays })
      replays.pop()
      const following = viewer.follow()
      yield* settle
      assert.strictEqual(find('.screen').textContent, 'Waiting for a visit…')
      click(find(forget))
      yield* settle
      assert.deepStrictEqual([forgets(paths()), confirms.asked], [[], 0])
      assert.lengthOf(
        Arr.filter(all('.row'), (row) => row.hasAttribute('aria-current')),
        0,
      )
      viewer.destroy()
      yield* Effect.promise(() => following)
    }),
  )

  it.effect('goes on waiting for the next visit, though the last one is forgotten meanwhile', () =>
    Effect.gen(function* () {
      const gone = Promise.withResolvers<Response>()
      const replays: Array<TReplay> = [replay(NAME)]
      const { viewer, paths, find } = yield* opened({
        replays,
        chunks: { [NAME]: [FRAME_VISIT], [OTHER]: [FRAME_VISIT] },
        instead: (path) => (path === `/${NAME}/forget` ? gone.promise : undefined),
      })
      click(find(forget))
      yield* settle
      replays.pop()
      const following = viewer.follow()
      yield* settle
      gone.resolve(new Response(null, { status: 204 }))
      yield* settle
      assert.strictEqual(find('.screen').textContent, 'Waiting for a visit…')
      replays.push(replay(OTHER))
      yield* TestClock.adjust(1_500)
      yield* settle
      assert.include(paths(), `/${OTHER}`)
      yield* Effect.promise(() => following)
      assert.isTrue(find('button.live').classList.contains('on'))
      viewer.destroy()
    }),
  )

  it.effect('leaves another visit opened meanwhile on the stage, once the one before is forgotten', () =>
    Effect.gen(function* () {
      const gone = Promise.withResolvers<Response>()
      const { viewer, find, shadow } = yield* opened({
        replays: [replay(NAME), replay(OTHER)],
        chunks: { [NAME]: [FRAME_VISIT], [OTHER]: [FRAME_VISIT] },
        instead: (path) => (path === `/${NAME}/forget` ? gone.promise : undefined),
      })
      click(find(forget))
      yield* settle
      yield* Effect.promise(() => viewer.open(OTHER))
      gone.resolve(new Response(null, { status: 204 }))
      yield* settle
      assert.isNotNull(shadow?.querySelector('.fit'))
      assert.strictEqual(find('.row[aria-current]').dataset['name'], OTHER)
      viewer.destroy()
    }),
  )

  it.effect('asks once to forget a visit, however often it is pressed until it is answered', () =>
    Effect.gen(function* () {
      const answers: Array<PromiseWithResolvers<Response>> = []
      const { viewer, paths, alerts, confirms, find } = yield* opened({
        instead: (path) => {
          if (!path.endsWith('/forget')) return undefined
          const answer = Promise.withResolvers<Response>()
          answers.push(answer)
          return answer.promise
        },
      })
      click(find(forget))
      yield* settle
      assert.deepStrictEqual([find(forget).textContent, find(forget).getAttribute('aria-busy')], ['Forgetting…', 'true'])
      click(find(forget))
      yield* settle
      Arr.forEach(answers, (answer) => answer.resolve(new Response(null, { status: 204 })))
      yield* settle
      assert.deepStrictEqual([forgets(paths()).length, confirms.asked, alerts], [1, 1, []])
      assert.deepStrictEqual([find(forget).textContent, find(forget).getAttribute('aria-busy')], ['Forget', 'false'])
      assert.strictEqual(find('.screen').textContent, 'Forgotten.')
      viewer.destroy()
    }),
  )

  it.effect('says a visit could not be forgotten when that was refused; when no answer came, that it is not known, and asks the list', () =>
    Effect.gen(function* () {
      const refused = yield* opened({ instead: (path) => (path.endsWith('/forget') ? Promise.resolve(new Response('no', { status: 403 })) : undefined) })
      click(refused.find(forget))
      yield* settle
      assert.deepStrictEqual(refused.alerts, ['This visit could not be forgotten.'])
      assert.isNotNull(refused.shadow?.querySelector('.fit'))
      refused.viewer.destroy()

      // Forgotten by the server, whose answer was cut off on its way.
      const replays: Array<TReplay> = [replay(NAME)]
      const cut = yield* opened({
        replays,
        instead: (path) => {
          if (!path.endsWith('/forget')) return undefined
          replays.pop()
          return Promise.reject(new TypeError('Failed to fetch'))
        },
      })
      click(cut.find(forget))
      yield* settle
      assert.lengthOf(cut.alerts, 1)
      assert.notInclude(cut.alerts[0], 'could not be forgotten')
      assert.lengthOf(cut.all('.row'), 0)
      cut.viewer.destroy()
    }),
  )

  /** A list of two pages, the second answered when told to. */
  const paged = () => {
    const more: Array<PromiseWithResolvers<Response>> = []
    const first = { replays: [replay(NAME)], cursor: 'on' }
    const second = () => Response.json({ replays: [replay(OTHER)], cursor: null })
    return {
      more,
      answer: () => Arr.forEach(more, (one) => one.resolve(second())),
      instead: (path: string) => {
        if (path === '') return Promise.resolve(Response.json(first))
        if (path !== '?cursor=on') return undefined
        const answer = Promise.withResolvers<Response>()
        more.push(answer)
        return answer.promise
      },
    }
  }
  const names = (rows: ReadonlyArray<HTMLElement>) => Arr.map(rows, (row) => row.dataset['name'])

  it.effect('lists what comes next once, however often More is pressed', () =>
    Effect.gen(function* () {
      const { more, answer, instead } = paged()
      const { viewer, find, all } = yield* opened({ instead })
      assert.strictEqual(find('.top .muted').textContent, '1+')
      click(find('.more'))
      yield* settle
      assert.deepStrictEqual([find('.more').textContent, find('.more').getAttribute('aria-busy')], ['Loading…', 'true'])
      click(find('.more'))
      yield* settle
      answer()
      yield* settle
      assert.lengthOf(more, 1)
      assert.deepStrictEqual(names(all('.row')), [NAME, OTHER])
      assert.strictEqual(find('.top .muted').textContent, '2')
      viewer.destroy()
    }),
  )

  it.effect('adds nothing to a list asked for since More was pressed on the one before', () =>
    Effect.gen(function* () {
      const { answer, instead } = paged()
      const { viewer, find, all } = yield* opened({ instead })
      click(find('.more'))
      yield* settle
      yield* Effect.promise(() => viewer.refresh())
      answer()
      yield* settle
      assert.deepStrictEqual(names(all('.row')), [NAME])
      assert.deepStrictEqual([find('.more').textContent, find('.top .muted').textContent], ['More', '1+'])
      viewer.destroy()
    }),
  )

  it.effect('keeps the list and offers More again, when what comes next could not be read', () =>
    Effect.gen(function* () {
      const { more, instead } = paged()
      const { viewer, find, all, alerts } = yield* opened({ instead })
      click(find('.more'))
      yield* settle
      more[0]?.resolve(new Response('no', { status: 500 }))
      yield* settle
      assert.deepStrictEqual([names(all('.row')), alerts], [[NAME], ['The replays could not be read.']])
      click(find('.more'))
      yield* settle
      assert.lengthOf(more, 2)
      more[1]?.resolve(Response.json({ replays: [replay(OTHER)], cursor: null }))
      yield* settle
      assert.deepStrictEqual(names(all('.row')), [NAME, OTHER])
      viewer.destroy()
    }),
  )

  it.effect('counts no visits beside a list that could not be read', () =>
    Effect.gen(function* () {
      const down = { is: false }
      const { viewer, find } = yield* opened({ instead: (path) => (path === '' && down.is ? Promise.resolve(new Response('no', { status: 500 })) : undefined) })
      assert.strictEqual(find('.top .muted').textContent, '1')
      down.is = true
      yield* Effect.promise(() => viewer.refresh())
      assert.strictEqual(find('.list').textContent, 'The replays could not be read.')
      assert.strictEqual(find('.top .muted').textContent, '')
      viewer.destroy()
    }),
  )

  it.effect('opens the visit opened last, though the one before answers after it, and says each row busy while its visit is read', () =>
    Effect.gen(function* () {
      const late = Promise.withResolvers<Response>()
      const { viewer, find, all } = yield* opened(
        {
          replays: [replay(NAME), replay(OTHER)],
          chunks: { [NAME]: [FRAME_VISIT], [OTHER]: [FRAME_VISIT] },
          instead: (path) => (path === `/${NAME}` ? late.promise : undefined),
        },
        OTHER,
      )
      const [first] = all('.row')
      const slow = viewer.open(NAME)
      yield* settle
      assert.deepStrictEqual([find('.row[aria-busy=true]').dataset['name'], find('.screen').textContent], [NAME, 'Loading…'])
      yield* Effect.promise(() => viewer.open(OTHER))
      late.resolve(Response.json({ replay: replay(NAME), chunks: [] }))
      yield* settle
      yield* Effect.promise(() => slow)
      assert.strictEqual(find('.row[aria-current]').dataset['name'], OTHER)
      assert.notStrictEqual(first?.getAttribute('aria-busy'), 'true')
      assert.lengthOf(all('.fit'), 1)
      viewer.destroy()
    }),
  )

  it.effect('draws a visit afresh when it is opened again, and leaves its newest moment for its start', () =>
    Effect.gen(function* () {
      const { viewer, paths, all, find } = yield* opened({})
      yield* Effect.promise(() => viewer.follow(NAME))
      assert.isTrue(find('button.live').classList.contains('on'))
      click(find('.row'))
      yield* settle
      assert.strictEqual(times(paths(), `/${NAME}/0`), 3)
      assert.lengthOf(all('.fit'), 1)
      assert.isFalse(find('button.live').classList.contains('on'))
      const before = paths().length
      yield* TestClock.adjust(6_000)
      yield* settle
      // Said once, of the one there: this page draws no picture.
      assert.deepStrictEqual(paths().slice(before), [`/${NAME}/drawn`], 'one opened by hand is not followed')
      viewer.destroy()
    }),
  )

  it.effect('asks for nothing and draws nothing once it is destroyed', () =>
    Effect.gen(function* () {
      const { viewer, paths, shadow } = yield* opened({})
      viewer.destroy()
      const before = paths().length
      yield* Effect.promise(() => viewer.open(NAME))
      yield* Effect.promise(() => viewer.refresh())
      yield* Effect.promise(() => viewer.follow())
      yield* TestClock.adjust(15_000)
      yield* settle
      assert.deepStrictEqual([paths().length, shadow?.childNodes.length], [before, 0])
    }),
  )
})

describe('an ask that got nothing', () => {
  const LIST = '/api/admin/replays'
  /** What the page's console was told, and the layer that hears it. */
  const hearing = () => {
    const said: Array<unknown> = []
    return { said, layer: Logger.layer([Logger.make(({ message }) => void said.push(message))]) }
  }

  it.effect('says why: no answer, a refusal, or an answer that is not the routes’', () =>
    Effect.gen(function* () {
      const list = (answer: () => Promise<Response>) => Effect.flip(asking({ fetch: answer }).list({}))
      const offline = new TypeError('Failed to fetch')
      const none = yield* list(() => Promise.reject(offline))
      assert.deepStrictEqual([none.reason, none.asked, none.status, none.cause], ['no-answer', LIST, 0, offline])
      const refused = yield* list(() => Promise.resolve(new Response('no', { status: 403 })))
      assert.deepStrictEqual([refused.reason, refused.asked, refused.status, refused.cause], ['refused', LIST, 403, undefined])
      const page = yield* list(() => Promise.resolve(new Response('<html>Sign in</html>')))
      assert.deepStrictEqual([page.reason, page.status], ['unreadable', 0])
      assert.instanceOf(page.cause, SyntaxError)
      const other = yield* list(() => Promise.resolve(Response.json({ ok: true })))
      assert.deepStrictEqual([other.reason, other.cause], ['unreadable', { ok: true }])
    }).pipe(Effect.provide(hearing().layer)),
  )

  it.effect('leaves out a chunk whose bytes did not come, to be asked for again, and one that does not read, for good; each said in the console', () => {
    const { said, layer } = hearing()
    return Effect.gen(function* () {
      const cut = Object.assign(new Response('['), { arrayBuffer: () => Promise.reject(new TypeError('cut off')) })
      const { fetch } = routes({
        chunks: { [NAME]: [FRAME_VISIT, [], [], []] },
        instead: (path) => {
          if (path === `/${NAME}/3`) return Promise.resolve(new Response('not JSON'))
          if (path === `/${NAME}/1`) return Promise.resolve(cut)
          // Gzip by its first bytes, and nothing it can be unzipped to.
          return path === `/${NAME}/2` ? Promise.resolve(new Response(new Uint8Array([0x1f, 0x8b, 1, 2]))) : undefined
        },
      })
      const got = yield* asking({ fetch }).open(NAME)
      assert.deepStrictEqual([got.chunks, got.missed, got.unread, got.events.length], [[0, 2, 3], 1, 2, FRAME_VISIT.length])
      const errors = Arr.flatMap(said, (message) => (Arr.isArray(message) && message[1] instanceof ErrorReplayViewer ? [message[1]] : []))
      assert.lengthOf(said, 3)
      assert.sameDeepMembers(
        Arr.map(errors, (error) => [error.reason, error.asked, error.cause instanceof ErrorReplayChunk ? [error.cause.reason, error.cause.seq, error.cause.bytes] : 'its bytes']),
        [
          ['no-bytes', `${LIST}/${NAME}/1`, 'its bytes'],
          ['unreadable', `${LIST}/${NAME}/2`, ['unzip', 2, 4]],
          ['unreadable', `${LIST}/${NAME}/3`, ['json', 3, 8]],
        ],
      )
    }).pipe(Effect.provide(layer))
  })

  it.effect('says in the console that a report of a replay that drew nothing was refused', () => {
    const { said, layer } = hearing()
    return Effect.gen(function* () {
      const error = yield* Effect.flip(asking({ fetch: routes({ status: 500 }).fetch }).drawn(NAME, 'blank'))
      assert.deepStrictEqual([error.reason, error.status, error.asked], ['refused', 500, `${LIST}/${NAME}/drawn`])
      assert.lengthOf(said, 1)
    }).pipe(Effect.provide(layer))
  })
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
