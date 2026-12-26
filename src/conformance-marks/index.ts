/**
 * What every product recording its pages as marks (`tt1`) must do, run
 * through the product's own seams: its gate rules, its words, and its Worker
 * with the core's marks door and watch wire mounted as it mounts them, over a
 * bucket the run gives it and the product's own `ReplayMarksVisits`. A product runs
 * it in its own tests (in-process, no network); a green run says the product
 * is the core.
 *
 * It sends one invented visit (`MARKS_CONFORMANCE_ID`), with bytes that are
 * no one's, through a door made for the run.
 */
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Predicate from 'effect/Predicate'
import * as Result from 'effect/Result'
import * as Schema from 'effect/Schema'

import {
  READER,
  answers,
  as_text,
  ask,
  check,
  gate_checks,
  gzip_said,
  gzipped,
  health_check,
  kept_at,
  probe_cookie,
  probe_gate_check,
  probe_read_checks,
  refused,
  refuses,
  told_by,
  words_check,
  type TAnswer,
} from '../conformance/check'
import { DrawnReport, MAX_CHUNK_BYTES } from '../domain/shape'
import type { TGateRules } from '../gate'
import { MARKS_FORMAT, MARKS_MAX_CHUNKS, MarkEvent, type TMarkEvent } from '../marks/format'
import { marks_chunk_key, marks_health_path, marks_path, marks_probe_path } from '../marks/visit'
import { MARKS_WORDS_EN, type TMarksWords, type TReplayBucket } from '../seams'

export { failures, type TCheck } from '../conformance/check'

/** One door of the product: its Worker over a bucket of the run's, and what its seams were told. */
export interface TMarksConformanceDoor {
  /** The product's Worker, as a fetch, with the core's marks door and watch wire mounted where it mounts them. */
  readonly fetch: (request: Request) => Promise<Response>
  /** What that Worker keeps chunks in. */
  readonly bucket: TReplayBucket
  /** How many chunks the product's `ReplayMarksVisits` was told were kept. */
  readonly kept: () => number
  /** How many visits the product's `ReplayMarksEvents` was told of. */
  readonly told: () => number
  /** Who the product's own row says made the run's visit (`TMarksKept.said`), `claude/agent`, say: checked when it is given. */
  readonly said?: () => Promise<string>
}

/** What a marks product hands the suite. */
export interface TMarksConformanceProduct {
  /** Its first load's gate: its cookie and its private pages (`TGateRules`). */
  readonly rules: TGateRules
  /** Its `ReplayTransport.base`: the door is `<base>/replays`. */
  readonly base: `/${string}` | ''
  /** Where it mounts the marks watch wire. */
  readonly watch: `/${string}`
  /** Headers its `ReplayWatcher` lets in (a key, a session's cookie). */
  readonly watcher: Readonly<Record<string, string>>
  /** Pages it records, and pages it never does. */
  readonly public_pages: ReadonlyArray<string>
  readonly private_pages: ReadonlyArray<string>
  /** Its marks player's words, each language it speaks. */
  readonly words: ReadonlyArray<TMarksWords>
  /** A fresh door: `admits` false turns every address away, as its limiter would. */
  readonly door: (admits: boolean) => TMarksConformanceDoor
}

/** The invented visit's id: no tab makes one of nines. */
export const MARKS_CONFORMANCE_ID = '99999999-9999-4999-8999-999999999999'

/** A chunk's marks, as the tab sends them: a JSON array. */
const MarksJson = MarkEvent.pipe(Schema.Array, Schema.fromJsonString)

/** What an address says the visit did so far: a tally's summary, in part (`MarksSummary`). */
const SaidSummary = Schema.fromJsonString(
  Schema.Struct({
    clicks: Schema.Int,
    input: Schema.Literals(['mouse', 'touch', '']),
    pages: Schema.Array(Schema.Tuple([Schema.String, Schema.Int])),
  }),
)

/** What a first chunk's address says of the device (`MarksClient`, in part). */
const SaidClient = Schema.fromJsonString(
  Schema.Struct({ time_zone: Schema.String, screen: Schema.Tuple([Schema.Int, Schema.Int]) }),
)

