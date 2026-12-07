/**
 * `tt1`, the marks format (turbotobias.com's, the core's from v0.3.0): a
 * visit as where the pointer went, what was clicked and scrolled, which pages
 * and what the reader did that says something — never the page itself, never
 * anything typed. Its events, what a chunk says of itself and of the visitor,
 * and the tally of what they did.
 *
 * Browser-safe and plain (R1): what the recorder (`effect-session-replay/record-marks`),
 * the Worker (`effect-session-replay/server-marks`) and a player
 * (`effect-session-replay/player-marks`) all read.
 */
export * from './format'
export * from './visit'
export * from './tally'
