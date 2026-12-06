/**
 * The page `play.test.ts` opens in Chromium: the core's DOM recorder and its own player
 * (`dom_player`), as a product's console builds it (Keawloon's `client/app-replay.ts`): every event
 * through one `censorer`, its panels drawn by `censor_rules`. Bundled by esbuild for the test.
 */
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'

import * as Schema from 'effect/Schema'
import { HttpClient, HttpClientResponse } from 'effect/http'

import { LogChunkJson, type TLogChunk } from '../../src/domain/log'
import { drawn_or_problem, log_problem, moments_of, parts_of, stage_at, state_at, visit_log_of } from '../../src/player'
import { censor_rules, censorer, dom_player, drawn_problem, events_in, unzipped, type TDomEvent } from '../../src/player-dom'
import { HEAD_HEADER } from '../../src/domain'
import { frame_at, marks_drawn_problem, marks_visit_of, stage_of } from '../../src/player-marks'
import { marks_tab, start_marks } from '../../src/record-marks'
import { start_dom_recording } from '../../src/record-dom'
import { say_step } from '../../src/say'
import { ReplayMarksBlocks, ReplayMarksTags, ReplayMask, ReplayShare, ReplayTags } from '../../src/seams'
import { SAMPLE_MASK, sample_seams } from '../../src/testing/sample'

/** What the player drew at one moment. */
export type TDrawn = {
  readonly at: number
  readonly problem: string | null
  readonly text: string
  readonly panels: number
}

/**
 * How the events are drawn: through the core's `censorer`, as they came, or as v0.3.2's censorer
 * drew them (each left-out part a panel, a frame's page kept), to prove the check sees white.
 */
export type TDrawing = 'censored' | 'as-recorded' | 'as-v0.3.2'

/** v0.3.2's drawing, for the proof: every left-out part a `div`, nothing dropped. */
const as_v032 = (event: TDomEvent): TDomEvent => {
  const panel = (node: unknown): unknown => {
    if (typeof node !== 'object' || node === null) return node
    const attributes: unknown = Reflect.get(node, 'attributes')
    const left_out = typeof attributes === 'object' && attributes !== null && 'rr_width' in attributes
    const children: unknown = Reflect.get(node, 'childNodes')
    return {
      ...node,
      ...(left_out ? { tagName: 'div', childNodes: [] } : Array.isArray(children) ? { childNodes: children.map(panel) } : {}),
    }
  }
  const data: unknown = event.data
  return event.type === 2 && typeof data === 'object' && data !== null
    ? { ...event, data: { ...data, node: panel(Reflect.get(data, 'node')) } }
    : event
}

/** Play the events through the core's player and say what it drew at each moment. */
const play = (events: ReadonlyArray<TDomEvent>, drawing: TDrawing, moments: ReadonlyArray<number>): ReadonlyArray<TDrawn> => {
  const root = document.createElement('div')
  document.body.append(root)
  const censored = drawing === 'censored'
  const given = drawing === 'censored' ? events.map(censorer()) : drawing === 'as-v0.3.2' ? events.map(as_v032) : [...events]
  const replayer = dom_player(JSON.parse(JSON.stringify(given)), { root, rules: censored ? [...censor_rules()] : [] })
  const said = moments.map((at) => {
    replayer.pause(at)
    const doc = replayer.iframe.contentDocument
    return {
      at,
      problem: drawn_problem(doc, given) ?? null,
      text: doc?.body?.textContent ?? '',
      panels: doc?.querySelectorAll('.rp-censored').length ?? 0,
    }
  })
  replayer.destroy()
  root.remove()
  return said
}

/** Where a page's marked parts (`data-k`) stand and how they look, and the states no box shows. */
export type TLook = {
  readonly at: number
  readonly parts: Readonly<Record<string, { x: number; y: number; w: number; h: number; color: string; background: string; shown: boolean }>>
  readonly state: {
    readonly modal: boolean
    readonly popover: boolean
    readonly scroller: number
    readonly page: number
    readonly typed: number
    readonly ticked: boolean
    readonly items: number
  }
}

