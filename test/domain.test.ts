/**
 * A replay's name and keys, who the visitor is as a head says it, and how the
 * bucket lists and forgets. The bucket is a double paged two at a time, so
 * every listing here walks the cursors a real R2 listing hands back. (A `Dnnn`
 * is the decision of record in the product the core came from.)
 */
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import { found_json } from '../src/conformance'

import {
  AD_CLICKS,
  MAX_HEAD_CHARS,
  PAGES_NAMED,
  PATH_KEPT,
  ReplayHead,
  UTM_KEPT,
  ad_of,
  browser_of,
  chunk_key,
  forgotten_key,
  device_of,
  head_header,
  id_of_name,
  os_of,
  replay_name,
  seq_of_key,
  utm_of,
  visitor_of,
  type TReplay,
  type TReplayHead,
} from '../src/domain/shape'
import { choice_in } from '../src/gate'
import { Replays } from '../src/server/store'
import { memory_bucket } from '../src/testing/bucket'


const ID = 'a'.repeat(32)
const OTHER = 'b'.repeat(32)
const T0 = 1_793_000_000_000

const head = (over: Partial<TReplayHead> = {}): TReplayHead => ({
  started: T0,
  last: T0 + 65_000,
  pages: ['/'],
  opened: 1,
  events: 40,
  bytes: 12_000,
  width: 390,
  height: 844,
  signed_in: false,
  referrer: '',
  ...over,
})

const row = (over: Partial<TReplayHead> = {}): Omit<TReplay, 'name'> => ({
  ...head(over),
  chunks: 1,
  country: 'NO',
  device: 'phone',
  browser: 'Safari',
})

describe('a replay’s name and keys', () => {
  it('sorts newest first by the bucket’s own order, and carries its id', () => {
    const older = replay_name(T0, ID)
    const newer = replay_name(T0 + 1, OTHER)
    assert.isBelow(Str.localeCompare(older)(newer), 0)
    assert.strictEqual(id_of_name(older), ID)
    assert.isNull(id_of_name(`x-${ID}`))
    assert.isNull(id_of_name(older.replace(ID, 'z'.repeat(32))))
  })

  it('numbers its chunks so the bucket’s order is the visit’s', () => {
    assert.strictEqual(chunk_key(ID, 7), `chunks/${ID}/00007`)
    assert.strictEqual(seq_of_key(chunk_key(ID, 4_999)), 4_999)
    assert.isNull(seq_of_key(`heads/${replay_name(T0, ID)}`))
  })

  it('reads the owner’s choice from a cookie header', () => {
    assert.strictEqual(choice_in('a=1; sample_replay=off; b=2', 'sample_replay'), 'off')
    assert.strictEqual(choice_in('sample_replay=on', 'sample_replay'), 'on')
    assert.isNull(choice_in('sample_replay=maybe; other=off', 'sample_replay'))
    assert.isNull(choice_in('', 'sample_replay'))
  })

  it('says a browser by its engine, and a device by what it says it is', () => {
    const iphone =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
    const edge =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36 Edg/141.0'
    const tablet =
      'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36'
    assert.deepStrictEqual([browser_of(iphone), device_of(iphone)], ['Safari', 'phone'])
    assert.deepStrictEqual([browser_of(edge), device_of(edge)], ['Edge', 'desktop'])
    assert.deepStrictEqual([browser_of(tablet), device_of(tablet)], ['Chrome', 'tablet'])
  })
})

