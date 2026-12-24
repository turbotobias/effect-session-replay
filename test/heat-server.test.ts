/** The heatmap's server half, over both stores: visits kept as a tab sends them, asked for a part at a time. */
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import * as Tracer from 'effect/Tracer'
import { HttpRouter } from 'effect/http'

import { PATH_KEPT } from '../src/domain/plain'
import { replay_name, type TReplay } from '../src/domain/shape'
import { handler, memory_bucket } from '../src/handler'
import { heat_counts, heat_device, heat_sum } from '../src/heat'
import { HeatAnswer, HeatPages } from '../src/heat/api'
import { HEAT_MOST, heat_pages_route, heat_route, heat_taken } from '../src/heat/server'
import { heat_pages, HeatVisits, type THeatList } from '../src/heat/visits'
import { ErrorMarksVisits } from '../src/seams'
import { gzip } from '../src/server/door'
import { Replays, watched_behind } from '../src/server'
import { MarksStore } from '../src/server-marks'
import { as_dom, as_marks, as_side, type TDid } from './heats'
import { json_of, spans_kept } from './serving'

const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 24)

/** One visit of `/pricing` by a phone: `n` says how many times it tapped, and how far it scrolled. */
const visit = (n: number): ReadonlyArray<TDid> => [
  { did: 'open', at: 0, path: '/pricing', w: 390, h: 800, page: 3000 },
  { did: 'scroll', at: 10, y: n * 70 },
  // `makeBy` makes one at least.
  ...Arr.makeBy(n, (tap): TDid => ({ did: 'tap', at: 1000 + tap * 3000, x: 100 + tap, y: 400, on: 'Buy' })).slice(0, n),
]
const id_of = (n: number) => String(n).padStart(32, '0')
const uuid_of = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const zipped = (value: unknown) => json_of(value).pipe(Effect.flatMap((text) => gzip(new TextEncoder().encode(text))))

const head = (n: number, format: 'rrweb' | 'eui-log', pages: ReadonlyArray<string>, bytes: number): Omit<TReplay, 'name'> => ({
  started: NOW - n * DAY,
  last: NOW - n * DAY + 60_000,
  pages: [...pages],
  opened: pages.length,
  events: 10,
  bytes,
  signed_in: false,
  referrer: '',
  width: 390,
  height: 800,
  build: '',
  format,
  chunks: 2,
  country: 'NO',
  device: 'phone',
  browser: 'Safari',
  os: 'iOS',
})

/** Kept: a visit a day back for each of 1 to `days`, every other in the DOM format, in two chunks. */
const kept = Effect.fnUntraced(function* (days: number, bytes = 1000) {
  const replays = yield* Replays
  const put = Effect.fnUntraced(function* (n: number) {
      const did = Arr.map(visit(n), (one) => ({ ...one, at: one.at + NOW - n * DAY }))
      const format = n % 2 === 0 ? ('rrweb' as const) : ('eui-log' as const)
      const chunk = (part: ReadonlyArray<TDid>) =>
        zipped(format === 'rrweb' ? as_dom(part) : { format, wire: 1, build: '', frames: [], side: as_side(part) })
      const name = replay_name(NOW - n * DAY, id_of(n))
      const said = head(n, format, n % 3 === 0 ? ['/pricing', '/about'] : ['/pricing'], bytes)
      const [first, second] = [yield* chunk(did.slice(0, 2)), yield* chunk(did.slice(2))]
      yield* replays.put({ name, seq: 0, body: first, head: said })
      yield* replays.put({ name, seq: 1, body: second, head: said })
  })
  yield* Effect.forEach(Arr.range(1, days), put, { concurrency: 1, discard: true })
})

const period = `since=${NOW - 30 * DAY}&until=${NOW}`
type TApp = (request: Request) => Promise<Response | undefined>
/** What `app` answers at `path`: its status, and its words. */
const answered = Effect.fnUntraced(function* (app: TApp, path: string) {
  const response = yield* Effect.promise(() => app(new Request(`https://shop.test${path}`)))
  const text = yield* Effect.promise(() => response?.text() ?? Promise.resolve(''))
  return { status: response?.status, text }
})
const asking = <A, I>(app: TApp, shape: Schema.Codec<A, I>) => {
  const read = Schema.decodeEffect(Schema.fromJsonString(shape))
  return Effect.fnUntraced(function* (path: string) {
    const { status, text } = yield* answered(app, path)
    assert.strictEqual(status, 200, text)
    return yield* read(text).pipe(Effect.orDie)
  })
}

type TAnswer = typeof HeatAnswer.Type
/** Every answer of a page's heatmap, one after another, summed as a console does. */
const whole = Effect.fnUntraced(function* (ask: (path: string) => Effect.Effect<TAnswer>, base: string) {
  const on = Effect.fnUntraced(function* (before: ReadonlyArray<TAnswer>, cursor: string): Effect.fn.Return<ReadonlyArray<TAnswer>> {
    const answer = yield* ask(`${base}&path=%2Fpricing${cursor}`)
    const answers = [...before, answer]
    return answer.cursor === null ? answers : yield* on(answers, `&cursor=${encodeURIComponent(answer.cursor)}`)
  })
  const answers = yield* on([], '')
  return { answers, heat: heat_sum(Arr.map(answers, (answer) => answer.heat)) }
})

