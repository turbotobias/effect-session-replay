/**
 * Where the outside world calls in, and what the first load holds: the fetch
 * handler and the product's yes or no, the gate (plain, no Effect), the seams'
 * Schemas, the console's report, and the sample product's visits on the
 * TestClock.
 */
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'
import { HttpRouter, HttpServerRequest } from 'effect/http'
import { TestClock } from 'effect/testing'
import { afterEach, vi } from 'vitest'

import { brands_told, choice_in, not_recorded, recorded_here, tab_now, type TTab } from '../src/gate'
import { GateRules, Tab } from '../src/gate/shapes'
import { asked, ErrorAsked, handler, is_replay_path, memory_bucket, routes } from '../src/handler'
import { HEAD_HEADER, head_header, type TReplayHead } from '../src/domain/shape'
import { tell_drawn } from '../src/health'
import { MarksAbout, MarksBlocks, MarksKept, MarksPlayerWords, PlayerWords, ServerRequest, VisitBegun } from '../src/seams/shapes'
import { MARKS_BLOCKS_DEFAULT, MARKS_WORDS_EN, WORDS_EN } from '../src/seams'
import { memory_visits, SAMPLE_RULES } from '../src/testing'
import { PERSON } from '../src/who'
import { gives } from './serving'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('asked', () => {
  it.effect('takes a yes or no at once or in a Promise; one that throws or rejects is a no', () =>
    Effect.gen(function* () {
      yield* gives(asked('watch', () => true), true)
      yield* gives(asked('watch', () => false), false)
      yield* gives(asked('admits', () => Promise.resolve(true)), true)
      yield* gives(asked('watch', () => {
          throw new Error('sign-in down')
        }), false)
      yield* gives(asked('admits', () => Promise.reject(new Error('limiter down'))), false)
      assert.strictEqual(ErrorAsked.make({ question: 'watch', cause: null })._tag, 'ErrorAsked')
    }),
  )
})

const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const HEAD: TReplayHead = {
  started: 1_000,
  last: 2_000,
  pages: ['/'],
  opened: 1,
  events: 1,
  bytes: 3,
  width: 390,
  height: 844,
  signed_in: false,
  referrer: '',
}

describe('handler', () => {
  const list = (base = '') => new Request(`https://example.com${base}/api/admin/replays`)

  it.effect('answers its routes, and nothing else', () =>
    Effect.gen(function* () {
      const replay = handler({ bucket: memory_bucket(), watch: () => true })
      const answer = yield* Effect.promise(() => replay(list()))
      assert.strictEqual(answer?.status, 200)
      yield* gives(Effect.promise(() => answer!.json()), { replays: [], cursor: null })
      yield* gives(Effect.promise(() => replay(new Request('https://example.com/elsewhere'))), undefined)
      assert.isTrue(is_replay_path('/api/replay/x/0'))
      assert.isFalse(is_replay_path('/apiary'))
    }),
  )

  it.effect('two sets of routes in one router keep to their own bucket and cookie', () =>
    Effect.gen(function* () {
      const [ours, theirs] = [memory_bucket(), memory_bucket()]
      const both = Layer.mergeAll(
        routes({ endpoint: '/ours', bucket: ours, cookie: 'ours' }),
        routes({ endpoint: '/theirs', bucket: theirs, cookie: 'theirs' }),
      )
      const { handler: ask } = HttpRouter.toWebHandler(both, { disableLogger: true })
      const chunk = (cookie: string) =>
        Effect.promise(() =>
          ask(
            new Request(`https://example.com/theirs/replay/${'a'.repeat(32)}/0`, {
              method: 'POST',
              headers: { [HEAD_HEADER]: head_header(HEAD), cookie, 'user-agent': PHONE },
              body: new Uint8Array([0x1f, 0x8b, 1]),
            }),
          ),
        )
      yield* chunk('theirs=off')
      assert.deepStrictEqual(Record.keys(theirs.objects), [])
      const kept = yield* chunk('ours=off')
      assert.strictEqual(kept.status, 204)
      assert.deepStrictEqual(Record.keys(ours.objects), [])
      assert.lengthOf(Record.keys(theirs.objects), 2)
    }),
  )

  it.effect('a watch that is none, says no, throws or rejects is a 403', () =>
    Effect.gen(function* () {
      const status = (watch?: (request: Request) => boolean | Promise<boolean>) =>
        Effect.promise(() =>
          handler(watch === undefined ? { bucket: memory_bucket() } : { bucket: memory_bucket(), watch })(list()),
        ).pipe(Effect.map((answer) => answer?.status))
      yield* gives(status(), 403)
      yield* gives(status(() => false), 403)
      yield* gives(status(() => {
          throw new Error('down')
        }), 403)
      yield* gives(status(() => Promise.reject(new Error('down'))), 403)
      yield* gives(status(() => Promise.resolve(true)), 200)
    }),
  )
})

