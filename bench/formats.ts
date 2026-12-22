/**
 * The page `scripts/formats.mjs` opens: the marks recorder and Effect UI's, over the sample's seams,
 * each sending to nowhere, and the plain half of their players. Built once over each checkout it compares.
 */
// @effect-diagnostics asyncFunction:off newPromise:off globalTimers:off preferEffectRecord:off preferEffectArray:off globalJson:off a bench's own page: it measures the core, and nobody loads it
import { MessageLog, UiSchema } from '@effect/ui'
import { BrowserHost, Html } from '@effect/ui/html'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as ManagedRuntime from 'effect/ManagedRuntime'
import * as Schema from 'effect/Schema'
import { HttpClient, HttpClientResponse } from 'effect/http'

import { frame_at, line_of, marks_visit_of, played_to, stage_of, story_of_marks, type TMarksStage } from '../src/player-marks'
import { log_chunk_of } from '../src/domain/log'
import { moments_of, parts_of, span_of, stage_at, state_at, story_of_log, visit_log_of, type TVisitLog } from '../src/player'
import { start_recording, type TRecording } from '../src/record'
import { start_marks } from '../src/record-marks'
import { sample_seams } from '../src/testing/sample'

/** What was sent: requests, and bytes as they went. */
const sent = { requests: 0, bytes: 0 }
const nowhere = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make((request) =>
    Effect.sync(() => {
      sent.requests += 1
      sent.bytes += request.body._tag === 'Uint8Array' ? request.body.body.byteLength : 0
      return HttpClientResponse.fromWeb(request, new Response(null, { status: 204 }))
    }),
  ),
)
const runtime = ManagedRuntime.make(Layer.mergeAll(sample_seams(), nowhere))

let flush: () => void = () => {}

/* ── An Effect UI page, its entries kept ─────────────────────────────────── */

const Race = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  city: Schema.String,
  km: Schema.Finite,
  starts: Schema.Finite,
  price: Schema.NullOr(Schema.Finite),
  open: Schema.Boolean,
  tags: Schema.Array(Schema.String),
})
const Message = UiSchema.TaggedEnum({ Typed: { value: Schema.String }, Hovered: { id: Schema.Finite }, Loaded: { from: Schema.Finite } })
const races = (from: number): ReadonlyArray<typeof Race.Type> =>
  Array.from({ length: 200 }, (_, at) => ({
    id: `race-${from + at}`,
    name: `The race of ${from + at} hills`,
    city: `Town ${(from + at) % 37}`,
    km: 5 + (at % 38),
    starts: 1_790_000_000_000 + at * 86_400_000,
    price: at % 5 === 0 ? null : 300 + at,
    open: at % 3 !== 0,
    tags: ['trail', 'night', `tag-${at % 9}`],
  }))

/** A page as Pace's list is: a field, what is hovered, and 200 races, about 30 kB of JSON. */
const Races = Html.component({
  name: 'BenchRaces',
  props: Schema.Struct({ title: Schema.String, chosen: Schema.Array(Race) }),
  model: Schema.Struct({ words: Schema.String, hovered: Schema.Finite, races: Schema.Array(Race) }),
  message: Message,
}).make({
  init: () => ({ words: '', hovered: -1, races: races(0) }),
  update: ($, message) =>
    Message.match(message, {
      Typed: ({ value }) => $.evolve({ words: () => value }),
      Hovered: ({ id }) => $.evolve({ hovered: () => id }),
      Loaded: ({ from }) => $.evolve({ races: () => races(from) }),
    }),
  view: (h, model) =>
    h.div.children(
      h.input.attr('id', 'words').on('input', ({ value }) => Message.Typed({ value })),
      h.button.attrs({ id: 'hover', type: 'button' }).on('click', Message.Hovered({ id: model.hovered + 1 })),
      h.button.attrs({ id: 'load', type: 'button' }).on('click', Message.Loaded({ from: model.hovered + 1 })),
    ),
})

