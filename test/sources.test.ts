/**
 * Where visits come from (`effect-session-replay/sources`): a visit's source from what every format's head already
 * holds, the signs of how it went, many visits summed, and the server's half, the table and the list of one source's
 * visits, over a bucket and through the wire.
 */
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Result from 'effect/Result'
import * as Schema from 'effect/Schema'
import * as TestClock from 'effect/testing/TestClock'
import { FetchHttpClient } from 'effect/http'
import { HttpApiClient } from 'effect/http-api'

import { replay_api } from '../src/api'
import { AD_CLICKS, replay_name, type TReplay, type TReplayHead } from '../src/domain/shape'
import { Replays, SOURCES_MOST } from '../src/server'
import {
  CHANNELS,
  SIGNALS,
  SOURCES_KEPT,
  SOURCE_WORDS_EN,
  SourcesAnswer,
  among,
  came_from,
  filter_of_source,
  share_of,
  share_said,
  signals_of,
  source_filter_of,
  source_filter_said,
  source_of,
  source_said,
  sources_of,
  visit_of_head,
  visit_of_marks,
  with_count,
  type TCame,
  type TSource,
  type TVisit,
  type TWent,
} from '../src/sources'
import { STORY_NONE, story_matches, type TStorySummary } from '../src/story'
import { SAMPLE_BASE, sample_door } from '../src/testing'
import { memory_bucket } from '../src/testing/bucket'

const T0 = 1_793_000_000_000
const DAY = 86_400_000

const head = (over: Partial<TReplayHead> = {}): TReplayHead => ({
  started: T0,
  last: T0 + 65_000,
  pages: ['/'],
  opened: 1,
  events: 40,
  bytes: 12_000,
  width: 390,
  height: 844,
  signed_in: false,
  referrer: '',
  ...over,
})
const story = (over: Partial<TStorySummary> = {}): TStorySummary => ({ ...STORY_NONE, ...over })

/** A source as an address says it: `search:Google`. */
const from = (came: TCame) => source_filter_said(filter_of_source(source_of(came)))

