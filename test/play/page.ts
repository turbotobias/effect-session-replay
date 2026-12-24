/**
 * The page `play.test.ts` opens in Chromium: the core's DOM recorder and its own player
 * (`dom_player`), as a product's console builds it (Keawloon's `client/app-replay.ts`): every event
 * through one `censorer`, its panels drawn by `censor_rules`. Bundled by esbuild for the test, which
 * calls it as `rp_page`.
 */
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
import { FetchHttpClient, HttpClient, HttpClientResponse } from 'effect/http'

import { HEAD_HEADER } from '../../src/domain'
import { LogChunkJson } from '../../src/domain/log'
import { drawn_or_problem, log_problem, moments_of, parts_of, stage_at, state_at, visit_log_of } from '../../src/player'
import { censor_rules, censorer, dom_player, drawn_problem, events_in, unzipped, type TDomEvent } from '../../src/player-dom'
import { is_fields, type TWire } from '../../src/player-dom/wire'
import { frame_at, marks_drawn_problem, marks_visit_of, stage_of } from '../../src/player-marks'
import { start_dom_recording } from '../../src/record-dom'
import { marks_tab, start_marks } from '../../src/record-marks'
import { say_step } from '../../src/say'
import { ReplayMarksBlocks, ReplayMarksTags, ReplayMask, ReplayShare, ReplayTags } from '../../src/seams'
import { SAMPLE_MASK, sample_seams } from '../../src/testing/sample'

const Json = Schema.fromJsonString(Schema.Unknown)
const as_json = Schema.encodeEffect(Json)
const from_json = Schema.decodeEffect(Json)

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
  const panel = (node: TWire): TWire => {
    if (!is_fields(node)) return node
    const { attributes, childNodes } = node
    if (is_fields(attributes) && 'rr_width' in attributes) return { ...node, tagName: 'div', childNodes: [] }
    return Arr.isArray(childNodes) ? { ...node, childNodes: Arr.map(childNodes, panel) } : node
  }
  return event.type === 2 && is_fields(event.data) ? { ...event, data: { ...event.data, node: panel(event.data['node']) } } : event
}

/** These events as this drawing gives them to the player. */
const given_to = (events: ReadonlyArray<TDomEvent>, drawing: TDrawing): ReadonlyArray<TDomEvent> => {
  switch (drawing) {
    case 'censored':
      return Arr.map(events, censorer())
    case 'as-v0.3.2':
      return Arr.map(events, as_v032)
    case 'as-recorded':
      return events
  }
}

