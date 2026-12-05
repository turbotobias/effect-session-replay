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
import * as Effect from 'effect/Effect'

import type { TCheck } from '../conformance'
import { not_recorded, type TGateRules, type TTab } from '../gate'
import { MAX_CHUNK_BYTES } from '../domain/shape'
import { MARKS_FORMAT, MARKS_MAX_CHUNKS, type TMarkEvent } from '../marks/format'
import { marks_chunk_key, marks_health_path, marks_path, marks_probe_path } from '../marks/visit'
import { MARKS_WORDS_EN, type TMarksWords, type TReplayBucket } from '../seams'

export { failures, type TCheck } from '../conformance'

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
]

const ORIGIN = 'http://conformance.test'

/** gzip, as a tab does it. */
const gzip = (text: string) =>
  Effect.promise(() =>
    new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(),
  ).pipe(Effect.map((buffer) => new Uint8Array(buffer)))

const bytes_of = (bucket: TReplayBucket, key: string) =>
  Effect.promise(async () => {
    const object = await bucket.get(key)
    return object === null ? null : new Uint8Array(await object.arrayBuffer())
  })

const count_in = (bucket: TReplayBucket) =>
  Effect.promise(() => bucket.list({ prefix: '' })).pipe(Effect.map((page) => page.objects.length))

