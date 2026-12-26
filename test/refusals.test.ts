/**
 * A request turned away says why on its span, whatever turned it away — our own check, the product's seam, or the
 * platform before a handler ran — and never what a visitor typed.
 */
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Record from 'effect/Record'
import * as Tracer from 'effect/Tracer'
import { HttpRouter } from 'effect/http'

import { HEAD_HEADER, MAX_CHUNK_BYTES, MAX_HEAD_CHARS, head_header, replay_name, type TReplayHead } from '../src/domain/shape'
import { routes as handler_routes } from '../src/handler'
import { ErrorMarksVisits, ReplayMarksEvents, ReplayMarksVisits, replay_visits, type TReplayBucket, type TReplayVisits } from '../src/seams'
import { chunk_endpoint, open_endpoint, Replays, ReplayDoorLive } from '../src/server'
import { marks_chunk_route, marks_manifest_endpoint, MarksStore } from '../src/server-marks'
import { mounted, over_seams } from '../src/server/door'
import { memory_bucket, memory_visits, SAMPLE_WATCHER_KEY, sample_seams, sample_watcher } from '../src/testing'
import { spans_kept } from './serving'

const ID = 'a'.repeat(32)
const UUID = '0b8f9f8e-4a7c-4d2e-9f1a-2b3c4d5e6f70'
/** What a visitor typed, wherever it can ride: no span may hold it. */
const TYPED = 'typed-by-a-visitor'

const head = (started: number, over: Partial<TReplayHead> = {}): TReplayHead => ({
  started,
  last: started + 1_000,
  pages: [`/${TYPED}`],
  opened: 1,
  events: 1,
  bytes: 4,
  width: 390,
  height: 844,
  signed_in: false,
  referrer: TYPED,
  ...over,
})

const GZIP = new Uint8Array([31, 139, 8, 0])

type TSeams = {
  readonly bucket?: TReplayBucket
  readonly admits?: boolean
  readonly visits?: TReplayVisits
  readonly marks?: Partial<typeof ReplayMarksVisits.Service>
}

/** Both formats' doors over one product's seams. */
const served = ({ marks = {}, ...product }: TSeams) => {
  const seams = Layer.mergeAll(Replays.layer, ReplayDoorLive, MarksStore.layer).pipe(
    Layer.provideMerge(sample_seams(product)),
    Layer.merge(sample_watcher),
    Layer.merge(Layer.succeed(ReplayMarksVisits, { ...memory_visits().visits, ...marks })),
    Layer.merge(Layer.succeed(ReplayMarksEvents, { begun: () => Effect.void })),
  )
  const routes = HttpRouter.addAll(
    Effect.all(
      [
        mounted('POST', '/api/replay/:id/:seq([0-9]+)', chunk_endpoint),
        mounted('GET', '/api/admin/replays/:name', open_endpoint),
        Effect.succeed(HttpRouter.route('POST', '/api/replays', marks_chunk_route)),
        mounted('GET', '/api/watch/replays/:id', marks_manifest_endpoint),
      ],
      { concurrency: 1 },
    ),
  )
  return HttpRouter.toWebHandler(over_seams(routes, seams), { disableLogger: true }).handler
}

/** The status `handle` answers with, and what the span it was turned away on says of it, but the ids. */
const answered = Effect.fnUntraced(function* (handle: ReturnType<typeof served>, request: Request) {
  const { spans, tracer } = spans_kept()
  const answer = yield* Effect.promise(() => handle(request, Context.make(Tracer.Tracer, tracer)))
  const ours = Arr.map(spans, (span) => Arr.filter([...span.attributes], ([key]) => key.startsWith('replay.')))
  for (const [key, value] of Arr.flatten(ours)) assert.notInclude(String(value), TYPED, key)
  const said = Arr.findFirst(ours, Arr.some(([key]) => key === 'replay.refused' || key === 'replay.cf_unread'))
  return {
    status: answer.status,
    said: Record.fromEntries(Arr.filter(Option.getOrElse(said, () => []), ([key]) => key !== 'replay.id' && key !== 'replay.seq')),
  }
})

const chunk = (said: string, body: BodyInit = GZIP, headers: Readonly<Record<string, string>> = {}) =>
  new Request(`http://sample.test/api/replay/${ID}/0`, {
    method: 'POST',
    headers: { [HEAD_HEADER]: said, ...headers },
    body,
  })

