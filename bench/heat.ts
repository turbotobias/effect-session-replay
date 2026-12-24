/**
 * What `scripts/heat.mjs` runs: a page's heatmap out of forty visits in each format, read on demand as the server does
 * (`../src/heat/server.ts`), against small sums kept as each chunk comes in. The bucket is in memory, each of its calls
 * waiting as long as one to R2 does.
 */
// @effect-diagnostics asyncFunction:off newPromise:off globalTimers:off preferEffectArray:off preferEffectString:off preferEffectRecord:off preferEffectNumber:off strictEffectProvide:off processEnv:off globalJson:off globalConsole:off a bench's own run: it measures the core, and nobody loads it
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'

import type { TDomEvent } from '../src/domain/dom'
import type { TSide } from '../src/domain/log'
import { replay_name } from '../src/domain/shape'
import { heat_of, heat_sum } from '../src/heat'
import { HEAT_MOST, heat_taken } from '../src/heat/server'
import { HeatVisits, parts_of_dom, parts_of_log, parts_of_marks } from '../src/heat/visits'
import { memory_bucket } from '../src/testing/bucket'
import type { TReplayBucket } from '../src/seams'
import { gzip } from '../src/server/door'
import { Replays } from '../src/server/store'
import { MarksStore } from '../src/server-marks/store'
import { as_dom, as_marks, as_side, type TDid } from '../test/heats'

const VISITS = 40
/** As many of them summed as each chunk comes in: each costs far more that way. */
const INGESTED = 6
const PAGES = 4
const MINUTES = 3
const SPAN = MINUTES * 60_000
const NOW = 1_798_000_000_000

/** A number from 0 to 1, the same each run. */
const seeded = (seed: number) => {
  const state = { at: seed * 7919 + 1 }
  return () => {
    state.at = (state.at * 48_271) % 2_147_483_647
    return state.at / 2_147_483_647
  }
}

/** Three minutes over four pages: a scroll a second while they read, a tap every six. */
const did = (n: number): ReadonlyArray<TDid> => {
  const random = seeded(n)
  const phone = n % 3 !== 0
  return Array.from({ length: PAGES }, (_, page) => {
    const start = (SPAN / PAGES) * page
    const opened: TDid = { did: 'open', at: start, path: page === 1 ? '/pricing' : `/page-${page}`, w: phone ? 390 : 1440, h: phone ? 800 : 900, page: 6000 }
    const doings = Array.from({ length: 45 }, (__, second): ReadonlyArray<TDid> => {
      const at = start + second * 1000 + 100
      return [
        { did: 'scroll', at, y: Math.round(random() * 5000) },
        ...(second % 6 === 5 ? [{ did: 'tap', at: at + 500, x: Math.round(random() * 390), y: Math.round(random() * 800), on: 'Buy' } as const] : []),
      ]
    }).flat()
    return [opened, ...doings]
  }).flat()
}

const WORDS = 'the race of many hills starts at dawn and ends when everybody is home for a late dinner by the sea'.split(' ')
const said = (random: () => number, words: number) => Array.from({ length: words }, () => WORDS[Math.floor(random() * WORDS.length)]).join(' ')

/** A page of 1,500 nodes, each with its classes, a paragraph in every third. */
const filled = (events: ReadonlyArray<TDomEvent>, n: number): ReadonlyArray<TDomEvent> => {
  const random = seeded(n)
  return events.flatMap((event): ReadonlyArray<TDomEvent> => {
    if (event.type !== 2) return [event]
    const nodes = Array.from({ length: 500 }, (_, at) => ({
      type: 2,
      id: 100 + at * 3,
      tagName: 'div',
      attributes: { class: `x${(at * 31) % 97} x${(at * 7) % 53} flex items-center gap-${at % 9}` },
      childNodes: [{ type: 2, id: 101 + at * 3, tagName: 'p', attributes: { class: `text-${at % 5}` }, childNodes: [{ type: 3, id: 102 + at * 3, textContent: said(random, 12) }] }],
    }))
    const add = { parentId: 3, nextId: null }
    return [
      event,
      { type: 3, timestamp: event.timestamp + 1, data: { source: 0, removes: [], texts: [], attributes: [], adds: nodes.map((node) => ({ ...add, node })) } },
      // A mouse's or a finger's moves, twice a second.
      ...Array.from({ length: 90 }, (_, at) => ({
        type: 3,
        timestamp: event.timestamp + at * 500,
        data: { source: 1, positions: Array.from({ length: 10 }, (__, to) => ({ x: Math.round(random() * 390), y: Math.round(random() * 800), id: 100, timeOffset: -to * 50 })) },
      })),
    ]
  })
}

