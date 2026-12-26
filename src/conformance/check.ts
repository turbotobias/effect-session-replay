/**
 * What both conformance suites are made of (`./index.ts`, `../conformance-marks`):
 * a check that says what it asked, what it expected and what came back; the
 * invented reader who asks; and what both ask alike — the gate, the words, the
 * nightly probe's visit and the count of visits not drawn.
 *
 * What a product's Worker or bucket throws is an answer too, one no check
 * expects: the run goes on, and the check that asked says it.
 */
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Equal from 'effect/Equal'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Record from 'effect/Record'
import * as Result from 'effect/Result'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'
import { Base64 } from 'effect/encoding'

import { clip } from '../domain/plain'
import { FORGOTTEN } from '../domain/shape'
import { not_recorded, type TGateRules, type TNotRecorded, type TTab } from '../gate'
import type { TReplayBucket } from '../seams'

/* ── A check ─────────────────────────────────────────────────────────────── */

/** One check of a suite: its name, whether it passed, and when it did not, what was asked, expected and came back. */
export const Check = Schema.Struct({
  name: Schema.String,
  ok: Schema.Boolean,
  detail: Schema.optionalKey(Schema.String),
})
export type TCheck = typeof Check.Type

/** The checks that did not pass, as one line each: what a product's test asserts is empty. */
export const failures = (checks: ReadonlyArray<TCheck>): ReadonlyArray<string> =>
  Arr.flatMap(checks, ({ name, ok, detail }) =>
    ok ? [] : [Predicate.isUndefined(detail) ? name : `${name} — ${detail}`],
  )

/** What a check compares, by name: values JSON can say, so a failed one prints them. */
const Found = Schema.Record(Schema.String, Schema.Unknown)
export type TFound = typeof Found.Type

const encode_found = Schema.encodeUnknownOption(Schema.fromJsonString(Schema.Unknown))

/** JSON of what a check found, for its detail; as text, what JSON cannot say. */
export const found_json = <A>(found: A): string => Option.getOrElse(encode_found(found), () => String(found))

/** As much as a failed check prints of what it expected, and of what came. */
const PRINTED_MOST = 600

const printed = (found: TFound): string => clip(found_json(found), PRINTED_MOST)

/**
 * One check: `came` holds everything `expected` names, equal to it. Anything
 * more in `came` is there to be printed, when it does not.
 */
export const check = (name: string, asked: string, expected: TFound, came: TFound): TCheck =>
  Record.every(expected, (value, key) => Equal.equals(came[key], value))
    ? { name, ok: true }
    : { name, ok: false, detail: `asked ${asked}; expected ${printed(expected)}; came back ${printed(came)}` }

/* ── Asking a product ────────────────────────────────────────────────────── */

/** Where the run's requests go: no host of anyone's. */
export const ORIGIN = 'http://conformance.test'

/** What a product's own code threw as the run asked it something. */
export class ErrorAsked extends Schema.TaggedError<ErrorAsked, { readonly brand: unique symbol }>()('ErrorAsked', {
  threw: Schema.String,
}) {}

/** A product's own code, run: what it threw as `ErrorAsked`. */
const attempt = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: (cause) => ErrorAsked.make({ threw: String(cause) }) })

/** What it threw, as the answer: a check that expects a number prints it. */
const or_threw = <A, R>(effect: Effect.Effect<A, ErrorAsked, R>) =>
  Effect.catchTag(effect, 'ErrorAsked', ({ threw }) => Effect.succeed({ threw }))

/** What the product's code did as it ran: `done`, or what it threw. */
export const done = Effect.fnUntraced(function* (run: () => Promise<void>) {
  yield* attempt(run)
  return 'done' as const
}, or_threw)

/** What the product's code answers of itself, or what it threw. */
export const told_by = Effect.fnUntraced(function* (say: () => Promise<string>) {
  return yield* Effect.catchTag(attempt(say), 'ErrorAsked', ({ threw }) => Effect.succeed(threw))
})