describe('a visit’s source', () => {
  const cases: ReadonlyArray<readonly [string, TCame, string]> = [
    ['nothing said is direct', { referrer: '' }, 'direct'],
    ['nothing at all is direct', {}, 'direct'],
    ['a search engine', { referrer: 'www.google.com' }, 'search:Google'],
    ['one in its own country', { referrer: 'www.google.co.th' }, 'search:Google'],
    ['Yahoo’s search, in its own country', { referrer: 'search.yahoo.co.jp' }, 'search:Yahoo'],
    ['Google’s mail is an email', { referrer: 'mail.google.com' }, 'email:Gmail'],
    ['Google’s assistant is an AI’s', { referrer: 'gemini.google.com' }, 'ai:Gemini'],
    ['a Google document is a site, not a search', { referrer: 'docs.google.com' }, 'site:docs.google.com'],
    ['an app’s own host', { referrer: 'l.facebook.com' }, 'social:Facebook'],
    ['a shortener', { referrer: 't.co' }, 'social:X'],
    ['a host that only ends like a known one', { referrer: 'notlinkedin.com' }, 'site:notlinkedin.com'],
    ['a whole address, as marks may keep it', { referrer: 'https://www.linkedin.com/feed/?x=1' }, 'social:LinkedIn'],
    ['an Android app, by its package', { referrer: 'android-app://com.slack/' }, 'messaging:Slack'],
    ['the same, as a head keeps it', { referrer: 'com.google.android.gm' }, 'email:Gmail'],
    ['another site, by its host', { referrer: 'WWW.News.Example:8080' }, 'site:news.example'],
    ['an assistant that tags its links', { utm: { source: 'chatgpt.com' } }, 'ai:ChatGPT'],
    ['a referrer that is not an address', { referrer: 'http://' }, 'direct'],

    ['an ad, by its click', { referrer: 'www.google.com', ad: 'gclid' }, 'ads:Google'],
    ['an ad, by the link’s medium', { utm: { source: 'fb', medium: 'paid_social' } }, 'ads:Facebook'],
    ['an ad on a source nobody knows', { utm: { source: 'Local Radio', medium: 'CPC' } }, 'ads:local radio'],
    ['an ad that names no source', { utm: { medium: 'cpc' }, referrer: 'www.bing.com' }, 'ads:Bing'],
    ['“unpaid” is not paid', { utm: { source: 'facebook', medium: 'unpaid' } }, 'social:Facebook'],
    ['Meta’s click is on every link, ad or not', { ad: 'fbclid' }, 'social:Facebook or Instagram'],
    ['and the site says which of them', { ad: 'fbclid', referrer: 'l.instagram.com' }, 'social:Instagram'],
    ['a click that is nobody’s says nothing', { ad: 'constructor' }, 'direct'],

    ['a newsletter', { utm: { source: 'newsletter', medium: 'email' }, referrer: 'mail.google.com' }, 'email:Newsletter'],
    ['a campaign of its own, sent by email', { utm: { source: 'autumn', medium: 'E-mail' } }, 'email:autumn'],
    ['a tag nobody knows gives way to a site that is known', { utm: { source: 'launch' }, referrer: 'news.ycombinator.com' }, 'social:Hacker News'],
    ['a medium that says the channel', { utm: { source: 'autumn', medium: 'social' } }, 'social:autumn'],
    ['a tag nobody knows, and nothing else', { utm: { source: 'Poster ' } }, 'site:poster'],
    ['LINE is messaging, whatever its medium', { utm: { source: 'line', medium: 'social' } }, 'messaging:LINE'],

    ['the app it was opened in, where the product knows', { app: 'LinkedIn' }, 'social:LinkedIn'],
    ['an app nobody knows', { app: 'Pocketbook' }, 'site:Pocketbook'],
    ['a tag nobody knows gives way to an app that is known', { app: 'LINE', utm: { source: 'launch' } }, 'messaging:LINE'],
    ['a site says more than the app', { app: 'Google', referrer: 'news.example' }, 'site:news.example'],
  ]
  it.each(cases)('%s', (_, came, said) => assert.strictEqual(from(came), said))

  it('an address in a tag is never said', () => {
    const said = from({ utm: { source: 'ada@example.com' } })
    assert.notInclude(said, 'ada')
    assert.match(said, /^site:\*+$/)
  })

  it('every ad click a head can name is somebody’s', () => {
    for (const ad of AD_CLICKS) assert.notStrictEqual(source_of({ ad }).channel, 'direct', ad)
  })

  it('is read from every format’s own words', () => {
    const dom = visit_of_head(head({ referrer: 'www.google.com', utm: { source: 'bing' }, format: 'rrweb', story: story() }))
    assert.strictEqual(from(dom), 'search:Bing')
    const before = visit_of_head(head({ referrer: 'duckduckgo.com' }))
    assert.strictEqual(from(before), 'search:DuckDuckGo')
    assert.isUndefined(before.story)
    const marks = visit_of_marks({ ms: 4_000, pages: 1, ref: 'claude.ai', client: null, summary: { depth: 40, story: story({ rage: 1 }) } })
    assert.strictEqual(from(marks), 'ai:Claude')
    assert.deepStrictEqual(signals_of(marks), ['left', 'problem', 'vain'])
  })
})

describe('the filter of one source', () => {
  it('is read back as it was said', () => {
    const sources: ReadonlyArray<TSource> = [{ channel: 'direct' }, { channel: 'search', name: 'Google' }, { channel: 'site', name: 'a:b' }]
    for (const source of sources) assert.deepStrictEqual(source_filter_of(source_filter_said(filter_of_source(source))), Option.some(filter_of_source(source)))
    for (const channel of CHANNELS) assert.deepStrictEqual(source_filter_of(channel), Option.some({ channel, name: Option.none() }))
    for (const word of [null, undefined, '', 'nobody', 'nobody:x', 'direct:x', 'search:', 'search: ']) assert.isTrue(Option.isNone(source_filter_of(word)), String(word))
  })

  it('finds the visits a table counted there, and no robot’s', () => {
    const [google, search] = Arr.getSomes([source_filter_of('search:google'), source_filter_of('search')])
    assert.isDefined(google)
    assert.isDefined(search)
    const visit: TCame = { referrer: 'www.google.no' }
    assert.isTrue(came_from(visit, google))
    assert.isTrue(came_from(visit, search))
    assert.isFalse(came_from({ ...visit, bot: true }, google))
    assert.isFalse(came_from({ referrer: 'www.bing.com' }, google))
    assert.isFalse(came_from({}, search))
  })
})

