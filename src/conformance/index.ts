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
import * as DateTime from 'effect/DateTime'
import * as Effect from 'effect/Effect'
import type * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Result from 'effect/Result'
import * as Schema from 'effect/Schema'
import { FetchHttpClient } from 'effect/http'
import { HttpApiClient } from 'effect/http-api'
import type { SqlClient, SqlError } from 'effect/sql'

import { replay_api } from '../api'
import type { TDomEvent } from '../domain/dom'
import {
  DomEventsJson,
  HEAD_HEADER,
  MAX_CHUNK_BYTES,
  MAX_SEQ,
  head_header,
  replay_name,
  type TReplayHead,
} from '../domain/shape'
import { contacts_masked, masked_text } from '../domain/mask'
import { not_recorded, type TGateRules, type TTab } from '../gate'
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
import { Replays } from '../server/store'

/** One check of the suite: its name, whether it passed, and what it found when it did not. */
export const Check = Schema.Struct({
  name: Schema.String,
  ok: Schema.Boolean,
  detail: Schema.optionalKey(Schema.String),
})
export type TCheck = typeof Check.Type

/** One door of the product: its Worker over a bucket of the run's, and what it was told. */
export interface TConformanceDoor {
  /** The product's Worker, as a fetch, with the core's ingest mounted at the product's base. */
  readonly fetch: (request: Request) => Promise<Response>
  /** What that Worker keeps replays in. */
  readonly bucket: TReplayBucket
  /** How many visits the product's `ReplayEvents` was told of. */
  readonly told: () => number
  /**
   * v0.2.0, for the rrweb format's checks: make a visit over, as the product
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
  /** v0.2.0: a product that records its pages with the DOM recorder (`effect-session-replay/record-dom`). */
  readonly dom?: TConformanceDom
  /**
   * v0.2.0: a product whose replays are in its database: its `SqlClient`, its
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

/** A reader on a phone, as the gate reads one. */
const READER: TTab = {
  cookie: '',
  agent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  brands: undefined,
  automated: false,
  asked_not: false,
  able: true,
  path: '/',
}

const MACHINES = [
  'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0 Safari/537.36',
  'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
]

/** A word a console says: something, not only spaces. */
const Word = Schema.String.check(Schema.makeFilter((text: string) => text.trim() !== ''))

/** Does a product's words say each key the core's English says, each with a word. */
export const says_every = (english: object) =>
  Schema.is(Schema.Struct(Object.fromEntries(Object.keys(english).map((key) => [key, Word]))))

/** JSON of what a check found, for its detail. */
export const found_json = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown))

/** What a probe's visit reads back as (`ProbeTaken`): each chunk's gzipped bytes, from base64. */
export const ProbeChunks = Schema.fromJsonString(Schema.Struct({ chunks: Schema.Array(Schema.Uint8ArrayFromBase64) }))

/** What the health route answers (`ReplayHealth`): how many visits the players found wanting. */
export const HealthCount = Schema.fromJsonString(Schema.Struct({ undrawn: Schema.Number }))

/** A response's body, decoded by `schema`: none for a body that is not one. */
export const body_as = <S extends Schema.Constraint>(schema: S) => {
  const decode = Schema.decodeUnknownEffect(schema)
  return Effect.fnUntraced(function* (response: Response) {
    const text = yield* Effect.promise(() => response.text())
    return yield* Effect.option(decode(text))
  })
}