/** What a product's Worker answered: what it was asked, its status (or what it threw) and its body. */
export const Answer = Schema.Struct({
  asked: Schema.String,
  status: Schema.Union([Schema.Int, Schema.Struct({ threw: Schema.String })]),
  body: Schema.instanceOf(Uint8Array),
})
export type TAnswer = typeof Answer.Type

/** As much of a product's door as asking it takes. */
export interface TAskedDoor {
  readonly fetch: (request: Request) => Promise<Response>
  readonly bucket: TReplayBucket
}

/** A request, as a check names it: its method and its path, and as much of its query as says which visit. */
const asked_of = ({ method, url }: Request): string => clip(`${method} ${url.slice(ORIGIN.length)}`, 120)

/** A product's Worker, asked: what it answered, or `ErrorAsked`. */
export const fetched = Effect.fn('replay.conformance.fetch')(function* (door: TAskedDoor, request: Request) {
  yield* Effect.annotateCurrentSpan({ asked: asked_of(request) })
  return yield* attempt(() => door.fetch(request))
})

/** A request put to a product's Worker, and its answer read whole. */
export const ask = Effect.fnUntraced(function* (
  door: TAskedDoor,
  path: string,
  init: RequestInit = {},
): Effect.fn.Return<TAnswer> {
  const request = new Request(`${ORIGIN}${path}`, init)
  const asked = asked_of(request)
  return yield* fetched(door, request).pipe(
    Effect.flatMap((response) =>
      Effect.map(attempt(() => response.arrayBuffer()), (body) => ({ asked, status: response.status, body: new Uint8Array(body) })),
    ),
    Effect.catchTag('ErrorAsked', (error) =>
      Effect.succeed({ asked, status: { threw: error.threw }, body: new Uint8Array(0) }),
    ),
  )
})

/** Did the Worker take it: any 2xx. */
export const taken = ({ status }: TAnswer): boolean => Predicate.isNumber(status) && status >= 200 && status < 300

/** A body as text, as much of it as a check prints; bytes that are not text, as how many. */
const said = (body: Uint8Array): string => {
  const text = new TextDecoder().decode(body)
  return text.includes('\ufffd') ? `${body.byteLength} bytes` : clip(text, 200)
}

/** A check of an answer: its status and what it said are there to compare and to print, with `more`. */
export const answers = (name: string, answer: TAnswer, expected: TFound, more: TFound = {}): TCheck =>
  check(name, answer.asked, expected, { status: answer.status, said: said(answer.body), ...more })

/** Any refusal of a watcher the product does not know: which of the two is the product's choice. */
const REFUSAL = '401 or 403'

/** A check that the Worker refused. */
export const refuses = (name: string, answer: TAnswer): TCheck =>
  answers(name, answer, { status: REFUSAL }, answer.status === 401 || answer.status === 403 ? { status: REFUSAL } : {})

/** An answer's body, decoded: none for one that is not JSON, or not the shape. */
const read_as = <A>(schema: Schema.Codec<A, string>) => {
  const decode = Schema.decodeOption(schema)
  return (body: Uint8Array) => decode(new TextDecoder().decode(body))
}

/** A response's body, decoded by `schema`: none for a body that is not one. */
export const body_as = <A>(schema: Schema.Codec<A, string>) => {
  const read = read_as(schema)
  return Effect.fnUntraced(function* (response: Response) {
    const body = yield* Effect.promise(() => response.arrayBuffer())
    return read(new Uint8Array(body))
  })
}

/** How many objects a product's bucket holds, beside the notes of what was forgotten. */
export const kept_in = Effect.fn('replay.conformance.kept')(function* (bucket: TReplayBucket) {
  const page = yield* attempt(() => bucket.list({ prefix: '' }))
  return Arr.filter(page.objects, ({ key }) => !Str.startsWith(FORGOTTEN)(key)).length
}, or_threw)

