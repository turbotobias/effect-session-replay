/**
 * The gate's data as Schemas: what a product says to it, and what it reads of
 * a tab. The gate is in every page's first load and holds no Schema, so it
 * imports these as types only (`./index.ts`); a Worker or a test decodes with
 * them.
 */
import * as Schema from 'effect/Schema'

/**
 * What a product says to the gate: the cookie a browser's choice is kept in —
 * `off`, never recorded, `on`, recorded all the same — and the pages nothing
 * is recorded on.
 */
export const GateRules = Schema.Struct({
  cookie: Schema.String,
  private: Schema.RegExp,
})

/** A tab, as the gate's rules read it. */
export const Tab = Schema.Struct({
  cookie: Schema.String,
  agent: Schema.String,
  /** The brands a Chromium browser names itself by; nothing in one that has none. */
  brands: Schema.String.pipe(Schema.Array, Schema.UndefinedOr),
  automated: Schema.Boolean,
  /** Global Privacy Control, or Do Not Track. */
  asked_not: Schema.Boolean,
  /** Can the tab gzip (`CompressionStream`) and keep a visit (`sessionStorage`)? */
  able: Schema.Boolean,
  /** The page it opened on. */
  path: Schema.String,
})
