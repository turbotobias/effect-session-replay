/**
 * The page the nightly probe (`../probe.mjs`) plays its visit in, in Chromium: each format's
 * player, as a product's console draws it, and that format's check. Bundled by esbuild for the
 * probe, put on a page the probe serves at the product's own origin, so a marks player's frame
 * loads today's page from the product, same-origin, as its console's does.
 *
 *   probe_dom(texts, broken)      the core's player through its `censorer`; the check at moments
 *   probe_marks(texts, instead)   each page in a frame, the marks over it; the check on each
 *   probe_log(texts, broken)      the log read, every part's state drawn at every moment; the check
 *   probe_story(format, texts)    the visit's story (v0.4.0), as that format's player reads it back
 *
 * `broken` and `instead` are the drill: a deliberately broken drawing, to prove a page reaches a
 * person (`probe.mjs --break`).
 */
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as ManagedRuntime from 'effect/ManagedRuntime'
import * as Option from 'effect/Option'
import * as Order from 'effect/Order'
import * as Schema from 'effect/Schema'
import { FetchHttpClient, HttpClient } from 'effect/http'

import { LogChunkJson } from '../../src/domain/log'
import { drawn_or_problem, log_problem, moments_of, parts_of, stage_at, state_at, story_of_log, visit_log_of } from '../../src/player'
import { censor_rules, censorer, dom_player, drawn_problem, events_in, story_of_dom, type TDomEvent } from '../../src/player-dom'
import { frame_at, marks_drawn_problem, marks_visit_of, stage_of, story_of_marks, type TMarksStage } from '../../src/player-marks'

/** What the probe hears from one format's player: each moment or page, and what was wrong. */
type TProbeHeard = { readonly at: string; readonly problem: string | null }
type TTexts = ReadonlyArray<string>
type TFormat = 'dom' | 'marks' | 'log'

/** How long a page of the product may take to load in the marks player's frame. */
const LOAD = '15 seconds'

/** A DOM visit's events, chunk after chunk, in time's order. */
const dom_events = (texts: TTexts) =>
  Arr.sortWith(
    Arr.flatMap(texts, (text) => events_in(text)),
    ({ timestamp }: TDomEvent) => timestamp,
    Order.Number,
  )

/** A marks visit's chunks, each as its JSON reads. */
const marks_visit = Effect.fn('probe.marks.visit')(function* (texts: TTexts) {
  const chunks = yield* Effect.forEach(texts, (text) => read_json(text), { concurrency: 1 })
  return marks_visit_of(chunks)
})
const read_json = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))

/** A log's chunks, the ones that read. */
const log_chunks = (texts: TTexts) => Arr.getSomes(Arr.map(texts, (text) => read_chunk(text)))
const read_chunk = Schema.decodeUnknownOption(LogChunkJson)

const probe_dom = (texts: TTexts, broken: boolean): ReadonlyArray<TProbeHeard> => {
  const given = Arr.map(dom_events(texts), censorer())
  const pictured = Arr.findFirst(given, (event) => event.type === 2)
  if (!Arr.isReadonlyArrayNonEmpty(given) || Option.isNone(pictured))
    return [{ at: 'the visit', problem: drawn_problem(null, given) ?? null }]
  const first = Arr.headNonEmpty(given).timestamp
  const length = Arr.lastNonEmpty(given).timestamp - first
  const moments = Arr.dedupe([pictured.value.timestamp - first + 1, Math.round(length / 2) + 1, length + 1])
  const root = document.createElement('div')
  document.body.append(root)
  const replayer = dom_player(given, { root, rules: [...censor_rules()] })
  const heard = Arr.map(moments, (at) => {
    replayer.pause(at)
    const drawn = replayer.iframe.contentDocument
    // The drill: a player that drew a white page where the visit had one, as Keawloon's did for a day.
    // Breaking the visit instead would prove nothing: the check compares the drawing with the visit.
    if (broken) drawn?.body?.replaceChildren()
    return { at: `${at} ms`, problem: drawn_problem(drawn, given) ?? null }
  })
  replayer.destroy()
  root.remove()
  return heard
}