/** What a product's bucket holds at `key`, as `as_text` says bytes, or that it holds nothing. */
export const kept_at = Effect.fn('replay.conformance.kept_at')(function* (bucket: TReplayBucket, key: string) {
  const object = yield* attempt(() => bucket.get(key))
  if (Predicate.isNull(object)) return 'nothing'
  const body = yield* attempt(() => object.arrayBuffer())
  return as_text(new Uint8Array(body))
}, or_threw)

/** Bytes as a check compares and prints them: base64. */
export const as_text = (bytes: Uint8Array): string => Base64.encode(bytes)

/** `gzip` for what `as_text` says of gzipped bytes (1f 8b, in base64), anything else as it came: what a check compares. */
export const gzip_said = <A>(kept: A): A | 'gzip' => (Predicate.isString(kept) && kept.startsWith('H4s') ? 'gzip' : kept)

/** gzip, as a tab does it. */
export const gzipped = Effect.fnUntraced(function* (text: string) {
  const buffer = yield* Effect.promise(() =>
    new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(),
  )
  return new Uint8Array(buffer)
})

/** A check of what a fresh door turns away: `status` is the answer, nothing is kept and the product is told of nothing. */
export const refused = Effect.fnUntraced(function* (
  name: string,
  status: number,
  door: TAskedDoor,
  asking: Effect.Effect<TAnswer>,
  told: () => number,
) {
  const answer = yield* asking
  const kept = yield* kept_in(door.bucket)
  return answers(name, answer, { status, kept: 0, told: 0 }, { kept, told: told() })
})

/* ── The gate ────────────────────────────────────────────────────────────── */

/** A reader on a phone, as the gate reads one. */
export const READER: TTab = {
  cookie: '',
  agent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  brands: undefined,
  automated: false,
  asked_not: false,
  able: true,
  path: '/',
}

/** The nightly probe's browser. */
const HEADLESS =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0 Safari/537.36'

const MACHINES = [
  'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  HEADLESS,
  'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
]

/** What a tab differs in from `READER`, and what the gate must say of it. */
type TGateCase = readonly [Partial<TTab>, TNotRecorded | 'recorded']

/** One check of the gate, over every tab it is about: those it says anything else of are named. */
const gate_check = (name: string, rules: TGateRules, tabs: ReadonlyArray<TGateCase>): TCheck => {
  const wrong = Arr.flatMap(tabs, ([tab, expected]) => {
    const came = not_recorded({ ...READER, ...tab }, rules) ?? 'recorded'
    return came === expected ? [] : [{ ...tab, expected, came }]
  })
  return check(name, `the gate of each such tab (${tabs.length})`, { wrong: [] }, { wrong })
}

/** What both suites are told of a product's gate: its rules, and pages on either side of them. */
export interface TGated {
  readonly rules: TGateRules
  readonly public_pages: ReadonlyArray<string>
  readonly private_pages: ReadonlyArray<string>
}

/** The gate, as the product's first load holds it. */
export const gate_checks = ({ rules, public_pages, private_pages }: TGated): ReadonlyArray<TCheck> => [
  gate_check('gate: records a reader on each public page', rules, Arr.map(public_pages, (path) => [{ path }, 'recorded'])),
  gate_check('gate: never records a private page', rules, Arr.map(private_pages, (path) => [{ path }, 'private'])),
  gate_check('gate: never records a machine', rules, [
    ...Arr.map(MACHINES, (agent): TGateCase => [{ agent }, 'machine']),
    [{ automated: true }, 'machine'],
  ]),
  gate_check('gate: never records a reader who asked not to be followed', rules, [[{ asked_not: true }, 'asked']]),
  gate_check('gate: never records a browser marked off, and records one marked on', rules, [
    [{ cookie: `a=1; ${rules.cookie}=off` }, 'owner'],
    [{ cookie: `${rules.cookie}=on` }, 'recorded'],
  ]),
]