describe('the signs in a visit', () => {
  const went = (over: Partial<TWent> = {}): TWent => ({ ms: 4_000, opened: 1, story: story(), ...over })
  const cases: ReadonlyArray<readonly [string, TWent, ReadonlyArray<string>]> = [
    ['a page, and gone', went(), ['left']],
    ['ten seconds is staying', went({ ms: 10_000 }), ['stayed']],
    ['so is a second page', went({ opened: 2 }), ['stayed']],
    ['three pages is deep', went({ opened: 3 }), ['stayed', 'deep']],
    ['so is a page read to its end', went({ ms: 30_000, depth: 95 }), ['stayed', 'deep']],
    ['but not a short page, seen whole as it opened, by somebody who left', went({ depth: 100 }), ['left']],
    ['an error is a problem', went({ story: story({ errors: 1 }) }), ['left', 'problem']],
    ['a slow answer too', went({ story: story({ slow: 1 }) }), ['left', 'problem']],
    ['a dead tap is a problem, tapped in vain', went({ story: story({ dead: 2 }) }), ['left', 'problem', 'vain']],
    ['a step is staying', went({ story: story({ steps: ['seen'] }) }), ['stayed', 'step']],
    ['the goal is a step', went({ story: story({ steps: ['seen', 'booked'] }) }), ['stayed', 'step', 'goal']],
    ['a visit with no story says nothing of one', { ms: 4_000, opened: 1 }, ['left']],
  ]
  it.each(cases)('%s', (_, visit, said) => assert.deepStrictEqual([...signals_of(visit, ['booked', 'paid'])], said))

  it('calls a problem what the list’s own filter does', () => {
    const summaries = [story(), story({ errors: 1 }), story({ failed: 1 }), story({ slow: 1 }), story({ rage: 1 }), story({ dead: 1 }), story({ load: 9_000 }), story({ steps: ['seen'] })]
    for (const said of summaries) assert.strictEqual(signals_of(went({ story: said })).includes('problem'), story_matches(said, { _tag: 'Problem' }))
  })
})

describe('many visits summed', () => {
  const visit = (over: Partial<TVisit> = {}): TVisit => ({ ms: 20_000, opened: 1, story: story(), ...over })
  const google = { referrer: 'www.google.com' }
  const visits: ReadonlyArray<TVisit> = [
    visit({ ...google, story: story({ steps: ['seen', 'booked'] }) }),
    visit({ ...google, opened: 4 }),
    visit({ referrer: 'www.google.no', ms: 2_000, story: story({ errors: 1 }) }),
    // From before the story: how it went is not known.
    { ms: 2_000, opened: 1, ...google },
    visit({ referrer: 'www.bing.com', story: story({ steps: ['seen', 'seen'] }) }),
    visit({ story: story({ steps: ['paid'] }) }),
    visit({ bot: true }),
  ]

  it('by source and by channel, the most first, the goal counted from the steps', () => {
    const table = sources_of(visits, ['booked', 'paid'])
    assert.deepStrictEqual(
      Arr.map(table.sources, ({ source, visits: n, signals }) => [source_said(source), n, signals.goal]),
      [['Google', 4, 1], ['Direct', 1, 1], ['Bing', 1, 0]],
    )
    assert.deepStrictEqual(
      Arr.map(table.channels, ({ channel, visits: n, signals }) => [channel, n, signals.goal]),
      [['search', 5, 1], ['direct', 1, 1]],
    )
    assert.strictEqual(table.all.visits, 6)
    assert.strictEqual(table.all.told, 5)
    assert.strictEqual(table.all.signals.stayed + table.all.signals.left, table.all.visits)
    assert.strictEqual(table.robots, 1)
    // A visit reaches a step once, however often it is said.
    assert.deepStrictEqual(Arr.map(table.steps, ({ name, visits: n }) => `${name} ${n}`), ['seen 2', 'booked 1', 'paid 1'])
    assert.deepStrictEqual(table.rest, { sources: 0, visits: 0 })
  })

  it('shares what a story tells among the visits that have one', () => {
    const [first] = sources_of(visits, ['booked']).sources
    assert.isDefined(first)
    assert.strictEqual(among(first, 'left'), 4)
    assert.strictEqual(among(first, 'goal'), 3)
    assert.deepStrictEqual(share_of(first, 'left'), Option.some(0.5))
    assert.deepStrictEqual(share_of(first, 'goal'), Option.some(1 / 3))
    const [untold] = sources_of([{ ms: 2_000, opened: 1 }]).sources
    assert.isDefined(untold)
    assert.isTrue(Option.isNone(share_of(untold, 'goal')))
  })

  it('names the sources with the most visits, and counts the rest', () => {
    const many = Arr.makeBy(SOURCES_KEPT + 7, (at) => visit({ referrer: `site-${at}.example` }))
    const table = sources_of([...many, visit(google), visit(google)])
    assert.lengthOf(table.sources, SOURCES_KEPT)
    assert.deepStrictEqual(table.sources[0]?.source, { channel: 'search', name: 'Google' })
    assert.deepStrictEqual(table.rest, { sources: 8, visits: 8 })
    assert.strictEqual(table.all.visits, SOURCES_KEPT + 9)
  })

  it('of none is a table of none', () => {
    const table = sources_of([])
    assert.strictEqual(table.all.visits, 0)
    assert.deepStrictEqual([table.channels, table.sources, table.steps], [[], [], []])
  })
})

