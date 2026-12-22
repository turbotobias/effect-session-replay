/**
 * The marks recorder's shapes, as Schemas: the visit it keeps in the tab, and what `record_marks()`
 * (`../browser`) is told. Read for their types only by what a visitor's page loads.
 *
 * @see ./kept.ts — the visit read back with no Schema
 */
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'

import { StorySummary } from '../domain/story'
import { MARKS_MAX_CHUNKS } from '../marks/plain'
import { MarksTallyState } from '../marks/tally'
import { MarksBlocks } from '../seams/shapes'

/** Where the recording is, kept in the tab between its pages. */
export const MarksVisit = Schema.Struct({
  id: Schema.String.check(Schema.isUUID()),
  /** The next chunk's number. */
  seq: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: MARKS_MAX_CHUNKS })),
  startedAt: Schema.Finite,
  /** When the tab last wrote it. */
  at: Schema.Finite,
  paths: Schema.Array(Schema.String.check(Schema.isMaxLength(300))).check(Schema.isMaxLength(50)),
  tally: MarksTallyState,
  chattedBefore: Schema.Boolean,
  openedChat: Schema.Boolean,
  wrote: Schema.Boolean,
  stopped: Schema.Boolean,
  /** What the visit's story says so far: none before its first mark. */
  story: Schema.optionalKey(StorySummary),
})

const is_says = <A>(value: A): value is A & (() => string) => Predicate.isFunction(value)
const is_asks = <A>(value: A): value is A & (() => boolean) => Predicate.isFunction(value)
const is_cuts = <A>(value: A): value is A & ((path: string) => string) => Predicate.isFunction(value)

/** What `record_marks` can be told (`../browser`); every part has a default. */
export const RecordMarksOptions = Schema.Struct({
  /** Where your server mounts the replay routes, on this origin: `/api` by default. */
  endpoint: Schema.optionalKey(Schema.Union([Schema.TemplateLiteral(['/', Schema.String]), Schema.Literal('')])),
  /** Pages never recorded, by path. None by default. */
  private: Schema.optionalKey(Schema.instanceOf(RegExp)),
  /** The opt-out cookie: a browser holding `<cookie>=off` is never recorded. `replay` by default. */
  cookie: Schema.optionalKey(Schema.String),
  /** Elements whose clicks name nothing, as a CSS selector, beside every field. `[data-replay-block]` by default. */
  block: Schema.optionalKey(Schema.String),
  /** Your chat beside your pages: where it is, and the window event it says it opened with. None by default. */
  chat: Schema.optionalKey(MarksBlocks.fields.chat),
  /** The page's language: `<html lang>` by default. */
  language: Schema.optionalKey(Schema.declare(is_says, { expected: 'a function that gives the language' })),
  /** Has the reader written in your chat? Asked as a visit starts, and before each chunk. */
  wrote: Schema.optionalKey(Schema.declare(is_asks, { expected: 'a function that says if they wrote' })),
  /** Where the tab is, as every mark keeps it: `location.pathname` by default. */
  here: Schema.optionalKey(Schema.declare(is_says, { expected: 'a function that gives the path' })),
  /** A path in a mark of the visit's story, cut before it is kept: what looks like a key goes by default. */
  cut: Schema.optionalKey(Schema.declare(is_cuts, { expected: 'a function that cuts a path' })),
  /** Where the tab keeps its visit between pages (`sessionStorage`). */
  visit_key: Schema.optionalKey(Schema.String),
})
