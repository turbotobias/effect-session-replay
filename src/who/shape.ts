/**
 * Who made it, as Schemas: what is said of a visit, an error, a message, a sign-up or a payment as it is written down.
 * `./index.ts` decides it and imports these as types only, so a page that asks never loads `effect/Schema`.
 */
import * as Schema from 'effect/Schema'

/**
 * Who made it:
 *
 * - `person` — anyone nothing below was found of. The only one counted among people;
 * - `owner` — the product's owner or its staff, on any device of theirs;
 * - `claude` — an AI agent at work for them, in a browser or a script;
 * - `test` — a simulator, a build off a developer's Mac, a place or a payment made for testing, a film;
 * - `robot` — a crawler, a headless browser, a script nobody is known behind.
 */
export const Who = Schema.Literals(['person', 'owner', 'claude', 'test', 'robot'])
export type TWho = typeof Who.Type

/**
 * What said so. The first six are proof: nobody outside can make one, so what they say may also keep a phone quiet.
 *
 * - `hand` — somebody said it by hand, in a console;
 * - `mark` — the browser, app or script holds a mark the product's own secret signed (`./mark.ts`);
 * - `session` — signed in as the owner or as staff;
 * - `account` — an account that is the owner's or staff's;
 * - `shop` — in a shop, an event, a place made for testing;
 * - `payment` — a payment provider's test mode.
 *
 * The rest are claims: a request says them of itself, and anybody can. They take a visit out of a count, never a
 * message, a sign-up or a payment out of sight.
 *
 * - `build` — the app says it runs in a simulator, or was put on the phone by a developer;
 * - `agent` — the browser's own name says an AI agent drives it;
 * - `automated` — the browser's own name says it is a machine, or its page found that a script drives it;
 * - `network` — from a known robot's network;
 * - `log` — matched afterwards with what the owner's own machine wrote down of its work;
 * - `none` — nothing did.
 */
export const Why = Schema.Literals([
  'hand',
  'mark',
  'session',
  'account',
  'shop',
  'payment',
  'build',
  'agent',
  'automated',
  'network',
  'log',
  'none',
])
export type TWhy = typeof Why.Type

/** Who made it, and what said so: kept together, always, so that a wrong one can be traced and undone. */
export const Said = Schema.Struct({ who: Who, why: Why })
export type TSaid = typeof Said.Type

/**
 * Which build of an app is asking. `cable`: put on the phone by a developer's Mac, which only the owner's own devices
 * take. `testflight` says nothing of who holds it: testers are people.
 */
export const Channel = Schema.Literals(['simulator', 'debug', 'cable', 'testflight', 'store'])
export type TChannel = typeof Channel.Type

/** Everything a product knows of who is asking, each only when it knows it. */
export const Evidence = Schema.Struct({
  /** What somebody said by hand of this very thing, before. */
  hand: Schema.optional(Who),
  /** Who the mark it holds was made for, once its signature held (`./mark.ts`). */
  mark: Schema.optional(Who),
  /** Signed in as the owner or as staff. */
  session: Schema.optional(Schema.Boolean),
  /** Asking for an account that is the owner's or staff's. */
  account: Schema.optional(Schema.Boolean),
  /** In a place made for testing. */
  shop: Schema.optional(Schema.Boolean),
  /** Paid in the provider's test mode. */
  payment: Schema.optional(Schema.Boolean),
  channel: Schema.optional(Channel),
  /** The browser's own name for itself, `User-Agent`. */
  agent: Schema.optional(Schema.String),
  /** The names a Chromium browser goes by, `Sec-CH-UA`. */
  brands: Schema.optional(Schema.String),
  /** Its page found that a script drives it, and said so (`AUTOMATED_COOKIE`). */
  automated: Schema.optional(Schema.Boolean),
  /** The network it came from, as Cloudflare numbers it, is a known robot's (`robot_network`). */
  robot_network: Schema.optional(Schema.Boolean),
})
export type TEvidence = typeof Evidence.Type