const look_of = (doc: Document | null | undefined, at: number): TLook => {
  const parts: Record<string, TLook['parts'][string]> = {}
  const view = doc?.defaultView
  // A part left out keeps only its class and size: the one panel is the chat.
  for (const element of doc?.querySelectorAll('[data-k], .rp-censored') ?? []) {
    const box = element.getBoundingClientRect()
    const style = view?.getComputedStyle(element)
    parts[element.getAttribute('data-k') ?? 'chat'] = {
      x: Math.round(box.x),
      y: Math.round(box.y),
      w: Math.round(box.width),
      h: Math.round(box.height),
      color: style?.color ?? '',
      background: style?.backgroundColor ?? '',
      shown: style?.display !== 'none' && style?.visibility !== 'hidden' && box.width > 0,
    }
  }
  const query = <E extends Element>(selector: string) => doc?.querySelector<E>(selector) ?? null
  return {
    at,
    parts,
    state: {
      modal: query('dialog')?.matches(':modal') ?? false,
      popover: query('[popover]')?.matches(':popover-open') ?? false,
      scroller: Math.round(query('[data-k=scroller]')?.scrollTop ?? 0),
      page: Math.round(view?.scrollY ?? 0),
      typed: query<HTMLInputElement>('input[type=text]')?.value.length ?? 0,
      ticked: query<HTMLInputElement>('input[type=checkbox]')?.checked ?? false,
      items: doc?.querySelectorAll('li').length ?? 0,
    },
  }
}

/** This page as the visitor sees it now. */
const look = (): TLook => look_of(document, Date.now())

/** The events played by the core's player, paused at each moment, as it drew them. */
const play_look = (events: ReadonlyArray<TDomEvent>, moments: ReadonlyArray<number>): ReadonlyArray<TLook> => {
  const root = document.createElement('div')
  root.style.cssText = 'position:fixed;left:0;top:0;z-index:-1'
  document.body.append(root)
  const player = dom_player(events.map(censorer()), { root, rules: [...censor_rules()] })
  const said = moments.map((at) => {
    player.pause(at)
    return look_of(player.iframe.contentDocument, at)
  })
  player.destroy()
  root.remove()
  return said
}

/** Record this page with the core's recorder and the sample's seams; what it sends, gathered. */
const record = () => {
  const sent: Array<Promise<string>> = []
  const heads: Array<string> = []
  const seams = Layer.mergeAll(
    sample_seams(),
    Layer.succeed(ReplayShare, { now: () => ({ _tag: 'Shared', id: 'f'.repeat(32), started: Date.now() }), heard: () => () => {} }),
    Layer.succeed(ReplayMask, SAMPLE_MASK),
    Layer.succeed(ReplayTags, { now: () => ({}) }),
  )
  let flush: (leaving: boolean) => void = () => {}
  Effect.runFork(
    Effect.scoped(
      Effect.gen(function* () {
        const recording = yield* start_dom_recording({
          build: 'play-test',
          person: () => true,
          fetch: async (_url, init) => {
            const head = init.headers === undefined ? undefined : new Headers(init.headers).get(HEAD_HEADER)
            if (head !== null && head !== undefined) heads.push(head)
            const body = init.body
            const bytes = body instanceof ArrayBuffer ? new Uint8Array(body) : body instanceof Uint8Array ? body : new Uint8Array(0)
            sent.push(Effect.runPromise(unzipped(bytes)))
            return new Response(null, { status: 204 })
          },
        })
        flush = recording.flush
        return yield* Effect.never
      }).pipe(Effect.provide(seams)),
    ),
  )
  return {
    flush: (leaving: boolean) => flush(leaving),
    events: async (): Promise<ReadonlyArray<TDomEvent>> => (await Promise.all(sent)).flatMap((text) => events_in(text)),
    heads: (): ReadonlyArray<string> => heads,
  }
}

/* ── The marks format (v0.5.0) ───────────────────────────────────────────── */