/** The entries Effect UI's runtime gives for each scene, once: what the recorder is then fed. */
const scenes: Record<string, ReadonlyArray<MessageLog.Entry>> = {}
const gathered = async () => {
  const log = MessageLog.makeMemory({ size: 100_000 })
  const box = document.body.appendChild(document.createElement('div'))
  runtime.runFork(
    BrowserHost.mountEffect(Races, { title: 'Races', chosen: races(500).slice(0, 40) }, box, { head: false }).pipe(
      Effect.provideService(MessageLog.MessageLog, log),
      Effect.andThen(Effect.never),
      Effect.scoped,
    ),
  )
  const settled = () => new Promise((done) => setTimeout(done, 0))
  const until = async (count: number) => {
    while (log.entries().length < count) await settled()
  }
  await until(1)
  const field = document.querySelector<HTMLInputElement>('#words')!
  let from = 0
  const scene = async (name: string, times: number, act: (at: number) => void) => {
    for (let at = 0; at < times; at += 1) {
      act(at)
      await settled()
    }
    const all = log.entries()
    scenes[name] = all.slice(from)
    from = all.length
  }
  await scene('mounted', 0, () => {})
  await scene('typing', 300, (at) => {
    field.value = `trail run number ${at}`
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await scene('hovering', 300, () => document.querySelector<HTMLElement>('#hover')!.click())
  await scene('new lists', 40, () => document.querySelector<HTMLElement>('#load')!.click())
  box.remove()
  return Object.fromEntries(Object.entries(scenes).map(([name, entries]) => [name, entries.length]))
}

let recording: TRecording | undefined
const log_recorder = () =>
  runtime.runFork(
    start_recording({ build: 'bench' }).pipe(
      Effect.tap((made) =>
        Effect.sync(() => {
          recording = made
          flush = () => void runtime.runFork(made.flush(false))
        }),
      ),
      Effect.andThen(Effect.never),
      Effect.scoped,
    ),
  )

const marks_recorder = () =>
  runtime.runFork(start_marks().pipe(Effect.tap((made) => Effect.sync(() => (flush = () => made.flush(false))))))

/* ── The players, over half an hour of a visit ───────────────────────────── */

const FROM = 1_790_000_000_000
/** An Effect UI visit's chunks: 40 parts, 4,000 updates, 18,000 samples. */
const log_chunks = () => {
  const part = (at: number) => `/App/Page/Card[${at % 40}]`
  const frames = [
    ...Array.from({ length: 40 }, (_, at) => ({ _tag: 'Mounted', seq: at, at: FROM + at, session: 's', path: part(at), instance: at, component: 'Card', props: { at }, model: { count: 0 }, commands: [], events: [], adopted: false })),
    ...Array.from({ length: 4000 }, (_, at) => ({ _tag: 'Update', seq: 40 + at, at: FROM + at * 450, session: 's', path: part(at), instance: at % 40, component: 'Card', source: { _tag: 'View' }, message: { _tag: 'Counted' }, props: { '~same': true }, model: { count: at }, commands: [], events: [], lists: [], sends: [] })),
  ]
  const side = Array.from({ length: 18_000 }, (_, at) =>
    at % 200 === 0
      ? { _tag: 'Press', at: FROM + at * 100, x: at % 900, y: at % 700 }
      : at % 9 === 0
        ? { _tag: 'Scroll', at: FROM + at * 100, x: 0, y: at % 4000 }
        : { _tag: 'Pointer', at: FROM + at * 100, x: at % 900, y: at % 700 },
  )
  const viewport = { _tag: 'Viewport', at: FROM, width: 1280, height: 800 }
  return JSON.stringify([{ format: 'eui-log', wire: 1, build: 'b', frames, side: [viewport, { _tag: 'Page', at: FROM, path: '/' }, ...side] }])
}
/** A marks visit's chunks: 18,000 marks over four pages. */
const mark_chunks = () =>
  JSON.stringify([
    [
      { k: 'start', t: 0, format: 'tt1' },
      ...Array.from({ length: 18_000 }, (_, at) => {
        const t = at * 100
        if (at % 4500 === 0) return { k: 'page', t, path: `/page-${at}`, title: 'A page', w: 1280, h: 800, dh: 4000 }
        if (at % 150 === 0) return { k: 'click', t, x: at % 900, y: at % 700, tag: 'button', text: 'Book' }
        if (at % 9 === 0) return { k: 'scroll', t, x: 0, y: at % 3000 }
        return { k: 'move', t, x: at % 900, y: at % 700 }
      }),
    ],
  ])

const timed = <A>(work: () => A): readonly [number, A] => {
  const at = performance.now()
  const made = work()
  return [performance.now() - at, made]
}
let kept = 0
const log_player = () => {
  const text = log_chunks()
  const [opening, log] = timed((): TVisitLog => {
    const read = visit_log_of((JSON.parse(text) as ReadonlyArray<unknown>).flatMap((chunk) => {
      const one = log_chunk_of(chunk)
      return one._tag === 'Some' ? [one.value] : []
    }))
    kept += parts_of(read).length + moments_of(read).length + story_of_log(read).length + span_of(read).end
    return read
  })
  // Sixty frames a second, for ten seconds at the visit's end: what Pace's player asks of each.
  const [frames] = timed(() => {
    for (let at = 0; at < 600; at += 1) {
      const now = FROM + 1_780_000 + at * 16.7
      kept += stage_at(log, now).width + (state_at(log, '/App/Page/Card[7]', now)?.updates ?? 0)
    }
  })
  return { opening, frame: frames / 600 }
}
const marks_player = () => {
  const text = mark_chunks()
  const [opening, stage] = timed((): TMarksStage => {
    const visit = marks_visit_of(JSON.parse(text) as ReadonlyArray<unknown>)
    kept += line_of(visit.pages, visit.moments).length + story_of_marks(visit.events).length
    return stage_of(visit.events)
  })
  const [frames] = timed(() => {
    for (let at = 0; at < 600; at += 1) {
      const to = played_to(stage, 1_700_000 + at * 16.7, 16.7, true)
      kept += frame_at(stage, to - 16.7, to).scroll.y
    }
  })
  return { opening, frame: frames / 600 }
}

/** What `formats.mjs` calls. */
Object.assign(globalThis, {
  formats: {
    gathered,
    start: (which: 'log' | 'marks') => {
      if (which === 'log') log_recorder()
      else marks_recorder()
    },
    feed: (scene: string) => scenes[scene]?.forEach((entry) => recording?.log.record(entry)),
    flush: () => flush(),
    sent: () => ({ ...sent }),
    log_player,
    marks_player,
    kept: () => kept,
  },
})