/** The suite against one marks product. */
export const conformance_marks = Effect.fn('Conformance.marks')(function* (product: TMarksConformanceProduct) {
  const checks: Array<TCheck> = []
  const check = (name: string, ok: boolean | string) =>
    void checks.push(
      ok === true ? { name, ok: true } : { name, ok: false, detail: ok === false ? 'not as expected' : ok },
    )

  /* ── The gate, as the product's first load holds it ── */

  const rules = product.rules
  check(
    'gate: records a reader on each public page',
    product.public_pages.every((path) => not_recorded({ ...READER, path }, rules) === null) ||
      `turned away: ${product.public_pages.filter((path) => not_recorded({ ...READER, path }, rules) !== null).join(', ')}`,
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
  check(
    'gate: never records a reader who asked not to be followed',
    not_recorded({ ...READER, asked_not: true }, rules) === 'asked',
  )
  check(
    'gate: never records a browser marked off',
    not_recorded({ ...READER, cookie: `a=1; ${rules.cookie}=off` }, rules) === 'owner',
  )

  /* ── The words ── */

  check(
    'words: every key, in each language',
    product.words.length > 0 &&
      product.words.every((words) =>
        Object.keys(MARKS_WORDS_EN).every((key) => {
          const said: unknown = Reflect.get(words, key)
          return typeof said === 'string' && said.trim() !== ''
        }),
      ),
  )

  /* ── The door, through the product's Worker ── */

  const id = MARKS_CONFORMANCE_ID
  const page = product.public_pages[0] ?? '/'
  const events: ReadonlyArray<TMarkEvent> = [
    { k: 'start', t: 0, format: MARKS_FORMAT },
    { k: 'page', t: 0, path: page, title: 'Conformance', w: 390, h: 844, dh: 2000 },
    { k: 'move', t: 400, x: 10, y: 20 },
    { k: 'click', t: 900, x: 12, y: 22, tag: 'button', text: 'Go' },
  ]
  const address = (seq: number, over: Readonly<Record<string, string>> = {}) =>
    new URLSearchParams({
      id,
      seq: String(seq),
      d: String(900 + seq * 5000),
      paths: page,
      s: JSON.stringify({ clicks: 1, input: 'mouse', pages: [[page, 900]] }),
      f: MARKS_FORMAT,
      ...(seq === 0
        ? { lang: 'en', w: '390', h: '844', e: JSON.stringify({ time_zone: 'Europe/Oslo', screen: [390, 844] }) }
        : {}),
      ...over,
    }).toString()
  const first = yield* gzip(JSON.stringify(events))
  const second = JSON.stringify([{ k: 'scroll', t: 5900, x: 0, y: 400 }])

  const send = (
    door: TMarksConformanceDoor,
    query: string,
    body: Uint8Array<ArrayBuffer> | string,
    headers: Readonly<Record<string, string>> = {},
  ) =>
    Effect.promise(() =>
      door.fetch(
        new Request(`${ORIGIN}${marks_path(product.base)}?${query}`, {
          method: 'POST',
          headers: {
            'content-type': typeof body === 'string' ? 'application/json' : 'application/octet-stream',
            'sec-fetch-site': 'same-origin',
            'user-agent': READER.agent,
            ...headers,
          },
          body,
        }),
      ),
    ).pipe(Effect.map((response) => response.status))

  const watch = (door: TMarksConformanceDoor, path: string, headers = product.watcher) =>
    Effect.promise(() => door.fetch(new Request(`${ORIGIN}${product.watch}${path}`, { headers })))

  const door = product.door(true)
  const sent_first = yield* send(door, address(0), first)
  const kept_first = yield* bytes_of(door.bucket, marks_chunk_key(id, 0))
  check(
    'ingest: a gzipped chunk is kept as sent, where a marks chunk is kept',
    (sent_first === 204 && kept_first !== null && kept_first.join() === first.join()) ||
      `answered ${sent_first}, kept ${kept_first === null ? 'nothing' : `${kept_first.byteLength} bytes`}`,
  )
  check('visits: what the chunk said is kept by the product', door.kept() === 1 || `told ${door.kept()} times`)
  check('events: a visit begun is told once, on its first chunk', door.told() === 1 || `told ${door.told()} times`)

  const sent_second = yield* send(door, address(1), second)
  const kept_second = yield* bytes_of(door.bucket, marks_chunk_key(id, 1))
  check(
    'ingest: a closing page’s plain JSON is kept gzipped',
    (sent_second === 204 && kept_second !== null && kept_second[0] === 0x1f && kept_second[1] === 0x8b) ||
      `answered ${sent_second}`,
  )
  check(
    'events: the second chunk is not told again',
    (door.told() === 1 && door.kept() === 2) || `told ${door.told()}, kept ${door.kept()}`,
  )

  const manifest = yield* watch(door, `/replays/${id}`)
  const said: unknown = manifest.ok ? yield* Effect.promise(() => manifest.json()) : null
  check(
    'watch: the manifest names both chunks, in tt1',
    (manifest.status === 200 &&
      JSON.stringify(Reflect.get(Object(said), 'chunks')) === '[0,1]' &&
      Reflect.get(Object(said), 'format') === MARKS_FORMAT &&
      typeof Reflect.get(Object(said), 'startedAt') === 'number' &&
      Reflect.get(Object(said), 'live') === true) ||
      `answered ${manifest.status}: ${JSON.stringify(said)}`,
  )
  const chunk = yield* watch(door, `/replays/${id}/chunks/0`)
  const read = chunk.ok ? new Uint8Array(yield* Effect.promise(() => chunk.arrayBuffer())) : new Uint8Array(0)
  check('watch: a chunk reads back byte for byte', (chunk.status === 200 && read.join() === first.join()) || `answered ${chunk.status}`)
  const stranger = yield* watch(door, `/replays/${id}`, {})
  check(
    'watch: a reader the product does not let watch is refused',
    stranger.status === 401 || stranger.status === 403 || `answered ${stranger.status}`,
  )
  const missing = yield* watch(door, `/replays/${'8'.repeat(8)}-8888-4888-8888-${'8'.repeat(12)}`)
  check('watch: a visit there is none of is not found', missing.status === 404 || `answered ${missing.status}`)

  // What the door turns away, each through a fresh door.
  const refused = (name: string, expected: number, status: (door: TMarksConformanceDoor) => Effect.Effect<number>) =>
    Effect.gen(function* () {
      const fresh = product.door(true)
      const answered = yield* status(fresh)
      const left = yield* count_in(fresh.bucket)
      check(
        name,
        (answered === expected && left === 0 && fresh.kept() === 0 && fresh.told() === 0) ||
          `answered ${answered}, kept ${left}, told ${fresh.told()}`,
      )
    })
  yield* refused('ingest: a browser marked as the owner’s is answered as kept, and nothing is', 204, (door) =>
    send(door, address(0), first, { cookie: `${rules.cookie}=off` }),
  )
  yield* refused('ingest: a chunk from another site is refused', 403, (door) =>
    send(door, address(0), first, { 'sec-fetch-site': 'cross-site' }),
  )
  yield* refused('ingest: an id that is not one is refused', 400, (door) =>
    send(door, address(0, { id: 'not-an-id' }), first),
  )
  yield* refused('ingest: a number past the last is refused', 400, (door) =>
    send(door, address(0, { seq: String(MARKS_MAX_CHUNKS) }), first),
  )
  yield* refused('ingest: an empty chunk is refused', 400, (door) => send(door, address(0), new Uint8Array(0)))
  yield* refused('ingest: a body that is neither gzip nor JSON is refused', 400, (door) =>
    send(door, address(0), new Uint8Array([1, 2, 3, 4])),
  )
  yield* refused('ingest: a chunk too large is refused', 413, (door) =>
    send(door, address(0), new Uint8Array(MAX_CHUNK_BYTES + 1)),
  )
  const turned = product.door(false)
  const past = yield* send(turned, address(0), first)
  check(
    'ingest: an address past its rate is turned away',
    (past === 429 && (yield* count_in(turned.bucket)) === 0) || `answered ${past}`,
  )

  /* ── v0.4.0: the nightly probe's visit, kept apart, and the players' reports ── */

  const probe_cookie = `${rules.cookie}=probe`
  check(
    'gate: records the nightly probe, a machine, when its browser says probe',
    not_recorded(
      {
        ...READER,
        agent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0 Safari/537.36',
        automated: true,
        cookie: probe_cookie,
      },
      rules,
    ) === null,
  )
  const probing = product.door(true)
  const probed = yield* send(probing, address(0), first, { cookie: probe_cookie })
  const probed_manifest = yield* watch(probing, `/replays/${id}`)
  check(
    'probe: a probe’s chunk is kept apart: no visit of the product’s, told to nothing',
    (probed === 204 && probing.kept() === 0 && probing.told() === 0 && probed_manifest.status === 404) ||
      `answered ${probed}, kept ${probing.kept()}, told ${probing.told()}, manifest ${probed_manifest.status}`,
  )
  const take = () =>
    Effect.promise(() =>
      probing.fetch(new Request(`${ORIGIN}${marks_probe_path(product.base, id)}`, { method: 'POST' })),
    )
  const taken = yield* take()
  const taken_body: unknown = taken.status === 200 ? yield* Effect.promise(() => taken.json()) : null
  const chunks: unknown = typeof taken_body === 'object' && taken_body !== null ? Reflect.get(taken_body, 'chunks') : null
  const first_taken =
    Array.isArray(chunks) && typeof chunks[0] === 'string' ? Uint8Array.from(atob(chunks[0]), (c) => c.charCodeAt(0)) : null
  check(
    'probe: read back once, byte for byte, in tt1',
    (taken.status === 200 &&
      Reflect.get(Object(taken_body), 'format') === MARKS_FORMAT &&
      Array.isArray(chunks) &&
      chunks.length === 1 &&
      first_taken?.join() === first.join()) ||
      `answered ${taken.status}`,
  )
  const again = yield* take()
  check(
    'probe: then gone, nothing left',
    (again.status === 404 && (yield* count_in(probing.bucket)) === 0) || `answered ${again.status}`,
  )

  const health = () =>
    Effect.promise(() => door.fetch(new Request(`${ORIGIN}${marks_health_path(product.base)}`))).pipe(
      Effect.flatMap((response) =>
        response.status === 200
          ? Effect.promise(() => response.json()).pipe(Effect.map((said: unknown) => Reflect.get(Object(said), 'undrawn')))
          : Effect.succeed(`answered ${response.status}`),
      ),
    )
  check('health: the count of visits the players found wanting answers', (yield* health()) === 0)
  const report = (headers: Readonly<Record<string, string>>) =>
    Effect.promise(() =>
      door.fetch(
        new Request(`${ORIGIN}${product.watch}/replays/${id}/drawn`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...headers },
          body: JSON.stringify({ player: 'conformance', problem: 'blank' }),
        }),
      ),
    ).pipe(Effect.map((response) => response.status))
  const stranger_report = yield* report({})
  check(
    'drawn: a reader the product does not let watch cannot report',
    stranger_report === 401 || stranger_report === 403 || `answered ${stranger_report}`,
  )
  const reported = [yield* report(product.watcher), yield* report(product.watcher)]
  const counted = yield* health()
  check(
    'drawn: what a player heard is kept, once a visit, player and problem, and counted',
    (reported.every((status) => status === 204) && counted === 1) || `answered ${reported.join(', ')}, counted ${String(counted)}`,
  )

  return checks
})