/** The watch wire's manifest of the run's visit, as it must be: both chunks, in tt1, started, live (`MarksManifest`). */
const BothChunks = Schema.fromJsonString(
  Schema.Struct({
    chunks: Schema.Tuple([Schema.Literal(0), Schema.Literal(1)]),
    format: Schema.Literal(MARKS_FORMAT),
    startedAt: Schema.Finite,
    live: Schema.Literal(true),
  }),
)
const read_manifest = Schema.decodeResult(BothChunks)

/** The probe's visit read back (`MarksProbeTaken`): its format, and each chunk's gzipped bytes, from base64. */
const ProbeTaken = Schema.fromJsonString(
  Schema.Struct({ format: Schema.Literal(MARKS_FORMAT), chunks: Schema.Array(Schema.Uint8ArrayFromBase64) }),
)

/** What a run sends: the product, and one invented visit's two chunks. */
interface TRun {
  readonly product: TMarksConformanceProduct
  /** The address of chunk `seq`, as a tab writes it, with `over` in its place. */
  readonly address: (seq: number, over?: Readonly<Record<string, string>>) => string
  /** The first chunk gzipped, and the second as a closing page sends it: plain JSON. */
  readonly first: Uint8Array<ArrayBuffer>
  readonly second: string
}

/** What the run's tab did, and the addresses it sends it to. The JSON is of our own values, so it cannot fail. */
const visit_of = Effect.fnUntraced(function* (product: TMarksConformanceProduct): Effect.fn.Return<TRun, Schema.SchemaError> {
  const page = product.public_pages[0] ?? '/'
  const events: ReadonlyArray<TMarkEvent> = [
    { k: 'start', t: 0, format: MARKS_FORMAT },
    { k: 'page', t: 0, path: page, title: 'Conformance', w: 390, h: 844, dh: 2000 },
    { k: 'move', t: 400, x: 10, y: 20 },
    { k: 'click', t: 900, x: 12, y: 22, tag: 'button', text: 'Go' },
  ]
  const summary = yield* Schema.encodeEffect(SaidSummary)({ clicks: 1, input: 'mouse', pages: [[page, 900]] })
  const client = yield* Schema.encodeEffect(SaidClient)({ time_zone: 'Europe/Oslo', screen: [390, 844] })
  const json = yield* Schema.encodeEffect(MarksJson)(events)
  const first = yield* gzipped(json)
  const second = yield* Schema.encodeEffect(MarksJson)([{ k: 'scroll', t: 5900, x: 0, y: 400 }])
  const address: TRun['address'] = (seq, over = {}) => {
    const query = new URLSearchParams({
      id: MARKS_CONFORMANCE_ID,
      seq: String(seq),
      d: String(900 + seq * 5000),
      paths: page,
      s: summary,
      f: MARKS_FORMAT,
      ...(seq === 0 ? { lang: 'en', w: '390', h: '844', e: client } : {}),
      ...over,
    })
    return `${marks_path(product.base)}?${query.toString()}`
  }
  return { product, address, first, second }
}, Effect.orDie)

/** A chunk put to the product's door, as a tab of its own site puts it. */
const send = (
  door: TMarksConformanceDoor,
  path: string,
  body: Uint8Array<ArrayBuffer> | string,
  headers: Readonly<Record<string, string>> = {},
) =>
  ask(door, path, {
    method: 'POST',
    headers: {
      'content-type': Predicate.isString(body) ? 'application/json' : 'application/octet-stream',
      'sec-fetch-site': 'same-origin',
      'user-agent': READER.agent,
      ...headers,
    },
    body,
  })

/** Where the watch wire has the visit `id`. */
const watched = (product: TMarksConformanceProduct, id: string = MARKS_CONFORMANCE_ID): string =>
  `${product.watch}/replays/${id}`

/** Does the manifest name both chunks: `true`, or why it does not. */
const names_both = ({ body }: TAnswer) =>
  Result.match(read_manifest(new TextDecoder().decode(body)), { onFailure: String, onSuccess: () => true })

