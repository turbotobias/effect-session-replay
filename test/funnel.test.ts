/**
 * Funnels: how far a visit got when it skips, repeats or turns a step round; what is counted at each
 * step, and that those who left are those the count said; how a step is written; the time between
 * steps, which each recorder's summary carries; and a period's funnel over the store's heads, by the
 * routes a console asks: what it covers, what it reads at most, and who may ask.
 */
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'
import { TestClock } from 'effect/testing'

import { ReplayList } from '../src/domain/shape'
import {
  FUNNEL_DEVICES,
  are_funnel_steps,
  funnel_of,
  funnel_steps_in,
  funnel_steps_said,
  funnels_of,
  how_far,
  left_at,
  page_is,
  share_of,
  share_said,
  steps_seen,
  type TFunnelVisit,
} from '../src/funnel'
import { Funnel, FunnelStepsSaid, FunnelVisit, Funnels } from '../src/funnel/shape'
import { funnel_api } from '../src/funnel/wire'
import { handler } from '../src/handler'
import { FUNNEL_MOST, FunnelAnswer, Replays, funnel_route, funnel_visits_route } from '../src/server'
import { STORY_NONE, story_counted, summary_of, type TStoryMark } from '../src/story'
import { memory_bucket } from '../src/testing/bucket'
import { sample_door } from '../src/testing/door'
import { head, keeping, type TKept } from './fixtures/heads'
import { spans_kept } from './serving'

const STEPS = ['price-tried', 'demo-asked', 'booked']
const said = (...steps: ReadonlyArray<string>): TFunnelVisit => ({ pages: ['/'], story: { steps } })

/** Every visit is in one place, and one only. */
const adds_up = (funnel: typeof Funnel.Type) => {
  const last = Option.match(Arr.last(funnel.rows), { onNone: () => 0, onSome: (row) => row.reached })
  const left = Arr.reduce(funnel.rows, 0, (sum, row) => sum + row.left)
  assert.strictEqual(funnel.before + left + last, funnel.visits)
}

describe('how far a visit got', () => {
  it('is the furthest of the funnel’s steps it reached: one repeated, skipped or out of turn does not change it', () => {
    const far = (visit: TFunnelVisit) => Option.getOrNull(how_far(visit, STEPS))
    assert.strictEqual(far(said()), 0)
    assert.strictEqual(far(said('price-tried')), 1)
    assert.strictEqual(far(said('price-tried', 'demo-asked', 'price-tried')), 2)
    // Skipped the demo, and booked.
    assert.strictEqual(far(said('price-tried', 'booked')), 3)
    // Came in at the second step, and went back to the first.
    assert.strictEqual(far(said('demo-asked', 'price-tried')), 2)
    // A step of another funnel's says nothing in this one.
    assert.strictEqual(far(said('price-tried', 'chat-opened')), 1)
  })

  it('is not told of a visit that says nothing of its steps, unless every step is a page', () => {
    const old: TFunnelVisit = { pages: ['/', '/pricing'] }
    assert.isTrue(Option.isNone(how_far(old, STEPS)))
    assert.isTrue(Option.isNone(how_far({ ...old, story: null }, ['/', 'booked'])))
    assert.deepStrictEqual(how_far(old, ['/', '/pricing', '/pay']), Option.some(2))
  })
})

