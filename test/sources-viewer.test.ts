/**
 * Where visits come from, in the viewer (`src/sources/draw.ts`), over a fake `fetch`: the table drawn with its counts,
 * asked again for a time, a device or a goal, a line tapped to list its visits, page after page, and all of them again.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, afterEach, assert, beforeAll, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Str from 'effect/String'
import * as TestClock from 'effect/testing/TestClock'

import type { TReplay } from '../src/domain/shape'
import { sources_of, type TSourcesAnswer, type TVisit } from '../src/sources'
import { STORY_NONE } from '../src/story'
import { viewing, type TViewerOptions } from '../src/viewer'

beforeAll(() => {
  GlobalRegistrator.register({ url: 'https://sample.test/admin', width: 1280, height: 800 })
})
afterAll(() => GlobalRegistrator.unregister())
afterEach(() => document.body.replaceChildren())

const T = 1_800_000_000_000
const name_of = (at: number) => `${String(at).padStart(13, '0')}-${'a'.repeat(32)}`
const replay = (at: number): TReplay => ({
  name: name_of(at),
  started: T,
  last: T + 65_000,
  pages: ['/book'],
  opened: 1,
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
})

const visit = (referrer: string, steps: ReadonlyArray<string> = []): TVisit => ({ referrer, ms: 20_000, opened: 1, story: { ...STORY_NONE, steps } })
const VISITS = [visit('www.google.com', ['seen', 'booked']), visit('www.google.com', ['seen']), visit('www.linkedin.com'), visit(''), { ...visit(''), bot: true }]
const answer = (goals: ReadonlyArray<string>, over: Partial<TSourcesAnswer> = {}): TSourcesAnswer => ({
  ...sources_of(VISITS, goals),
  covers: { read: VISITS.length, whole: true, since: T },
  ...over,
})

type TPage = { readonly replays: ReadonlyArray<TReplay>; readonly cursor: string | null }
/** The routes: the table, and each list by what it is asked with. */
const routes = (lists: Record<string, TPage> = {}, table: (query: URLSearchParams) => Response = (query) => Response.json(answer(Str.split(query.get('goal') ?? '', ',')))) => {
  const asked: Array<string> = []
  const fetch: NonNullable<TViewerOptions['fetch']> = (input) => {
    const said = decodeURIComponent(input.replace(/^\/api\/admin\/replays/, ''))
    asked.push(said)
    if (said.startsWith('/sources')) return Promise.resolve(table(new URL(input, location.href).searchParams))
    return Promise.resolve(Response.json(lists[said] ?? { replays: [replay(1)], cursor: null }))
  }
  return { asked, fetch }
}

const settle = TestClock.withLive(Effect.sleep(30))

/** The viewer over these routes, its sources shown. */
const shown = Effect.fnUntraced(function* (options: TViewerOptions) {
  const root = document.createElement('div')
  document.body.append(root)
  const viewer = yield* viewing(root, { link: false, ...options })
  yield* settle
  const all = (selector: string) => [...(root.shadowRoot?.querySelectorAll<HTMLElement>(selector) ?? [])]
  const find = (selector: string) => {
    const [found] = all(selector)
    assert.isDefined(found, selector)
    return found
  }
  const press = (selector: string) => {
    find(selector).dispatchEvent(new MouseEvent('click', { bubbles: true }))
    return settle
  }
  const choose = (label: string, value: string) => {
    const [select] = [...(root.shadowRoot?.querySelectorAll<HTMLSelectElement>(`select[aria-label=${label}]`) ?? [])]
    assert.isDefined(select)
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
    return settle
  }
  yield* press('.views button')
  return { viewer, all, find, press, choose }
})
const words = (cells: ReadonlyArray<HTMLElement>) => Arr.map(cells, (cell) => cell.textContent)

