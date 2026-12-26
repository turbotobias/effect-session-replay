/**
 * What every product's replay must do, run through the product's own seams:
 * its gate rules, its pages, its words, and its Worker with the core's ingest
 * mounted as it mounts it, over a bucket the run gives it. A product runs it
 * in its own tests (in-process, no network); a green run says the product is
 * the core.
 *
 * It sends one invented visit (`CONFORMANCE_ID`), with bytes that are no
 * one's, and forgets it at the end.
 */
import * as Arr from 'effect/Array'
import * as DateTime from 'effect/DateTime'
import * as Effect from 'effect/Effect'
import type * as Layer from 'effect/Layer'
import * as Predicate from 'effect/Predicate'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'
import { HttpClient, HttpClientError, HttpClientRequest, HttpClientResponse } from 'effect/http'
import { HttpApiClient } from 'effect/http-api'
import type { SqlClient, SqlError } from 'effect/sql'

import { replay_api } from '../api'
import type { TDomEvent } from '../domain/dom'
import { contacts_masked, masked_text } from '../domain/mask'
import {
  DomEventsJson,
  FORGOTTEN,
  HEAD_HEADER,
  MAX_CHUNK_BYTES,
  MAX_SEQ,
  head_header,
  replay_name,
  type TReplayHead,
} from '../domain/shape'
import type { TGateRules } from '../gate'
import { chunk_events } from '../player-dom'
import {
  DOM_WORDS_EN,
  chunk_path,
  forget_path,
  health_path,
  probe_path,
  type TDomMask,
  type TDomWords,
  type TReplayBucket,
  type TReplayWords,
  WORDS_EN,
} from '../seams'
import { sql_bucket } from '../server/sql'
import { Replays, type ErrorReplays } from '../server/store'
import {
  ORIGIN,
  READER,
  answers,
  as_text,
  ask,
  check,
  done,
  fetched,
  gate_checks,
  gzip_said,
  gzipped,
  health_check,
  kept_in,
  probe_cookie,
  probe_gate_check,
  probe_read_checks,
  refused,
  taken,
  words_check,
  type TCheck,
  type TFound,
} from './check'

export { Check, HealthCount, ProbeChunks, body_as, failures, found_json, says_every, type TCheck } from './check'

/** One door of the product: its Worker over a bucket of the run's, and what it was told. */
export interface TConformanceDoor {
  /** The product's Worker, as a fetch, with the core's ingest mounted at the product's base. */
  readonly fetch: (request: Request) => Promise<Response>
  /** What that Worker keeps replays in. */
  readonly bucket: TReplayBucket
  /** How many visits the product's `ReplayEvents` was told of. */
  readonly told: () => number
  /**
   * For the rrweb format's checks: make a visit over, as the product
   * would (past its caps, ended), so its next chunk is answered 410.
   */
  readonly end?: (id: string) => Promise<void>
}

/** What a product hands the suite. */
export interface TConformanceProduct {
  /** Its first load's gate: its cookie and its private pages (`TGateRules`). */
  readonly rules: TGateRules
  /** Its `ReplayTransport.base` (a product at the root mounts under a base for its run). */
  readonly base: `/${string}`
  /** Pages it records, and pages it never does. */
  readonly public_pages: ReadonlyArray<string>
  readonly private_pages: ReadonlyArray<string>
  /** Its console's words, each language it speaks. */
  readonly words: ReadonlyArray<TReplayWords>
  /** A fresh door: `admits` false turns every address away, as its limiter would. */
  readonly door: (admits: boolean) => TConformanceDoor
  /** For a product that records its pages with the DOM recorder (`effect-session-replay/record-dom`). */
  readonly dom?: TConformanceDom
  /**
   * For a product whose replays are in its database: its `SqlClient`, its
   * migrations applied (a migration that fails is a failed check).
   */
  readonly sql?: Layer.Layer<SqlClient.SqlClient, SqlError.SqlError>
}

/** What a product that records the rrweb format hands the suite beside the rest. */
export interface TConformanceDom {
  /** Its `ReplayMask`. */
  readonly mask: TDomMask
  /** Texts its `cut` must cut: each, and what must never be left of it. */
  readonly cuts: ReadonlyArray<{ readonly text: string; readonly never: string }>
  /** Tags its pages send that its store must never keep (`ReplayVisits.stored`): a key, say. */
  readonly secret_tags: ReadonlyArray<string>
  /** Its DOM player's words, each language its console speaks. */
  readonly words: ReadonlyArray<TDomWords>
}

/** The invented visit's id: no tab makes one of nines. */
export const CONFORMANCE_ID = '9'.repeat(32)

