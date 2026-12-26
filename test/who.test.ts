/**
 * Who made it: each of the owner's and an agent's ways in, as evidence, and what is said of it; that no forged, old or
 * borrowed mark says anything; that a ticket marks one browser and leads nowhere it was not signed for; and that what is ours
 * is in no count of people.
 */
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Redacted from 'effect/Redacted'
import { HttpServerRequest, HttpServerResponse } from 'effect/http'
import { TestClock } from 'effect/testing'

import { choice_in, not_recorded } from '../src/gate'
import { Replays, visits_in } from '../src/server'
import { sum_of, visit_read } from '../src/sources'
import { memory_bucket } from '../src/testing'
import { channel_in, is_ours, is_person, is_proved, PERSON, who_of, type TEvidence } from '../src/who'
import { evidence_in, mark_read, mark_signed, ours_route, ticket_link, who_asks, type TSigning } from '../src/who/mark'
import { gives } from './serving'

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36'
const PANE = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Claude/20.3155.1 Chrome/156.0.8078.159 Safari/537.36'
const HEADLESS = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/156.0.0.0 Safari/537.36'
const LINE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/15.1.0'
const CLAUDE_BOT = 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)'

const SIGNING: TSigning = { site: 'shop.example', secret: Redacted.make('a-secret-the-hub-and-the-shop-share') }
const COOKIE = { ...SIGNING, cookie: 'shop_replay', secure: true }

/** Every way in there is, and who it is. */
const TABLE: ReadonlyArray<readonly [name: string, evidence: TEvidence, said: string, proved: boolean]> = [
  ['nothing known', {}, 'person/none', false],
  ['a reader on a Mac', { agent: MAC, brands: '"Google Chrome";v="156", "Chromium";v="156", "Not:A-Brand";v="8"' }, 'person/none', false],
  ['a reader in LINE', { agent: LINE }, 'person/none', false],
  ['the owner’s marked browser', { agent: MAC, mark: 'owner' }, 'owner/mark', true],
  ['an agent driving the owner’s own Chrome', { agent: MAC, mark: 'owner' }, 'owner/mark', true],
  ['the agent’s own browser, unmarked', { agent: PANE }, 'claude/agent', false],
  ['the agent’s own browser, marked as the owner’s', { agent: PANE, mark: 'owner' }, 'claude/mark', true],
  ['the agent’s own browser, signed in as the owner', { agent: PANE, session: true }, 'claude/session', true],
  ['a script with a mark made for it', { agent: 'node', mark: 'claude' }, 'claude/mark', true],
  ['a film with a mark made for it', { agent: HEADLESS, mark: 'test' }, 'test/mark', true],
  ['the owner signed in, in a private window', { agent: MAC, session: true }, 'owner/session', true],
  ['staff’s account', { agent: MAC, account: true }, 'owner/account', true],
  ['somebody in a shop made for testing', { agent: MAC, shop: true }, 'test/shop', true],
  ['a payment in test mode', { payment: true }, 'test/payment', true],
  ['an app in the simulator', { channel: 'simulator' }, 'test/build', false],
  ['a debug build', { channel: 'debug' }, 'test/build', false],
  ['a build put on by cable', { channel: 'cable' }, 'test/build', false],
  ['the owner’s phone, by cable, marked', { channel: 'cable', mark: 'owner' }, 'owner/mark', true],
  ['a tester’s phone', { channel: 'testflight' }, 'person/none', false],
  ['the App Store’s build', { channel: 'store' }, 'person/none', false],
  ['a headless browser', { agent: HEADLESS }, 'robot/automated', false],
  ['a headless browser that hides it in its name, not in its brands', { agent: MAC, brands: '"HeadlessChrome";v="156", "Chromium";v="156"' }, 'robot/automated', false],
  ['a script in a phone’s name, which its page gave away', { agent: LINE, automated: true }, 'robot/automated', false],
  ['a film in a phone’s name, with its mark', { agent: LINE, automated: true, mark: 'test' }, 'test/mark', true],
  ['a crawler', { agent: CLAUDE_BOT }, 'robot/automated', false],
  ['a script', { agent: 'curl/8.7.1' }, 'robot/automated', false],
  ['a webhook, which is no robot of anybody’s', { agent: 'Stripe/1.0 (+https://stripe.com/docs/webhooks)' }, 'person/none', false],
  ['an app’s own requests', { agent: 'Shop/412 CFNetwork/3860.100.1 Darwin/27.0.0' }, 'person/none', false],
  ['a robot’s network', { agent: MAC, robot_network: true }, 'robot/network', false],
  ['said by hand to be a person, whatever else', { agent: PANE, mark: 'owner', hand: 'person' }, 'person/hand', false],
  ['said by hand to be the owner', { agent: MAC, hand: 'owner' }, 'owner/hand', true],
]