describe('a funnel', () => {
  const VISITS = [
    said(),
    said('price-tried'),
    said('price-tried'),
    said('price-tried', 'demo-asked'),
    said('price-tried', 'booked'),
    said('booked'),
    { pages: ['/'] },
  ]

  it('counts who got to each step, who skipped it, who got no further, and who cannot say', () => {
    const funnel = funnel_of(VISITS, STEPS)
    assert.deepStrictEqual(funnel, {
      visits: 6,
      unsaid: 1,
      before: 1,
      rows: [
        { step: 'price-tried', reached: 5, skipped: 1, left: 2 },
        { step: 'demo-asked', reached: 3, skipped: 2, left: 1 },
        { step: 'booked', reached: 2, skipped: 0, left: 0 },
      ],
    })
    adds_up(funnel)
  })

  it('counts at each drop just the visits that `left_at` finds', () => {
    const funnel = funnel_of(VISITS, STEPS)
    const found = (far: number) => Arr.countBy(VISITS, (visit) => left_at(visit, STEPS, far))
    assert.strictEqual(found(0), funnel.before)
    Arr.forEach(funnel.rows, (row, at) => assert.strictEqual(found(at + 1), at === STEPS.length - 1 ? row.reached : row.left))
  })

  it('takes any visits, and any steps: none of either is a funnel too', () => {
    assert.deepStrictEqual(funnel_of([], STEPS).rows[0], { step: 'price-tried', reached: 0, skipped: 0, left: 0 })
    assert.deepStrictEqual(funnel_of([said('booked')], []), { visits: 1, unsaid: 0, before: 1, rows: [] })
    const advert = Arr.filter(VISITS, (visit) => visit.story?.steps.includes('booked') === true)
    assert.strictEqual(funnel_of(advert, ['booked']).rows[0]?.reached, 2)
  })

  it('by what each visit was on, adds up to all of them', () => {
    const on = Arr.map(VISITS, (visit, at) => ({ ...visit, device: FUNNEL_DEVICES[at % 2 === 0 ? 0 : 2] }))
    const { all, devices } = funnels_of(on, STEPS)
    assert.strictEqual(devices.tablet.visits, 0)
    assert.strictEqual(devices.phone.visits + devices.desktop.visits, all.visits)
    assert.isTrue(Schema.is(Funnels)({ all, devices }))
    Arr.forEach([all, ...Record.values(devices)], adds_up)
  })
})

describe('a step', () => {
  it('is a name the product says or a page’s path, where * is one part and a last ** all the rest', () => {
    assert.isTrue(page_is('/', '/'))
    assert.isTrue(page_is('/races/*', '/races/oslo'))
    assert.isFalse(page_is('/races/*', '/races'))
    assert.isFalse(page_is('/races/*', '/races/'))
    assert.isFalse(page_is('/races/*', '/races/oslo/map'))
    assert.isTrue(page_is('/races/**', '/races/oslo/map'))
    assert.isTrue(page_is('/races/**', '/races'))
    assert.isFalse(page_is('/races', '/racesuit'))
    assert.isTrue(page_is('/**', '/anything/at/all'))
    // Not a pattern anywhere but as a whole part.
    assert.isFalse(page_is('/ra*', '/races'))
    const pages: TFunnelVisit = { pages: ['/', '/races/oslo', '/pay'], story: { steps: ['booked'] } }
    assert.deepStrictEqual(Arr.map(funnel_of([pages], ['/', '/races/*', 'booked']).rows, (row) => row.skipped), [0, 0, 0])
  })

  it('is said in an address, and read back; what is not one is refused', () => {
    const steps = ['price-tried', '/a,b/*', 'booked']
    assert.strictEqual(funnel_steps_said(steps), 'price-tried,/a%2Cb/*,booked')
    assert.deepStrictEqual(funnel_steps_in(funnel_steps_said(steps)), steps)
    assert.deepStrictEqual(funnel_steps_in(' booked , /pay,, booked'), ['booked', '/pay'])
    assert.isTrue(are_funnel_steps(steps))
    assert.isFalse(are_funnel_steps([]))
    assert.isFalse(are_funnel_steps(['Booked it']))
    assert.isFalse(are_funnel_steps(Arr.map(Arr.range(1, 13), (at) => `step-${at}`)))
    const decode = Schema.decodeUnknownOption(FunnelStepsSaid)
    assert.deepStrictEqual(decode('price-tried,/a%2Cb/*,booked'), Option.some(steps))
    assert.isTrue(Option.isNone(decode('Booked it')))
    assert.isTrue(Option.isNone(decode('')))
  })

  it('is offered from what visits said, the most reached first', () => {
    assert.deepStrictEqual(steps_seen([said('price-tried', 'booked'), said('price-tried', 'demo-asked'), said('price-tried', 'demo-asked'), { pages: [] }]), [
      'price-tried',
      'demo-asked',
      'booked',
    ])
  })
})