const marks_chunk = (query: string, body: BodyInit = GZIP, headers: Readonly<Record<string, string>> = {}) =>
  new Request(`http://sample.test/api/replays?${query}`, {
    method: 'POST',
    headers: { 'sec-fetch-site': 'same-origin', ...headers },
    body,
    // A body that streams is sent one way.
    ...(body instanceof ReadableStream ? { duplex: 'half' } : {}),
  })
const ADDRESS = `id=${UUID}&seq=0&d=1000&paths=/${TYPED}`

/** A bucket whose every call fails. */
const down: TReplayBucket = {
  put: () => Promise.reject(new Error('down')),
  get: () => Promise.reject(new Error('down')),
  list: () => Promise.reject(new Error('down')),
  delete: () => Promise.reject(new Error('down')),
}

/** Every request in `cases`, by the check it falls to, is answered with its status and says its words. */
const turned_away = (
  handle: ReturnType<typeof served>,
  cases: Readonly<Record<string, readonly [Request, number, Readonly<Record<string, unknown>>]>>,
) =>
  Effect.forEach(
    Record.toEntries(cases),
    ([why, [request, status, said]]) =>
      Effect.map(answered(handle, request), (got) =>
        assert.deepStrictEqual(got, { status, said: { 'replay.why': why, ...said } }, why),
      ),
    { concurrency: 1, discard: true },
  )

/** Whose visit it was, said before the product is asked. */
const PERSONS = { 'replay.who': 'person/none' }

describe('a chunk turned away', () => {
  it.live('says which check it fell to, with the numbers', () =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      const said = head_header(head(now))
      const heavy = new Uint8Array(MAX_CHUNK_BYTES + 1)
      const most = { 'replay.most': MAX_CHUNK_BYTES }
      yield* turned_away(served({}), {
        head_heavy: [
          chunk(TYPED.repeat(MAX_HEAD_CHARS)),
          400,
          {
            'replay.refused': 'ReplayRefused',
            'replay.head_chars': TYPED.length * MAX_HEAD_CHARS,
            'replay.most': MAX_HEAD_CHARS,
          },
        ],
        said_heavy: [
          chunk(said, GZIP, { 'content-length': `${MAX_CHUNK_BYTES + 1}` }),
          413,
          { 'replay.refused': 'ReplayTooLarge', 'replay.bytes': MAX_CHUNK_BYTES + 1, ...most },
        ],
        // The platform stops reading at the most, before our handler runs.
        came_heavy: [chunk(said, heavy), 413, { 'replay.refused': 'RequestParseError' }],
        undecoded: [
          chunk(`{"started":"${TYPED}"}`),
          400,
          { 'replay.refused': 'HttpApiSchemaError', 'replay.part': 'Headers', 'replay.fields': `${HEAD_HEADER}.started` },
        ],
        empty: [chunk(said, new Uint8Array()), 400, { 'replay.refused': 'ReplayRefused', 'replay.bytes': 0 }],
      })
      const ahead = yield* answered(served({}), chunk(head_header(head(now + 2 * 86_400_000))))
      assert.deepInclude(ahead.said, { 'replay.why': 'started_ahead', 'replay.refused': 'ReplayRefused' })
      assert.isAbove(Number(ahead.said['replay.ahead_ms']), 86_400_000)
    }),
  )

  it.live('says what the product, its limiter or its bucket answered', () =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      const request = () => chunk(head_header(head(now, { tags: { user: 'ada' } })))
      const sizes = { 'replay.bytes': GZIP.byteLength }
      yield* turned_away(served({ admits: false }), {
        past_rate: [request(), 429, { 'replay.refused': 'ReplayTooMany', ...sizes }],
      })
      yield* turned_away(served({ visits: replay_visits({ coming: () => Effect.succeed('over') }) }), {
        visit_over: [request(), 410, { 'replay.refused': 'ReplayOver', ...PERSONS, ...sizes }],
      })
      const key = `heads/${replay_name(now, ID)}`
      // The product blanked a tag, which no head may carry: the head is not kept, and the tab is told to try again.
      yield* turned_away(served({ visits: replay_visits({ stored: () => ({ user: '' }) }) }), {
        head: [request(), 502, { 'replay.refused': 'ReplayUnavailable', 'replay.key': key, ...PERSONS, ...sizes }],
      })
      const failed = yield* answered(served({ bucket: down }), request())
      assert.strictEqual(failed.status, 502)
      assert.deepInclude(failed.said, { 'replay.refused': 'ReplayUnavailable', 'replay.why': 'store' })
    }),
  )

  it.live('kept, but with what Cloudflare said that did not read named, never said', () =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      const request = chunk(head_header(head(now)))
      Object.defineProperty(request, 'cf', { value: { country: 'NO', asn: TYPED, clientTcpRtt: 0 } })
      const got = yield* answered(served({}), request)
      assert.strictEqual(got.status, 204)
      assert.strictEqual(got.said['replay.cf_unread'], 'asn')
    }),
  )
})