/** Two chunks kept as a tab sends them, told to the product, and watched. */
const kept_checks = Effect.fnUntraced(function* ({ product, address, first, second }: TRun, door: TMarksConformanceDoor) {
  const headers = product.watcher
  const sent_first = yield* send(door, address(0), first)
  const kept_first = yield* kept_at(door.bucket, marks_chunk_key(MARKS_CONFORMANCE_ID, 0))
  const after_first = { told: door.told(), kept: door.kept() }
  const sent_second = yield* send(door, address(1), second)
  const kept_second = yield* kept_at(door.bucket, marks_chunk_key(MARKS_CONFORMANCE_ID, 1))
  const after_second = { told: door.told(), kept: door.kept() }
  const manifest = yield* ask(door, watched(product), { headers })
  const chunk = yield* ask(door, `${watched(product)}/chunks/0`, { headers })
  const stranger = yield* ask(door, watched(product))
  const missing = yield* ask(door, watched(product, '88888888-8888-4888-8888-888888888888'), { headers })
  const sent = as_text(first)
  return [
    answers(
      'ingest: a gzipped chunk is kept as sent, where a marks chunk is kept',
      sent_first,
      { status: 204, kept: sent },
      { kept: kept_first },
    ),
    check(
      'visits: what the chunk said is kept by the product',
      'how many chunks `ReplayMarksVisits` was told of, after one',
      { kept: 1 },
      after_first,
    ),
    check(
      'events: a visit begun is told once, on its first chunk',
      'how many visits `ReplayMarksEvents` was told of, after one chunk',
      { told: 1 },
      after_first,
    ),
    answers(
      'ingest: a closing page’s plain JSON is kept gzipped',
      sent_second,
      { status: 204, kept: 'gzip' },
      { kept: gzip_said(kept_second) },
    ),
    check(
      'events: the second chunk is not told again',
      'how many visits and chunks the product was told of, after two chunks',
      { told: 1, kept: 2 },
      after_second,
    ),
    answers(
      'watch: the manifest names both chunks, in tt1',
      manifest,
      { status: 200, names_both: true },
      { names_both: names_both(manifest) },
    ),
    answers('watch: a chunk reads back byte for byte', chunk, { status: 200, chunk: sent }, { chunk: as_text(chunk.body) }),
    refuses('watch: a reader the product does not let watch is refused', stranger),
    answers('watch: a visit there is none of is not found', missing, { status: 404 }),
  ]
})

/** What a door past its rate answers. */
const PAST_RATE = 429

/** What the door turns away, each through a fresh door: the status it answers with, and what is sent to it. */
const refused_checks = ({ product, address, first }: TRun) => {
  const cases: ReadonlyArray<
    readonly [
      name: string,
      status: number,
      path: string,
      body: Uint8Array<ArrayBuffer>,
      headers?: Readonly<Record<string, string>>,
    ]
  > = [
    [
      'ingest: a browser marked as the owner’s is answered as kept, and nothing is',
      204,
      address(0),
      first,
      { cookie: `${product.rules.cookie}=off` },
    ],
    ['ingest: a chunk from another site is refused', 403, address(0), first, { 'sec-fetch-site': 'cross-site' }],
    ['ingest: an id that is not one is refused', 400, address(0, { id: 'not-an-id' }), first],
    ['ingest: a number past the last is refused', 400, address(0, { seq: String(MARKS_MAX_CHUNKS) }), first],
    ['ingest: an empty chunk is refused', 400, address(0), new Uint8Array(0)],
    ['ingest: a body that is neither gzip nor JSON is refused', 400, address(0), new Uint8Array([1, 2, 3, 4])],
    ['ingest: a chunk too large is refused', 413, address(0), new Uint8Array(MAX_CHUNK_BYTES + 1)],
    ['ingest: an address past its rate is turned away', PAST_RATE, address(0), first],
  ]
  return Effect.forEach(
    cases,
    ([name, status, path, body, headers]) => {
      const door = product.door(status !== PAST_RATE)
      return refused(name, status, door, send(door, path, body, headers), () => door.told() + door.kept())
    },
    { concurrency: 1 },
  )
}