describe('what a console says', () => {
  it('a share never says none for some, nor all for nearly all', () => {
    const said = (part: number) => share_said(Option.some(part))
    assert.deepStrictEqual([said(0), said(0.001), said(0.5), said(0.999), said(1), share_said(Option.none())], ['0%', '<1%', '50%', '>99%', '100%', '–'])
  })
  it('every channel and every sign has its words', () => {
    for (const channel of CHANNELS) assert.isNotEmpty(SOURCE_WORDS_EN.channels[channel])
    for (const signal of SIGNALS) assert.isNotEmpty(SOURCE_WORDS_EN.signals[signal] && SOURCE_WORDS_EN.meaning[signal])
    assert.strictEqual(with_count(SOURCE_WORDS_EN.rest, 3), '3 other sources')
    assert.include(SOURCE_WORDS_EN.counted, 'not all visitors')
  })
})

/* ── The server's half ───────────────────────────────────────────────────── */

const id_of = (at: number) => String(at).padStart(32, '0')
const row = (over: Partial<TReplay>): Omit<TReplay, 'name'> => ({ ...head(), chunks: 1, country: 'NO', device: 'phone', browser: 'Safari', ...over })

/** Visits kept, the `at`-th begun `ago` before now. */
const keep = Effect.fnUntraced(function* (visits: ReadonlyArray<{ readonly ago: number; readonly over: Partial<TReplay> }>) {
  const replays = yield* Replays
  const now = yield* Clock.currentTimeMillis
  yield* Effect.forEach(
    visits,
    ({ ago, over }, at) => {
      const started = now - ago
      const body = new Uint8Array([31, 139]).buffer
      return replays.put({ name: replay_name(started, id_of(at)), seq: 0, body, head: row({ started, last: started + 30_000, story: story(), ...over }) })
    },
    { discard: true, concurrency: 1 },
  )
  return replays
})