/** The SQL check's invented visit: no tab makes one of eights. */
export const SQL_ID = '8'.repeat(32)

/** What a run sends and looks for: the product, and one invented visit, started as the run did. */
interface TRun {
  readonly product: TConformanceProduct
  readonly started: number
  readonly head: TReplayHead
  /** The visit's name in the store. */
  readonly name: string
}

/** A chunk's bytes, in the log's format: no one's. */
const BYTES = new Uint8Array([31, 139, 8, 0, 1, 2, 3, 4])

/** What a door past its rate answers. */
const PAST_RATE = 429

/* ── Asking the product, and its store ───────────────────────────────────── */

/** What a push says other than a tab's own: headers beside its head's, and its body. */
interface TPushed {
  readonly headers?: Readonly<Record<string, string>>
  readonly body?: Uint8Array<ArrayBuffer> | string
}

/** A chunk, or any other push of a tab's, put to the product's Worker. */
const send = (run: TRun, door: TConformanceDoor, path: string, over: TPushed = {}) =>
  ask(door, path, {
    method: 'POST',
    headers: {
      [HEAD_HEADER]: head_header(run.head),
      'content-type': 'application/octet-stream',
      'user-agent': READER.agent,
      ...over.headers,
    },
    body: over.body ?? BYTES,
  })

/** Chunk `seq` of the run's visit, at the product's door. */
const chunk_at = ({ product }: TRun, seq: number): string => chunk_path(product.base, CONFORMANCE_ID, seq)

/** The wire's client, over the product's Worker in place of the network. */
const client_over = (door: TConformanceDoor) =>
  HttpClient.make((request, _url, signal) =>
    HttpClientRequest.toWeb(request, { signal }).pipe(
      // Our own address, so it is one.
      Effect.orDie,
      Effect.flatMap((web) => fetched(door, web)),
      Effect.mapBoth({
        onFailure: ({ threw }) =>
          new HttpClientError.HttpClientError({
            reason: new HttpClientError.TransportError({ request, description: threw }),
          }),
        onSuccess: (response) => HttpClientResponse.fromWeb(request, response),
      }),
    ),
  )

/** What was found, or what stopped it: a check that expects a find prints either. */
const or_stopped = <A extends TFound, E, R>(finding: Effect.Effect<A, E, R>) =>
  Effect.match(finding, {
    onFailure: (error): TFound => ({ stopped: String(error) }),
    onSuccess: (found): TFound => found,
  })

/** What the core's own store finds in a door's bucket, or what stopped it. */
const found_in = (bucket: TReplayBucket, find: (replays: Replays['Service']) => Effect.Effect<TFound, ErrorReplays>) =>
  Replays.use(find).pipe(
    // @effect-diagnostics-next-line strictEffectProvide:off each door has a bucket of its own, so its store is made where it is read
    Effect.provide(Replays.layerFrom(bucket)),
    Effect.mapError(({ _tag, reason }) => `${_tag} ${reason}`),
    or_stopped,
  )

/** Chunk `seq` of the visit `name`, as the store has it. */
const chunk_of = (replays: Replays['Service'], name: string, seq: number) =>
  Effect.map(replays.chunk(name, seq), (body) => new Uint8Array(body))

/** The rows of the store's list that are the visit `name`. */
const rows_of = (replays: Replays['Service'], name: string) =>
  Effect.map(replays.list(null), (list) => Arr.filter(list.replays, (row) => row.name === name))

/* ── The checks ──────────────────────────────────────────────────────────── */

/** The happy path, through the wire's own client: the contract and the product's mount agree. */
const kept_checks = Effect.fnUntraced(function* (run: TRun) {
  const { product, head, name, started } = run
  const door = product.door(true)
  const sent = yield* Effect.gen(function* () {
    const client = yield* HttpApiClient.makeWith(replay_api(product.base, '/unused'), {
      httpClient: client_over(door),
      baseUrl: ORIGIN,
    })
    yield* Effect.forEach(
      [0, 1],
      (seq) =>
        client.ingest.chunk({ params: { id: CONFORMANCE_ID, seq }, headers: { [HEAD_HEADER]: head }, payload: BYTES }),
      { concurrency: 1 },
    )
    return { sent: 'both' }
  }).pipe(or_stopped)
  const told = door.told()
  const found = yield* found_in(
    door.bucket,
    Effect.fnUntraced(function* (replays) {
      const rows = yield* rows_of(replays, name)
      const opened = yield* replays.open(name)
      const chunk = yield* chunk_of(replays, name, 0)
      return { listed: Arr.map(rows, (row) => row.chunks), opened: opened.chunks, chunk: as_text(chunk) }
    }),
  )
  const forgotten = yield* send(run, door, forget_path(product.base, CONFORMANCE_ID, started))
  const kept = yield* kept_in(door.bucket)
  return [
    check('ingest: two chunks sent through the wire’s client are kept', 'the wire’s client for chunks 0 and 1', { sent: 'both' }, sent),
    check('events: a visit begun is told once, on its first chunk', 'how many visits `ReplayEvents` was told of', { told: 1 }, { told }),
    check('store: the visit is listed, with its two chunks', `the store’s list for ${name}`, { listed: [2] }, found),
    check('store: opened, its chunks are 0 and 1', `the store to open ${name}`, { opened: [0, 1] }, found),
    check('store: a chunk reads back byte for byte', `the store for chunk 0 of ${name}`, { chunk: as_text(BYTES) }, found),
    answers('ingest: a tab forgets its replay whole', forgotten, { status: 204, kept: 0 }, { kept }),
  ]
})

