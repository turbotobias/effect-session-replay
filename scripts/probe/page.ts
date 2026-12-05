/**
 * The page the nightly probe (`../probe.mjs`) plays its visit in, in Chromium: each format's
 * player, as a product's console draws it, and that format's check. Bundled by esbuild for the
 * probe, put on a page the probe serves at the product's own origin, so a marks player's frame
 * loads today's page from the product, same-origin, as its console's does.
 *
 *   probe_dom(texts, broken)      rrweb's Replayer through the core's `censorer`; the check at moments
 *   probe_marks(texts, instead)   each page in a frame, the marks over it; the check on each
 *   probe_log(texts, broken)      the log read, every part's state drawn at every moment; the check
 *   probe_story(format, texts)    the visit's story (v0.4.0), as that format's player reads it back
 *
 * `broken` and `instead` are the drill: a deliberately broken drawing, to prove a page reaches a
 * person (`probe.mjs --break`).
 */
import { Replayer } from '@rrweb/replay'
import type { eventWithTime } from '@rrweb/types'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

import { LogChunkJson, type TLogChunk } from '../../src/domain/log'
import { drawn_or_problem, log_problem, moments_of, parts_of, stage_at, state_at, story_of_log, visit_log_of } from '../../src/player'
import { censor_rules, censorer, drawn_problem, events_in, story_of_dom } from '../../src/player-dom'
import { frame_at, marks_drawn_problem, marks_visit_of, stage_of, story_of_marks } from '../../src/player-marks'
import type { TStoryMoment } from '../../src/story'

/** What the probe hears from one format's player: each moment or page, and what was wrong. */
export type TProbeHeard = ReadonlyArray<{ readonly at: string; readonly problem: string | null }>

const probe_dom = (texts: ReadonlyArray<string>, broken: boolean): TProbeHeard => {
  const events = texts.flatMap((text) => events_in(text)).toSorted((a, b) => a.timestamp - b.timestamp)
  const given = events.map(censorer())
  const first = given[0]?.timestamp ?? 0
  const pictured = given.find((event) => event.type === 2)
  if (pictured === undefined) return [{ at: 'the visit', problem: drawn_problem(null, given) ?? null }]
  const last = given.at(-1)?.timestamp ?? first
  const moments = [...new Set([pictured.timestamp - first + 1, Math.round((last - first) / 2) + 1, last - first + 1])]
  const root = document.createElement('div')
  document.body.append(root)
  const rrweb_events: Array<eventWithTime> = JSON.parse(JSON.stringify(given))
  const replayer = new Replayer(rrweb_events, { root, showWarning: false, mouseTail: false, insertStyleRules: [...censor_rules()] })
  const heard = moments.map((at) => {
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

const probe_marks = async (texts: ReadonlyArray<string>, instead: string | null): Promise<TProbeHeard> => {
  const visit = marks_visit_of(texts.map((text) => JSON.parse(text)))
  const stage = stage_of(visit.events)
  const heard: Array<{ readonly at: string; readonly problem: string | null }> = []
  if (stage.pages.events.length === 0) return [{ at: 'the visit', problem: marks_drawn_problem(stage, null) ?? null }]
  for (const page of stage.pages.events) {
    const path = instead ?? page.path
    const frame = document.createElement('iframe')
    frame.setAttribute('sandbox', 'allow-same-origin')
    frame.style.width = `${page.w}px`
    frame.style.height = `${page.h}px`
    const loaded = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }))
    frame.src = path
    document.body.append(frame)
    await Promise.race([loaded, new Promise((resolve) => setTimeout(resolve, 15_000))])
    const status = (await fetch(path, { method: 'HEAD' })).status
    const at = frame_at(stage, page.t, stage.duration)
    const outside =
      at.view !== undefined && at.pointer !== undefined && (at.pointer.x < 0 || at.pointer.y < 0 || at.pointer.x > at.view.w || at.pointer.y > at.view.h)
    heard.push({ at: page.path, problem: marks_drawn_problem(stage, frame.contentDocument, status) ?? (outside ? 'unplaced' : null) })
    frame.remove()
  }
  return heard
}

const decode_chunk = Schema.decodeUnknownOption(LogChunkJson)

const probe_log = (texts: ReadonlyArray<string>, broken: boolean): TProbeHeard => {
  const chunks = texts.flatMap((text): ReadonlyArray<TLogChunk> => {
    const decoded = decode_chunk(text)
    if (Option.isNone(decoded)) return []
    return [broken ? { ...decoded.value, frames: [], side: [] } : decoded.value]
  })
  const log = visit_log_of(chunks)
  const problem = log_problem({ chunks: texts.length, read: chunks.length, log })
  const drawn = drawn_or_problem(() =>
    moments_of(log).map((moment) => ({
      parts: parts_of(log).filter((part) => state_at(log, part.path, moment.at)?.mounted === true).length,
      path: stage_at(log, moment.at).path,
    })),
  )
  return [{ at: `${chunks.length} of ${texts.length} chunks`, problem: problem ?? ('problem' in drawn ? drawn.problem : null) }]
}

/**
 * The visit's story (v0.4.0) as its format's player reads it back: each mark's kind, and a request's
 * path and status. Only what the probe itself did is asked about: its taps and its own missing page.
 */
const probe_story = (
  format: 'dom' | 'marks' | 'log',
  texts: ReadonlyArray<string>,
): ReadonlyArray<{ readonly k: string; readonly path?: string; readonly status?: number }> => {
  const moments: ReadonlyArray<TStoryMoment> =
    format === 'dom'
      ? story_of_dom(texts.flatMap((text) => events_in(text)).toSorted((a, b) => a.timestamp - b.timestamp))
      : format === 'marks'
        ? story_of_marks(marks_visit_of(texts.map((text) => JSON.parse(text))).events)
        : story_of_log(visit_log_of(texts.flatMap((text) => Option.toArray(decode_chunk(text)))))
  return moments.map(({ mark }) => (mark.k === 'request' ? { k: mark.k, path: mark.path, status: mark.status } : { k: mark.k }))
}

Object.assign(globalThis, { probe_dom, probe_marks, probe_log, probe_story })
