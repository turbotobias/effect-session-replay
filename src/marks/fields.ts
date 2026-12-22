/**
 * The fields the marks' Schemas are made of (`./format.ts`, `./visit.ts`, `./tally.ts`): whole numbers
 * in a range, text of a length, and a field read leniently, since an odd value comes with the
 * recording itself and is no reason to refuse it.
 */
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'

/** A whole number from `minimum` to `maximum`. */
export const Whole = (minimum: number, maximum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum }))

/** An odd value is left out, not refused. */
export const maybe = <S extends Schema.Top>(schema: S) =>
  schema.pipe(
    Schema.catchDecoding<S>(() => Effect.succeedNone),
    Schema.optionalKey,
  )

/** Missing or odd, it is `fallback`. */
export const or = <S extends Schema.Top>(schema: S, fallback: S['Type'] & S['Encoded']) =>
  schema.pipe(
    Schema.catchDecoding<S>(() => Effect.succeedSome(fallback)),
    Schema.withDecodingDefault<Schema.middlewareDecoding<S, S['DecodingServices']>>(Effect.succeed(fallback)),
  )
