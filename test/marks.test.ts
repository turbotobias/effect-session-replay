/**
 * `tt1`, the marks format: the tally of a recording (clicks, frustration,
 * activity, the chat, each page), carried from page to page in the tab, a
 * chunk read leniently, an rrweb recording from before counted, and what a
 * chunk says of itself in its address. Ported whole from turbotobias.com's
 * own tests (its `test/replay.test.ts`, 2026-12-03), so the core counts as
 * the site did.
 */
import { describe, expect, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

import {
  MarksAddress,
  MarksTallyState,
  events_of,
  marks_chunk_key,
  marks_seq_of,
  new_tally,
  paths_of,
  tally_rrweb,
  type TMarkEvent,
} from '../src/marks'

/** a visit: two pages, a burst of clicks on one spot, a link out, the chat, a copy and a tab switch */
const visit: ReadonlyArray<TMarkEvent> = [
  { k: 'start', t: 0, format: 'tt1' },
  { k: 'page', t: 0, path: '/', title: 'Home', w: 1280, h: 800, dh: 3000 },
  { k: 'move', t: 100, x: 10, y: 10 },
  { k: 'move', t: 200, x: 20, y: 20 },
  { k: 'click', t: 300, x: 100, y: 100, tag: 'button', text: 'Buy' },
  { k: 'click', t: 500, x: 102, y: 101, tag: 'button', text: 'Buy' },
  { k: 'click', t: 700, x: 101, y: 99, tag: 'button', text: 'Buy' },
  { k: 'scroll', t: 1000, x: 0, y: 800 },
  { k: 'depth', t: 1100, path: '/', pct: 54 },
  { k: 'link', t: 1200, href: 'https://www.example.com/a', text: 'Example' },
  { k: 'chat', t: 1300 },
  { k: 'wrote', t: 1400 },
  { k: 'copy', t: 1500, text: 'hello' },
  { k: 'hidden', t: 1600 },
  { k: 'visible', t: 30_000 },
  { k: 'page', t: 31_000, path: '/en/me', title: 'Me', w: 1280, h: 800, dh: 2000 },
  { k: 'key', t: 32_000 },
]

/** A tally's state written to the tab and read back, as from one page to the next. */
const kept_in_the_tab = (tally: ReturnType<typeof new_tally>) => {
  const kept = Schema.fromJsonString(MarksTallyState)
  // Written as it stands, by a Schema that checks nothing: what reads it is the next page.
  return Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))(tally.state()).pipe(Effect.flatMap(Schema.decodeEffect(kept)))
}

describe('the tally of a recording', () => {
  it('counts clicks, frustration, activity, the chat and each page', () => {
    const tally = new_tally()
    for (const event of visit) tally.add(event)
    const summary = tally.summary()
    expect(summary.clicks).toBe(3)
    expect(summary.rage).toBe(1)
    expect(summary.input).toBe('mouse')
    expect(summary.chat).toBe(2)
    expect(summary.left_for).toEqual(['example.com'])
    expect(summary.copies).toBe(1)
    expect(summary.hidden).toBe(1)
    expect(summary.depth).toBe(54)
    expect(summary.pages).toEqual([
      ['/', 31_000],
      ['/en/me', 1000],
    ])
    // from the first move to the scroll; the key, half a minute later, starts a new stretch of its own
    expect(summary.active_ms).toBe(900)
    expect(Arr.map(tally.moments(), (moment) => moment.kind)).toEqual([
      'rage',
      'link',
      'chat',
      'wrote',
      'copy',
      'hidden',
      'back',
    ])
    expect(tally.pages()[0]).toEqual({ path: '/', at: 0, ms: 31_000, depth: 54 })
  })

  it.effect('carries on from page to page through its state, as the recorder keeps it in the tab', () =>
    Effect.gen(function* () {
      const whole = new_tally()
      for (const event of visit) whole.add(event)

      const first = new_tally()
      const split = Option.getOrThrow(Arr.findFirstIndex(visit, (event) => event.k === 'page' && event.path === '/en/me'))
      for (const event of visit.slice(0, split)) first.add(event)
      const state = yield* kept_in_the_tab(first)
      const second = new_tally(state)
      for (const event of visit.slice(split)) second.add(event)

      expect(second.summary()).toEqual(whole.summary())
      expect(second.moments()).toEqual(whole.moments())
    }),
  )

  it.effect('keeps its state readable after a long burst of clicks, counted as one', () =>
    Effect.gen(function* () {
      const tally = new_tally()
      for (const event of visit.slice(0, 2)) tally.add(event)
      for (const at of Arr.range(1, 14)) tally.add({ k: 'click', t: at * 50, x: 100, y: 100, tag: 'button', text: '+' })
      const state = yield* kept_in_the_tab(tally)
      const next = new_tally(state)
      next.add({ k: 'click', t: 750, x: 100, y: 100, tag: 'button', text: '+' })
      expect(next.summary().clicks).toBe(15)
      expect(next.summary().rage).toBe(1)
    }),
  )

  it('reads a chunk leniently: an event it doesn’t know is left out, not the chunk', () => {
    const events = events_of([
      { k: 'move', t: 5, x: 1, y: 2 },
      { k: 'teleport', t: 6 },
      { k: 'click', t: 7, x: 1, y: 2, tag: 'a', text: 'x'.repeat(61) },
      'nonsense',
      { k: 'key', t: 8 },
    ])
    expect(events).toEqual([
      { k: 'move', t: 5, x: 1, y: 2 },
      { k: 'key', t: 8 },
    ])
    expect(events_of({ not: 'a list' })).toEqual([])
  })

  it('counts what it can of an rrweb recording, from before', () => {
    const at = (ms: number) => 1_700_000_000_000 + ms
    const tally = tally_rrweb([
      { type: 4, timestamp: at(0), data: { href: 'https://turbotobias.com/', width: 1280, height: 800 } },
      { type: 3, timestamp: at(100), data: { source: 1, positions: [] } },
      { type: 3, timestamp: at(200), data: { source: 2, type: 2, x: 10, y: 10 } },
      { type: 5, timestamp: at(300), data: { tag: 'link', payload: { href: 'mailto:a@b.c', text: 'Email' } } },
      { type: 5, timestamp: at(4000), data: { tag: 'navigate', payload: { path: '/en/me' } } },
      { type: 5, timestamp: at(4100), data: { tag: 'depth', payload: { path: '/en/me', pct: 80 } } },
      { type: 5, timestamp: at(5000), data: { tag: 'chat', payload: {} } },
      'not an event',
    ])
    const summary = tally.summary()
    expect(summary.clicks).toBe(1)
    expect(summary.input).toBe('mouse')
    expect(summary.left_for).toEqual(['email'])
    expect(summary.chat).toBe(1)
    expect(summary.pages).toEqual([
      ['/', 4000],
      ['/en/me', 1000],
    ])
    expect(summary.depth).toBe(80)
  })
})

