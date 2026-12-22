/**
 * What the server's tests share: an answer asserted whole, a folder and a Node server that go when the test does, and
 * the spans a request leaves.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type RequestListener, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { assert } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import * as Tracer from 'effect/Tracer'

/** `effect` answers `expected`, all of it. */
export const gives = <A, E, R>(effect: Effect.Effect<A, E, R>, expected: NoInfer<A>): Effect.Effect<void, E, R> =>
  Effect.map(effect, (answer) => assert.deepStrictEqual(answer, expected))

const Json = Schema.fromJsonString(Schema.Unknown)

/** `value` as JSON says it. */
export const json_of = Schema.encodeEffect(Json)

/** What a text of JSON says. */
export const json_in = Schema.decodeEffect(Json)

/** A folder of the test's own. */
export const folder = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), 'replay-folder-'))),
  (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
)

/** A Node server on a free port, answering with `listener`: its origin. */
export const serving = (listener: RequestListener) =>
  Effect.acquireRelease(
    Effect.callback<{ readonly server: Server; readonly origin: string }>((resume) => {
      const server = createServer(listener)
      server.listen(0, '127.0.0.1', () =>
        resume(Effect.succeed({ server, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}` })),
      )
    }),
    ({ server }) => Effect.sync(() => server.close()),
  ).pipe(Effect.map(({ origin }) => origin))

/** A tracer that keeps every span it makes, in the order they began. */
export const spans_kept = () => {
  const spans: Array<Tracer.NativeSpan> = []
  const tracer = Tracer.make({
    span: (options) => {
      const span = new Tracer.NativeSpan(options)
      spans.push(span)
      return span
    },
  })
  return { spans, tracer }
}