/** The suite against one product. */
export const conformance = Effect.fn('conformance.run')(function* (product: TConformanceProduct) {
  const checks: Array<TCheck> = []
  const check = (name: string, ok: boolean | string) =>
    void checks.push(ok === true ? { name, ok: true } : { name, ok: false, detail: ok === false ? 'not as expected' : ok })

  /* ── The gate, as the product's first load holds it ── */

  const rules = product.rules
  check(
    'gate: records a reader on each public page',
    product.public_pages.every((path) => Predicate.isNull(not_recorded({ ...READER, path }, rules))) ||
      `turned away: ${product.public_pages.filter((path) => Predicate.isNotNull(not_recorded({ ...READER, path }, rules))).join(', ')}`,
  )
  check(
    'gate: never records a private page',
    product.private_pages.every((path) => not_recorded({ ...READER, path }, rules) === 'private') ||
      `recorded: ${product.private_pages.filter((path) => not_recorded({ ...READER, path }, rules) !== 'private').join(', ')}`,
  )
  check(
    'gate: never records a machine',
    MACHINES.every((agent) => not_recorded({ ...READER, agent }, rules) === 'machine') &&
      not_recorded({ ...READER, automated: true }, rules) === 'machine',
  )
  check('gate: never records a reader who asked not to be followed', not_recorded({ ...READER, asked_not: true }, rules) === 'asked')
  check(
    'gate: never records a browser marked off, and records one marked on',
    not_recorded({ ...READER, cookie: `a=1; ${rules.cookie}=off` }, rules) === 'owner' &&
      Predicate.isNull(not_recorded({ ...READER, cookie: `${rules.cookie}=on` }, rules)),
  )

  /* ── The words ── */

  check('words: every key, in each language', product.words.length > 0 && product.words.every(says_every(WORDS_EN)))

  /* ── The door, through the product's Worker ── */

  // The wall clock's now, never a test's: the product's Worker judges the visit by its own clock.
  const started = DateTime.toEpochMillis(yield* Effect.sync(DateTime.nowUnsafe))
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
  const name = replay_name(started, CONFORMANCE_ID)
  const bytes = new Uint8Array([31, 139, 8, 0, 1, 2, 3, 4])
  const origin = 'http://conformance.test'

  const send = (
    door: TConformanceDoor,
    path: string,
    init: { readonly head?: string; readonly body?: Uint8Array<ArrayBuffer>; readonly cookie?: string } = {},
  ) =>
    Effect.promise(() =>
      door.fetch(
        new Request(`${origin}${path}`, {
          method: 'POST',
          headers: {
            [HEAD_HEADER]: init.head ?? head_header(head),
            'content-type': 'application/octet-stream',
            'user-agent': READER.agent,
            ...Option.match(Option.fromUndefinedOr(init.cookie), { onNone: () => ({}), onSome: (cookie) => ({ cookie }) }),
          },
          body: init.body ?? bytes,
        }),
      ),
    ).pipe(Effect.map((response) => response.status))

  const kept = (bucket: TReplayBucket) =>
    Effect.promise(() => bucket.list({ prefix: '' })).pipe(Effect.map((page) => page.objects.length))

  // The happy path, through the wire's own client: the contract and the product's mount agree.
  const door = product.door(true)
  const api = replay_api(product.base, '/unused')
  const sent = yield* Effect.result(
    Effect.gen(function* () {
      const client = yield* HttpApiClient.make(api, { baseUrl: origin })
      yield* client.ingest.chunk({ params: { id: CONFORMANCE_ID, seq: 0 }, headers: { [HEAD_HEADER]: head }, payload: bytes })
      yield* client.ingest.chunk({ params: { id: CONFORMANCE_ID, seq: 1 }, headers: { [HEAD_HEADER]: head }, payload: bytes })
    }).pipe(Effect.provide(FetchHttpClient.layer), Effect.provideService(FetchHttpClient.Fetch, (input, init) => door.fetch(new Request(input, init)))),
  )
  check('ingest: two chunks sent through the wire’s client are kept', Result.isSuccess(sent) || `failed: ${String(Result.isFailure(sent) ? sent.failure : '')}`)
  check('events: a visit begun is told once, on its first chunk', door.told() === 1 || `told ${door.told()} times`)

  const read = yield* Effect.result(
    Effect.gen(function* () {
      const replays = yield* Replays
      const list = yield* replays.list(null)
      const opened = yield* replays.open(name)
      const chunk = yield* replays.chunk(name, 0)
      return { list, opened, chunk: new Uint8Array(chunk) }
    }).pipe(Effect.provide(Replays.layerFrom(door.bucket))),
  )
  if (Result.isSuccess(read)) {
    const { list, opened, chunk } = read.success
    check('store: the visit is listed, with its two chunks', list.replays.some((row) => row.name === name && row.chunks === 2))
    check('store: opened, its chunks are 0 and 1', opened.chunks.join() === '0,1')
    check('store: a chunk reads back byte for byte', chunk.join() === bytes.join())
  } else check('store: the visit is read back', `failed: ${read.failure._tag} ${read.failure.reason}`)

  const forgotten = yield* send(door, forget_path(product.base, CONFORMANCE_ID, started))
  check('ingest: a tab forgets its replay whole', forgotten === 204 && (yield* kept(door.bucket)) === 0 || `answered ${forgotten}`)

  // What the door turns away, each through a fresh door.
  const refused = Effect.fnUntraced(function* (
    name: string,
    expected: number,
    status: (door: TConformanceDoor) => Effect.Effect<number>,
  ) {
    const fresh = product.door(true)
    const answered = yield* status(fresh)
    const left = yield* kept(fresh.bucket)
    check(name, (answered === expected && left === 0 && fresh.told() === 0) || `answered ${answered}, kept ${left}, told ${fresh.told()}`)
  })
  yield* refused('ingest: a browser marked as the owner’s is answered as kept, and nothing is', 204, (door) =>
    send(door, chunk_path(product.base, CONFORMANCE_ID, 0), { cookie: `${rules.cookie}=off` }),
  )
  yield* refused('ingest: an id that is not one is refused', 400, (door) => send(door, chunk_path(product.base, 'not-an-id', 0)))
  yield* refused('ingest: a number past the last is refused', 400, (door) => send(door, chunk_path(product.base, CONFORMANCE_ID, MAX_SEQ + 1)))
  yield* refused('ingest: a head that is not one is refused', 400, (door) =>
    send(door, chunk_path(product.base, CONFORMANCE_ID, 0), { head: '{"started":1}' }),
  )
  yield* refused('ingest: a visit starting days ahead is refused', 400, (door) =>
    send(door, chunk_path(product.base, CONFORMANCE_ID, 0), { head: head_header({ ...head, started: started + 2 * 86_400_000 }) }),
  )
  yield* refused('ingest: an empty chunk is refused', 400, (door) =>
    send(door, chunk_path(product.base, CONFORMANCE_ID, 0), { body: new Uint8Array(0) }),
  )
  yield* refused('ingest: a chunk too large is refused', 413, (door) =>
    send(door, chunk_path(product.base, CONFORMANCE_ID, 0), { body: new Uint8Array(MAX_CHUNK_BYTES + 1) }),
  )
  const turned = product.door(false)
  const past = yield* send(turned, chunk_path(product.base, CONFORMANCE_ID, 0))
  check('ingest: an address past its rate is turned away', (past === 429 && (yield* kept(turned.bucket)) === 0) || `answered ${past}`)

  /* ── v0.5.0: the nightly probe's visit, kept apart, and the players' count ── */

  const probe_cookie = `${rules.cookie}=probe`
  check(
    'gate: records the nightly probe, a machine, when its browser says probe',
    Predicate.isNull(not_recorded({ ...READER, agent: MACHINES[1] ?? '', automated: true, cookie: probe_cookie }, rules)),
  )
  const probing = product.door(true)
  const probed = yield* send(probing, chunk_path(product.base, CONFORMANCE_ID, 0), { cookie: probe_cookie })
  const listed = yield* Effect.result(
    Replays.use((replays) => replays.list(null)).pipe(Effect.provide(Replays.layerFrom(probing.bucket))),
  )
  check(
    'probe: a probe’s chunk is kept apart: listed nowhere, told to nothing',
    (probed === 204 &&
      probing.told() === 0 &&
      Result.isSuccess(listed) &&
      !listed.success.replays.some((row) => row.name === name)) ||
      `answered ${probed}, told ${probing.told()}`,
  )
  const take = () =>
    Effect.promise(() =>
      probing.fetch(new Request(`${origin}${probe_path(product.base, CONFORMANCE_ID, started)}`, { method: 'POST' })),
    )
  const taken = yield* take()
  const taken_chunks = taken.status === 200 ? yield* body_as(ProbeChunks)(taken) : Option.none()
  check(
    'probe: read back once, byte for byte',
    Option.exists(taken_chunks, ({ chunks }) => chunks.length === 1 && chunks[0]?.join() === bytes.join()) ||
      `answered ${taken.status}`,
  )
  const again = yield* take()
  check('probe: then gone, nothing left', (again.status === 404 && (yield* kept(probing.bucket)) === 0) || `answered ${again.status}`)
  const health = yield* Effect.promise(() => probing.fetch(new Request(`${origin}${health_path(product.base)}`)))
  const counted = health.status === 200 ? yield* body_as(HealthCount)(health) : Option.none()
  check(
    'health: the count of replays the players found wanting answers',
    Option.exists(counted, ({ undrawn }) => undrawn === 0) || `answered ${health.status}`,
  )

  /* ── v0.2.0: the rrweb format, for a product that records its pages ── */

  const dom = product.dom
  if (Predicate.isNotUndefined(dom)) {
    const rrweb_head: TReplayHead = {
      ...head,
      format: 'rrweb',
      tags: Object.fromEntries([...dom.secret_tags.map((tag) => [tag, 'k'.repeat(22)] as const), ['conformance', 'yes'] as const]),
    }
    const events: ReadonlyArray<TDomEvent> = [{ type: 4, timestamp: started, data: { href: `${origin}/`, width: 390, height: 844 } }]
    // Our own events, so their JSON cannot fail.
    const events_json = yield* Schema.encodeEffect(DomEventsJson)(events).pipe(Effect.orDie)
    const at = product.door(true)
    const zipped = new Uint8Array(
      yield* Effect.promise(() =>
        new Response(new Blob([events_json]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(),
      ),
    )
    const first = yield* send(at, chunk_path(product.base, CONFORMANCE_ID, 0), { head: head_header(rrweb_head), body: zipped })
    const plain = yield* Effect.promise(() =>
      at.fetch(
        new Request(`${origin}${chunk_path(product.base, CONFORMANCE_ID, 1)}`, {
          method: 'POST',
          headers: { [HEAD_HEADER]: head_header(rrweb_head), 'content-type': 'application/json', 'user-agent': READER.agent },
          body: events_json,
        }),
      ),
    ).pipe(Effect.map((response) => response.status))
    const stored = yield* Effect.result(
      Effect.gen(function* () {
        const replays = yield* Replays
        const list = yield* replays.list(null)
        const second = yield* replays.chunk(name, 1)
        return { row: list.replays.find((row) => row.name === name), second: new Uint8Array(second) }
      }).pipe(Effect.provide(Replays.layerFrom(at.bucket))),
    )
    const row = Result.isSuccess(stored) ? stored.success.row : undefined
    check('rrweb: a visit in the rrweb format is kept, and listed as one', (first < 300 && row?.format === 'rrweb') || `answered ${first}, listed ${row?.format ?? 'nothing'}`)
    check(
      'rrweb: a tag the product keeps secret is never stored',
      (Predicate.isNotUndefined(row) && dom.secret_tags.every((tag) => Predicate.isUndefined(row.tags?.[tag]))) ||
        `stored: ${found_json(row?.tags ?? {})}`,
    )
    const read_back = Result.isSuccess(stored)
      ? Option.some(yield* Effect.result(chunk_events(stored.success.second)))
      : Option.none()
    check(
      'rrweb: a closing page’s chunk, sent as it was, is kept gzipped and reads back',
      (plain < 300 &&
        Result.isSuccess(stored) &&
        stored.success.second[0] === 0x1f &&
        Option.exists(read_back, (read) => Result.isSuccess(read) && read.success.length === 1)) ||
        `answered ${plain}`,
    )
    const end = at.end
    if (Predicate.isUndefined(end)) check('rrweb: a visit the product calls over is answered 410, and nothing more is kept', 'the product’s door cannot end a visit (`end`)')
    else {
      yield* Effect.promise(() => end(CONFORMANCE_ID))
      const before = yield* kept(at.bucket)
      const over = yield* send(at, chunk_path(product.base, CONFORMANCE_ID, 2), { head: head_header(rrweb_head), body: zipped })
      check('rrweb: a visit the product calls over is answered 410, and nothing more is kept', (over === 410 && (yield* kept(at.bucket)) === before) || `answered ${over}`)
    }
    yield* send(at, forget_path(product.base, CONFORMANCE_ID, started))

    const sample = 'Write to a.reader@example.com or call 081 234 5678, booked for 4.'
    const personal = masked_text(dom.mask.personal)
    check(
      'mask: every email and phone number is masked, wherever it stands',
      (() => {
        const masked = contacts_masked(sample)
        return !masked.includes('example.com') && !masked.includes('5678') && masked.includes('booked for 4') && personal(sample, null) === masked
      })(),
    )
    check('mask: the product’s personal and left-out parts are named', dom.mask.personal.trim() !== '' && dom.mask.blocked.trim() !== '')
    check(
      'mask: the product’s cut leaves none of its keys',
      (dom.cuts.length > 0 && dom.cuts.every((cut) => !dom.mask.cut(cut.text).includes(cut.never))) ||
        `left: ${dom.cuts.filter((cut) => dom.mask.cut(cut.text).includes(cut.never)).map((cut) => cut.never).join(', ')}`,
    )
    check('words: the DOM player’s words, in each language', dom.words.length > 0 && dom.words.every(says_every(DOM_WORDS_EN)))
  }

  /* ── v0.2.0: the store in the product's database ── */

  const sql = product.sql
  if (Predicate.isNotUndefined(sql)) {
    const sql_name = replay_name(started, SQL_ID)
    const round = yield* Effect.result(
      Effect.gen(function* () {
        const bucket = yield* sql_bucket()
        const replays = yield* Replays.pipe(Effect.provide(Replays.layerFrom(bucket)))
        const where = { chunks: 2, country: '', device: 'phone', browser: 'Safari' } as const
        yield* replays.put({ name: sql_name, seq: 0, body: bytes.slice().buffer, head: { ...head, ...where } })
        yield* replays.put({ name: sql_name, seq: 1, body: bytes.slice().buffer, head: { ...head, ...where } })
        const listed = (yield* replays.list(null)).replays.some((row) => row.name === sql_name && row.chunks === 2)
        const opened = (yield* replays.open(sql_name)).chunks.join()
        const read = new Uint8Array(yield* replays.chunk(sql_name, 1)).join()
        yield* replays.forget(sql_name)
        const left = (yield* Effect.promise(() => bucket.list({ prefix: '' }))).objects.filter((object) => object.key.includes(SQL_ID)).length
        // A visit that ended in 1970: the sweep finds it, and no visit of the product's.
        const old_name = replay_name(1, SQL_ID)
        yield* replays.put({ name: old_name, seq: 0, body: bytes.slice().buffer, head: { ...head, started: 1, last: 1, ...where } })
        const swept = yield* replays.sweep(2)
        return { listed, opened, read, left, swept }
      }).pipe(Effect.provide(sql)),
    )
    check(
      'sql: a visit is kept, listed, opened, read back and forgotten in the product’s database',
      (Result.isSuccess(round) &&
        round.success.listed &&
        round.success.opened === '0,1' &&
        round.success.read === bytes.join() &&
        round.success.left === 0) ||
        (Result.isFailure(round) ? `failed: ${String(round.failure)}` : `found ${found_json(round.success)}`),
    )
    check('sql: retention sweeps an old visit from the product’s database', Result.isSuccess(round) && round.success.swept >= 1)
  }

  return checks
})

/** The SQL check's invented visit: no tab makes one of eights. */
export const SQL_ID = '8'.repeat(32)

/** The checks that did not pass, as one line each: what a product's test asserts is empty. */
export const failures = (checks: ReadonlyArray<TCheck>): ReadonlyArray<string> =>
  checks.flatMap((check) => (check.ok ? [] : [`${check.name}${Option.match(Option.fromUndefinedOr(check.detail), { onNone: () => '', onSome: (detail) => ` — ${detail}` })}`]))
