/**
 * `record_marks()`: a visit recorded as marks (`tt1`: where the pointer went, what was clicked, how far
 * down each page), never the page itself, with no Effect in what the page downloads. What it loads with
 * the page is this file, the gate and the defaults; the recorder is its own chunk, fetched only by a
 * tab that records.
 *
 * @see ./marks-page.ts — the recorder on its page
 * @see ../record-marks — the same recorder for a page that runs Effect, and everything it never keeps
 */
// effect-allow-file(no-nullish-compare, no-let, no-promise): in every page's first load, with no Effect: 65 kB less (scripts/cost.mjs --payload)
// @effect-diagnostics globalConsole:off the same
import { not_recorded, tab_now } from '../gate'
import type { RecordMarksOptions } from '../record-marks/shapes'
import { rules_of } from '../seams/defaults'
import { late } from './late'

/** What `record_marks` can be told; every part has a default (`RecordMarksOptions`, `../record-marks/shapes.ts`). */
export type TRecordMarksOptions = typeof RecordMarksOptions.Type

/**
 * Record this page's visit as marks, once the page is idle: a new visit, or the next page of one. The
 * answer stops it. A tab the gate turns away fetches nothing more; on a server (no `document`) it does
 * nothing.
 */
export const record_marks = (options: TRecordMarksOptions = {}): (() => void) => {
  // A server's global has no `document`, whatever its types say.
  if (globalThis.document === undefined || not_recorded(tab_now(), rules_of(options)) !== null) return () => {}
  const page = late<typeof import('./marks-page')>(
    (come) =>
      void import('./marks-page')
        .then(come)
        .catch((cause) => console.warn('replay: this page is not recorded', cause)),
    ({ mark_this_page }) => mark_this_page(options),
  )
  page.ask()
  return page.stop
}