/* ── The words ───────────────────────────────────────────────────────────── */

/** A word a console says: something, not only spaces. */
const Word = Schema.String.check(Schema.makeFilter((text: string) => Str.trim(text) !== '', { expected: 'a word' }))

/** The English's keys, each with a word. */
const words_like = (english: Readonly<Record<string, string>>) => Schema.Struct(Record.map(english, () => Word))

/** Does a product's words say each key the core's English says, each with a word. */
export const says_every = (english: Readonly<Record<string, string>>) => Schema.is(words_like(english))

/** The words of each language a product speaks: every key the English has. */
export const words_check = (
  name: string,
  english: Readonly<Record<string, string>>,
  languages: ReadonlyArray<Readonly<Record<string, string>>>,
): TCheck => {
  const read = Schema.decodeUnknownResult(words_like(english), { errors: 'all' })
  const wrong = Arr.flatMap(languages, (words, at) =>
    Result.match(read(words), { onFailure: (error) => [{ language: at + 1, error: String(error) }], onSuccess: () => [] }),
  )
  return check(
    name,
    `for ${Arr.join(Record.keys(english), ', ')} in each language`,
    { spoken: true, wrong: [] },
    { spoken: languages.length > 0, wrong },
  )
}

/* ── The nightly probe's visit, and the visits not drawn ─────────────────── */

/** The cookie the nightly probe's browser holds. */
export const probe_cookie = (rules: TGateRules): string => `${rules.cookie}=probe`

/** The gate lets the probe in, a machine though it is. */
export const probe_gate_check = (rules: TGateRules): TCheck =>
  gate_check('gate: records the nightly probe, a machine, when its browser says probe', rules, [
    [{ agent: HEADLESS, automated: true, cookie: probe_cookie(rules) }, 'recorded'],
  ])

/** What a probe's visit reads back as (`ProbeTaken`): each chunk's gzipped bytes, from base64. */
export const ProbeChunks = Schema.fromJsonString(Schema.Struct({ chunks: Schema.Array(Schema.Uint8ArrayFromBase64) }))

/** The probe's visit, asked for twice at `path`: given back once, `sent` byte for byte, then gone. */
export const probe_read_checks = Effect.fnUntraced(function* (
  name: string,
  door: TAskedDoor,
  path: string,
  sent: Uint8Array,
  shape: Schema.Codec<{ readonly chunks: ReadonlyArray<Uint8Array> }, string> = ProbeChunks,
) {
  const first = yield* ask(door, path, { method: 'POST' })
  const chunks = Option.match(read_as(shape)(first.body), {
    onNone: () => 'unreadable',
    onSome: (visit) => Arr.map(visit.chunks, as_text),
  })
  const second = yield* ask(door, path, { method: 'POST' })
  const kept = yield* kept_in(door.bucket)
  return [
    answers(name, first, { status: 200, chunks: [as_text(sent)] }, { chunks }),
    answers('probe: then gone, nothing left', second, { status: 404, kept: 0 }, { kept }),
  ]
})

/** What the health route answers (`ReplayHealth`): how many visits the players found wanting. */
export const HealthCount = Schema.fromJsonString(Schema.Struct({ undrawn: Schema.Finite }))

/** A check of the count the health route at `path` answers, with `more` it expects to have come. */
export const health_check = Effect.fnUntraced(function* (
  name: string,
  door: TAskedDoor,
  path: string,
  undrawn: number,
  more: { readonly expected: TFound; readonly came: TFound } = { expected: {}, came: {} },
) {
  const answer = yield* ask(door, path)
  const counted = Option.match(read_as(HealthCount)(answer.body), {
    onNone: () => 'unreadable',
    onSome: (health) => health.undrawn,
  })
  return answers(name, answer, { status: 200, undrawn, ...more.expected }, { undrawn: counted, ...more.came })
})
