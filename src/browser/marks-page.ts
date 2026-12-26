/**
 * The marks recorder on a page with no Effect: its engine (`../record-marks/engine.ts`) given the
 * browser's own clock, waits and sends. Fetched by `record_marks()` for a tab that records, and by no other.
 */
// effect-allow-file(no-nullish-compare, no-let, no-promise, no-listener, no-try): a visitor's page loads it with its recorder, with no Effect in it (scripts/cost.mjs --payload; docs/effect-rules.md, hot paths)
// @effect-diagnostics globalTimers:off globalFetch:off globalConsole:off asyncFunction:off the same
import * as Predicate from 'effect/Predicate'

import { BEACON_CHARS, IDLE_MS, MARKS_VISIT_KEY, cut_path, gzipped, mark_page, type TMarksChunk } from '../record-marks/engine'
import { DEFAULT_ENDPOINT, MARKS_BLOCKS_DEFAULT, rules_of } from '../seams/defaults'
import { late } from './late'
import type { TRecordMarksOptions } from './marks'

/** What went wrong, said where a page with no Effect says it. */
const warn = <A>(what: string, why: A) => console.warn(`replay: ${what}`, why)

/** Once the page has loaded and the browser has a moment, `most` ms from then at the latest. */
const when_idle = (most: number, then: () => void) => {
  // Safari has no `requestIdleCallback`: a short wait, as good.
  const go = () => {
    if (globalThis.requestIdleCallback === undefined) setTimeout(then, 200)
    else requestIdleCallback(then, { timeout: most })
  }
  if (document.readyState === 'complete') go()
  else window.addEventListener('load', go, { once: true })
}

/** Did the browser take this small body, to send it as the page goes? One it refuses, or throws on, goes as any other. */
const beaconed = (url: string, json: string): boolean => {
  try {
    return navigator.sendBeacon(url, new Blob([json], { type: 'application/json' }))
  } catch {
    return false
  }
}

/** One chunk, sent: by beacon as the page goes when it is small, else gzipped. */
const send = async ({ url, json, leaving }: TMarksChunk) => {
  if (leaving && json.length < BEACON_CHARS && beaconed(url, json)) return
  const body = await gzipped(json)
  const { ok, status } = await fetch(url, {
    method: 'POST',
    body,
    headers: { 'content-type': 'application/octet-stream' },
    keepalive: body.byteLength < BEACON_CHARS,
  })
  if (!ok) warn('a chunk was refused', { url, status })
}

/** Record this page, once it is idle, until the answer is called. */
export const mark_this_page = (options: TRecordMarksOptions): (() => void) => {
  const page = late<void>(
    (idle) => when_idle(IDLE_MS, idle),
    () => {
      const recording = mark_page({
        win: window,
        doc: document,
        now: Date.now,
        here: options.here ?? (() => location.pathname),
        private: rules_of(options).private,
        base: options.endpoint ?? DEFAULT_ENDPOINT,
        visit_key: options.visit_key ?? MARKS_VISIT_KEY,
        blocks: { unnamed: options.block ?? MARKS_BLOCKS_DEFAULT.unnamed, chat: options.chat ?? null },
        tags: {
          language: options.language ?? (() => document.documentElement.lang),
          wrote: options.wrote ?? (() => false),
        },
        story: { on: true, cut: options.cut ?? cut_path },
        later: (ms, then) => void setTimeout(then, ms),
        send: (chunk) => void send(chunk).catch((cause) => warn('a chunk was not sent', { url: chunk.url, cause })),
      })
      return Predicate.isString(recording) ? () => {} : recording.stop
    },
  )
  page.ask()
  return page.stop
}