describe('a chunk coming in', () => {
  const decode = Schema.decodeUnknownOption(MarksAddress)
  const base = { id: '0b8f9f8e-4a7c-4d2e-9f1a-2b3c4d5e6f70', seq: '0', d: '4200', paths: '/,/en/me' }

  it('takes its address’s numbers and JSON, and its format', () => {
    const chunk = decode({
      ...base,
      f: 'tt1',
      lang: 'nb',
      w: '390',
      h: '844',
      s: '{"clicks":2,"input":"touch","pages":[["/",4200]]}',
      e: '{"time_zone":"Europe/Oslo","screen":[390,844],"dark":true}',
    })
    expect(chunk._tag).toBe('Some')
    if (chunk._tag !== 'Some') return
    expect(chunk.value.seq).toBe(0)
    expect(chunk.value.d).toBe(4200)
    expect(chunk.value.f).toBe('tt1')
    expect(chunk.value.w).toBe(390)
    expect(chunk.value.s).toEqual({
      clicks: 2,
      rage: 0,
      active_ms: 0,
      input: 'touch',
      chat: 0,
      left_for: [],
      depth: 0,
      copies: 0,
      hidden: 0,
      pages: [['/', 4200]],
    })
    expect(chunk.value.e).toEqual({ time_zone: 'Europe/Oslo', screen: [390, 844], dark: true })
  })

  it('leaves an odd value out rather than the recording; an rrweb chunk has no format', () => {
    const chunk = decode({
      ...base,
      f: 'rrweb',
      w: 'wide',
      s: '{"clicks":-4,"depth":400}',
      e: '{"dark":"yes","cores":8}',
    })
    expect(chunk._tag).toBe('Some')
    if (chunk._tag !== 'Some') return
    expect(chunk.value.f).toBeUndefined()
    expect(chunk.value.w).toBeUndefined()
    expect(chunk.value.s?.clicks).toBe(0)
    expect(chunk.value.s?.depth).toBe(0)
    expect(chunk.value.e).toEqual({ cores: 8 })
  })

  it('refuses what isn’t a chunk at all', () => {
    expect(decode({ ...base, id: 'not-an-id' })._tag).toBe('None')
    expect(decode({ ...base, seq: '400' })._tag).toBe('None')
    expect(decode({ ...base, seq: '1.5' })._tag).toBe('None')
  })

  it('keeps the paths that are paths', () => {
    expect(paths_of('/,/en/me,https://evil.test,,/nb')).toEqual(['/', '/en/me', '/nb'])
  })
})

describe('where a chunk is kept', () => {
  const id = '0b8f9f8e-4a7c-4d2e-9f1a-2b3c4d5e6f70'

  it('keys a chunk by its visit and its number, four digits, as the site always kept them', () => {
    expect(marks_chunk_key(id, 7)).toBe(`${id}/0007`)
    expect(marks_chunk_key(id, 399)).toBe(`${id}/0399`)
  })

  it('reads a chunk’s number back, and nothing that is not one', () => {
    expect(marks_seq_of(id, `${id}/0012`)).toBe(12)
    expect(marks_seq_of(id, `${id}/x`)).toBeNull()
    expect(marks_seq_of(id, `other/0001`)).toBeNull()
  })

  it('takes any language a page says, and leaves out one that is not a language', () => {
    const decode = Schema.decodeUnknownOption(MarksAddress)
    const base = { id, seq: '0', d: '0', paths: '/' }
    const said = (lang: string) => {
      const chunk = decode({ ...base, lang })
      return chunk._tag === 'Some' ? chunk.value.lang : 'refused'
    }
    expect(said('nb')).toBe('nb')
    expect(said('zh-Hant-TW')).toBe('zh-Hant-TW')
    expect(said('<script>')).toBeUndefined()
  })
})

