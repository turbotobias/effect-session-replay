/**
 * A visit's story as the formats and the wire keep it: the Schemas of a mark — beside
 * Effect UI's log, a `Story` sample (`./log.ts`) — and of a visit's summary, on the head
 * (`ReplayHead.story`) and in a marks chunk's address (`MarksSummary.story`). The marks and their
 * plain functions are `effect-session-replay/story`'s: a guest's tab carries no Schema.
 *
 * Total and synchronous, so plain values and Schemas (R1).
 *
 * @see ../story/mark.ts — what each mark and the summary are
 */
import * as Schema from 'effect/Schema'

import { COUNT_MOST, LOAD_MOST, STEPS_KEPT } from '../story/mark'

const At = Schema.Finite
const Px = Schema.Int
const Ms = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1e9 }))
const Text = (most: number) => Schema.String.check(Schema.isMaxLength(most))
const StepName = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]{0,39}$/))

/** One mark (`TStoryMark`), as a format keeps it. */
export const StoryMark = Schema.Union([
  Schema.Struct({ k: Schema.Literal('error'), at: At, what: Text(300), where: Text(200) }),
  Schema.Struct({
    k: Schema.Literal('request'),
    at: At,
    method: Text(10),
    path: Text(200),
    status: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 999 })),
    ms: Ms,
  }),
  Schema.Struct({ k: Schema.Literal('rage'), at: At, x: Px, y: Px }),
  Schema.Struct({ k: Schema.Literal('dead'), at: At, x: Px, y: Px, tag: Text(20), text: Text(60) }),
  Schema.Struct({ k: Schema.Literal('load'), at: At, path: Text(200), ms: Ms }),
  Schema.Struct({ k: Schema.Literal('step'), at: At, name: StepName }),
  Schema.Struct({ k: Schema.Literal('away'), at: At, ms: Ms }),
])

const Count = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: COUNT_MOST }))

/** A visit's summary (`TStorySummary`), as a head and a marks chunk's address carry it. */
export const StorySummary = Schema.Struct({
  errors: Count,
  failed: Count,
  slow: Count,
  rage: Count,
  dead: Count,
  steps: Schema.Array(StepName).check(Schema.isMaxLength(STEPS_KEPT)),
  load: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: LOAD_MOST })),
  when: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).pipe(Schema.Array, Schema.check(Schema.isMaxLength(STEPS_KEPT)), Schema.optionalKey),
})