describe('who the visitor is, read as a visit starts (D433)', () => {
  const decode = Schema.decodeUnknownOption(Schema.fromJsonString(ReplayHead))
  const said = (language: string, time_zone: string, search = '') =>
    visitor_of({ language, time_zone, search })

  it('keeps the language, the time zone and the landing link’s tags', () => {
    assert.deepStrictEqual(
      said('th-TH', 'Asia/Bangkok', '?utm_source=facebook&utm_medium=social&utm_campaign=songkran'),
      {
        language: 'th-TH',
        time_zone: 'Asia/Bangkok',
        utm: { source: 'facebook', medium: 'social', campaign: 'songkran' },
      },
    )
    assert.deepStrictEqual(said('zh-Hant-TW', 'America/Argentina/Buenos_Aires'), {
      language: 'zh-Hant-TW',
      time_zone: 'America/Argentina/Buenos_Aires',
    })
    assert.deepStrictEqual(said('en', 'Etc/GMT+7'), { language: 'en', time_zone: 'Etc/GMT+7' })
  })

  it('leaves out what is not what its name says, and a tag that is empty', () => {
    assert.deepStrictEqual(said('', ''), {})
    assert.deepStrictEqual(said('not a language', 'Etc/Unknown'), {})
    assert.deepStrictEqual(said('x'.repeat(40), '../../etc'), {})
    assert.isUndefined(utm_of(''))
    assert.isUndefined(utm_of('?q=race&utm_source=%20%20&utm_medium='))
    assert.deepStrictEqual(utm_of('?utm_term=%20half%20marathon%20&utm_content=hero'), {
      term: 'half marathon',
      content: 'hero',
    })
  })

  it('cuts a tag to 100, never through a character, and keeps what it means', () => {
    const long = utm_of(`?utm_campaign=${'a'.repeat(150)}`)?.campaign ?? ''
    assert.lengthOf(long, UTM_KEPT)
    // 99 letters and a face that takes two code units: the face goes whole.
    const face = utm_of(`?utm_source=${'a'.repeat(99)}${encodeURIComponent('😀')}`)?.source ?? ''
    assert.strictEqual(face, 'a'.repeat(99))
    assert.strictEqual(
      utm_of('?utm_source=%E0%B8%AA%E0%B8%87%E0%B8%81%E0%B8%A3%E0%B8%B2%E0%B8%99%E0%B8%95%E0%B9%8C')
        ?.source,
      'สงกรานต์',
    )
  })

  it('makes a head that decodes at the Worker, whatever the browser said', () => {
    const odd = [
      said('th-TH', 'Asia/Bangkok', `?utm_source=${'ก'.repeat(300)}&utm_term=%22quoted%22`),
      said('en-US-x-private', 'UTC', '?utm_medium=\\back'),
      said('i-klingon', 'Europe/Oslo', '?utm_content=%0Aline'),
    ]
    for (const visitor of odd) {
      const header = head_header(head(visitor))
      assert.match(header, /^[\x20-\x7e]*$/)
      assert.deepStrictEqual(Option.getOrThrow(decode(header)), head(visitor))
    }
  })

  it('writes the head in ASCII, and lets the tags go, last first, before it weighs too much', () => {
    const thai = head({ utm: { source: 'สงกรานต์' } })
    const header = head_header(thai)
    assert.include(header, '\\u0e2a')
    assert.deepStrictEqual(Option.getOrThrow(decode(header)), thai)

    const heaviest = head({
      pages: Array.from(
        { length: PAGES_NAMED },
        (_, n) => `/${String(n).padEnd(PATH_KEPT - 1, 'p')}`,
      ),
      referrer: 'r'.repeat(PATH_KEPT),
      language: 'zh-Hant-TW',
      time_zone: 'America/Argentina/Buenos_Aires',
      utm: {
        source: 'facebook',
        medium: 'social',
        campaign: 'songkran',
        term: 'ท'.repeat(40),
        content: 'ส'.repeat(UTM_KEPT),
      },
    })
    const slim = head_header(heaviest)
    assert.isAtMost(slim.length, MAX_HEAD_CHARS)
    const kept = Option.getOrThrow(decode(slim))
    assert.strictEqual(kept.language, 'zh-Hant-TW')
    assert.strictEqual(kept.time_zone, 'America/Argentina/Buenos_Aires')
    // The content goes first; the rest fit.
    assert.deepStrictEqual(kept.utm, {
      source: 'facebook',
      medium: 'social',
      campaign: 'songkran',
      term: 'ท'.repeat(40),
    })
    // Beside twelve Thai paths no tag fits: they all go, and the visit is still taken.
    const tag = 'ก'.repeat(UTM_KEPT)
    const none = head_header({
      ...heaviest,
      pages: Array.from({ length: PAGES_NAMED }, (_, n) => `/${n}${'ก'.repeat(20)}`),
      utm: { source: tag, medium: tag, campaign: tag },
    })
    assert.isAtMost(none.length, MAX_HEAD_CHARS)
    assert.notProperty(Option.getOrThrow(decode(none)), 'utm')
    // A head that fits keeps every tag it had.
    const light = head({ utm: { source: 'facebook', content: 'hero' } })
    assert.strictEqual(head_header(light), found_json(light))
  })
})