describe('the table over a bucket', () => {
  const VISITS = [
    { ago: DAY, over: { referrer: 'www.google.com', story: story({ steps: ['booked'] }) } },
    { ago: 2 * DAY, over: { referrer: 'www.google.no', device: 'desktop' as const } },
    { ago: 3 * DAY, over: { referrer: 'www.linkedin.com' } },
    { ago: 10 * DAY, over: { referrer: 'www.google.com' } },
    { ago: 11 * DAY, over: { bot: true } },
  ]
  const at_t0 = Effect.andThen(TestClock.setTime(T0), keep(VISITS))

  it.effect('sums the heads of the days asked for, and says what it covers', () =>
    Effect.gen(function* () {
      const replays = yield* at_t0
      const month = yield* replays.sources({ goals: ['booked'] })
      assert.deepStrictEqual(Arr.map(month.sources, ({ source, visits, signals }) => [source_said(source), visits, signals.goal]), [['Google', 3, 1], ['LinkedIn', 1, 0]])
      assert.deepStrictEqual(month.covers, { read: 5, whole: true, since: T0 - 11 * DAY })
      assert.strictEqual(month.robots, 1)
      const week = yield* replays.sources({ days: 7 })
      assert.strictEqual(week.all.visits, 3)
      assert.deepStrictEqual(week.covers, { read: 3, whole: true, since: T0 - 3 * DAY })
      const phones = yield* replays.sources({ days: 7, device: 'phone' })
      assert.strictEqual(phones.all.visits, 2)
      assert.strictEqual(phones.covers.read, 3)
      const none = yield* replays.sources({ days: 7, device: 'tablet' })
      assert.strictEqual(none.all.visits, 0)
    }).pipe(Effect.provide(Replays.layerTest())),
  )

  it.effect('the visits of a source are the ones the table counted', () =>
    Effect.gen(function* () {
      const replays = yield* at_t0
      for (const asked of [{}, { days: 7 }, { days: 7, device: 'phone' as const }]) {
        const table = yield* replays.sources(asked)
        for (const { source, visits } of table.sources) {
          const listed = yield* replays.list(null, undefined, undefined, { ...asked, from: filter_of_source(source) })
          assert.lengthOf(listed.replays, visits, `${source_said(source)} of ${table.covers.read}`)
          assert.isNull(listed.cursor)
        }
      }
      // With the story's filter: the visits of a source that reached a step.
      const booked = yield* replays.list(null, undefined, { _tag: 'Reached', step: 'booked' }, { from: { channel: 'search', name: Option.none() } })
      assert.lengthOf(booked.replays, 1)
    }).pipe(Effect.provide(Replays.layerTest())),
  )

  it.effect('reads no chunk, and at most so many heads: then it says they are the newest', () => {
    const bucket = memory_bucket(1000)
    const asked: Array<string> = []
    const watched = { ...bucket, get: (key: string) => (asked.push(key), bucket.get(key)) }
    return Effect.gen(function* () {
      yield* TestClock.setTime(T0)
      const replays = yield* keep(Arr.makeBy(SOURCES_MOST + 3, (at) => ({ ago: at * 1_000, over: { referrer: at === SOURCES_MOST + 1 ? 'too.old' : 'www.google.com' } })))
      asked.splice(0)
      const table = yield* replays.sources()
      assert.deepStrictEqual(table.covers, { read: SOURCES_MOST, whole: false, since: T0 - (SOURCES_MOST - 1) * 1_000 })
      assert.strictEqual(table.all.visits, SOURCES_MOST)
      assert.lengthOf(table.sources, 1)
      assert.deepStrictEqual(asked, [])
    }).pipe(Effect.provide(Replays.layerFrom(watched)))
  }, 30_000)
})

describe('the table on the wire', () => {
  const door = sample_door()
  it.live('is read behind the watcher, a source’s visits listed, and a word that is no source refused', () =>
    Effect.gen(function* () {
      yield* keep([
        { ago: 60_000, over: { referrer: 'www.google.com', story: story({ steps: ['booked'] }) } },
        { ago: 120_000, over: { referrer: 'www.linkedin.com' } },
      ]).pipe(Effect.provide(Replays.layerFrom(door.bucket)))
      const client = yield* HttpApiClient.make(replay_api(SAMPLE_BASE, `${SAMPLE_BASE}/admin`), { baseUrl: 'http://sample.test' })
      const table = yield* client.watch.sources({ query: { days: 7, device: 'phone', goal: 'booked,Not a step' } })
      assert.isTrue(Schema.is(SourcesAnswer)(table))
      assert.deepStrictEqual(Arr.map(table.sources, ({ source, signals }) => [source_said(source), signals.goal]), [['Google', 1], ['LinkedIn', 0]])
      const listed = yield* client.watch.list({ query: { from: 'search:Google', days: 7, device: 'phone' } })
      assert.deepStrictEqual(Arr.map(listed.replays, ({ referrer }) => referrer), ['www.google.com'])
      const refused = yield* Effect.promise(() => door.fetch(new Request(`http://sample.test${SAMPLE_BASE}/admin/replays?from=nobody`)))
      assert.strictEqual(refused.status, 400)
      const odd = yield* Effect.result(client.watch.open({ params: { name: 'sources' } }))
      assert.isTrue(Result.isFailure(odd))
    }).pipe(
      Effect.provide(FetchHttpClient.layer),
      Effect.provideService(FetchHttpClient.Fetch, (input, init) => door.fetch(new Request(input, init))),
    ),
  )
})
