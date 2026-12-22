/**
 * What a tab goes by when its product says nothing else: where it sends, its opt-out cookie, what it
 * masks. Their own module, with no Effect: `record()` is in a page's first load, and the seams
 * (`./index.ts`, which gives all of this too) are Effect's services.
 */
// effect-allow-file(no-nullish-compare): in every page's first load, with no Effect (scripts/cost.mjs --payload)
import type { TGateRules } from '../gate'
import type { TMarksBlocks } from './marks'

/** Where the replay routes are mounted when nobody says (v0.7.0, `record` and `handler`): `/api/replay/:id/:seq`. */
export const DEFAULT_ENDPOINT = '/api'

/** The opt-out cookie when nobody names one (v0.7.0): a browser holding `replay=off` is never recorded. */
export const DEFAULT_COOKIE = 'replay'

/** A pattern no path matches: no page is private unless you say so. */
const NO_PAGE = /(?!)/

/** Who is never recorded, as the plain recorders are told it (`../browser`): the defaults where they are not. */
export const rules_of = (options: { readonly cookie?: string; readonly private?: RegExp }): TGateRules => ({
  cookie: options.cookie ?? DEFAULT_COOKIE,
  private: options.private ?? NO_PAGE,
})

/** One chunk of a tab's replay, under the transport's base. */
export const chunk_path = (base: string, id: string, seq: number): string => `${base}/replay/${id}/${seq}`

/**
 * What the DOM recorder keeps from a page, beyond what it keeps from every
 * page (every field masked, every email and run of nine digits or more
 * masked wherever it stands, every frame left out):
 *
 * - `personal` — elements whose every letter is masked: a reader's own
 *   details shown back to them;
 * - `blocked` — elements left out whole, drawn by a player as hidden (a chat,
 *   a card's form);
 * - `cut` — what is cut from each chunk's JSON as it is sent: a key that
 *   stands in a link or an attribute. Never more than it cuts: the events
 *   must still read.
 */
export type TDomMask = {
  readonly personal: string
  readonly blocked: string
  readonly cut: (json: string) => string
}

/** The core's own: elements marked `data-replay-mask` and `data-replay-block`, and nothing cut. */
export const DOM_MASK: TDomMask = {
  personal: '[data-replay-mask]',
  blocked: '[data-replay-block]',
  cut: (json) => json,
}

/**
 * What a product's page says to the DOM recorder (`../record-dom`) of the
 * visit it records now:
 *
 * - `Own` — the recorder keeps a visit of its own across the tab's pages, as
 *   the log's recorder does: a new one after half an hour away. The default.
 * - `Shared` — the product's visit, by its id (32 hex digits) and when it
 *   began: a page that records only while the reader shares their visit
 *   (Keawloon's chat) names the visit the rest of its pages know.
 * - `Off` — nothing is recorded now; what the tab holds unsent is dropped.
 */
export type TShareNow =
  | { readonly _tag: 'Own' }
  | { readonly _tag: 'Shared'; readonly id: string; readonly started: number }
  | { readonly _tag: 'Off' }

/** When the DOM recorder records (`ReplayShare`): which visit now, and hearing the product change its mind. */
export type TShareSeam = { readonly now: () => TShareNow; readonly heard: (then: () => void) => () => void }

/** The recorder's own visit, always. */
export const OWN_VISIT: TShareSeam = { now: () => ({ _tag: 'Own' }), heard: () => () => {} }

/** Whether a product's recorders collect a visit's story, and how a request's path is cut before it is kept (`ReplayStory`). */
export type TStorySeam = { readonly on: boolean; readonly cut: (path: string) => string }

/** What the marks recorder leaves out unless the product says: `data-replay-block` names nothing, and there is no chat. */
export const MARKS_BLOCKS_DEFAULT: TMarksBlocks = { unnamed: '[data-replay-block]', chat: null }
