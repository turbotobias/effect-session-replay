/**
 * The README's "In the tab": a page recorded with the DOM recorder. Type-checked with the core
 * (`pnpm check`), so what the README shows compiles.
 */
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { not_recorded, tab_now, type TGateRules } from 'effect-session-replay/gate'
import { ReplayGate, ReplayPages, ReplayTransport } from 'effect-session-replay/seams'

/** Who is never recorded, decided on the first load with no Effect and no Schema: a few hundred bytes. */
const RULES: TGateRules = { cookie: 'shop_replay', private: /^\/(account|checkout)/ }

/** The product's seams for the recorder: leave one out and `record_page` does not compile. */
const seams = Layer.mergeAll(
  ReplayGate.layer({ cookie: RULES.cookie }),
  ReplayPages.layer({ private: RULES.private }),
  ReplayTransport.layer('/api'),
)

// Machines, a reader who asked not to be followed (GPC, DNT), private pages and the owner's own
// browser are turned away here, before the recorder is even fetched.
if (not_recorded(tab_now(), RULES) === null) {
  const { record_page } = await import('effect-session-replay/record-dom')
  Effect.runFork(record_page({ build: 'shop@2026-12-06' }).pipe(Effect.provide(seams)))
}