/** What the door turns away, each through a fresh door: the status it answers with, and what is sent to it. */
const refused_checks = (run: TRun) => {
  const { product, head, started } = run
  const first = chunk_at(run, 0)
  const ahead = head_header({ ...head, started: started + 2 * 86_400_000 })
  const cases: ReadonlyArray<readonly [name: string, status: number, path: string, over?: TPushed]> = [
    [
      'ingest: a browser marked as the owner’s is answered as kept, and nothing is',
      204,
      first,
      { headers: { cookie: `${product.rules.cookie}=off` } },
    ],
    ['ingest: an id that is not one is refused', 400, chunk_path(product.base, 'not-an-id', 0)],
    ['ingest: a number past the last is refused', 400, chunk_at(run, MAX_SEQ + 1)],
    ['ingest: a head that is not one is refused', 400, first, { headers: { [HEAD_HEADER]: '{"started":1}' } }],
    ['ingest: a visit starting days ahead is refused', 400, first, { headers: { [HEAD_HEADER]: ahead } }],
    ['ingest: an empty chunk is refused', 400, first, { body: new Uint8Array(0) }],
    ['ingest: a chunk too large is refused', 413, first, { body: new Uint8Array(MAX_CHUNK_BYTES + 1) }],
    ['ingest: an address past its rate is turned away', PAST_RATE, first],
  ]
  return Effect.forEach(
    cases,
    ([name, status, path, over]) => {
      const door = product.door(status !== PAST_RATE)
      return refused(name, status, door, send(run, door, path, over), () => door.told())
    },
    { concurrency: 1 },
  )
}

/** Agents that say what drives them: a person's own, an AI agent's browser, a headless one. */
const AI_BROWSER =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Claude/20.3155.1 Chrome/156.0.8078.159 Safari/537.36'

/** Whose visit it is, said as it is kept: ours is kept and labelled, and a mark nobody signed makes nobody ours. */
const who_checks = (run: TRun) => {
  const { product, name } = run
  const forged = `${product.rules.cookie}=owner.${run.started}.${'A'.repeat(43)}`
  const cases: ReadonlyArray<readonly [name: string, headers: Readonly<Record<string, string>>, who: string]> = [
    ['who: a reader’s visit is a person’s', {}, 'person/none'],
    ['who: a visit in an AI agent’s own browser is kept, and labelled the agent’s', { 'user-agent': AI_BROWSER }, 'claude/agent'],
    ['who: a mark nobody signed leaves the visit a person’s', { cookie: forged }, 'person/none'],
  ]
  return Effect.forEach(
    cases,
    Effect.fnUntraced(function* ([said, headers, who]) {
      const door = product.door(true)
      const sent = yield* send(run, door, chunk_at(run, 0), { headers })
      const found = yield* found_in(door.bucket, (replays) =>
        Effect.map(rows_of(replays, name), (rows) => ({ who: Arr.map(rows, (row) => `${row.who ?? 'unsaid'}/${row.why ?? 'unsaid'}`) })),
      )
      return answers(said, sent, { status: 204, who: [who] }, found)
    }),
    { concurrency: 1 },
  )
}