describe('the gate', () => {
  const tab: TTab = {
    cookie: '',
    agent: 'Mozilla/5.0 (Macintosh) Chrome/140 Safari/537.36',
    brands: ['Chromium', 'Google Chrome', 'Not)A;Brand'],
    automated: false,
    asked_not: false,
    able: true,
    path: '/',
  }

  it('reads the first cookie by the name that holds a choice', () => {
    assert.strictEqual(choice_in('a=1; replay=off', 'replay'), 'off')
    assert.strictEqual(choice_in('replay=maybe; replay=probe', 'replay'), 'probe')
    assert.strictEqual(choice_in('replay=on;replay=off', 'replay'), 'on')
    assert.isNull(choice_in('other=off', 'replay'))
    assert.isNull(choice_in('', 'replay'))
  })

  it('knows a machine by its brands', () => {
    assert.isFalse(brands_told(undefined))
    assert.isFalse(brands_told([]))
    assert.isTrue(brands_told(['Chromium', 'Google Chrome']))
    assert.isTrue(brands_told(['HeadlessChrome']))
    assert.isFalse(brands_told(tab.brands))
  })

  it('records a person, and none of the rules\' exceptions', () => {
    assert.isNull(not_recorded(tab, SAMPLE_RULES))
    assert.strictEqual(not_recorded({ ...tab, cookie: `${SAMPLE_RULES.cookie}=off` }, SAMPLE_RULES), 'owner')
    assert.strictEqual(not_recorded({ ...tab, automated: true }, SAMPLE_RULES), 'machine')
    assert.isNull(not_recorded({ ...tab, automated: true, cookie: `${SAMPLE_RULES.cookie}=probe` }, SAMPLE_RULES))
    assert.strictEqual(not_recorded({ ...tab, asked_not: true }, SAMPLE_RULES), 'asked')
    assert.strictEqual(not_recorded({ ...tab, able: false }, SAMPLE_RULES), 'unable')
    assert.isTrue(Schema.is(Tab)(tab))
    assert.isTrue(Schema.is(GateRules)(SAMPLE_RULES))
  })

  it('is recorded here unless the cookie says off; never where there is no document', () => {
    assert.isFalse(recorded_here('replay'))
    vi.stubGlobal('document', { cookie: 'replay=on' })
    assert.isTrue(recorded_here('replay'))
    vi.stubGlobal('document', { cookie: 'replay=off' })
    assert.isFalse(recorded_here('replay'))
  })

  it('reads the tab once, never a throw: storage refused is a tab that cannot record', () => {
    // A jar, as a browser's is: writing one cookie leaves the others.
    const jar = ['replay=on']
    vi.stubGlobal('document', {
      get cookie() {
        return Arr.join(jar, '; ')
      },
      set cookie(line: string) {
        jar.push(Arr.headNonEmpty(Str.split(line, ';')))
      },
    })
    vi.stubGlobal('navigator', {
      userAgent: 'agent',
      webdriver: true,
      doNotTrack: '1',
      userAgentData: { brands: [{ brand: 'Chromium' }, { brand: 'Google Chrome' }] },
    })
    vi.stubGlobal('sessionStorage', {})
    assert.deepStrictEqual(tab_now('/here'), {
      cookie: 'replay=on; automated=1',
      agent: 'agent',
      brands: ['Chromium', 'Google Chrome'],
      automated: true,
      asked_not: true,
      able: true,
      path: '/here',
    })
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      get: () => {
        throw new Error('SecurityError')
      },
    })
    vi.stubGlobal('navigator', { userAgent: 'agent' })
    jar.length = 0
    const refused = tab_now('/')
    // Nobody a script does not drive is given a cookie.
    assert.deepStrictEqual(jar, [])
    assert.isFalse(refused.able)
    assert.isUndefined(refused.brands)
    assert.isFalse(refused.automated)
    Reflect.deleteProperty(globalThis, 'sessionStorage')
  })
})