type TFormat = 'marks' | 'log' | 'dom'
/** A visit's chunks, `ms` each, as its recorder sends them. */
const chunks_of = (format: TFormat, n: number): ReadonlyArray<unknown> => {
  const random = seeded(n + 1000)
  const doings = did(n)
  const cut = <A>(items: ReadonlyArray<A>, at: (item: A) => number, ms: number) =>
    Object.values(Object.groupBy(items, (item) => String(Math.floor(at(item) / ms)))).filter((part) => part !== undefined)
  if (format === 'marks') {
    const moves = Array.from({ length: SPAN / 100 }, (_, at) => ({ k: 'move', t: at * 100, x: Math.round(random() * 1440), y: Math.round(random() * 900) }) as const)
    return cut([...as_marks(doings), ...moves].toSorted((a, b) => a.t - b.t), (event) => event.t, 5_000)
  }
  if (format === 'dom') return cut(filled(as_dom(doings), n), (event) => event.timestamp, 5_000)
  const moves = Array.from({ length: SPAN / 100 }, (_, at): TSide => ({ _tag: 'Pointer', at: at * 100, x: Math.round(random() * 1440), y: Math.round(random() * 900) }))
  return cut([...as_side(doings), ...moves].toSorted((a, b) => a.at - b.at), (item) => item.at, 10_000).map((side) => ({
    format: 'eui-log',
    wire: 1,
    build: 'bench',
    side,
    frames: Array.from({ length: 20 }, (_, at) => ({ _tag: 'Update', instance: at, message: { _tag: 'Typed', value: said(random, 8) }, model: { text: said(random, 60), at } })),
  }))
}
const parts_of = { marks: parts_of_marks, log: parts_of_log, dom: parts_of_dom }

/** The bucket, each call `ms` long, counted. */
const slow = (bucket: TReplayBucket, ms: number) => {
  const calls = { get: 0, list: 0, put: 0 }
  const late = <A>(answer: Promise<A>) => new Promise<A>((resolve) => setTimeout(() => resolve(answer), ms))
  const over: TReplayBucket = {
    put: (...said) => ((calls.put += 1), late(bucket.put(...said))),
    get: (key) => ((calls.get += 1), late(bucket.get(key))),
    list: (asked) => ((calls.list += 1), late(bucket.list(asked))),
    delete: (keys) => bucket.delete(keys),
  }
  return { over, calls }
}

const uuid_of = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const cpu_ms = () => {
  const { user, system } = process.cpuUsage()
  return (user + system) / 1000
}
const median = (values: ReadonlyArray<number>) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0
const round = (value: number) => Math.round(value * 10) / 10

