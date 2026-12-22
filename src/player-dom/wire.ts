/** The wire as the player reads it: rrweb's events say nothing of their data's shape, so it is read by Predicate guards. */
import * as Arr from 'effect/Array'
import * as Predicate from 'effect/Predicate'

/** A value of the wire before it is read. */
// effect-allow(no-unknown): what every guard here decodes; a Schema would bring effect/Schema into the player (test/browser.test.ts; 13.8 kB to the viewer)
export type TWire = unknown
/** An object of the wire (an array is one too), its fields not yet read. */
export type TFields = { readonly [key: string]: TWire }

/** Is this an object of the wire, whose fields can be read? */
export const is_fields = (value: TWire): value is TFields => Predicate.isObjectOrArray(value)
/** The objects in a list, or none. */
export const objects_of = (value: TWire): ReadonlyArray<TFields> => (Arr.isArray(value) ? Arr.filter(value, is_fields) : [])