/** One page of the visit in a frame its size, taken off the page again whatever happens. */
const framed = (path: string, size: { readonly w: number; readonly h: number }) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const frame = document.createElement('iframe')
      frame.setAttribute('sandbox', 'allow-same-origin')
      frame.style.width = `${size.w}px`
      frame.style.height = `${size.h}px`
      frame.src = path
      return frame
    }),
    (frame) => Effect.sync(() => frame.remove()),
  ).pipe(
    Effect.tap((frame) =>
      Effect.callback<void>((resume) => {
        frame.addEventListener('load', () => resume(Effect.void), { once: true })
        document.body.append(frame)
        // A page that never loads is not a failure here: the check says what the frame then shows.
      }).pipe(Effect.timeoutOption(LOAD)),
    ),
  )

/** The marks over one page of the visit, and what is wrong with them. */
const marked = Effect.fn('probe.marks.page')(function* (
  stage: TMarksStage,
  page: TMarksStage['pages']['events'][number],
  instead: string | null,
) {
  const path = instead ?? page.path
  const frame = yield* framed(path, page)
  const { status } = yield* HttpClient.head(new URL(path, location.href).href)
  const { view, pointer } = frame_at(stage, page.t, stage.duration)
  const outside =
    view !== undefined && pointer !== undefined && (pointer.x < 0 || pointer.y < 0 || pointer.x > view.w || pointer.y > view.h)
  return { at: page.path, problem: marks_drawn_problem(stage, frame.contentDocument, status) ?? (outside ? 'unplaced' : null) }
}, Effect.scoped)

const probe_marks = Effect.fn('probe.marks')(function* (texts: TTexts, instead: string | null) {
  const stage = stage_of((yield* marks_visit(texts)).events)
  if (stage.pages.events.length === 0) return [{ at: 'the visit', problem: marks_drawn_problem(stage, null) ?? null }]
  return yield* Effect.forEach(stage.pages.events, (page) => marked(stage, page, instead), { concurrency: 1 })
})

const probe_log = (texts: TTexts, broken: boolean): ReadonlyArray<TProbeHeard> => {
  const chunks = Arr.map(log_chunks(texts), (chunk) => (broken ? { ...chunk, frames: [], side: [] } : chunk))
  const log = visit_log_of(chunks)
  const problem = log_problem({ chunks: texts.length, read: chunks.length, log })
  const drawn = drawn_or_problem(() =>
    Arr.map(moments_of(log), (moment) => ({
      parts: Arr.filter(parts_of(log), (part) => state_at(log, part.path, moment.at)?.mounted === true).length,
      path: stage_at(log, moment.at).path,
    })),
  )
  return [{ at: `${chunks.length} of ${texts.length} chunks`, problem: problem ?? ('problem' in drawn ? drawn.problem : null) }]
}

/** The visit's story, by its format's own player. */
const story_of = (format: TFormat, texts: TTexts) => {
  switch (format) {
    case 'dom':
      return Effect.sync(() => story_of_dom(dom_events(texts)))
    case 'marks':
      return Effect.map(marks_visit(texts), (visit) => story_of_marks(visit.events))
    case 'log':
      return Effect.sync(() => story_of_log(visit_log_of(log_chunks(texts))))
  }
}

/**
 * The visit's story (v0.4.0) as its format's player reads it back: each mark's kind, and a request's
 * path and status. Only what the probe itself did is asked about: its taps and its own missing page.
 */
const probe_story = (format: TFormat, texts: TTexts) =>
  Effect.map(story_of(format, texts), (moments) =>
    Arr.map(moments, ({ mark }) => (mark.k === 'request' ? { k: mark.k, path: mark.path, status: mark.status } : { k: mark.k })),
  )

const page = ManagedRuntime.make(FetchHttpClient.layer)

/** What `probe.mjs` calls. */
Object.assign(globalThis, {
  probe_dom,
  probe_marks: (texts: TTexts, instead: string | null) => page.runPromise(probe_marks(texts, instead)),
  probe_log,
  probe_story: (format: TFormat, texts: TTexts) => page.runPromise(probe_story(format, texts)),
})