describe('over the core’s own store', () => {
  it.effect('sums every visit of the period once, in both formats, however many answers it takes', () =>
    Effect.gen(function* () {
      const bucket = memory_bucket()
      yield* kept(45).pipe(Effect.provide(Replays.layerFrom(bucket)))
      const app = handler({ bucket, watch: () => true })
      const { answers, heat } = yield* whole(asking(app, HeatAnswer), `/api/admin/heat?${period}`)
      // 30 of the 45 are of the period: 1 + 2 + … + 30 taps.
      assert.strictEqual(heat.phone.reach.length, 30)
      assert.deepStrictEqual(heat_counts(heat.phone), { visits: 30, taps: 465, rage: 0, dead: 0 })
      assert.deepStrictEqual(Arr.map(answers, (answer) => [answer.visits, answer.unread]), [[30, 0]])
      assert.isTrue(Arr.some(heat.phone.reach, (reach) => reach.y === 2900))

      const pages = yield* asking(app, HeatPages)(`/api/admin/heat/pages?${period}`)
      assert.deepStrictEqual(pages, { pages: [{ path: '/pricing', visits: 30 }, { path: '/about', visits: 10 }], visits: 30, whole: true })
    }),
  )

  it.effect('takes no more than it may at once, and goes on where it stopped', () =>
    Effect.gen(function* () {
      const bucket = memory_bucket()
      // Four of these are past what one answer reads.
      yield* kept(10, HEAT_MOST.bytes / 4 + 1).pipe(Effect.provide(Replays.layerFrom(bucket)))
      const { answers, heat } = yield* whole(asking(handler({ bucket, watch: () => true }), HeatAnswer), `/api/admin/heat?${period}`)
      assert.deepStrictEqual(Arr.map(answers, (answer) => answer.visits), [3, 3, 3, 1])
      assert.deepStrictEqual(heat_counts(heat.phone), { visits: 10, taps: 55, rage: 0, dead: 0 })
    }),
  )

  it.effect('says what it could not read: a visit too large, and one whose chunks are gone', () =>
    Effect.gen(function* () {
      const bucket = memory_bucket()
      yield* kept(2).pipe(Effect.provide(Replays.layerFrom(bucket)))
      yield* Effect.promise(() => bucket.delete([`chunks/${id_of(1)}/00000`, `chunks/${id_of(1)}/00001`]))
      yield* Effect.gen(function* () {
        const replays = yield* Replays
        const name = replay_name(NOW - 3 * DAY, id_of(3))
        yield* replays.put({ name, seq: 0, body: new ArrayBuffer(8), head: head(3, 'rrweb', ['/pricing'], HEAT_MOST.visit_bytes + 1) })
      }).pipe(Effect.provide(Replays.layerFrom(bucket)))
      const { answers, heat } = yield* whole(asking(handler({ bucket, watch: () => true }), HeatAnswer), `/api/admin/heat?${period}`)
      assert.deepStrictEqual(Arr.map(answers, (answer) => [answer.visits, answer.unread]), [[1, 2]])
      assert.strictEqual(heat.phone.reach.length, 1)
    }),
  )

  it.effect('is for nobody the product does not let watch', () =>
    Effect.gen(function* () {
      const closed = handler({ bucket: memory_bucket() })
      const { status } = yield* answered(closed, `/api/admin/heat?${period}&path=/`)
      assert.strictEqual(status, 403)
    }),
  )
})

