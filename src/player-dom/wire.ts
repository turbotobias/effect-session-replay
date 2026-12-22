/** The wire as the player reads it: rrweb's events say nothing of their data's shape, so it is read by Predicate guards. */
import * as Arr from 'effect/Array'
import * as Predicate from 'effect/Predicate'

import { DOM_NODE, type TDomNode } from '../domain/dom'

/** A value of the wire before it is read. */
// effect-allow(no-unknown): what every guard here decodes; a Schema would bring effect/Schema into the player (test/browser.test.ts; 13.8 kB to the viewer)
export type TWire = unknown
/** An object of the wire (an array is one too), its fields not yet read. */
export type TFields = { readonly [key: string]: TWire }

/** Is this an object of the wire, whose fields can be read? */
export const is_fields = (value: TWire): value is TFields => Predicate.isObjectOrArray(value)
/** The objects in a list, or none. */
export const objects_of = (value: TWire): ReadonlyArray<TFields> => (Arr.isArray(value) ? Arr.filter(value, is_fields) : [])

/** A field of an object, whatever it is. */
export const field = (value: TWire, key: string): TWire => (is_fields(value) ? value[key] : undefined)
/** The objects in a list field, or none. */
export const list = (value: TWire, key: string): ReadonlyArray<TFields> => objects_of(field(value, key))
/** A recorded string, or empty: what the recorder said as text (record-dom/watch.ts) is a string or nothing. */
export const text_of = (value: TWire): string => (Predicate.isString(value) ? value : '')
/** A recorded number, never `NaN` nor an infinity, or nothing. */
export const number = (value: TWire): number | undefined => (Predicate.isNumber(value) && Number.isFinite(value) ? value : undefined)
/** Is this one of a fixed set of the wire's numbers (`DOM_SOURCE`)? */
export const one_of = <T extends number>(set: Readonly<Record<string, T>>) => {
  const all = new Set<TWire>()
  // effect-allow(no-loop): once a set, as the module loads
  for (const name in set) all.add(set[name])
  return (value: TWire): value is T => all.has(value)
}
const is_node_kind = /* @__PURE__ */ one_of(DOM_NODE)
/** A node of the wire this player can build: its id, and a kind it knows. */
export const is_node = (value: TWire): value is TDomNode => Predicate.isNotUndefined(number(field(value, 'id'))) && is_node_kind(field(value, 'type'))
