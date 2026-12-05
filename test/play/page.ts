/**
 * The page `play.test.ts` opens in Chromium: the core's DOM recorder and player around rrweb's own
 * `Replayer`, as a product's console builds it (Keawloon's `client/app-replay.ts`): every event
 * through one `censorer`, its panels drawn by `censor_rules`. Bundled by esbuild for the test.
 */
import { Replayer } from '@rrweb/replay'
import type { eventWithTime } from '@rrweb/types'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'

import { censor_rules, censorer, drawn_problem, events_in, unzipped, type TDomEvent } from '../../src/player-dom'
import { HEAD_HEADER } from '../../src/domain'
import { start_dom_recording } from '../../src/record-dom'
import { say_step } from '../../src/say'
import { ReplayMask, ReplayShare, ReplayTags } from '../../src/seams'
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

/** Play the events through rrweb's player and say what it drew at each moment. */
const play = (events: ReadonlyArray<TDomEvent>, drawing: TDrawing, moments: ReadonlyArray<number>): ReadonlyArray<TDrawn> => {
  const root = document.createElement('div')
  document.body.append(root)
  const censored = drawing === 'censored'
  const given = drawing === 'censored' ? events.map(censorer()) : drawing === 'as-v0.3.2' ? events.map(as_v032) : [...events]
  // rrweb's own type for what the core hands it as `TDomEvent`: the same objects, read as rrweb reads them.
  const rrweb_events: Array<eventWithTime> = JSON.parse(JSON.stringify(given))
  const replayer = new Replayer(rrweb_events, {
    root,
    showWarning: false,
    mouseTail: false,
    insertStyleRules: censored ? [...censor_rules()] : [],
  })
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

Object.assign(globalThis, { rp_play: play, rp_record: record, rp_say: say_step })