/** Record this page with the core's marks recorder; what it sends, gathered as text. */
const record_marks = () => {
  const sent: Array<Promise<string>> = []
  const text_of = (bytes: Uint8Array) =>
    bytes[0] === 0x1f
      ? new Response(new Blob([new Uint8Array(bytes)]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
      : Promise.resolve(new TextDecoder().decode(bytes))
  const worker = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.sync(() => {
        if (request.body._tag === 'Uint8Array') sent.push(text_of(request.body.body))
        return HttpClientResponse.fromWeb(request, new Response(null, { status: 204 }))
      }),
    ),
  )
  const seams = Layer.mergeAll(
    sample_seams(),
    worker,
    Layer.succeed(ReplayMarksBlocks, { unnamed: '[data-replay-block]', chat: { within: '[data-chat]', opened: 'chat-open' } }),
    Layer.succeed(ReplayMarksTags, { language: () => 'en', wrote: () => false }),
  )
  const tab = {
    ...marks_tab(() => location.pathname),
    beacon: (_url: string, body: Blob) => {
      sent.push(body.arrayBuffer().then((buffer) => text_of(new Uint8Array(buffer))))
      return true
    },
  }
  let flush: (leaving: boolean) => void = () => {}
  Effect.runFork(
    Effect.scoped(
      Effect.gen(function* () {
        const recording = yield* start_marks({ tab })
        flush = recording.flush
        return yield* Effect.never
      }).pipe(Effect.provide(seams)),
    ),
  )
  return { flush: (leaving: boolean) => flush(leaving), chunks: () => Promise.all(sent) }
}

/** What a marks player drew of a visit: each page in a frame, as turbotobias and Setyang draw it. */
export type TMarksDrawn = {
  readonly path: string
  readonly problem: string | null
  readonly placed: boolean
}

/**
 * Play a marks visit as a console does: today's page in a same-origin frame (`sandbox="allow-same-origin"`,
 * no scripts), the marks over it, and the check on what the frame drew. `instead` loads another
 * page in place of each the visit names: one that is gone, or one that drew nothing.
 */
const play_marks = async (texts: ReadonlyArray<string>, instead?: string): Promise<ReadonlyArray<TMarksDrawn>> => {
  const visit = marks_visit_of(texts.map((text) => JSON.parse(text)))
  const stage = stage_of(visit.events)
  const said: Array<TMarksDrawn> = []
  for (const page of stage.pages.events) {
    const path = instead ?? page.path
    const frame = document.createElement('iframe')
    frame.setAttribute('sandbox', 'allow-same-origin')
    frame.style.width = `${page.w}px`
    frame.style.height = `${page.h}px`
    const loaded = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }))
    frame.src = path
    document.body.append(frame)
    await loaded
    const status = (await fetch(path, { method: 'HEAD' })).status
    const at = frame_at(stage, page.t, stage.duration)
    const placed =
      at.view !== undefined &&
      (at.pointer === undefined || (at.pointer.x >= 0 && at.pointer.y >= 0 && at.pointer.x <= at.view.w && at.pointer.y <= at.view.h))
    said.push({ path, problem: marks_drawn_problem(stage, frame.contentDocument, status) ?? null, placed })
    frame.remove()
  }
  return said
}

/* ── The log format (v0.5.0) ─────────────────────────────────────────────── */

const decode_chunk = Schema.decodeUnknownOption(LogChunkJson)

/**
 * Read a log visit as Pace's console reads it: each chunk's text decoded, the log laid out, every
 * part's state and the stage at each moment drawn. What the check says, and what was drawn.
 */
const play_log = (texts: ReadonlyArray<string>) => {
  const chunks = texts.flatMap((text): ReadonlyArray<TLogChunk> => {
    const decoded = decode_chunk(text)
    return decoded._tag === 'Some' ? [decoded.value] : []
  })
  const log = visit_log_of(chunks)
  const problem = log_problem({ chunks: texts.length, read: chunks.length, log })
  const drawn = drawn_or_problem(() =>
    moments_of(log).map((moment) => ({
      at: moment.at,
      parts: parts_of(log).filter((part) => state_at(log, part.path, moment.at)?.mounted === true).length,
      path: stage_at(log, moment.at).path,
    })),
  )
  return {
    problem: problem ?? ('problem' in drawn ? drawn.problem : null),
    moments: 'drawn' in drawn ? drawn.drawn.length : 0,
    parts: parts_of(log).length,
  }
}

Object.assign(globalThis, {
  rp_play: play,
  rp_look: look,
  rp_play_look: play_look,
  rp_record: record,
  rp_record_marks: record_marks,
  rp_play_marks: play_marks,
  rp_play_log: play_log,
  rp_say: say_step,
})