/** What the core's player drew at each moment of `given`, read from a chunk's `text` as a console reads it. */
const drawn_of = (text: string, given: ReadonlyArray<TDomEvent>, drawing: TDrawing, moments: ReadonlyArray<number>): ReadonlyArray<TDrawn> => {
  const root = document.createElement('div')
  document.body.append(root)
  const replayer = dom_player(events_in(text), { root, rules: drawing === 'censored' ? censor_rules() : [] })
  const said = Arr.map(moments, (at) => {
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

/** Play the events through the core's player and say what it drew at each moment. */
const play = (events: ReadonlyArray<TDomEvent>, drawing: TDrawing, moments: ReadonlyArray<number>): Promise<ReadonlyArray<TDrawn>> => {
  const given = given_to(events, drawing)
  return as_json(given).pipe(
    Effect.map((text) => drawn_of(text, given, drawing, moments)),
    Effect.runPromise,
  )
}

/** Where one of a page's marked parts stands and how it looks. */
export type TPart = {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly color: string
  readonly background: string
  readonly shown: boolean
}

/** Where a page's marked parts (`data-k`) stand and how they look, and the states no box shows. */
export type TLook = {
  readonly at: number
  readonly parts: Readonly<Record<string, TPart>>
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
  const parts: Record<string, TPart> = {}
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
const look = (): TLook => look_of(document, Effect.runSync(Clock.currentTimeMillis))

/** The events played by the core's player, paused at each moment, as it drew them. */
const play_look = (events: ReadonlyArray<TDomEvent>, moments: ReadonlyArray<number>): ReadonlyArray<TLook> => {
  const root = document.createElement('div')
  root.style.cssText = 'position:fixed;left:0;top:0;z-index:-1'
  document.body.append(root)
  const player = dom_player(Arr.map(events, censorer()), { root, rules: censor_rules() })
  const said = Arr.map(moments, (at) => {
    player.pause(at)
    return look_of(player.iframe.contentDocument, at)
  })
  player.destroy()
  root.remove()
  return said
}

/** The colour a part of the drawn page has, under the player's own `rules`. */
const play_colour = (events: ReadonlyArray<TDomEvent>, rules: ReadonlyArray<string>, selector: string): string | null => {
  const root = document.createElement('div')
  document.body.append(root)
  const player = dom_player(events, { root, rules })
  player.pause(player.total())
  const doc = player.iframe.contentDocument
  const part = doc?.querySelector(selector) ?? null
  const said = part === null ? null : (doc?.defaultView?.getComputedStyle(part).color ?? null)
  player.destroy()
  root.remove()
  return said
}

/* ── What this page records ──────────────────────────────────────────────── */

/** What this page sent: each chunk's bytes, read when asked for, and the head sent with each. */
const sent = { chunks: new Array<Effect.Effect<ArrayBuffer | Uint8Array>>(), heads: new Array<string>() }

/** Every chunk's text, unzipped where it was sent zipped. */
const texts = (): Promise<ReadonlyArray<string>> =>
  Effect.forEach(sent.chunks, Effect.flatMap((bytes) => unzipped(bytes)), { concurrency: 1 }).pipe(Effect.runPromise)

/** Ends the recording's chunk now, as the recorder being run says how. */
let flush: (leaving: boolean) => void = () => {}

/** Record this page with the core's recorder and the sample's seams; what it sends, gathered in `sent`. */
const record = (): void => {
  const shared = Layer.effect(
    ReplayShare,
    Clock.currentTimeMillis.pipe(
      Effect.map((started) => ({ now: () => ({ _tag: 'Shared' as const, id: 'f'.repeat(32), started }), heard: () => () => {} })),
    ),
  )
  const seams = Layer.mergeAll(sample_seams(), shared, Layer.succeed(ReplayMask, SAMPLE_MASK), Layer.succeed(ReplayTags, { now: () => ({}) }))
  const recording = Effect.gen(function* () {
    const { flush: end_chunk } = yield* start_dom_recording({
      build: 'play-test',
      person: () => true,
      fetch: (_url, init) => {
        const head = new Headers(init.headers).get(HEAD_HEADER)
        if (head !== null) sent.heads.push(head)
        const { body } = init
        // A few words go as they are, not gzipped: the last chunk, where the one before it had just gone.
        if (Predicate.isString(body)) sent.chunks.push(Effect.succeed(new TextEncoder().encode(body)))
        if (body instanceof ArrayBuffer || body instanceof Uint8Array) sent.chunks.push(Effect.succeed(body))
        return Promise.resolve(new Response(null, { status: 204 }))
      },
    })
    flush = end_chunk
    return yield* Effect.never
  })
  recording.pipe(Effect.provide(seams), Effect.scoped, Effect.runFork)
}

/** The attribute a test ends its recording with, on the page's root. */
const ENDED = 'data-ended'

/** What `record` sent: its events, its heads, and whether the change it ended with is among them. */
const recorded = (): Promise<{ readonly events: ReadonlyArray<TDomEvent>; readonly heads: ReadonlyArray<string>; readonly ended: boolean }> =>
  texts().then((all) => ({ events: Arr.flatMap(all, events_in), heads: sent.heads, ended: Arr.some(all, (text) => text.includes(ENDED)) }))

/* ── The marks format (v0.5.0) ───────────────────────────────────────────── */

/** Record this page with the core's marks recorder; what it sends, gathered in `sent`. */
const record_marks = (): void => {
  const worker = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.sync(() => {
        if (request.body._tag === 'Uint8Array') sent.chunks.push(Effect.succeed(request.body.body))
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
      sent.chunks.push(Effect.promise(() => body.arrayBuffer()))
      return true
    },
  }
  const recording = Effect.gen(function* () {
    const { flush: end_chunk } = yield* start_marks({ tab })
    flush = end_chunk
    return yield* Effect.never
  })
  recording.pipe(Effect.provide(seams), Effect.scoped, Effect.runFork)
}

/** What a marks player drew of a visit: each page in a frame, as turbotobias and Setyang draw it. */
export type TMarksDrawn = {
  readonly path: string
  readonly problem: string | null
  readonly placed: boolean
}

/** A frame with this page in it, gone with the scope; answered once the page has loaded. */
const framed = (path: string, size: { readonly w: number; readonly h: number }) =>
  Effect.acquireRelease(
    Effect.callback<HTMLIFrameElement>((resume) => {
      const frame = document.createElement('iframe')
      frame.setAttribute('sandbox', 'allow-same-origin')
      frame.style.width = `${size.w}px`
      frame.style.height = `${size.h}px`
      frame.addEventListener('load', () => resume(Effect.succeed(frame)), { once: true })
      frame.src = path
      document.body.append(frame)
    }),
    (frame) => Effect.sync(() => frame.remove()),
  )

/**
 * Play a marks visit as a console does: today's page in a same-origin frame (`sandbox="allow-same-origin"`,
 * no scripts), the marks over it, and the check on what the frame drew. `instead` loads another
 * page in place of each the visit names: one that is gone, or one that drew nothing.
 */
const play_marks = (texts: ReadonlyArray<string>, instead?: string): Promise<ReadonlyArray<TMarksDrawn>> => {
  const drawn = Effect.fnUntraced(function* (stage: ReturnType<typeof stage_of>, page: ReturnType<typeof stage_of>['pages']['events'][number]) {
    const path = instead ?? page.path
    const frame = yield* framed(path, page)
    const { status } = yield* HttpClient.head(new URL(path, location.href))
    const at = frame_at(stage, page.t, stage.duration)
    const placed =
      at.view !== undefined &&
      (at.pointer === undefined || (at.pointer.x >= 0 && at.pointer.y >= 0 && at.pointer.x <= at.view.w && at.pointer.y <= at.view.h))
    return { path, problem: marks_drawn_problem(stage, frame.contentDocument, status) ?? null, placed }
  }, Effect.scoped)
  const visit = Effect.gen(function* () {
    const chunks = yield* Effect.forEach(texts, (text) => from_json(text), { concurrency: 1 })
    const stage = stage_of(marks_visit_of(chunks).events)
    return yield* Effect.forEach(stage.pages.events, (page) => drawn(stage, page), { concurrency: 1 })
  })
  return visit.pipe(Effect.provide(FetchHttpClient.layer), Effect.runPromise)
}

/* ── The log format (v0.5.0) ─────────────────────────────────────────────── */

const decode_chunk = Schema.decodeUnknownOption(LogChunkJson)

/**
 * Read a log visit as Pace's console reads it: each chunk's text decoded, the log laid out, every
 * part's state and the stage at each moment drawn. What the check says, and what was drawn.
 */
const play_log = (texts: ReadonlyArray<string>) => {
  const chunks = Arr.getSomes(Arr.map(texts, (text) => decode_chunk(text)))
  const log = visit_log_of(chunks)
  const problem = log_problem({ chunks: texts.length, read: chunks.length, log })
  const drawn = drawn_or_problem(() =>
    Arr.map(moments_of(log), (moment) => ({
      at: moment.at,
      parts: Arr.filter(parts_of(log), (part) => state_at(log, part.path, moment.at)?.mounted === true).length,
      path: stage_at(log, moment.at).path,
    })),
  )
  return {
    problem: problem ?? ('problem' in drawn ? drawn.problem : null),
    moments: 'drawn' in drawn ? drawn.drawn.length : 0,
    parts: parts_of(log).length,
  }
}

const page = {
  play,
  look,
  play_look,
  play_colour,
  record,
  record_marks,
  /** End the chunk being recorded now, as a page that is `leaving` does, or one that stays. */
  flush: (leaving: boolean) => flush(leaving),
  ENDED,
  recorded,
  texts,
  play_marks,
  play_log,
  say: say_step,
}

declare global {
  /** This page's own functions, for the test to call in the browser. */
  var rp_page: typeof page
}
globalThis.rp_page = page