describe('where visits come from, in the viewer', () => {
  it.effect('a line for each channel and its sources, every share with its count, and what is counted said', () =>
    Effect.gen(function* () {
      const { asked, fetch } = routes()
      const { all, find } = yield* shown({ fetch, goals: ['booked'] })
      assert.include(asked, '/sources?days=30&goal=booked')
      assert.deepStrictEqual(words(all('tbody th')), ['All visits', 'Search', 'Google', 'Social', 'LinkedIn', 'Direct'])
      assert.deepStrictEqual(words(all('tr[data-from="search:Google"] td')).slice(0, 3), ['2', '50%1 of 2', '100%2 of 2'])
      assert.strictEqual(find('thead').textContent, 'SourceVisitsReached the goalReached a stepStayedWent deepMet a problemTapped in vain')
      const said = find('.sources').textContent
      assert.include(said, 'Recorded visits, not all visitors')
      assert.include(said, 'Counted from all 5 visits recorded in this time, on every device. 1 from robots left out.')
      assert.strictEqual(find('.sources').getAttribute('aria-busy'), 'false')
      assert.strictEqual(find('.views button').getAttribute('aria-pressed'), 'true')
    }),
  )

  it.effect('asked again for a time, a device or a goal: without one, no share of it', () =>
    Effect.gen(function* () {
      const { asked, fetch } = routes()
      const { all, choose, find } = yield* shown({ fetch })
      assert.notInclude(find('thead').textContent, 'Reached the goal')
      yield* choose('Time', '7')
      yield* choose('Device', 'phone')
      // The steps the visits reached are the goals to choose from.
      assert.deepStrictEqual(words(all('select[aria-label=Goal] option')), ['No goal', 'Goal: seen', 'Goal: booked'])
      yield* choose('Goal', 'seen')
      assert.strictEqual(asked.at(-1), '/sources?days=7&device=phone&goal=seen')
      assert.include(words(all('tr[data-from="search:Google"] td')), '100%2 of 2')
      // The one chosen stays, though no visit reached it.
      assert.strictEqual(words(all('select[aria-label=Goal] option[selected]')).at(-1), 'Goal: seen')
    }),
  )

  it.effect('a line tapped lists its visits, looked for past a page with none, then more, then all of them again', () =>
    Effect.gen(function* () {
      const { asked, fetch } = routes({
        '?days=30&from=search:Google': { replays: [], cursor: 'a' },
        '?days=30&from=search:Google&cursor=a': { replays: [replay(2)], cursor: 'b' },
        '?days=30&from=search:Google&cursor=b': { replays: [replay(3), replay(4)], cursor: null },
      })
      const { all, find, press } = yield* shown({ fetch })
      yield* press('tr[data-from="search:Google"] th button')
      assert.strictEqual(find('.which span').textContent, 'Google')
      assert.lengthOf(all('.row'), 1)
      assert.strictEqual(find('.top .muted').textContent, '1+')
      assert.strictEqual(find('tr[aria-current]').dataset['from'], 'search:Google')
      yield* press('.more')
      assert.deepStrictEqual(Arr.map(all('.row'), (row) => row.dataset['name']), Arr.map([2, 3, 4], name_of))
      assert.lengthOf(all('.more'), 0)
      yield* press('.which button')
      assert.strictEqual(asked.at(-1), '')
      assert.isTrue(find('.which').hidden)
      assert.lengthOf(all('tr[aria-current]'), 0)
      // All of the time's visits, by the first line.
      yield* press('tr.all th button')
      assert.strictEqual(asked.at(-1), '?days=30')
      // Opening a visit puts it in the sources' place.
      yield* press('.row')
      assert.strictEqual(find('.views button').getAttribute('aria-pressed'), 'false')
    }),
  )

  it.effect('says when there are none, when only the newest were read, and when it was refused', () =>
    Effect.gen(function* () {
      const none = yield* shown({ fetch: routes({}, () => Response.json({ ...sources_of([]), covers: { read: 0, whole: true, since: null } })).fetch })
      assert.strictEqual(none.find('.sources .empty').textContent, 'No recorded visits in this time.')
      const newest = yield* shown({ fetch: routes({}, () => Response.json(answer([], { covers: { read: 5_000, whole: false, since: T }, rest: { sources: 3, visits: 4 } }))).fetch })
      assert.include(newest.find('.sources').textContent, 'Counted from the newest 5000 visits recorded in this time, on every device: there are more.')
      assert.include(newest.find('tbody').textContent, '3 other sources4')
      const refused = yield* shown({ fetch: routes({}, () => new Response('no', { status: 403 })).fetch })
      assert.include(refused.find('.sources .empty').textContent, 'Not signed in')
    }),
  )

  it.effect('says nothing of what was counted, when the next could not be', () =>
    Effect.gen(function* () {
      const door = { open: true }
      const { find, all, choose } = yield* shown({ fetch: routes({}, () => (door.open ? Response.json(answer([])) : new Response('no', { status: 500 }))).fetch })
      assert.include(find('.sources .notes').textContent, 'Counted from all 5 visits')
      door.open = false
      yield* choose('Time', '7')
      assert.strictEqual(find('.sources .table').textContent, 'The replays could not be read.')
      assert.strictEqual(find('.sources .notes').textContent, '')
      assert.lengthOf(all('.sources table'), 0)
      door.open = true
      yield* choose('Time', '30')
      assert.include(find('.sources .notes').textContent, 'Counted from all 5 visits')
    }),
  )

  it.effect('lists the visits a line was counted of, though another time is being counted', () =>
    Effect.gen(function* () {
      const slow = Promise.withResolvers<Response>()
      const { asked, fetch } = routes()
      const { find, press, choose } = yield* shown({ fetch: (input, init) => (input.includes('/sources?days=7') ? slow.promise : fetch(input, init)) })
      yield* choose('Time', '7')
      assert.strictEqual(find('.sources').getAttribute('aria-busy'), 'true')
      yield* press('tr[data-from="search:Google"] th button')
      assert.strictEqual(asked.at(-1), '?days=30&from=search:Google')
      slow.resolve(Response.json(answer([])))
      yield* settle
      assert.strictEqual(find('.sources').getAttribute('aria-busy'), 'false')
      yield* press('tr[data-from="search:Google"] th button')
      assert.strictEqual(asked.at(-1), '?days=7&from=search:Google')
    }),
  )

  it.effect('offers More again, when a page with none of a line’s visits came and the one after it did not', () =>
    Effect.gen(function* () {
      const door = { open: false }
      const { fetch } = routes({
        '?days=30&from=search:Google': { replays: [replay(2)], cursor: 'a' },
        '?days=30&from=search:Google&cursor=a': { replays: [], cursor: 'b' },
        '?days=30&from=search:Google&cursor=b': { replays: [replay(3)], cursor: null },
      })
      const alerts: Array<string> = []
      window.alert = (said?: unknown) => void alerts.push(String(said))
      const { all, press } = yield* shown({
        fetch: (input, init) => (input.endsWith('cursor=b') && !door.open ? Promise.resolve(new Response('no', { status: 503 })) : fetch(input, init)),
      })
      yield* press('tr[data-from="search:Google"] th button')
      yield* press('.more')
      assert.deepStrictEqual(alerts, ['The replays could not be read.'])
      assert.deepStrictEqual(words(all('.more')), ['More'])
      door.open = true
      yield* press('.more')
      assert.deepStrictEqual(Arr.map(all('.row'), (row) => row.dataset['name']), Arr.map([2, 3], name_of))
      assert.lengthOf(all('.more'), 0)
    }),
  )
})
