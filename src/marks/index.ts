/**
 * `tt1`, the marks format (turbotobias.com's, the core's from v0.3.0): a
 * visit as where the pointer went, what was clicked and scrolled, which pages
 * and what the reader did that says something — never the page itself, never
 * anything typed. Its events, what a chunk says of itself and of the visitor,
 * and the tally of what they did.
 *
 * Browser-safe and plain (R1): what the recorder (`replay-core/record-marks`),
 * the Worker (`replay-core/server-marks`) and a player
 * (`replay-core/player-marks`) all read.
 */
export * from './format'
export * from './visit'
export * from './tally'