/** The nightly probe's visit, kept apart, and the count of what the players found wanting. */
const probe_checks = Effect.fnUntraced(function* (run: TRun) {
  const { product, name, started } = run
  const door = product.door(true)
  const probed = yield* send(run, door, chunk_at(run, 0), { headers: { cookie: probe_cookie(product.rules) } })
  const found = yield* found_in(door.bucket, (replays) =>
    Effect.map(rows_of(replays, name), (rows) => ({ listed: Arr.map(rows, (row) => row.name) })),
  )
  const told = door.told()
  const read = yield* probe_read_checks(
    'probe: read back once, byte for byte',
    door,
    probe_path(product.base, CONFORMANCE_ID, started),
    BYTES,
  )
  const health = yield* health_check(
    'health: the count of replays the players found wanting answers',
    door,
    health_path(product.base),
    0,
  )
  return [
    probe_gate_check(product.rules),
    answers(
      'probe: a probe’s chunk is kept apart: listed nowhere, told to nothing',
      probed,
      { status: 204, told: 0, listed: [] },
      { told, ...found },
    ),
    ...read,
    health,
  ]
})

/** A visit the product calls over, sent one more chunk. */
const over_check = Effect.fnUntraced(function* (run: TRun, door: TConformanceDoor, body: Uint8Array<ArrayBuffer>) {
  const name = 'rrweb: a visit the product calls over is answered 410, and nothing more is kept'
  const end = door.end
  if (Predicate.isUndefined(end))
    return check(name, 'the product’s door for its `end`', { end: 'a function' }, { end: 'none' })
  const ended = yield* done(() => end(CONFORMANCE_ID))
  const before = yield* kept_in(door.bucket)
  const answer = yield* send(run, door, chunk_at(run, 2), { body })
  const kept = yield* kept_in(door.bucket)
  return answers(name, answer, { status: 410, ended: 'done', kept: before }, { ended, kept })
})

/** The rrweb format at the door, for a product that records its pages. */
const rrweb_checks = Effect.fnUntraced(function* (log: TRun, dom: TConformanceDom) {
  const { product, name, started } = log
  const tags = Record.fromEntries([
    ...Arr.map(dom.secret_tags, (tag) => [tag, 'k'.repeat(22)] as const),
    ['conformance', 'yes'] as const,
  ])
  const run: TRun = { ...log, head: { ...log.head, format: 'rrweb', tags } }
  const events: ReadonlyArray<TDomEvent> = [
    { type: 4, timestamp: started, data: { href: `${ORIGIN}/`, width: 390, height: 844 } },
  ]
  // Our own events, so their JSON cannot fail.
  const json = yield* Schema.encodeEffect(DomEventsJson)(events).pipe(Effect.orDie)
  const body = yield* gzipped(json)
  const door = product.door(true)
  const first = yield* send(run, door, chunk_at(run, 0), { body })
  const plain = yield* send(run, door, chunk_at(run, 1), { headers: { 'content-type': 'application/json' }, body: json })
  const found = yield* found_in(
    door.bucket,
    Effect.fnUntraced(function* (replays) {
      const rows = yield* rows_of(replays, name)
      const second = yield* chunk_of(replays, name, 1)
      const read = yield* Effect.match(chunk_events(second), { onFailure: String, onSuccess: (list) => list.length })
      return {
        listed: Arr.map(rows, (row) => row.format),
        visits: rows.length,
        secret: Arr.flatMap(rows, (row) => Arr.filter(dom.secret_tags, (tag) => Record.has(row.tags ?? {}, tag))),
        second: gzip_said(as_text(second)),
        events: read,
      }
    }),
  )
  const over = yield* over_check(run, door, body)
  yield* send(run, door, forget_path(product.base, CONFORMANCE_ID, started))
  return [
    answers(
      'rrweb: a visit in the rrweb format is kept, and listed as one',
      first,
      { taken: true, listed: ['rrweb'] },
      { taken: taken(first), ...found },
    ),
    check(
      'rrweb: a tag the product keeps secret is never stored',
      `the store for the tags of ${name}, sent with ${Arr.join(Record.keys(tags), ', ')}`,
      { visits: 1, secret: [] },
      found,
    ),
    answers(
      'rrweb: a closing page’s chunk, sent as it was, is kept gzipped and reads back',
      plain,
      { taken: true, second: 'gzip', events: 1 },
      { taken: taken(plain), ...found },
    ),
    over,
  ]
})