const measure = async (format: TFormat, latency: number, runs: number) => {
  const visits = await Promise.all(
    Array.from({ length: VISITS }, async (_, n) => {
      const chunks = chunks_of(format, n)
      const bodies = await Promise.all(chunks.map((chunk) => Effect.runPromise(gzip(new TextEncoder().encode(JSON.stringify(chunk))))))
      return { n, chunks, bodies, bytes: bodies.reduce((sum, body) => sum + body.byteLength, 0) }
    }),
  )
  // A listing gives a thousand keys, as R2's.
  const bucket = memory_bucket(1000)
  const list = visits.map(({ n, bodies, bytes }) => ({ id: uuid_of(n), bytes, chunks: bodies.length, cursor: String(n) }))
  const name_of = (n: number) => replay_name(NOW - n * 1000, String(n).padStart(32, '0'))
  await Effect.runPromise(
    Effect.gen(function* () {
      const marks = yield* MarksStore
      const replays = yield* Replays
      for (const { n, bodies, bytes } of visits)
        for (const [seq, body] of bodies.entries())
          if (format === 'marks') yield* marks.put({ id: uuid_of(n), seq, body, format: 'tt1' })
          else
            yield* replays.put({
              name: name_of(n),
              seq,
              body,
              head: {
                started: NOW - n * 1000,
                last: NOW,
                pages: ['/page-0', '/pricing', '/page-2', '/page-3'],
                opened: 4,
                events: 1,
                bytes,
                signed_in: false,
                referrer: '',
                width: 390,
                height: 800,
                format: format === 'dom' ? 'rrweb' : 'eui-log',
                chunks: seq + 1,
                country: 'NO',
                device: 'phone',
                browser: 'Safari',
              },
            })
    }).pipe(Effect.provide([MarksStore.layerFrom(bucket), Replays.layerFrom(bucket)])),
  )

  const { over, calls } = slow(bucket, latency)
  const layer =
    format === 'marks'
      ? Layer.provide(
          HeatVisits.of_marks({
            on: () => Effect.succeed({ visits: list, cursor: Option.none() }),
            pages: () => Effect.succeed({ pages: [], visits: 0, whole: true }),
          }),
          MarksStore.layerFrom(over),
        )
      : Layer.provide(HeatVisits.of_replays, Replays.layerFrom(over))
  const asked = Effect.gen(function* () {
    const heat = yield* HeatVisits
    const found = yield* heat.on({ path: '/pricing', since: 0, until: NOW * 2, cursor: Option.none(), most: HEAT_MOST.visits })
    const taken = heat_taken(found.visits)
    const read = yield* Effect.forEach(taken, (visit) => Effect.map(heat.read(visit), (parts) => heat_of(parts, '/pricing')), { concurrency: HEAT_MOST.at_once })
    return { heat: heat_sum(read), visits: taken.length }
  }).pipe(Effect.provide(layer))

  const demand: Array<{ wall: number; cpu: number }> = []
  let answer = { heat: heat_sum([]), visits: 0 }
  for (let run = 0; run <= runs; run += 1) {
    const [wall, cpu] = [performance.now(), cpu_ms()]
    answer = await Effect.runPromise(asked)
    if (run > 0) demand.push({ wall: performance.now() - wall, cpu: cpu_ms() - cpu })
  }
  const per_answer = { get: calls.get / (runs + 1), list: calls.list / (runs + 1) }

  // As each chunk comes in: the state read, the chunk unzipped, read and added to it, the state written.
  const ingest: Array<number> = []
  const some = visits.slice(0, INGESTED)
  const chunk_count = visits.reduce((sum, visit) => sum + visit.bodies.length, 0)
  for (let run = 0; run <= runs; run += 1) {
    const cpu = cpu_ms()
    for (const { bodies } of some) {
      let state = await Effect.runPromise(gzip(new TextEncoder().encode('[]')))
      for (const body of bodies) {
        const unzip = (bytes: ArrayBuffer) => new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
        const before = JSON.parse(await unzip(state)) as ReadonlyArray<unknown>
        const parts = parts_of[format]([JSON.parse(await unzip(body))])
        state = await Effect.runPromise(gzip(new TextEncoder().encode(JSON.stringify([...before, ...parts]))))
      }
    }
    if (run > 0) ingest.push(cpu_ms() - cpu)
  }

  const zipped = await Effect.runPromise(gzip(new TextEncoder().encode(JSON.stringify(answer.heat))))
  return {
    format,
    visit: { kB: round(Arr.reduce(visits, 0, (sum, visit) => sum + visit.bytes) / VISITS / 1000), chunks: chunk_count / VISITS },
    on_demand: {
      visits_an_answer: answer.visits,
      answer_ms: Math.round(median(demand.map((one) => one.wall))),
      answer_cpu_ms: Math.round(median(demand.map((one) => one.cpu))),
      cpu_ms_a_visit: round(median(demand.map((one) => one.cpu)) / answer.visits),
      calls_a_visit: round((per_answer.get + per_answer.list) / answer.visits),
      answer_kB: round(zipped.byteLength / 1000),
    },
    at_ingest: {
      cpu_ms_a_visit: round(median(ingest) / INGESTED),
      calls_a_visit: (chunk_count / VISITS) * 2,
      ms_a_chunk_waits: latency * 2,
    },
    taps: answer.heat.phone.taps.length + answer.heat.desktop.taps.length,
  }
}

const [latency, runs] = [Number(process.env['HEAT_MS'] ?? 30), Number(process.env['HEAT_RUNS'] ?? 3)]
for (const format of ['marks', 'log', 'dom'] as const) console.log(JSON.stringify(await measure(format, latency, runs)))
