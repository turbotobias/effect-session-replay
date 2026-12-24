/**
 * Funnels (v0.14.0): how many visits got to each step of a way through a product, and how many left
 * there. A step is one the product says (`effect-session-replay/say`) or a page opened.
 *
 * Plain, no Schema and no DOM: a product's Worker counts its own rows with it, and its console draws
 * what came of it. The Schemas are `effect-session-replay/funnel-answer`'s, and a period's funnel over the
 * core's store is the server's (`effect-session-replay/server`).
 */
export * from './count'
export * from './steps'
