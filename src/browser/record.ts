/**
 * `record()`: session replay on a page, with no Effect in what the page downloads. What it loads with
 * the page is this file, the gate and the defaults; the recorder is its own chunk, fetched only by a
 * tab that records.
 */
// effect-allow-file(no-nullish-compare, no-let, no-promise): in every page's first load, with no Effect: 24.4 kB less (scripts/cost.mjs --payload)
// @effect-diagnostics preferEffectArray:off globalTimers:off globalFetch:off globalConsole:off the same
import { not_recorded, tab_now } from '../gate'
import type { RecordOptions } from '../record-dom/shapes'
import { hear_touch } from '../record-dom/touch'
import { DEFAULT_COOKIE, DEFAULT_ENDPOINT, DOM_MASK, OWN_VISIT } from '../seams/defaults'

/** What `record` can be told; every part has a default (`RecordOptions`, `../record-dom/shapes.ts`). */
export type TRecordOptions = typeof RecordOptions.Type

/** A pattern no path matches: no page is private unless you say so. */
const NO_PAGE = /(?!)/

/** What `record` and `recording` both make of what they are told: who is not recorded, and what is masked. */
export const rules_of = (options: Pick<TRecordOptions, 'cookie' | 'private'>) => ({
  cookie: options.cookie ?? DEFAULT_COOKIE,
  private: options.private ?? NO_PAGE,
})
export const mask_of = (options: TRecordOptions) => ({
  personal: options.mask ?? DOM_MASK.personal,
  blocked: options.block ?? DOM_MASK.blocked,
  cut: DOM_MASK.cut,
})
export const tags_now = ({ tags }: TRecordOptions): (() => Readonly<Record<string, string>>) =>
  tags instanceof Function ? tags : () => tags ?? {}

/** What went wrong, said where a page with no Effect says it. */
const warn = <A>(what: string, why: A) => console.warn(`replay: ${what}`, why)

/**
 * Record this page, with no Effect of your own: `record()` and it is done. The answer stops it. A tab
 * the gate turns away fetches nothing more; on a server (no `document`) it does nothing.
 */
export const record = (options: TRecordOptions = {}): (() => void) => {
  let stop = () => {}
  let stopped = false
  // A server's global has no `document`, whatever its types say.
  if (globalThis.document === undefined || not_recorded(tab_now(), rules_of(options)) !== null) return stop
  // Somebody may tap and leave before the recorder has come: that they did is heard from now.
  const early = hear_touch()
  void import('../record-dom/engine')
    .then(({ DOM_VISIT_KEY, cut_path, record_dom }) => {
      if (stopped) return
      const page = record_dom({
        ...rules_of(options),
        base: options.endpoint ?? DEFAULT_ENDPOINT,
        here: () => location.pathname,
        share: OWN_VISIT,
        mask: mask_of(options),
        tags: tags_now(options),
        story: { on: true, cut: cut_path },
        build: options.build ?? '',
        visit_key: DOM_VISIT_KEY,
        now: Date.now,
        later: (ms, then) => void setTimeout(then, ms),
        worker: options.worker ?? true,
        fetch: (input, init) => fetch(input, init),
        person: (event) => event.isTrusted,
        touched: early.touched,
        sending: (send) => void send().then((sent) => sent.failed && warn('a chunk was not sent', sent)),
        not_captured: (why) => warn('this page is not recorded', why),
        missed: (cause) => warn('a change was not recorded', cause),
      })
      stop = page.stop
    })
    .catch((cause) => warn('this page is not recorded', cause))
    .finally(early.stop)
  return () => {
    stopped = true
    stop()
  }
}
