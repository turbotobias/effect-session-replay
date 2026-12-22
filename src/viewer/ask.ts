/**
 * What the viewer asks the routes, each an Effect with its span, and why an ask got nothing.
 *
 * It asks by the browser's `fetch`, not `HttpClient` (12.7 kB gzipped more), and reads the answers as
 * the core's own handler encodes them, not by Schema (13 to 18 kB more): `scripts/cost.mjs`,
 * `viewer.all`. An ask that got nothing is said in the page's console here, once, with what explains
 * it, so whoever asked has only to say it on the page.
 */
import * as Arr from 'effect/Array'
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import * as Predicate from 'effect/Predicate'

import type { TReplayProblem } from '../domain/drawn'
import type { TReplayList, TReplayOpened } from '../domain/shape'
import { chunk_events, visit_events, type TDomEvent } from '../player-dom'
import type { DEFAULT_ENDPOINT } from '../seams'

/** Where the viewer asks, and how. */
export type TAskOptions = {
  /** Where the replay routes are mounted: `/api` by default, as `handler`'s. */
  readonly endpoint?: string
  /** Sent with every request: your sign-in, which `handler`'s `watch` reads. */
  readonly headers?: Readonly<Record<string, string>>
  /** What it asks with: the browser's `fetch`, or a test's own. */
  readonly fetch?: (input: string, init: RequestInit) => Promise<Response>
}

/**
 * Why an ask got nothing:
 *
 * - `no-answer` — none came: offline, refused by the network, cut off;
 * - `refused` — the routes said no (`status`);
 * - `unreadable` — an answer, and not what the routes send: a sign-in page, another service's, a chunk cut short;
 * - `no-bytes` — a chunk's answer, and its bytes did not all come.
 */
export type TAskProblem = 'no-answer' | 'refused' | 'unreadable' | 'no-bytes'

/** A request the routes did not answer with what was asked. */
// @effect-diagnostics-next-line preferSchemaTaggedError:off Schema.TaggedError would bring Schema into the viewer, 13.4 kB gzipped over its 38 (scripts/cost.mjs, viewer.all)
export class ErrorReplayViewer extends Data.TaggedError('ErrorReplayViewer')<{
  readonly reason: TAskProblem
  /** The address asked. */
  readonly asked: string
  /** What the routes said no with; 0 for every other `reason`. */
  readonly status: number
  /** What was thrown, or the answer that is not the routes'. */
  // effect-allow(no-unknown): whatever the browser's fetch, or a test's own, threw: handed on, never read
  readonly cause?: unknown
}> {}

/** Why an ask got nothing, said in the page's console. */
const told = <A>(effect: Effect.Effect<A, ErrorReplayViewer>) =>
  Effect.tapError(effect, (error) => Effect.logWarning('The viewer asked, and got nothing', error))

/** As much of an answer's shape as the viewer stands on: the rest is as the core's own handler encodes it. */
// effect-allow(no-unknown): an answer's JSON, not yet read
const is_list = (value: unknown): value is TReplayList => Predicate.hasProperty(value, 'replays') && Arr.isArray(value.replays)
// effect-allow(no-unknown): as above
const is_opened = (value: unknown): value is TReplayOpened => Predicate.hasProperty(value, 'chunks') && Arr.isArray(value.chunks)

/** The seams' own, by its type: the value would bring every seam into the viewer, 0.6 kB gzipped (scripts/cost.mjs, viewer.all). */
const ENDPOINT: typeof DEFAULT_ENDPOINT = '/api'

/** How the viewer names itself to `drawn` (`PLAYER_NAME`). */
const PLAYER = 'viewer'

/** How many chunks are asked for at once. */
const AT_ONCE = 4

/** What a request says beside its address; the options' headers are added to its own. */
type TInit = Readonly<Pick<RequestInit, 'method' | 'body'>> & Pick<TAskOptions, 'headers'>

