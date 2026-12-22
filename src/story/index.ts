/**
 * A visit's story (v0.4.0): our own script errors, requests failed or slow, rage and dead taps,
 * each page's load and the product's own steps — collected by every recorder beside its format,
 * counted into a summary for a product's list, and read back by every player onto its line.
 *
 * Plain (R1), no Schema, and no DOM: a guest's tab, a console's player and a product's Worker all load it
 * (`tsconfig.worker.json` checks it so). The collector, which listens to a tab, is the recorders' own
 * (`./collect`), never this entry's: re-exported here it named `Window` to every Worker that read a summary.
 *
 * @see ../say — what a product's page says of itself
 */
export {
  COUNT_MOST,
  DEAD_MS,
  LOAD_MOST,
  MARKS_A_PAGE,
  NO_ANSWER,
  RAGE_MS,
  RAGE_PX,
  RAGE_TAPS,
  SLOW_LOAD_MS,
  SLOW_MS,
  STEPS_KEPT,
  STORY_NONE,
  burst_of,
  cut_path,
  had_problem,
  is_problem,
  request_failed,
  story_counted,
  summary_of,
  words_kept,
  type TStoryKind,
  type TStoryMark,
  type TStoryOf,
  type TStorySummary,
  type TTap,
} from './mark'
export * from './read'
export * from './model'
