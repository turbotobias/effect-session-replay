/**
 * What the recorders' tests share: real time beside the test's clock, for what a browser does on its
 * own (a gzip, a mutation told); the Worker, faked; what the recorder logged; JSON as the wire has it.
 */
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Logger from 'effect/Logger'
import * as Schedule from 'effect/Schedule'
import { HttpClient, HttpClientError, HttpClientResponse } from 'effect/http'

const in_real_time = Effect.provideService(Clock.Clock, Clock.Clock.defaultValue())

/** `ms` of real time. */
export const wait = (ms: number) => Effect.sleep(ms).pipe(in_real_time)

/** Until `done`, or two seconds of real time: under a loaded machine a gzip takes its time. */
export const until = (done: () => boolean) =>
  Effect.sync(done).pipe(
    Effect.repeat({ until: (yes) => yes, schedule: Schedule.spaced(5) }),
    Effect.timeoutOption(2_000),
    in_real_time,
    Effect.asVoid,
  )

/** A chunk's bytes, read as the Worker reads them. */
export const gunzip = (body: ArrayBuffer | Uint8Array) =>
  Effect.promise(() =>
    new Response(new Blob([new Uint8Array(body)]).stream().pipeThrough(new DecompressionStream('gzip'))).text(),
  )

/** A value as the wire carries it: one a browser left undefined is no field. */
export const json = <A>(value: A): string =>
  // @effect-diagnostics-next-line globalJson:off what a Schema's encoder makes would be the Schema's word for it, not the wire's
  JSON.stringify(value)

/** JSON read back: a value as the other side of the wire has it. */
export const wired = (text: string): unknown =>
  // @effect-diagnostics-next-line globalJson:off the wire's own word, as `json`'s
  JSON.parse(text)

export type TAsked = { readonly url: URL; readonly headers: Readonly<Record<string, string | undefined>>; readonly body: Uint8Array }

/** What becomes of a request the Worker has taken: the status it answers, an answer lost on its way back, or none yet. */
export type TAnswer = number | 'lost' | 'waits'

/** The Worker, faked: every request kept, each given `answer`. */
export const fake_worker = (answer: () => TAnswer = () => 204) => {
  const sent: Array<TAsked> = []
  const layer = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request, url) =>
      Effect.suspend(() => {
        const body = request.body._tag === 'Uint8Array' ? request.body.body : new Uint8Array(0)
        sent.push({ url, headers: request.headers, body })
        const status = answer()
        if (status === 'waits') return Effect.never
        if (status === 'lost') return Effect.fail(new HttpClientError.HttpClientError({ reason: new HttpClientError.TransportError({ request }) }))
        return Effect.succeed(HttpClientResponse.fromWeb(request, new Response(null, { status })))
      }),
    ),
  )
  return { sent, layer }
}

/** What is logged under `layer`: each line's parts, one after another. */
export const kept_log = () => {
  const said: Array<unknown> = []
  return { said, layer: Logger.layer([Logger.make(({ message }) => void said.push(...Arr.ensure(message)))]) }
}

/** Which events answer a machine's work, for `check`: a move on one that wants the very same work again is one nobody would answer. */
export const answered_by =
  (events: Readonly<Record<string, ReadonlyArray<string>>>) =>
  (work: { readonly _tag: string }, event: { readonly _tag: string }): boolean =>
    events[work._tag]?.includes(event._tag) === true