export const asking = (options: TAskOptions) => {
  const base = `${options.endpoint ?? ENDPOINT}/admin/replays`
  const at = (name: string, rest = '') => `${base}/${encodeURIComponent(name)}${rest}`
  // @effect-diagnostics-next-line globalFetch:off the browser's own; HttpClient would cost the viewer 12.7 kB gzipped over its 38 (scripts/cost.mjs, viewer.all)
  const send = options.fetch ?? ((input: string, init: RequestInit) => fetch(input, init))

  // effect-allow(no-unknown): what was thrown can be anything, handed on for the console to say
  const failed = (asked: string, reason: TAskProblem) => (cause: unknown) => new ErrorReplayViewer({ reason, asked, status: 0, cause })

  /** An answer that is a yes: interrupted, the request is called off. */
  const answer = (asked: string, init: TInit = {}) =>
    Effect.tryPromise({
      try: (signal) => send(asked, { ...init, signal, headers: { ...options.headers, ...init.headers } }),
      catch: failed(asked, 'no-answer'),
    }).pipe(
      Effect.filterOrFail(
        (response) => response.ok,
        ({ status }) => new ErrorReplayViewer({ reason: 'refused', asked, status }),
      ),
    )
  /** What `reading` makes of an answer. */
  const read = <A>(asked: string, reason: TAskProblem, reading: (response: Response) => Promise<A>) =>
    Effect.flatMap(answer(asked), (response) => Effect.tryPromise({ try: () => reading(response), catch: failed(asked, reason) }))
  // effect-allow(no-unknown): what `is` reads
  const json = <A>(asked: string, is: (value: unknown) => value is A) =>
    read(asked, 'unreadable', (response) => response.json()).pipe(Effect.filterOrFail(is, failed(asked, 'unreadable')))

  /** One chunk, by its events; none for one not got, which may be asked for again. Got and not readable, it holds no events, for good. */
  const chunk = (name: string, seq: number) => {
    const asked = at(name, `/${seq}`)
    return read(asked, 'no-bytes', (response) => response.arrayBuffer()).pipe(
      told,
      Effect.flatMap((bytes) =>
        chunk_events(bytes).pipe(
          Effect.mapError(failed(asked, 'unreadable')),
          told,
          Effect.orElseSucceed((): ReadonlyArray<TDomEvent> => []),
        ),
      ),
      Effect.map((events) => ({ seq, events })),
      Effect.option,
    )
  }

  return {
    list: Effect.fn('replay.viewer.ask_list')(function* (problems: boolean) {
      yield* Effect.annotateCurrentSpan({ problems })
      return yield* json(`${base}${problems ? '?story=problem' : ''}`, is_list)
    }, told),
    /** A visit, by those of its chunks not yet `have`: their events in time's order, which chunks were got, and how many could not be. */
    open: Effect.fn('replay.viewer.ask_visit')(function* (name: string, have: ReadonlySet<number> = new Set()) {
      const opened = yield* json(at(name), is_opened)
      const wanted = Arr.filter(opened.chunks, (seq) => !have.has(seq))
      const asked = yield* Effect.forEach(wanted, (seq) => chunk(name, seq), { concurrency: AT_ONCE })
      const got = Arr.getSomes(asked)
      const missed = wanted.length - got.length
      yield* Effect.annotateCurrentSpan({ name, chunks: opened.chunks.length, fresh: got.length, missed })
      return { events: visit_events(Arr.map(got, (one) => one.events)), chunks: Arr.map(got, (one) => one.seq), missed }
    }, told),
    forget: Effect.fn('replay.viewer.ask_forget')(function* (name: string) {
      yield* answer(at(name, '/forget'), { method: 'POST' })
    }, told),
    /** Tell the routes a visit drew nothing. */
    drawn: Effect.fn('replay.viewer.ask_drawn')(function* (name: string, problem: TReplayProblem) {
      yield* answer(at(name, '/drawn'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // Two words of closed sets, so there is nothing in them to escape.
        body: `{"player":"${PLAYER}","problem":"${problem}"}`,
      })
    }, told),
  }
}
export type TAsk = ReturnType<typeof asking>