describe('over a marks product’s store and its own list', () => {
  const list: THeatList = {
    on: ({ path, cursor, most }) =>
      Effect.sync(() => {
        const after = Number(Option.getOrElse(cursor, () => '0'))
        const rows = Arr.filter(Arr.range(1, 50), (n) => n > after && path === '/pricing')
        return {
          visits: Arr.map(rows.slice(0, most), (n) => ({ id: uuid_of(n), bytes: 2000, chunks: 1, cursor: String(n) })),
          cursor: rows.length > most ? Option.some(String(rows[most - 1])) : Option.none(),
        }
      }),
    pages: () => Effect.succeed({ pages: heat_pages([['/pricing', '/pricing?a=1'], ['/']]), visits: 2, whole: true }),
  }
  const app = (over: THeatList, store: Layer.Layer<MarksStore>) =>
    HttpRouter.toWebHandler(
      HttpRouter.addAll([HttpRouter.route('GET', '/heat', heat_route), HttpRouter.route('GET', '/heat/pages', heat_pages_route)]).pipe(
        HttpRouter.provideRequest(Layer.mergeAll(Layer.provide(HeatVisits.of_marks(over), store), watched_behind)),
      ),
      { disableLogger: true },
    ).handler

  it.effect('reads the visits the product lists, and names what they tapped', () =>
    Effect.gen(function* () {
      const store = MarksStore.layerFrom(memory_bucket())
      yield* Effect.gen(function* () {
        const marks = yield* MarksStore
        yield* Effect.forEach(Arr.range(1, 50), (n) =>
          Effect.flatMap(zipped(as_marks(visit(n % 5))), (body) => marks.put({ id: uuid_of(n), seq: 0, body, format: 'tt1' })),
          { concurrency: 1, discard: true },
        )
      }).pipe(Effect.provide(store))
      const { answers, heat } = yield* whole(asking(app(list, store), HeatAnswer), `/heat?${period}`)
      assert.deepStrictEqual(Arr.map(answers, (answer) => answer.visits), [40, 10])
      assert.deepStrictEqual(heat_counts(heat.phone), { visits: 50, taps: 100, rage: 0, dead: 0 })
      assert.deepStrictEqual(Arr.dedupe(Arr.map(heat.phone.taps, (tap) => tap.name)), ['Buy'])
      const pages = yield* asking(app(list, store), HeatPages)(`/heat/pages?${period}`)
      assert.deepStrictEqual(pages.pages, [{ path: '/', visits: 1 }, { path: '/pricing', visits: 1 }])
    }),
  )

  it.effect('a period no date can say is refused before the product is asked', () =>
    Effect.gen(function* () {
      const never: THeatList = { on: () => Effect.die('asked'), pages: () => Effect.die('asked') }
      const status = (query: string) =>
        Effect.map(Effect.promise(() => app(never, MarksStore.layerTest())(new Request(`https://a.test${query}`))), (answer) => answer.status)
      const said = yield* Effect.forEach(['/heat?path=/&since=-1&until=1', '/heat?path=/&since=0&until=9e15', '/heat/pages?since=0&until=9e15'], status, { concurrency: 3 })
      assert.deepStrictEqual(said, [400, 400, 400])
    }),
  )

  it.effect('a product’s database that does not answer is a 502', () =>
    Effect.gen(function* () {
      const failing: THeatList = { ...list, on: () => Effect.fail(new ErrorMarksVisits({ cause: 'down' })) }
      const response = yield* Effect.promise(() => app(failing, MarksStore.layerTest())(new Request(`https://a.test/heat?${period}&path=/`)))
      assert.strictEqual(response.status, 502)
    }),
  )
})

describe('what one answer takes', () => {
  const listed = (bytes: number, chunks = 1) => ({ id: 'a', bytes, chunks, cursor: 'a' })
  it('as many as fit, one always, and one too large weighs nothing', () => {
    assert.strictEqual(heat_taken([]).length, 0)
    assert.strictEqual(heat_taken([listed(10, HEAT_MOST.chunks + 1), listed(10)]).length, 1)
    assert.strictEqual(heat_taken([listed(HEAT_MOST.visit_bytes + 1), listed(HEAT_MOST.bytes), listed(1)]).length, 2)
    assert.strictEqual(heat_device(1), 'phone')
  })
})

it.effect('a visit forgotten since it was listed has no parts, and one with a long address is found by its cut name', () =>
  Effect.gen(function* () {
    const long = `/${'a'.repeat(120)}`
    yield* kept(1)
    const replays = yield* Replays
    const name = replay_name(NOW - 2 * DAY, id_of(2))
    const did: ReadonlyArray<TDid> = Arr.map(visit(2), (one) => (one.did === 'open' ? { ...one, path: long } : one))
    const body = yield* zipped(as_dom(did))
    yield* replays.put({ name, seq: 0, body, head: head(2, 'rrweb', [long.slice(0, PATH_KEPT)], 1000) })
    const heat = yield* HeatVisits
    const read = (id: string) => heat.read({ id, bytes: 1, chunks: 1, cursor: '' })
    const parts = yield* read(name)
    assert.deepStrictEqual(Arr.map(parts, (part) => part.path), [long.slice(0, PATH_KEPT)])
    yield* replays.forget(name)
    const after = yield* read(name)
    assert.deepStrictEqual(after, [])
  }).pipe(Effect.provide(HeatVisits.of_replays.pipe(Layer.provideMerge(Replays.layerFrom(memory_bucket()))))),
)

it.effect('every answer is a span, and so is each visit it read', () =>
  Effect.gen(function* () {
    const { spans, tracer } = spans_kept()
    const bucket = memory_bucket()
    yield* Effect.gen(function* () {
      yield* kept(2)
      const heat = yield* HeatVisits
      const found = yield* heat.on({ path: '/pricing', since: 0, until: NOW, cursor: Option.none(), most: 1 })
      assert.strictEqual(Option.isSome(found.cursor), true)
      yield* Effect.forEach(found.visits, heat.read, { concurrency: 1, discard: true })
    }).pipe(Effect.provide(HeatVisits.of_replays.pipe(Layer.provideMerge(Replays.layerFrom(bucket)))), Effect.provideService(Tracer.Tracer, tracer))
    const names = Arr.map(spans, (span) => span.name)
    assert.includeMembers(names, ['replay.heat.visits', 'replay.heat.read', 'replay.heat.chunk'])
  }),
)
