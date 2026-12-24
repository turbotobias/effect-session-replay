/**
 * `effect-session-replay/heat`: where people tapped on a page, how far down it they got, and where they tapped in
 * vain, over many visits. Out of the visits already kept, in any of the three formats: nothing more is recorded of
 * anyone, and a sum holds no visit's name.
 *
 * What a console's page loads: the sums, and the layer that draws one over the page. It carries no Schema
 * (`test/browser.test.ts`). The server's half is `effect-session-replay/server-heat`.
 */
export { heat_of_dom, heat_shown_at } from './dom'
export { heat_path, TAPS_MOST } from './follow'
export * from './layer'
export { heat_of_log } from './log'
export { heat_of_marks } from './marks'
export { heat_page } from './page'
export * from './read'
export type * from './shape'
export * from './sum'
