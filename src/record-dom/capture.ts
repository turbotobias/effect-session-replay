/**
 * The DOM capture: the page as it was drawn, a picture first and then every
 * change, on the DOM format's wire (`../domain/dom.ts`, rrweb's), so the
 * player draws what the visitor saw.
 *
 * - **The picture** (a Meta event, then a full snapshot): every node the page
 *   draws with an id, every stylesheet's rules as the browser read them
 *   (`_cssText`, with their URLs whole), so the visit draws with the styles it
 *   had and not today's; where each part was scrolled; an open dialog, modal
 *   or not; a popover shown; the styles a script adopted (`document.
 *   adoptedStyleSheets`, kept as one `<style>` of the wire's own after `<body>`).
 * - **Every change after**: what was added, removed, written and set
 *   (`MutationObserver`), a field changed by a person or by a script (the
 *   fields' own setters, hooked while it records), the pointer (every 50 ms,
 *   sent each half second), a press, a tap and a click, a scroll, the window
 *   resized, a popover shown or hidden, a stylesheet's rules changed by
 *   script (`insertRule`, `deleteRule`, a rule's `setProperty`), a stylesheet
 *   loaded after it was added, the adopted styles changed.
 *
 * - **What is drawn on a canvas**, where the product names it (`canvas`): a film
 *   of a few frames a second (`../canvas/take.ts`). Any other is its place alone.
 *
 * What it never takes:
 *
 * - **What a reader types**: every field's value is stars, a field a script
 *   filled too; a box ticked is said, nothing else of it. A button's own
 *   words are the page's.
 * - **A reader's details**: inside the product's `personal` elements, and in
 *   anything editable, every letter is a star, in the words and in every
 *   attribute that may hold them (`data-*`, `aria-*`, `alt`, `title`…);
 *   anywhere else every email and run of nine digits or more
 *   (`../domain/mask.ts`) in those; the address of a `mailto:`, `tel:` or
 *   `sms:` link whole; an option a page chose (`selected`) is not said, nor a
 *   field's value after its type made it a button.
 * - **What the product leaves out** (`blocked`, and every frame): its class
 *   and its size alone, nothing inside it, ever.
 * - **Scripts**: no `<script>`, no `on…` handler, no comment, no preload.
 *
 * A part that becomes left out later is sent again as its size, and nothing
 * in it after; a selector the browser cannot read stops the capture before it
 * starts, so nothing is ever sent unmasked. Not taken: a shadow root's inside
 * (no product draws with one).
 *
 * Entered through one `Effect.fnUntraced` ({@link capture}): what it hears and waits for lives in its
 * Scope, on Effect's clock, and goes as the Scope closes. The work per node and per change is plain
 * code over the browser's own DOM (`./watch.ts`): a guest's page pays for every byte, and every
 * millisecond.
 */
import * as Context from 'effect/Context'
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Scope from 'effect/Scope'

import { from_page } from './tab'
import { watch, type TCaptureOptions, type TWatch } from './watch'

export type { TCaptureOptions, TCustomPayload } from './watch'

/** A capture running: stop it, or add a custom event to it (the story's marks, the page alive). */
export type TCapture = Pick<TWatch, 'stop' | 'custom'>

/**
 * The page could not be captured, and nothing of it was: a selector of the product's that the browser
 * cannot read, most likely.
 */
// @effect-diagnostics-next-line preferSchemaTaggedError:off Schema is 14.9 kB gzipped of a guest's page; this chunk carries none (test/browser.test.ts)
export class ErrorReplayCapture extends Data.TaggedError('ErrorReplayCapture')<{
  readonly personal: string
  readonly blocked: string
  readonly canvas: string
  // effect-allow(no-unknown): whatever the browser threw, carried to the log and never read
  readonly cause: unknown
}> {}

/**
 * Capture this page for as long as the Scope lives: its picture now, its
 * changes after, and its events heard — the pointer, a press, a tap, a field,
 * a scroll, the window — each listener and wait in the Scope. A selector
 * the browser cannot read fails it before it takes anything: never a page sent
 * unmasked.
 */
export const capture = Effect.fnUntraced(function* (options: TCaptureOptions) {
  const { later, run } = yield* from_page()
  const missed = (cause: Parameters<NonNullable<TCaptureOptions['missed']>>[0]) => void run(Effect.logWarning('replay: a change was not recorded', cause))
  const { custom, settle } = yield* Effect.acquireRelease(
    Effect.try({
      try: () => watch({ missed, ...options }, later),
      catch: (cause) => new ErrorReplayCapture({ personal: options.personal, blocked: options.blocked, canvas: options.canvas ?? '', cause }),
    }),
    (page) => Effect.sync(page.stop),
  )
  return { custom, settle }
})

/**
 * The capture as a plain call, for what holds no Effect of its own (a test):
 * on the default clock, in a Scope of its own, which `stop` closes. Throws,
 * capturing nothing, on a selector the browser cannot read.
 */
export const capture_dom = (options: TCaptureOptions): TCapture => {
  const scope = Scope.makeUnsafe()
  // effect-allow(no-run): the edge — capture_dom is how code holding no Effect (test/dom.test.ts) starts and stops a capture, its one runner
  const run = Effect.runSyncWith(Context.empty())
  const { custom } = run(capture(options).pipe(Scope.provide(scope)))
  return { stop: () => run(Scope.close(scope, Exit.void)), custom }
}
