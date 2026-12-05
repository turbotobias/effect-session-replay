/**
 * A replay in the rrweb format (v0.2.0), as far as the core reads one: each
 * chunk is a JSON array of rrweb's events, as `@rrweb/record` emits them, with
 * what the product masks and cuts already done in the tab (`../record-dom`).
 * The core reads the events' kind, moment and a few of their numbers; the
 * rest is rrweb's, and a product's player hands them to rrweb's `Replayer`.
 *
 * rrweb's own numbers are written out here, so neither the core nor a reader
 * of a chunk loads rrweb to know them (they are rrweb 2's, fixed by its wire).
 *
 * Total and synchronous, so plain values (R1).
 */

/** One of rrweb's events, as the core reads it: its kind, its moment, its data. */
export type TDomEvent = {
  readonly type: number
  readonly timestamp: number
  readonly data?: unknown
  readonly delay?: number
}

/** rrweb's kinds of event (`EventType`). */
export const DOM_EVENT = {
  DomContentLoaded: 0,
  Load: 1,
  FullSnapshot: 2,
  IncrementalSnapshot: 3,
  Meta: 4,
  Custom: 5,
  Plugin: 6,
} as const

/** What an incremental snapshot is of (`IncrementalSource`). */
export const DOM_SOURCE = {
  Mutation: 0,
  MouseMove: 1,
  MouseInteraction: 2,
  Scroll: 3,
  ViewportResize: 4,
  Input: 5,
} as const

/** A mouse interaction's kind (`MouseInteractions`): a click, a tap. */
export const DOM_CLICK = 2

/** A serialised node's kind (`NodeType`). */
export const DOM_NODE = {
  Document: 0,
  DocumentType: 1,
  Element: 2,
  Text: 3,
} as const

/**
 * The custom event the recorder adds while a still page is in view, so a
 * reader who is only reading shows as still there.
 */
export const ALIVE_TAG = 'alive'

/** A field of an event's data, whatever the data is. */
export const data_field = (event: TDomEvent, key: string): unknown =>
  typeof event.data === 'object' && event.data !== null ? Reflect.get(event.data, key) : undefined

/** Is this something rrweb's events are made of: an object with a kind and a moment? */
export const is_dom_event = (value: unknown): value is TDomEvent =>
  typeof value === 'object' &&
  value !== null &&
  typeof Reflect.get(value, 'type') === 'number' &&
  typeof Reflect.get(value, 'timestamp') === 'number' &&
  Number.isFinite(Reflect.get(value, 'timestamp'))

/** What a DOM player draws in words: the panel where a part was left out. */
export type TDomWords = {
  readonly hidden: string
}

/** The core's English. */
export const DOM_WORDS_EN: TDomWords = { hidden: 'Hidden for privacy' }
