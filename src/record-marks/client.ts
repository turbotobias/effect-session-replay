/**
 * What the device is, and how they came: a marks visit's first chunk says it (`MarksClient`, its `e`).
 * No Effect and no Schema, as the engine (`./engine.ts`).
 */
// effect-allow-file(no-nullish-compare): a visitor's page loads it with its recorder, with no Effect in it (scripts/cost.mjs --payload; docs/effect-rules.md, hot paths)
// @effect-diagnostics preferEffectArray:off preferEffectRecord:off preferEffectNumber:off the same
import * as Predicate from 'effect/Predicate'

import type { MarksClient } from '../marks/visit'
import { zone_now } from '../record-dom/page'

const UTM = ['source', 'medium', 'campaign', 'term', 'content'] as const
/** The click ids ad networks add to their links: the name is kept, never the id. */
const AD_IDS = ['gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid', 'li_fat_id', 'ttclid', 'twclid', 'rdt_cid', 'yclid']

/** What the device is, and how they came: the first chunk's `e`. */
export const describe_client = (win: Window, chatted_before: boolean): typeof MarksClient.Encoded => {
  const nav = win.navigator
  const connection = Predicate.hasProperty(nav, 'connection') ? nav.connection : undefined
  const memory = Predicate.hasProperty(nav, 'deviceMemory') ? nav.deviceMemory : undefined
  const effective = Predicate.hasProperty(connection, 'effectiveType') ? connection.effectiveType : undefined
  const save_data = Predicate.hasProperty(connection, 'saveData') ? connection.saveData : undefined
  const matches = (query: string) => Predicate.hasProperty(win, 'matchMedia') && win.matchMedia(query).matches
  const query = new URLSearchParams(win.location.search)
  const utm = Object.fromEntries(
    UTM.map((key) => [key, (query.get(`utm_${key}`) ?? '').slice(0, 100)] as const).filter(([, value]) => value !== ''),
  )
  const ad = AD_IDS.find((id) => query.has(id))
  const zone = zone_now()
  const referrer = win.document.referrer
  return {
    ...(zone === undefined ? {} : { time_zone: zone }),
    languages: nav.languages.slice(0, 5),
    screen: [win.screen.width, win.screen.height],
    pixel_ratio: Math.round(win.devicePixelRatio * 100) / 100,
    touch_points: nav.maxTouchPoints,
    dark: matches('(prefers-color-scheme: dark)'),
    reduced_motion: matches('(prefers-reduced-motion: reduce)'),
    standalone: matches('(display-mode: standalone)'),
    cores: nav.hardwareConcurrency,
    ...(Predicate.isNumber(memory) ? { memory } : {}),
    ...(Predicate.isString(effective) && effective !== '' ? { connection: effective } : {}),
    ...(Predicate.isBoolean(save_data) ? { save_data } : {}),
    landing: win.location.pathname,
    ...(referrer === '' ? {} : { referrer: referrer.slice(0, 300) }),
    ...(Object.keys(utm).length === 0 ? {} : { utm }),
    ...(ad === undefined ? {} : { ad }),
    chatted_before,
  }
}