/** An AI agent's own browser, by its name. */
const AI_BROWSER =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Claude/20.3155.1 Chrome/156.0.8078.159 Safari/537.36'

/** Whose visit it is, in the product's own row: ours is kept and labelled, and a mark nobody signed makes nobody ours. */
const who_checks = ({ product, address, first }: TRun) => {
  const issued = '1766700000000'
  const cases: ReadonlyArray<readonly [name: string, headers: Readonly<Record<string, string>>, who: string]> = [
    ['who: a reader’s visit is a person’s', {}, 'person/none'],
    ['who: a visit in an AI agent’s own browser is kept, and labelled the agent’s', { 'user-agent': AI_BROWSER }, 'claude/agent'],
    [
      'who: a mark nobody signed leaves the visit a person’s',
      { cookie: `${product.rules.cookie}=owner.${issued}.${'A'.repeat(43)}` },
      'person/none',
    ],
  ]
  return Effect.map(
    Effect.forEach(
      cases,
      Effect.fnUntraced(function* ([name, headers, who]) {
        const door = product.door(true)
        const said = door.said
        if (Predicate.isUndefined(said)) return []
        const sent = yield* send(door, address(0), first, headers)
        return [answers(name, sent, { status: 204, who }, { who: yield* told_by(said) })]
      }),
      { concurrency: 1 },
    ),
    Arr.flatten,
  )
}

/** The nightly probe's visit, kept apart. */
const probe_checks = Effect.fnUntraced(function* ({ product, address, first }: TRun) {
  const door = product.door(true)
  const probed = yield* send(door, address(0), first, { cookie: probe_cookie(product.rules) })
  const manifest = yield* ask(door, watched(product), { headers: product.watcher })
  const told = { kept: door.kept(), told: door.told(), manifest: manifest.status }
  const read = yield* probe_read_checks(
    'probe: read back once, byte for byte, in tt1',
    door,
    marks_probe_path(product.base, MARKS_CONFORMANCE_ID),
    first,
    ProbeTaken,
  )
  return [
    probe_gate_check(product.rules),
    answers(
      'probe: a probe’s chunk is kept apart: no visit of the product’s, told to nothing',
      probed,
      { status: 204, kept: 0, told: 0, manifest: 404 },
      told,
    ),
    ...read,
  ]
})

/** What a player heard of the visit it drew, reported and counted, at the door that keeps the visit. */
const drawn_checks = Effect.fnUntraced(function* ({ product }: TRun, door: TMarksConformanceDoor) {
  const health = marks_health_path(product.base)
  const none = yield* health_check('health: the count of visits the players found wanting answers', door, health, 0)
  // Our own report, so its JSON cannot fail.
  const body = yield* Schema.encodeEffect(Schema.fromJsonString(DrawnReport))({
    player: 'conformance',
    problem: 'blank',
  }).pipe(Effect.orDie)
  const report = (headers: Readonly<Record<string, string>>) =>
    ask(door, `${watched(product)}/drawn`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body,
    })
  const stranger = yield* report({})
  const twice = yield* Effect.forEach([product.watcher, product.watcher], report, { concurrency: 1 })
  const counted = yield* health_check(
    'drawn: what a player heard is kept, once a visit, player and problem, and counted',
    door,
    health,
    1,
    { expected: { reported: [204, 204] }, came: { reported: Arr.map(twice, ({ status }) => status) } },
  )
  return [none, refuses('drawn: a reader the product does not let watch cannot report', stranger), counted]
})

/** The suite against one marks product. */
export const conformance_marks = Effect.fn('replay.conformance.marks')(function* (product: TMarksConformanceProduct) {
  const run = yield* visit_of(product)
  const door = product.door(true)
  const kept = yield* kept_checks(run, door)
  const turned_away = yield* refused_checks(run)
  const who = yield* who_checks(run)
  const probe = yield* probe_checks(run)
  const drawn = yield* drawn_checks(run, door)
  return [
    ...gate_checks(product),
    words_check('words: every key, in each language', MARKS_WORDS_EN, product.words),
    ...kept,
    ...turned_away,
    ...who,
    ...probe,
    ...drawn,
  ]
})