describe('more of the browser, and the ad click’s name, read as a visit starts (D440)', () => {
  const decode = Schema.decodeUnknownOption(Schema.fromJsonString(ReplayHead))
  /** A phone in Bangkok, as its browser says itself. */
  const phone = {
    language: 'th-TH',
    time_zone: 'Asia/Bangkok',
    search: '',
    languages: ['th-TH', 'th', 'en-US', 'en'],
    display: { width: 393, height: 852 },
    pixel_ratio: 3,
    touch_points: 5,
    dark: true,
    reduced_motion: false,
    standalone: true,
    cores: 6,
    memory: undefined,
    connection: undefined,
    save_data: undefined,
  }

  it('keeps what the browser says of the device, each only when it says it', () => {
    assert.deepStrictEqual(visitor_of(phone), {
      language: 'th-TH',
      time_zone: 'Asia/Bangkok',
      languages: ['th-TH', 'th', 'en-US', 'en'],
      display: { width: 393, height: 852 },
      pixel_ratio: 3,
      touch_points: 5,
      dark: true,
      standalone: true,
      cores: 6,
    })
    // Chromium on a laptop says its memory and connection, and asks to save data.
    assert.deepStrictEqual(
      visitor_of({
        language: 'nb-NO',
        time_zone: 'Europe/Oslo',
        search: '',
        pixel_ratio: 1.100000023841858,
        touch_points: 0,
        dark: false,
        reduced_motion: true,
        cores: 8,
        memory: 0.5,
        connection: '3g',
        save_data: true,
      }),
      {
        language: 'nb-NO',
        time_zone: 'Europe/Oslo',
        pixel_ratio: 1.1,
        touch_points: 0,
        dark: false,
        reduced_motion: true,
        cores: 8,
        memory: 0.5,
        connection: '3g',
        save_data: true,
      },
    )
  })

  it('leaves out what is not what its name says, and says no false but dark', () => {
    const odd = visitor_of({
      language: 'en',
      time_zone: 'UTC',
      search: '',
      languages: ['en', 'not a language', 7, 'x'.repeat(40), 'de', 'fr', 'it', 'es', 'pt'],
      display: { width: 0, height: 852 },
      pixel_ratio: Number.NaN,
      touch_points: 1.5,
      dark: 'yes',
      reduced_motion: false,
      standalone: false,
      cores: 0,
      memory: '8',
      connection: '4G LTE',
      save_data: false,
    })
    // Five languages at most, in the browser's order, the odd ones left out.
    assert.deepStrictEqual(odd, {
      language: 'en',
      time_zone: 'UTC',
      languages: ['en', 'de', 'fr', 'it', 'es'],
    })
    assert.deepStrictEqual(
      visitor_of({ language: '', time_zone: '', search: '', languages: 'en', display: null }),
      {},
    )
  })

  it('keeps the name of the landing link’s ad click id, never the id', () => {
    const said = (search: string) => visitor_of({ language: '', time_zone: '', search })
    assert.deepStrictEqual(said('?gclid=Cj0KCQiA_secret'), { ad: 'gclid' })
    assert.deepStrictEqual(said('?utm_source=meta&fbclid=IwAR_secret'), {
      utm: { source: 'meta' },
      ad: 'fbclid',
    })
    // The first by `AD_CLICKS`' order, whatever the link's; an empty one is none.
    assert.strictEqual(ad_of('?msclkid=b&gclid=a'), 'gclid')
    assert.strictEqual(ad_of('?gclid=&li_fat_id=x'), 'li_fat_id')
    assert.isUndefined(ad_of('?q=gclid&gclidx=1'))
    for (const name of AD_CLICKS) assert.strictEqual(ad_of(`?${name}=v`), name)
    const header = head_header(head(said('?gclid=Cj0KCQiA_secret&ttclid=E_secret')))
    assert.notInclude(header, 'secret')
    assert.strictEqual(Option.getOrThrow(decode(header)).ad, 'gclid')
  })

  it('makes a head that decodes at the Worker, and a head from before still does', () => {
    const full = head({
      ...visitor_of({ ...phone, memory: 4, connection: '4g', save_data: true }),
      ad: 'msclkid',
    })
    assert.deepStrictEqual(Option.getOrThrow(decode(head_header(full))), full)
    assert.deepStrictEqual(Option.getOrThrow(decode(found_json(head()))), head())
  })

  it('lets the browser’s details go before the campaign tags, when the head is too heavy', () => {
    const heavy = head({
      pages: Array.from(
        { length: PAGES_NAMED },
        (_, n) => `/${String(n).padEnd(PATH_KEPT - 1, 'p')}`,
      ),
      referrer: 'r'.repeat(PATH_KEPT),
      language: 'zh-Hant-TW',
      time_zone: 'America/Argentina/Buenos_Aires',
      utm: { source: 'facebook', medium: 'social', campaign: 'ท'.repeat(90) },
      ...visitor_of({
        ...phone,
        languages: ['zh-Hant-TW', 'zh-Hant', 'zh-TW', 'en-US', 'en'],
        memory: 8,
        connection: '4g',
        save_data: true,
      }),
      ad: 'gclid',
    })
    // Written in ASCII, every Thai letter is six characters: over the line, but not by much.
    assert.isAbove(found_json(heavy).replace(/[^ -~]/g, '\\u0e17').length, MAX_HEAD_CHARS)
    const slim = head_header(heavy)
    assert.isAtMost(slim.length, MAX_HEAD_CHARS)
    const kept = Option.getOrThrow(decode(slim))
    // The least telling went, until it fit; the tags, the languages and the ad click stayed.
    assert.notProperty(kept, 'save_data')
    assert.notProperty(kept, 'connection')
    assert.deepStrictEqual(kept.utm, heavy.utm)
    assert.deepStrictEqual(kept.languages, heavy.languages)
    assert.strictEqual(kept.ad, 'gclid')
    // And only as much as it had to: the screen and the dark mode are still said.
    assert.deepStrictEqual(kept.display, heavy.display)
    assert.strictEqual(kept.dark, true)
  })
})