const asked = (url: string, headers: Record<string, string> = {}) => HttpServerRequest.fromWeb(new Request(url, { headers }))

describe('who made it', () => {
  it.for(TABLE)('%s', ([, evidence, expected, proved]) => {
    const said = who_of(evidence)
    assert.strictEqual(`${said.who}/${said.why}`, expected)
    assert.strictEqual(is_proved(said), proved)
  })

  it('counts people, and what was written before there were labels', () => {
    assert.deepStrictEqual(Arr.map([undefined, null, 'person', 'owner', 'claude', 'test', 'robot'] as const, (who) => is_person(who)), [true, true, true, false, false, false, false])
    assert.deepStrictEqual([is_ours('robot'), is_ours('test'), is_ours(undefined)], [false, true, false])
  })

  it('reads only builds there are', () => {
    assert.deepStrictEqual(Arr.map(['cable', 'toString', '', undefined], (said) => channel_in(said)), ['cable', undefined, undefined, undefined])
  })
})

describe('the mark', () => {
  it.effect('holds for its site, for as long as a cookie, and for who it was made for', () =>
    Effect.gen(function* () {
      const mark = yield* mark_signed(SIGNING, 'owner')
      assert.match(mark, /^owner\.\d+\.[\w-]{43}$/)
      yield* gives(mark_read(SIGNING, mark), Option.some('owner'))
      yield* TestClock.adjust(Duration.days(399))
      yield* gives(mark_read(SIGNING, mark), Option.some('owner'))
      yield* TestClock.adjust(Duration.days(2))
      yield* gives(mark_read(SIGNING, mark), Option.none())
    }),
  )

  it.effect('is nothing when it is forged, another site’s, another secret’s, changed, or no mark', () =>
    Effect.gen(function* () {
      const mark = yield* mark_signed(SIGNING, 'test')
      const elsewhere = yield* mark_signed({ ...SIGNING, site: 'other.example' }, 'owner')
      const guessed = yield* mark_signed({ ...SIGNING, secret: Redacted.make('guess') }, 'owner')
      const ahead = mark.replace(/\.\d+\./, '.9999999999999.')
      for (const value of [mark.replace('test', 'owner'), elsewhere, guessed, ahead, `${mark}A`, 'owner', 'owner.1.', 'off', '', 'boss.1.AAAA']) {
        yield* gives(mark_read(SIGNING, value), Option.none())
      }
    }),
  )

  it.effect('never loses a request to a secret that cannot sign', () =>
    Effect.gen(function* () {
      const mark = yield* mark_signed(SIGNING, 'owner')
      yield* gives(mark_read({ ...SIGNING, secret: Redacted.make('') }, mark), Option.none())
    }),
  )

  it.effect('is read from a browser’s cookie or an app’s header, and leaves the gate recording', () =>
    Effect.gen(function* () {
      const mark = yield* mark_signed(SIGNING, 'owner')
      const by_cookie = yield* who_asks(asked('https://shop.example/', { cookie: `a=1; shop_replay=${mark}`, 'user-agent': MAC }), COOKIE)
      const by_header = yield* who_asks(asked('https://shop.example/', { 'x-ours': mark, 'x-app-channel': 'store' }), COOKIE)
      const neither = yield* who_asks(asked('https://shop.example/', { 'user-agent': MAC }), COOKIE)
      assert.deepStrictEqual([by_cookie, by_header, neither], [{ who: 'owner', why: 'mark' }, { who: 'owner', why: 'mark' }, PERSON])
      // A script that took a phone's name: only its page could tell, and the gate had it say so (test/effect-server-edges.test.ts).
      const scripted = yield* who_asks(asked('https://shop.example/', { cookie: 'a=1; automated=1', 'user-agent': LINE }), COOKIE)
      assert.deepStrictEqual(scripted, { who: 'robot', why: 'automated' })
      const simulated = yield* evidence_in(asked('https://shop.example/', { 'x-app-channel': 'simulator' }), COOKIE)
      assert.strictEqual(simulated.channel, 'simulator')
      const cookie = `shop_replay=${mark}`
      assert.isNull(choice_in(cookie, 'shop_replay'))
      const tab = { cookie, agent: MAC, brands: undefined, automated: false, asked_not: false, able: true, path: '/' }
      assert.isNull(not_recorded(tab, { cookie: 'shop_replay', private: /^\/console/ }))
    }),
  )
})

