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
import type * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Record from 'effect/Record'

import type { TReplayProblem } from '../domain/drawn'
import type { TReplayList, TReplayOpened } from '../domain/shape'
import { funnel_steps_said, type TFunnelAnswer } from '../funnel'
import type { TDrop } from '../funnel/draw'
import type { THeatAnswer, THeatPages } from '../heat/api'
import { chunk_events, visit_events } from '../player-dom'
import type { DEFAULT_ENDPOINT } from '../seams'
import type { TSourcesAnswer } from '../sources/shape'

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

/** Why there is no list, as the page says it. */
export const denied = ({ status }: ErrorReplayViewer): string => (status === 403 ? 'Not signed in: the server’s watch said no.' : UNREAD)
export const UNREAD = 'The replays could not be read.'

/** Why an ask got nothing, said in the page's console. */
const told = <A>(effect: Effect.Effect<A, ErrorReplayViewer>) =>
  Effect.tapError(effect, (error) => Effect.logWarning('The viewer asked, and got nothing', error))

/** As much of an answer's shape as the viewer stands on: the rest is as the core's own handler encodes it. */
// effect-allow(no-unknown): an answer's JSON, not yet read
const is_list = (value: unknown): value is TReplayList => Predicate.hasProperty(value, 'replays') && Arr.isArray(value.replays)
// effect-allow(no-unknown): as above
const is_opened = (value: unknown): value is TReplayOpened => Predicate.hasProperty(value, 'chunks') && Arr.isArray(value.chunks)
// effect-allow(no-unknown): as above
const is_sources = (value: unknown): value is TSourcesAnswer => Predicate.hasProperty(value, 'channels') && Predicate.hasProperty(value, 'covers')

// effect-allow(no-unknown): as above
const is_funnel = (value: unknown): value is TFunnelAnswer => Predicate.hasProperty(value, 'all') && Predicate.hasProperty(value, 'devices')

// effect-allow(no-unknown): as above
const is_heat = (value: unknown): value is THeatAnswer => Predicate.hasProperty(value, 'heat') && Predicate.hasProperty(value.heat, 'desktop')
// effect-allow(no-unknown): as above
const is_pages = (value: unknown): value is THeatPages => Predicate.hasProperty(value, 'pages') && Arr.isArray(value.pages)

/** The seams' own, by its type: the value would bring every seam into the viewer, 0.6 kB gzipped (scripts/cost.mjs, viewer.all). */
const ENDPOINT: typeof DEFAULT_ENDPOINT = '/api'

/** How the viewer names itself to `drawn` (`PLAYER_NAME`). */
const PLAYER = 'viewer'

/** The status of what the routes do not have, and will not. */
const GONE = 404

/** How many chunks are asked for at once. */
const AT_ONCE = 4

/** What a request says beside its address; the options' headers are added to its own. */
type TInit = Readonly<Pick<RequestInit, 'method' | 'body'>> & Pick<TAskOptions, 'headers'>

/** What an address asks for past its path. */
type TQuery = Readonly<Record<string, string>>
const query_said = (query: TQuery): string => (Record.isEmptyRecord(query) ? '' : `?${new URLSearchParams(query)}`)

export const asking = (options: TAskOptions) => {
  const admin = `${options.endpoint ?? ENDPOINT}/admin`
  const base = `${admin}/replays`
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

  /**
   * One chunk: its events, or none of it and why said in the console. `again` when it was not got, so
   * asking again may get it; one that is gone, or was got and does not read, never will.
   */
  const chunk = (name: string, seq: number) => {
    const asked = at(name, `/${seq}`)
    return read(asked, 'no-bytes', (response) => response.arrayBuffer()).pipe(
      Effect.flatMap((bytes) => Effect.mapError(chunk_events(bytes, seq), failed(asked, 'unreadable'))),
      told,
      Effect.match({
        onSuccess: (events) => ({ seq, again: false, read: [events] }),
        onFailure: ({ reason, status }) => ({ seq, again: reason !== 'unreadable' && status !== GONE, read: [] }),
      }),
    )
  }

  return {
    /** The visits, newest first: those `query` names, as the list's route takes it (`story`, `from`, `cursor` …). */
    list: Effect.fn('replay.viewer.ask_list')(function* (query: TQuery) {
      yield* Effect.annotateCurrentSpan({ asked: Arr.join(Record.keys(query), ' ') })
      return yield* json(`${base}${query_said(query)}`, is_list)
    }, told),
    /** Where the visits come from (`../sources`). */
    sources: Effect.fn('replay.viewer.ask_sources')(function* (query: TQuery) {
      return yield* json(`${base}/sources${query_said(query)}`, is_sources)
    }, told),
    /**
     * A visit, by those of its chunks not yet `have`: their events in time's order, the `chunks` there is
     * no asking again for, how many were not got (`missed`), and how many never will be read (`unread`).
     */
    open: Effect.fn('replay.viewer.ask_visit')(function* (name: string, have: ReadonlySet<number> = new Set()) {
      const opened = yield* json(at(name), is_opened)
      const wanted = Arr.filter(opened.chunks, (seq) => !have.has(seq))
      const asked = yield* Effect.forEach(wanted, (seq) => chunk(name, seq), { concurrency: AT_ONCE })
      const read = Arr.flatMap(asked, (one) => one.read)
      const chunks = Arr.flatMap(asked, (one) => (one.again ? [] : [one.seq]))
      const [missed, unread] = [wanted.length - chunks.length, chunks.length - read.length]
      yield* Effect.annotateCurrentSpan({ name, chunks: opened.chunks.length, fresh: read.length, missed, unread })
      return { events: visit_events(read), chunks, missed, unread }
    }, told),
    forget: Effect.fn('replay.viewer.ask_forget')(function* (name: string) {
      yield* answer(at(name, '/forget'), { method: 'POST' })
    }, told),
    /** How many visits since `since` got to each of these steps. */
    funnel: Effect.fn('replay.viewer.ask_funnel')(function* (steps: ReadonlyArray<string>, since: number) {
      return yield* json(`${base}/funnel?${new URLSearchParams({ steps: funnel_steps_said(steps), since: String(since) })}`, is_funnel)
    }, told),
    /** The visits one of a funnel's drops counted, newest first, from `cursor` on. */
    funnel_visits: Effect.fn('replay.viewer.ask_funnel_visits')(function* (drop: TDrop, cursor: Option.Option<string>) {
      const { since, until } = drop.answer
      const said = { steps: funnel_steps_said(drop.steps), since: String(since), until: String(until), far: String(drop.far) }
      const more = Record.getSomes({ device: drop.device, cursor })
      return yield* json(`${base}/funnel/visits?${new URLSearchParams({ ...said, ...more })}`, is_list)
    }, told),
    /** The pages opened since then, the most visited first. */
    pages: Effect.fn('replay.viewer.ask_pages')(function* (since: number, until: number) {
      return yield* json(`${admin}/heat/pages?${String(new URLSearchParams({ since: String(since), until: String(until) }))}`, is_pages)
    }, told),
    /** A page's heatmap over some of the visits since then; and on from there, by the last answer's cursor. */
    heat: Effect.fn('replay.viewer.ask_heat')(function* (path: string, since: number, until: number, cursor: string | null) {
      const asked = new URLSearchParams({ path, since: String(since), until: String(until), ...(Predicate.isNull(cursor) ? {} : { cursor }) })
      return yield* json(`${admin}/heat?${String(asked)}`, is_heat)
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
