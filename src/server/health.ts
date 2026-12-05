/**
 * What the Worker keeps of a replay's health (v0.4.0), in the product's own
 * bucket beside the replays, for both formats' stores (`./store.ts`,
 * `../server-marks/store.ts`):
 *
 * - **the probe's visits**, under `probe/`: a browser whose choice is `probe`
 *   (`../gate`) is the nightly probe (`scripts/probe.mjs`), and what it sends
 *   is kept there, apart from every reader's — the console's list never
 *   reaches it, the product's seams are never told of it — until the probe
 *   reads it back, once, and it is gone;
 * - **what players heard**, under `drawn/`: a console's player that found a
 *   replay it drew wanting tells it (`../health`), and it is kept as a key with
 *   no body, `drawn/<visit>/<player>/<problem>`, its time in its metadata, so a
 *   visit's problem counts once however often it is played. `count_drawn` is
 *   how many since a moment: the probe reads it (`health_route`) and pages a
 *   person when there were any.
 *
 * @see ../domain/drawn.ts — the problems
 */
import * as Effect from 'effect/Effect'

import type { TDrawnReport } from '../domain/drawn'
import type { TReplayBucket } from '../seams'

/** Where the probe's visits are kept, apart. */
export const PROBES = 'probe/'

/** Where what the players heard is kept. */
export const DRAWN = 'drawn/'

/** How far back the health route counts: the probe runs nightly, so a day and a little. */
export const HEALTH_MS = 26 * 60 * 60 * 1000

/** The same bucket, every key under `prefix`: a store built over it never sees another key. */
export const prefixed = (bucket: TReplayBucket, prefix: string): TReplayBucket => ({
  put: (key, body, options) => bucket.put(prefix + key, body, options),
  get: (key) => bucket.get(prefix + key),
  delete: (keys) => bucket.delete(typeof keys === 'string' ? prefix + keys : keys.map((key) => prefix + key)),
  list: async (options) => {
    const page = await bucket.list({ ...options, prefix: prefix + options.prefix })
    return { ...page, objects: page.objects.map((object) => ({ ...object, key: object.key.slice(prefix.length) })) }
  },
})

/** The bucket did not answer. */
const tried = <A, E>(name: string, attempt: () => Promise<A>, fail: () => E) =>
  Effect.tryPromise({ try: attempt, catch: fail }).pipe(Effect.withSpan(name, { kind: 'client' }))

/** A report's key: one a visit, a player and a problem. */
export const drawn_key = (visit: string, report: TDrawnReport): string =>
  `${DRAWN}${visit}/${report.player}/${report.problem}`

/** Keep what a player heard of a visit, at `now`. */
export const keep_drawn = <E>(bucket: TReplayBucket, visit: string, report: TDrawnReport, now: number, fail: () => E) =>
  tried('replays.drawn.put', () => bucket.put(drawn_key(visit, report), null, { customMetadata: { at: String(now) } }), fail)

/** Every report kept, with when it was heard, page by page. */
const drawn_kept = <E>(bucket: TReplayBucket, fail: () => E) =>
  Effect.gen(function* () {
    const kept: Array<{ readonly key: string; readonly at: number }> = []
    let cursor: string | undefined
    do {
      const page = yield* tried(
        'replays.drawn.list',
        () => bucket.list({ prefix: DRAWN, include: ['customMetadata'], ...(cursor === undefined ? {} : { cursor }) }),
        fail,
      )
      for (const object of page.objects) kept.push({ key: object.key, at: Number(object.customMetadata?.['at'] ?? '0') })
      cursor = page.truncated ? page.cursor : undefined
    } while (cursor !== undefined)
    return kept
  })

/** How many reports were heard since `since`. */
export const count_drawn = <E>(bucket: TReplayBucket, since: number, fail: () => E) =>
  drawn_kept(bucket, fail).pipe(Effect.map((kept) => kept.filter((report) => report.at >= since).length))

/** Retention: every report heard before `before` goes. How many went. */
export const sweep_drawn = <E>(bucket: TReplayBucket, before: number, fail: () => E) =>
  Effect.gen(function* () {
    const old = (yield* drawn_kept(bucket, fail)).filter((report) => report.at < before).map((report) => report.key)
    for (let from = 0; from < old.length; from += 1000) {
      const some = old.slice(from, from + 1000)
      yield* tried('replays.drawn.delete', () => bucket.delete(some), fail)
    }
    return old.length
  })

/** Bytes as base64, a piece at a time (a spread of a large array overflows the stack). */
export const base64_of = (bytes: Uint8Array): string => {
  let binary = ''
  for (let from = 0; from < bytes.length; from += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(from, from + 0x8000))
  return btoa(binary)
}