describe('the bucket', () => {
  it.effect('lists newest first a page at a time, opens one, and forgets it whole', () => {
    const bucket = memory_bucket()
    const older = replay_name(T0, ID)
    const newer = replay_name(T0 + 5_000, OTHER)
    return Effect.gen(function* () {
      const replays = yield* Replays
      for (const seq of [0, 1, 2]) {
        yield* replays.put({
          name: older,
          seq,
          body: new Uint8Array([seq]).buffer,
          head: row({ events: seq }),
        })
      }
      yield* replays.put({
        name: newer,
        seq: 0,
        body: new Uint8Array([9]).buffer,
        head: row({ started: T0 + 5_000 }),
      })

      const listed = yield* replays.list(null)
      assert.deepStrictEqual(
        Arr.map(listed.replays, (each) => each.name),
        [newer, older],
      )
      // The head is written over: the last chunk's word is the one kept.
      assert.strictEqual(listed.replays[1]?.events, 2)
      assert.isNull(listed.cursor)

      const open = yield* replays.open(older)
      assert.deepStrictEqual(open.chunks, [0, 1, 2])
      const bytes = yield* replays.chunk(older, 2)
      assert.deepStrictEqual([...new Uint8Array(bytes)], [2])

      yield* replays.forget(older)
      assert.deepStrictEqual(
        Arr.filter(Record.keys(bucket.objects), (key) => key.includes(ID)),
        [forgotten_key(older)],
      )
      const gone = yield* Effect.flip(replays.open(older))
      assert.strictEqual(gone.reason, 'not_found')
      assert.lengthOf((yield* replays.list(null)).replays, 1)
    }).pipe(Effect.provide(Replays.layerFrom(bucket)))
  })
})

describe('retention', () => {
  it.effect('sweeps every visit that ended before the day, chunks and head, and keeps the rest', () => {
    const bucket = memory_bucket()
    const old = replay_name(T0, ID)
    const kept = replay_name(T0 + 5_000, OTHER)
    return Effect.gen(function* () {
      const replays = yield* Replays
      for (const seq of [0, 1, 2])
        yield* replays.put({ name: old, seq, body: new Uint8Array([seq]).buffer, head: row({ last: T0 + 1_000 }) })
      yield* replays.put({
        name: kept,
        seq: 0,
        body: new Uint8Array([9]).buffer,
        head: row({ started: T0 + 5_000, last: T0 + 90_000 }),
      })
      const swept = yield* replays.sweep(T0 + 60_000)
      assert.strictEqual(swept, 1)
      assert.deepStrictEqual(
        Arr.filter(Record.keys(bucket.objects), (key) => key.includes(ID)),
        [],
      )
      const listed = yield* replays.list(null)
      assert.deepStrictEqual(
        Arr.map(listed.replays, (each) => each.name),
        [kept],
      )
      const again = yield* replays.sweep(T0 + 60_000)
      assert.strictEqual(again, 0, 'nothing twice')
    }).pipe(Effect.provide(Replays.layerFrom(bucket)))
  })
})

describe('the system a browser runs on', () => {
  it('names the system a browser runs on, never its version', () => {
    assert.strictEqual(os_of('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'), 'iOS')
    assert.strictEqual(os_of('Mozilla/5.0 (Linux; Android 11; moto g power (2022))'), 'Android')
    assert.strictEqual(os_of('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'macOS')
    assert.strictEqual(os_of('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'Windows')
    assert.strictEqual(os_of('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)'), 'ChromeOS')
    assert.strictEqual(os_of('Mozilla/5.0 (X11; Linux x86_64)'), 'Linux')
    assert.strictEqual(os_of('curl/8'), 'Other')
  })
})