describe('a share', () => {
  it('is said in whole percent, some never as none and nearly all never as all', () => {
    assert.strictEqual(share_said(3, 8), '38%')
    assert.strictEqual(share_said(1, 500), '<1%')
    assert.strictEqual(share_said(499, 500), '>99%')
    assert.strictEqual(share_said(0, 500), '0%')
    assert.strictEqual(share_said(500, 500), '100%')
    assert.strictEqual(share_said(0, 0), '')
    assert.deepStrictEqual(share_of(1, 4), Option.some(0.25))
  })
})

describe('the time between steps', () => {
  const step = (name: string, at: number): TStoryMark => ({ k: 'step', at, name })

  it('is kept by a recorder’s summary: the first step’s moment, and each other’s since the one before', () => {
    const summary = Arr.reduce(
      [step('price-tried', 1_800_000_000_400), step('demo-asked', 1_800_000_009_600), step('price-tried', 1_800_000_020_000), step('booked', 1_800_000_099_600)],
      STORY_NONE,
      story_counted,
    )
    assert.deepStrictEqual(summary.steps, STEPS)
    assert.deepStrictEqual(summary.when, [1_800_000_000, 10, 90])
    assert.deepStrictEqual(summary_of(summary), summary)
    // A clock set back is no time gone, never less than none.
    assert.deepStrictEqual(Arr.reduce([step('a', 9_000), step('b', 2_000)], STORY_NONE, story_counted).when, [9, 0])
  })

  it('is not made up for a visit an older recorder began, nor read from what is not one', () => {
    const older = { ...STORY_NONE, steps: ['price-tried'] }
    assert.deepStrictEqual(story_counted(older, step('booked', 5_000)), { ...older, steps: ['price-tried', 'booked'] })
    assert.isUndefined(summary_of({ ...older, when: [1.5] })?.when)
    assert.isUndefined(summary_of({ ...older, when: 'soon' })?.when)
  })

  it('is the middle one of the visits that say both moments, in turn', () => {
    const timed = (...at: ReadonlyArray<readonly [string, number]>): TFunnelVisit => ({
      pages: ['/'],
      story: Arr.reduce(Arr.map(at, ([name, second]) => step(name, second * 1000)), STORY_NONE, story_counted),
    })
    const funnel = funnel_of(
      [
        timed(['price-tried', 100], ['demo-asked', 110]),
        timed(['price-tried', 100], ['demo-asked', 140], ['booked', 200]),
        timed(['price-tried', 100], ['demo-asked', 4_000]),
        // The other way round, one step alone, and one with no moments: none of them says how long it took.
        timed(['demo-asked', 100], ['price-tried', 110]),
        timed(['price-tried', 100], ['booked', 110]),
        said('price-tried', 'demo-asked'),
      ],
      STEPS,
    )
    assert.deepStrictEqual(Arr.map(funnel.rows, (row) => row.wait), [undefined, { seconds: 40, visits: 3 }, { seconds: 60, visits: 1 }])
  })
})

/* ── A period's, over the store ─────────────────────────────────────────── */

const NOW = 1_800_000_000_000
const DAY = 86_400_000

/** What a handler over the bucket answers at an address under its console's base. */
const asked = Effect.fnUntraced(function* (bucket: ReturnType<typeof memory_bucket>, path: string, watch = true) {
  const replay = handler({ bucket, watch: () => watch })
  const response = yield* Effect.promise(() => replay(new Request(`https://sample.test/api/admin/replays${path}`)))
  return response ?? assert.fail('not one of the routes')
})
/** What a path is answered with, decoded. */
const read = Effect.fnUntraced(function* <S extends Schema.ConstraintDecoder<unknown>>(schema: S, bucket: ReturnType<typeof memory_bucket>, path: string) {
  const response = yield* asked(bucket, path)
  const said: unknown = yield* Effect.promise(() => response.json())
  return yield* Schema.decodeUnknownEffect(schema)(said)
})
/** What a path is answered with, by its number. */
const status = (bucket: ReturnType<typeof memory_bucket>, path: string, watch = true) => Effect.map(asked(bucket, path, watch), (response) => response.status)