describe('a ticket', () => {
  const BACK = 'https://hub.example/ours?at=1'
  const followed = (link: string) => Effect.map(ours_route(asked(link), COOKIE), (response) => HttpServerResponse.toWeb(response))

  it.effect('marks the browser that opens it, and goes back', () =>
    Effect.gen(function* () {
      const link = yield* ticket_link(SIGNING, 'owner', 'https://shop.example/ours', BACK)
      const answer = yield* followed(link)
      assert.deepStrictEqual([answer.status, answer.headers.get('location'), answer.headers.get('cache-control')], [303, BACK, 'no-store'])
      const kept = answer.headers.get('set-cookie') ?? ''
      assert.match(kept, /^shop_replay=owner\.\d+\.[\w-]{43}; Max-Age=34560000; Path=\/; HttpOnly; Secure; SameSite=Lax$/)
      const mark = /^shop_replay=([^;]+)/.exec(kept)?.[1] ?? ''
      yield* gives(mark_read(SIGNING, mark), Option.some('owner'))
    }),
  )

  it.effect('with no ticket, tells the page whose browser it is in, and the mark to hand on', () =>
    Effect.gen(function* () {
      const mark = yield* mark_signed(SIGNING, 'owner')
      const told = (headers: Readonly<Record<string, string>>) =>
        ours_route(HttpServerRequest.fromWeb(new Request('https://shop.example/ours', { headers })), COOKIE).pipe(
          Effect.map((response) => HttpServerResponse.toWeb(response)),
          Effect.flatMap((response) => Effect.promise(() => response.text())),
        )
      yield* gives(told({ cookie: `shop_replay=${mark}` }), `{"who":"owner","why":"mark","mark":"${mark}"}`)
      yield* gives(told({ cookie: 'shop_replay=owner.1.forged' }), '{"who":"person","why":"none","mark":null}')
      yield* gives(told({ 'user-agent': PANE }), '{"who":"claude","why":"agent","mark":null}')
    }),
  )

  it.effect('leads nowhere it was not signed for, is no mark, and is soon worth nothing', () =>
    Effect.gen(function* () {
      const link = yield* ticket_link(SIGNING, 'owner', 'https://shop.example/ours', BACK)
      const turned = new URL(link)
      turned.searchParams.set('back', 'https://evil.example/')
      const nowhere = yield* followed(turned.href)
      assert.deepStrictEqual([nowhere.headers.get('location'), nowhere.headers.get('set-cookie')], ['/', null])
      yield* gives(mark_read(SIGNING, new URL(link).searchParams.get('ticket') ?? ''), Option.none())
      const mark = yield* mark_signed(SIGNING, 'owner')
      const borrowed = new URL(link)
      borrowed.searchParams.set('ticket', mark)
      const unread = yield* followed(borrowed.href)
      yield* TestClock.adjust(Duration.minutes(6))
      const late = yield* followed(link)
      assert.deepStrictEqual([unread.headers.get('location'), late.headers.get('location')], ['/', '/'])
    }),
  )
})

describe('people, counted', () => {
  const visit = { ms: 20_000, opened: 1 }

  it('sums people, and says how many were robots and how many ours', () => {
    const reads = Arr.map(['person', 'owner', 'claude', 'test', 'robot'] as const, (who) => visit_read({ ...visit, who }))
    const table = sum_of([...reads, visit_read(visit), visit_read({ ...visit, bot: true })])
    assert.deepStrictEqual([table.all.visits, table.robots, table.ours], [2, 2, 3])
  })

  it.effect('relabels a visit kept, leaves it out of a funnel, and says what it was', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(1_800_000_000_000)
      const replays = yield* Replays
      const id = 'b'.repeat(32)
      const name = `8199999999999-${id}`
      const head = {
        started: 1_800_000_000_000, last: 1_800_000_010_000, pages: ['/'], opened: 1, events: 1, bytes: 1, width: 1, height: 1,
        signed_in: false, referrer: '', chunks: 1, country: 'TH', device: 'desktop', browser: 'Chrome',
      } as const
      yield* replays.put({ name, seq: 0, body: new ArrayBuffer(4), head })
      const people = Effect.map(visits_in({}), ({ visits }) => visits.length)
      yield* gives(people, 1)
      yield* gives(replays.label(name, { who: 'claude', why: 'hand' }), PERSON)
      const after = yield* visits_in({})
      assert.deepStrictEqual([after.visits.length, after.robots, after.ours], [0, 0, 1])
      yield* gives(replays.label(name, PERSON), { who: 'claude', why: 'hand' })
      yield* gives(people, 1)
      yield* gives(Effect.map(replays.open(name), ({ chunks }) => chunks), [0])
      // @effect-diagnostics-next-line strictEffectProvide:off the test's own bucket
    }).pipe(Effect.provide(Replays.layerFrom(memory_bucket()))),
  )
})