describe('the seams\' Schemas', () => {
  it('hold the core\'s own words and defaults', () => {
    assert.isTrue(Schema.is(PlayerWords)(WORDS_EN))
    assert.isTrue(Schema.is(MarksPlayerWords)(MARKS_WORDS_EN))
    assert.isTrue(Schema.is(MarksBlocks)(MARKS_BLOCKS_DEFAULT))
    assert.isFalse(Schema.is(PlayerWords)({ ...WORDS_EN, play: 1 }))
  })

  it('know a request the platform handed over, and what a product keeps of a visit', () => {
    const request = HttpServerRequest.fromWeb(new Request('https://example.com/'))
    assert.isTrue(Schema.is(ServerRequest)(request))
    assert.isFalse(Schema.is(ServerRequest)(new Request('https://example.com/')))
    assert.isTrue(Schema.is(MarksAbout)({ started: 1, updated: 2, duration: 1, width: null, height: 844 }))
    assert.isFalse(Schema.is(MarksKept)({ address: {}, bytes: 1, request }))
    assert.isFalse(Schema.is(VisitBegun)({ name: 'n' }))
  })
})

describe('tell_drawn', () => {
  it.effect('beacons the report as JSON, and says no where the browser has no beacon', () =>
    Effect.gen(function* () {
      const sent: Array<readonly [string, Blob]> = []
      vi.stubGlobal('navigator', { sendBeacon: (path: string, body: Blob) => sent.push([path, body]) > 0 })
      yield* gives(tell_drawn('/admin/replays/x/drawn', { player: 'web', problem: 'blank' }), true)
      const [path, body] = sent[0] ?? ['', new Blob()]
      assert.strictEqual(path, '/admin/replays/x/drawn')
      assert.strictEqual(body.type, 'application/json')
      yield* gives(Effect.promise(() => body.text()), '{"player":"web","problem":"blank"}')
      vi.stubGlobal('navigator', {})
      yield* gives(tell_drawn('/p', { player: 'web', problem: 'blank' }), false)
    }),
  )
})

describe('memory_visits', () => {
  it.effect('keeps a visit at the clock\'s now, its first chunk\'s start, and forgets it', () =>
    Effect.gen(function* () {
      const { rows, visits } = memory_visits()
      const id = '11111111-1111-4111-8111-111111111111'
      const request = HttpServerRequest.fromWeb(new Request('https://example.com/', { headers: { 'user-agent': 'ua' } }))
      yield* TestClock.setTime(10_000)
      yield* visits.kept({ address: { id, seq: 0, d: 1_000, paths: '/' }, bytes: 3, request, said: PERSON })
      yield* TestClock.setTime(12_000)
      yield* visits.kept({ address: { id, seq: 1, d: 3_000, paths: '/,/b', w: 390, h: 844 }, bytes: 3, request, said: PERSON })
      const about = yield* visits.about(id)
      assert.deepStrictEqual(
        Option.map(about, (visit) => [visit.started, visit.updated, visit.duration, visit.width]),
        Option.some([9_000, 12_000, 3_000, 390]),
      )
      assert.deepStrictEqual([rows[id]?.chunks, rows[id]?.agent], [2, 'ua'])
      yield* visits.forget(id)
      assert.deepStrictEqual(Record.keys(rows), [])
    }),
  )
})