const PERIOD = `steps=${encodeURIComponent('price-tried,demo-asked,booked')}&since=${NOW - 7 * DAY}`
const WEEK: ReadonlyArray<TKept> = [
  { started: NOW - 40 * DAY, steps: ['price-tried'] },
  { started: NOW - 5 * DAY, steps: [] },
  { started: NOW - 4 * DAY, steps: ['price-tried'], device: 'desktop' },
  { started: NOW - 3 * DAY, steps: ['price-tried'] },
  { started: NOW - 2 * DAY, steps: [], bot: true },
  { started: NOW - DAY, steps: ['price-tried', 'demo-asked', 'booked'] },
  { started: NOW - 1 },
]

describe('a period’s funnel', () => {
  it.effect('counts the period’s visits from their heads alone, by device, robots apart, and says what it covers', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW)
      const kept = yield* keeping(WEEK)
      const got: Array<string> = []
      const bucket = { ...kept, get: (key: string) => (got.push(key), kept.get(key)) }
      const answer = yield* read(FunnelAnswer, bucket, `/funnel?${PERIOD}`)
      assert.deepStrictEqual(
        { ...answer, until: 0, devices: 0 },
        {
          since: NOW - 7 * DAY,
          until: 0,
          whole: true,
          robots: 1,
          ours: 0,
          all: {
            visits: 4,
            unsaid: 1,
            before: 1,
            rows: [
              { step: 'price-tried', reached: 3, skipped: 0, left: 2 },
              { step: 'demo-asked', reached: 1, skipped: 0, left: 0 },
              { step: 'booked', reached: 1, skipped: 0, left: 0 },
            ],
          },
          devices: 0,
        },
      )
      assert.strictEqual(answer.devices.phone.rows[0]?.left, 1)
      assert.strictEqual(answer.devices.desktop.rows[0]?.left, 1)
      assert.deepStrictEqual(got, [])
    }),
  )

  it.effect('lists the very visits a drop counted, all of them or one device’s', () =>
    Effect.gen(function* () {
      const bucket = yield* keeping(WEEK)
      const answer = yield* read(FunnelAnswer, bucket, `/funnel?${PERIOD}`)
      const list = Effect.fnUntraced(function* (more: string) {
        const { replays } = yield* read(ReplayList, bucket, `/funnel/visits?${PERIOD}&until=${answer.until}&${more}`)
        return Arr.map(replays, (row) => (row.started - NOW) / DAY)
      })
      const listed = yield* Effect.all([list('far=0'), list('far=1'), list('far=1&device=desktop'), list('far=3')], { concurrency: 1 })
      assert.deepStrictEqual(listed, [[-5], [-3, -4], [-4], [-1]])
    }),
  )

  it.effect('hands a long drop over a page at a time, each visit once', () =>
    Effect.gen(function* () {
      const bucket = yield* keeping(Arr.map(Arr.range(1, 120), (at) => ({ started: NOW - at, steps: ['price-tried'] })))
      const page = Effect.fnUntraced(function* (cursor: string | null) {
        const from = cursor === null ? '' : `&cursor=${cursor}`
        return yield* read(ReplayList, bucket, `/funnel/visits?${PERIOD}&far=1${from}`)
      })
      const first = yield* page(null)
      const second = yield* page(first.cursor)
      const third = yield* page(second.cursor)
      const all = Arr.map([...first.replays, ...second.replays, ...third.replays], (row) => row.name)
      assert.isNull(third.cursor)
      assert.lengthOf(all, 120)
      assert.lengthOf(Arr.dedupe(all), 120)
    }),
  )

  it.effect('reads the newest visits and no more, and says it was not all of them', () =>
    Effect.gen(function* () {
      // A listing answers a thousand a time however many there are: here, always more to come.
      const listed: Array<number> = []
      const row = { ...head(NOW, { story: { ...STORY_NONE, steps: ['price-tried'] } }), chunks: 1, country: '', browser: '', device: 'phone' as const }
      const endless = Layer.succeed(
        Replays,
        Replays.of({
          ...(yield* Replays.pipe(Effect.provide(Replays.layerTest()))),
          list: (_, size = 0) => {
            const page = listed.push(size)
            return Effect.succeed({ replays: Arr.makeBy(size, (at) => ({ ...row, name: '', started: NOW - page * size - at })), cursor: String(page) })
          },
        }),
      )
      const { visits_in } = yield* Effect.promise(() => import('../src/funnel/serve'))
      const read = yield* visits_in({ since: 0 }).pipe(Effect.provide(endless))
      assert.strictEqual(read.visits.length, FUNNEL_MOST)
      assert.isFalse(read.whole)
      assert.strictEqual(read.since, read.visits.at(-1)?.started)
      assert.deepStrictEqual(listed, [1000, 1000, 1000, 1000, 1000])
    }),
  )

  it.effect('answers with nothing kept, and from the first visit when no period is named', () =>
    Effect.gen(function* () {
      const none = yield* read(FunnelAnswer, memory_bucket(), '/funnel?steps=booked')
      assert.strictEqual(none.all.visits, 0)
      assert.strictEqual(none.since, none.until)
      const kept = yield* keeping(WEEK)
      const all = yield* read(FunnelAnswer, kept, '/funnel?steps=booked')
      assert.strictEqual(all.since, NOW - 40 * DAY)
      assert.strictEqual(all.all.visits, 5)
    }),
  )

  it.effect('is for whoever may watch, and refuses steps that are none', () =>
    Effect.gen(function* () {
      const bucket = memory_bucket()
      const strangers = yield* Effect.all([status(bucket, '/funnel?steps=booked', false), status(bucket, '/funnel/visits?steps=booked&far=0', false)], { concurrency: 1 })
      assert.deepStrictEqual(strangers, [403, 403])
      const wrong = ['/funnel', '/funnel?steps=Not%20One', '/funnel/visits?steps=booked&far=99']
      const refused = yield* Effect.forEach(wrong, (path) => status(bucket, path), { concurrency: 1 })
      assert.deepStrictEqual(refused, [400, 400, 400])
      const down = { ...bucket, list: () => Promise.reject(new Error('down')) }
      const failed = yield* status(down, '/funnel?steps=booked')
      assert.strictEqual(failed, 502)
    }),
  )

  it.effect('leaves a span for the asking and one for the reading, with what they covered', () =>
    Effect.gen(function* () {
      const { spans, tracer } = spans_kept()
      const bucket = yield* keeping(WEEK)
      const { visits_in } = yield* Effect.promise(() => import('../src/funnel/serve'))
      yield* visits_in({ since: NOW - 7 * DAY, until: NOW }).pipe(Effect.provide(Replays.layerFrom(bucket)), Effect.withTracer(tracer))
      const reading = Arr.findFirst(spans, (span) => span.name === 'replay.funnel.read')
      assert.deepStrictEqual(
        Option.map(reading, (span) => [span.attributes.get('replay.visits'), span.attributes.get('replay.robots'), span.attributes.get('replay.whole')]),
        Option.some([5, 1, true]),
      )
    }),
  )

  it('is mounted by a product one route at a time, or asked for by a client', () => {
    assert.isDefined(funnel_route)
    assert.isDefined(funnel_visits_route)
    assert.isDefined(funnel_api('/api/admin'))
    assert.isTrue(Schema.is(Funnel)(funnel_of([], STEPS)))
    assert.isTrue(Schema.is(FunnelVisit)(head(NOW)))
  })

  it.effect('is the sample product’s too, behind its own watcher', () =>
    Effect.gen(function* () {
      const response = yield* Effect.promise(() => sample_door().fetch(new Request('https://sample.test/api/admin/replays/funnel?steps=booked')))
      assert.strictEqual(response.status, 200)
    }),
  )
})