describe('a console turned away', () => {
  it.effect('is told there is no such replay, or let in by nobody, and the span says which', () =>
    Effect.gen(function* () {
      const name = replay_name(1_760_000_000_000, ID)
      yield* turned_away(served({}), {
        not_found: [
          new Request(`http://sample.test/api/admin/replays/${name}`, { headers: { authorization: SAMPLE_WATCHER_KEY } }),
          404,
          { 'replay.refused': 'ReplayNotFound', 'replay.key': `heads/${name}` },
        ],
      })
      const nobody = HttpRouter.toWebHandler(handler_routes({ bucket: memory_bucket() }), { disableLogger: true })
      yield* turned_away(nobody.handler, {
        not_let_in: [new Request('http://sample.test/api/admin/replays'), 403, { 'replay.refused': 'ReplayForbidden' }],
      })
    }),
  )
})

describe('a marks chunk turned away', () => {
  it.effect('says which check it fell to, with the numbers', () =>
    Effect.gen(function* () {
      const most = { 'replay.most': MAX_CHUNK_BYTES }
      const cut = new ReadableStream({ start: (controller) => controller.error(new Error(TYPED)) })
      yield* turned_away(served({}), {
        elsewhere: [
          marks_chunk(ADDRESS, GZIP, { 'sec-fetch-site': 'cross-site' }),
          403,
          { 'replay.refused': 'ReplayForbidden' },
        ],
        address: [
          marks_chunk(`id=${TYPED}&seq=0&d=1000&paths=/`),
          400,
          { 'replay.refused': 'MarksRefused', 'replay.fields': 'id' },
        ],
        said_heavy: [
          marks_chunk(ADDRESS, GZIP, { 'content-length': `${MAX_CHUNK_BYTES + 1}` }),
          413,
          { 'replay.refused': 'ReplayTooLarge', 'replay.bytes': MAX_CHUNK_BYTES + 1, ...most },
        ],
        came_heavy: [
          marks_chunk(ADDRESS, new Uint8Array(MAX_CHUNK_BYTES + 1)),
          413,
          { 'replay.refused': 'ReplayTooLarge', ...most },
        ],
        // A body cut short is not one too large: the tab may send it again.
        cut_short: [marks_chunk(ADDRESS, cut), 400, { 'replay.refused': 'MarksRefused' }],
        not_a_chunk: [
          marks_chunk(ADDRESS, new TextEncoder().encode(TYPED)),
          400,
          { 'replay.refused': 'MarksRefused', 'replay.bytes': TYPED.length },
        ],
      })
    }),
  )

  it.effect('is a 502 when the product’s own visits do not answer, on the way in and at the manifest', () =>
    Effect.gen(function* () {
      const failed = () => Effect.fail(new ErrorMarksVisits({ cause: new Error('database down') }))
      const handle = served({ marks: { kept: failed, about: failed } })
      const said = { 'replay.refused': 'ReplayUnavailable' }
      const kept = yield* answered(handle, marks_chunk(ADDRESS))
      assert.strictEqual(kept.status, 502)
      assert.deepInclude(kept.said, { ...said, 'replay.why': 'visits' })
      yield* turned_away(handle, {
        visits: [
          new Request(`http://sample.test/api/watch/replays/${UUID}`, { headers: { authorization: SAMPLE_WATCHER_KEY } }),
          502,
          said,
        ],
      })
    }),
  )
})
