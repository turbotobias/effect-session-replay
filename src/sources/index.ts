/**
 * Where visits come from, and which sources bring visits that lead to something: `source_of` and `signals_of` over
 * what a visit's head already holds, and `sources_of`, their sum over many visits.
 *
 * Nothing new is collected for it, no id ties one visit to another, and no visitor's page loads any of it. It counts
 * recorded visits, not all visitors.
 *
 * @see ../server — `Replays.sources`, the table over a product's bucket
 */
export * from './shape'
export { came_from, source_filter_of, source_of } from './source'
export { DEEP_DOWN, DEEP_PAGES, STAYED_MS, signals_of, visit_of_head, visit_of_marks } from './signals'
export { SOURCES_KEPT, STEPS_NAMED, sources_of, sum_of, visit_read, type TVisitRead } from './sum'
export * from './table'
export * from './say'
