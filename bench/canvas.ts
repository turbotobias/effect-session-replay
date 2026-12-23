/**
 * Canvases recorded and replayed in a browser, for `scripts/canvas.mjs`: the engine as a page runs it, its
 * chunks kept in place of sent, and the player on what came of them.
 */
// @effect-diagnostics asyncFunction:off globalTimers:off globalJson:off preferEffectArray:off a bench's own page: a script calls it from outside, and nobody loads it
import { UiSchema, MessageLog } from '@effect/ui'
import { BrowserHost, Html } from '@effect/ui/html'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as ManagedRuntime from 'effect/ManagedRuntime'
import * as Schema from 'effect/Schema'
import { HttpClient, HttpClientResponse } from 'effect/http'

import { log_chunk_of } from '../src/domain/log'
import { canvases_at, draw_film, visit_log_of, type TVisitLog } from '../src/player'
import { dom_player, type TDomEvent, type TDomPlayer } from '../src/player-dom'
import { record_dom, type TEngine } from '../src/record-dom/engine'
import { start_recording } from '../src/record'
import { OWN_VISIT } from '../src/seams/defaults'
import { sample_seams } from '../src/testing/sample'

/* ── An Effect UI page with a canvas, for the log's recorder ─────────────── */

const Message = UiSchema.TaggedEnum({ Toggled: {} })
const Page = Html.component({
  name: 'CanvasPage',
  props: Schema.Struct({}),
  model: Schema.Struct({ shown: Schema.Boolean }),
  message: Message,
}).make({
  init: () => ({ shown: true }),
  update: ($, message) => Message.match(message, { Toggled: () => $.evolve({ shown: (was) => !was }) }),
  view: (h, model) =>
    h.div.attr('style', 'height:3000px').children(
      h.button.attrs({ id: 'toggle', type: 'button' }).on('click', Message.Toggled()).children('Toggle'),
      model.shown ? h.canvas.attrs({ id: 'map', width: '600', height: '400', style: 'display:block;width:300px;height:200px' }) : null,
    ),
})
const bodies: Array<Uint8Array> = []
const log_page = (box: HTMLElement): (() => void) => {
  const runtime = ManagedRuntime.make(
    Layer.mergeAll(
      sample_seams(),
      Layer.succeed(
        HttpClient.HttpClient,
        HttpClient.make((request) =>
          Effect.sync(() => {
            if (request.body._tag === 'Uint8Array') bodies.push(request.body.body)
            return HttpClientResponse.fromWeb(request, new Response(null, { status: 204 }))
          }),
        ),
      ),
    ),
  )
  let flush = () => {}
  runtime.runFork(
    Effect.gen(function* () {
      const recording = yield* start_recording({ build: 'bench', canvas: '#map' })
      flush = () => void runtime.runFork(recording.flush(false))
      yield* BrowserHost.mountEffect(Page, {}, box, { head: false }).pipe(Effect.provideService(MessageLog.MessageLog, recording.log))
      return yield* Effect.never
    }).pipe(Effect.scoped),
  )
  return () => flush()
}
const text_of = async (bytes: Uint8Array): Promise<string> =>
  bytes[0] === 0x1f ? new Response(new Blob([new Uint8Array(bytes)]).stream().pipeThrough(new DecompressionStream('gzip'))).text() : new TextDecoder().decode(bytes)
const log_read = async (): Promise<TVisitLog> => {
  const chunks = await Promise.all(bodies.map(text_of))
  return visit_log_of(
    chunks.flatMap((text) => {
      const read = log_chunk_of(JSON.parse(text))
      return read._tag === 'Some' ? [read.value] : []
    }),
  )
}

/* ── Any page, for the DOM recorder ──────────────────────────────────────── */

type TOptions = { readonly canvas: string; readonly mask?: string; readonly block?: string }

const bench = {
  log_page,
  log_read,
  canvases_at,
  draw_film,
  events: new Array<TDomEvent>(),
  bytes: 0,
  chunks: 0,
  missed: new Array<string>(),
  engine: null as TEngine | null,
  player: null as TDomPlayer | null,
  record: (options: TOptions) => {
    sessionStorage.clear()
    bench.events = []
    bench.bytes = bench.chunks = 0
    bench.engine = record_dom({
      base: '/api',
      here: () => '/',
      private: /(?!)/,
      cookie: 'replay',
      share: OWN_VISIT,
      // A product's `cut` that finds a key in anything: a film must come through it whole.
      mask: { personal: options.mask ?? '.mask', blocked: options.block ?? '.block', cut: (json) => json.replaceAll(/AA/g, '**') },
      canvas: options.canvas,
      tags: () => ({}),
      story: { on: false, cut: (path) => path },
      build: '',
      visit_key: 'bench',
      now: Date.now,
      later: (ms, then) => void setTimeout(then, ms),
      worker: true,
      fetch: async (_url, { body }) => {
        const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : new Uint8Array(body as ArrayBuffer)
        bench.bytes += bytes.length
        bench.chunks += 1
        bench.events.push(...(JSON.parse(await text_of(bytes)) as Array<TDomEvent>))
        return new Response(null, { status: 204 })
      },
      person: () => true,
      touched: () => true,
      sending: (send) => void send().then((sent) => sent.failed && bench.missed.push(JSON.stringify(sent.failed))),
      not_captured: ({ cause }) => bench.missed.push(String(cause)),
      missed: (cause) => bench.missed.push(String(cause)),
    })
  },
  flush: (leaving = false) => bench.engine?.flush(leaving),
  stop: () => bench.engine?.stop(),
  play: (root: HTMLElement) => {
    bench.events.sort((a, b) => a.timestamp - b.timestamp)
    bench.player = dom_player(bench.events, { root })
    return bench.player
  },
}
export type TCanvasBench = typeof bench
Object.assign(globalThis, { bench })