/** What the page recorder masks and cuts, and its player's words. */
const mask_checks = ({ mask, cuts, words }: TConformanceDom): ReadonlyArray<TCheck> => {
  const sample = 'Write to a.reader@example.com or call 081 234 5678, booked for 4.'
  const masked = contacts_masked(sample)
  const left = Arr.filter(cuts, (cut) => mask.cut(cut.text).includes(cut.never))
  return [
    check(
      'mask: every email and phone number is masked, wherever it stands',
      `the product’s mask of “${sample}”`,
      { left: [], rest: true, personal: masked },
      {
        left: Arr.filter(['example.com', '5678'], (secret) => masked.includes(secret)),
        rest: masked.includes('booked for 4'),
        personal: masked_text(mask.personal)(sample, null),
      },
    ),
    check(
      'mask: the product’s personal and left-out parts are named',
      'the product’s `ReplayMask` for a selector of each',
      { personal: true, blocked: true },
      { personal: Str.trim(mask.personal) !== '', blocked: Str.trim(mask.blocked) !== '' },
    ),
    check(
      'mask: the product’s cut leaves none of its keys',
      'the product’s `cut` of each text in `cuts`',
      { texts: true, left: [] },
      { texts: cuts.length > 0, left: Arr.map(left, (cut) => cut.never) },
    ),
    words_check('words: the DOM player’s words, in each language', DOM_WORDS_EN, words),
  ]
}

/** The store in the product's database: a visit put, read and forgotten, and an old one swept. */
const sql_checks = Effect.fnUntraced(function* (
  { started, head }: TRun,
  sql: Layer.Layer<SqlClient.SqlClient, SqlError.SqlError>,
) {
  const name = replay_name(started, SQL_ID)
  const kept = { ...head, chunks: 2, country: '', device: 'phone', browser: 'Safari' } as const
  const visit = Effect.fnUntraced(function* (replays: Replays['Service'], bucket: TReplayBucket) {
    yield* replays.put({ name, seq: 0, body: BYTES.slice().buffer, head: kept })
    yield* replays.put({ name, seq: 1, body: BYTES.slice().buffer, head: kept })
    const rows = yield* rows_of(replays, name)
    const opened = yield* replays.open(name)
    const chunk = yield* chunk_of(replays, name, 1)
    yield* replays.forget(name)
    const page = yield* Effect.promise(() => bucket.list({ prefix: '' }))
    const left = Arr.filter(page.objects, ({ key }) => key.includes(SQL_ID) && !Str.startsWith(FORGOTTEN)(key))
    // A visit that ended in 1970: the sweep finds it, and no visit of the product's.
    const old = { ...kept, started: 1, last: 1 }
    yield* replays.put({ name: replay_name(1, SQL_ID), seq: 0, body: BYTES.slice().buffer, head: old })
    const swept = yield* replays.sweep(2)
    return {
      listed: Arr.map(rows, (row) => row.chunks),
      opened: opened.chunks,
      chunk: as_text(chunk),
      left: left.length,
      swept,
      swept_any: swept > 0,
    }
  })
  const found = yield* sql_bucket().pipe(
    Effect.flatMap((bucket) => found_in(bucket, (replays) => visit(replays, bucket))),
    // @effect-diagnostics-next-line strictEffectProvide:off the product hands the run its database as a layer: this is the one place it is used
    Effect.provide(sql),
    or_stopped,
  )
  return [
    check(
      'sql: a visit is kept, listed, opened, read back and forgotten in the product’s database',
      `the product’s database for ${name}`,
      { listed: [2], opened: [0, 1], chunk: as_text(BYTES), left: 0 },
      found,
    ),
    check(
      'sql: retention sweeps an old visit from the product’s database',
      'the product’s database to sweep what ended in 1970',
      { swept_any: true },
      found,
    ),
  ]
})

/** The suite against one product. */
export const conformance = Effect.fn('replay.conformance.run')(function* (product: TConformanceProduct) {
  // The wall clock's now, never a test's: the product's Worker judges the visit by its own clock.
  const started = yield* Effect.sync(() => DateTime.toEpochMillis(DateTime.nowUnsafe()))
  const head: TReplayHead = {
    started,
    last: started + 1_000,
    pages: [product.public_pages[0] ?? '/'],
    opened: 1,
    events: 3,
    bytes: 0,
    width: 390,
    height: 844,
    signed_in: false,
    referrer: '',
    format: 'eui-log',
    build: 'conformance',
  }
  const run: TRun = { product, started, head, name: replay_name(started, CONFORMANCE_ID) }
  const { dom, sql } = product
  const kept = yield* kept_checks(run)
  const turned_away = yield* refused_checks(run)
  const who = yield* who_checks(run)
  const probe = yield* probe_checks(run)
  const rrweb = Predicate.isUndefined(dom) ? [] : yield* rrweb_checks(run, dom)
  const database = Predicate.isUndefined(sql) ? [] : yield* sql_checks(run, sql)
  return [
    ...gate_checks(product),
    words_check('words: every key, in each language', WORDS_EN, product.words),
    ...kept,
    ...turned_away,
    ...who,
    ...probe,
    ...rrweb,
    ...(Predicate.isUndefined(dom) ? [] : mask_checks(dom)),
    ...database,
  ]
})
