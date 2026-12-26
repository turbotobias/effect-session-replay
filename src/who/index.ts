/**
 * Who made it: a person, the owner, an AI agent at work for them, a test or a robot — decided once, as a visit, an
 * error, a message, a sign-up or a payment is written down, and kept beside it with what said so.
 *
 * Nothing is dropped for being our own: it is written, labelled, and left out where people are counted
 * (`is_person`). So a wrong label can be seen, and undone. And a person is never silenced by a guess: only a proof
 * (`is_proved`) keeps a message, a sign-up or a payment from being told.
 *
 * Plain and total, with no Effect and no Schema: a page may ask it too. The mark, and its signature, is `./mark.ts`.
 */
// effect-allow-file(no-nullish-compare): a page may ask it too, with no Effect in it (docs/effect-rules.md, hot paths)
import { AI_AGENT, brands_in, brands_told, says_machine } from './agent'
import type { TChannel, TEvidence, TSaid, TWho, TWhy } from './shape'

export type { TChannel, TEvidence, TSaid, TWho, TWhy } from './shape'

/** Somebody nothing is known of: a person, until something says otherwise. */
export const PERSON: TSaid = { who: 'person', why: 'none' }

/** The app builds only a developer's own devices run. */
const own_build = (channel: TChannel | undefined): boolean => channel === 'simulator' || channel === 'debug' || channel === 'cable'

/** The owner's, or an AI agent's at work in the owner's name. */
const owners = (why: TWhy, evidence: TEvidence): TSaid => ({ who: AI_AGENT.test(evidence.agent ?? '') ? 'claude' : 'owner', why })

/**
 * Who made it, from what is known. What was said by hand first, then the proofs, then what the request says of itself.
 * A mark or a session of the owner's in a browser an AI agent drives is the agent's.
 */
export const who_of = (evidence: TEvidence): TSaid => {
  if (evidence.hand !== undefined) return { who: evidence.hand, why: 'hand' }
  if (evidence.mark !== undefined) return evidence.mark === 'owner' ? owners('mark', evidence) : { who: evidence.mark, why: 'mark' }
  if (evidence.session === true) return owners('session', evidence)
  if (evidence.account === true) return owners('account', evidence)
  if (evidence.shop === true) return { who: 'test', why: 'shop' }
  if (evidence.payment === true) return { who: 'test', why: 'payment' }
  if (AI_AGENT.test(evidence.agent ?? '')) return { who: 'claude', why: 'agent' }
  if (own_build(evidence.channel)) return { who: 'test', why: 'build' }
  if (evidence.automated === true || says_machine(evidence.agent ?? '') || brands_told(brands_in(evidence.brands ?? '')))
    return { who: 'robot', why: 'automated' }
  if (evidence.robot_network === true) return { who: 'robot', why: 'network' }
  return PERSON
}

/** Is it counted among people? What was written before there were labels says nothing, and is. */
export const is_person = (who: TWho | null | undefined): boolean => (who ?? 'person') === 'person'

/** Is it ours: the owner's, an agent's, or a test? Robots are nobody's. */
export const is_ours = (who: TWho | null | undefined): boolean => who === 'owner' || who === 'claude' || who === 'test'

const PROOFS: { readonly [W in TWhy]: boolean } = {
  hand: true,
  mark: true,
  session: true,
  account: true,
  shop: true,
  payment: true,
  build: false,
  agent: false,
  automated: false,
  network: false,
  log: false,
  none: false,
}

/** Is it ours for certain: said by what nobody outside can make? Only then may a message, a sign-up or a payment go untold. */
export const is_proved = (said: { readonly who?: TWho | null | undefined; readonly why?: TWhy | null | undefined }): boolean =>
  is_ours(said.who) && PROOFS[said.why ?? 'none']

/** Where a browser keeps its mark is the product's to say (`mark_in`); an app or a script sends it under this name. */
export const MARK_HEADER = 'x-ours'

/** What an app says of its own build, under this name. */
export const CHANNEL_HEADER = 'x-app-channel'

const CHANNELS: { readonly [C in TChannel]: C } = {
  simulator: 'simulator',
  debug: 'debug',
  cable: 'cable',
  testflight: 'testflight',
  store: 'store',
}
// @effect-diagnostics-next-line preferEffectRecord:off a page asks this file too, and effect/Record would be downloaded for one line
const is_channel = (value: string): value is TChannel => Object.hasOwn(CHANNELS, value)

/** Which build is asking, when it says one there is. */
export const channel_in = (value: string | null | undefined): TChannel | undefined => {
  const said = value ?? ''
  return is_channel(said) ? CHANNELS[said] : undefined
}
