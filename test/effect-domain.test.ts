/**
 * The domain the Effect way (v0.8.5): every shape a Schema, every reading a decode, and each
 * answer what the hand parsing before it gave. The `PINNED` tables are what v0.8.4's code said
 * of each input, written down from it before the rewrite: a row that changes is a change to the
 * wire or the stored log, never a refactor's.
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
  ALIVE_TAG,
  DOM_EVENT,
  DOM_NODE,
  DOM_SOURCE,
  data_field,
  is_dom_event,
  is_left_out,
  left_out,
  type TDomEvent,
  type TDomNode,
} from '../src/domain/dom'
import { PLAYER_NAME, REPLAY_PROBLEMS, page_problem, type TDrawnDocument } from '../src/domain/drawn'
import { LogChunk, LogChunkJson, STAND_IN, filled, log_chunk_of, stand_ins, type TLogChunk } from '../src/domain/log'
import { EMAIL, contacts_masked, masked_text, stars } from '../src/domain/mask'
import {
  LOG_FORMAT,
  MAX_HEAD_CHARS,
  PAGES_NAMED,
  PATH_KEPT,
  TAGS_MOST,
  clip,
  head_header,
  head_opened,
  referrer_of,
  tags_of,
  type TReplayTags,
} from '../src/domain/plain'
import {
  BROWSERS,
  BrowserSaid,
  ChunkSeq,
  DomAttribute,
  DomEvent,
  DomEventsJson,
  DomNode,
  DomOffset,
  DomWords,
  DrawnDocument,
  DrawnReport,
  ROBOT_NETWORKS,
  ReplayHead,
  ReplayId,
  SYSTEMS,
  Tags,
  TagsSaid,
  ad_of,
  browser_of,
  chunk_key,
  chunks_prefix,
  device_of,
  head_key,
  id_of_name,
  os_of,
  replay_name,
  robot_network,
  seq_of_key,
  utm_of,
  visitor_of,
  type TBrowser,
  type TBrowserSaid,
  type TReplayHead,
  type TReplayWhere,
  type TSystem,
  type TUtm,
  type TVisitor,
} from '../src/domain/shape'
import { StoryMark, StorySummary } from '../src/domain/story'
import {
  Held,
  MAX_VALUE_BYTES,
  SAME,
  SameMark,
  TrimMarks,
  TruncatedMark,
  any_marks,
  held_none,
  marked,
  size_past,
  trimmed,
  truncated,
} from '../src/domain/trim'
import * as domain from '../src/domain'

/* ── PINNED: what v0.8.4 said of each input ──────────────────────────────── */

const UTM_OF: ReadonlyArray<readonly [string, TUtm | undefined]> = [
  ['', undefined],
  ['?', undefined],
  ['?utm_source=news', { source: 'news' }],
  ['utm_source=%20news%20&utm_medium=email&utm_campaign=&utm_term=+&utm_content=x', { source: 'news', medium: 'email', content: 'x' }],
  [`?utm_source=${'x'.repeat(150)}`, { source: 'x'.repeat(100) }],
  ['?UTM_SOURCE=x&utm_x=y', undefined],
  ['?gclid=abc', undefined],
  ['?fbclid=&gclid=%20&msclkid=1', undefined],
  ['?ttclid=1&gclid=2', undefined],
  ['?utm_source=a&utm_source=b', { source: 'a' }],
  ['?utm_source=%E2%9C%93', { source: '✓' }],
  ['?li_fat_id=1&twclid=2', undefined],
]

const AD_OF: ReadonlyArray<readonly [string, string | undefined]> = [
  ['', undefined],
  ['?', undefined],
  ['?utm_source=news', undefined],
  ['utm_source=%20news%20&utm_medium=email&utm_campaign=&utm_term=+&utm_content=x', undefined],
  [`?utm_source=${'x'.repeat(150)}`, undefined],
  ['?UTM_SOURCE=x&utm_x=y', undefined],
  ['?gclid=abc', 'gclid'],
  ['?fbclid=&gclid=%20&msclkid=1', 'msclkid'],
  ['?ttclid=1&gclid=2', 'gclid'],
  ['?utm_source=a&utm_source=b', undefined],
  ['?utm_source=%E2%9C%93', undefined],
  ['?li_fat_id=1&twclid=2', 'li_fat_id'],
]

const VISITOR_OF: ReadonlyArray<readonly [TBrowserSaid, TVisitor]> = [
  [{ language: 'en', time_zone: 'Europe/Oslo', search: '' }, { language: 'en', time_zone: 'Europe/Oslo' }],
  [{ language: '', time_zone: 'Etc/Unknown', search: '?utm_source=x&gclid=1' }, { utm: { source: 'x' }, ad: 'gclid' }],
  [{ language: 'en_US', time_zone: 'x'.repeat(80), search: '' }, {}],
  [{ language: 'zh-Hant-TW', time_zone: 'America/Argentina/Buenos_Aires', search: '', languages: ['en', 'nb', 'en_US', 5, null, 'th', 'de', 'fr', 'es'] }, { language: 'zh-Hant-TW', time_zone: 'America/Argentina/Buenos_Aires', languages: ['en', 'nb', 'th', 'de', 'fr'] }],
  [{ language: 'en', time_zone: 'UTC', search: '', languages: 'en', display: { width: 390, height: 844 }, pixel_ratio: 1.100000023841858, touch_points: 5, dark: true, reduced_motion: true, standalone: true, cores: 8, memory: 8, connection: '4g', save_data: true }, { language: 'en', time_zone: 'UTC', display: { width: 390, height: 844 }, pixel_ratio: 1.1, touch_points: 5, dark: true, reduced_motion: true, standalone: true, cores: 8, memory: 8, connection: '4g', save_data: true }],
  [{ language: 'en', time_zone: 'UTC', search: '', languages: [], display: { width: 390.5, height: 844 }, pixel_ratio: 0, touch_points: 33, dark: 'yes', reduced_motion: false, standalone: 1, cores: 0, memory: 0.25, connection: 'slow-2g', save_data: false }, { language: 'en', time_zone: 'UTC', touch_points: 33, memory: 0.25, connection: 'slow-2g' }],
  [{ language: 'en', time_zone: 'UTC', search: '', display: { width: '390', height: 844 }, pixel_ratio: 2.625, touch_points: -1, dark: false, cores: 1025, memory: 2000, connection: 'xxxxxxxxxxx' }, { language: 'en', time_zone: 'UTC', pixel_ratio: 2.63, dark: false }],
  [{ language: 'en', time_zone: 'UTC', search: '', display: { width: 0, height: 0 }, pixel_ratio: 11, touch_points: 1.5, cores: 2.5, memory: -1, connection: '' }, { language: 'en', time_zone: 'UTC' }],
  [{ language: 'en', time_zone: 'UTC', search: '', display: { width: 20001, height: 1 }, pixel_ratio: '2', touch_points: '5', cores: '8', memory: '8', connection: 4 }, { language: 'en', time_zone: 'UTC' }],
  [{ language: 'en', time_zone: 'UTC', search: '', display: { width: 390 }, pixel_ratio: 0.1, touch_points: 0, cores: 1, memory: 1024, connection: '5g' }, { language: 'en', time_zone: 'UTC', touch_points: 0, cores: 1, memory: 1024, connection: '5g' }],
  [{ language: 'en', time_zone: 'UTC', search: '', display: [390, 844], pixel_ratio: 10, touch_points: 32, cores: 1024, memory: 0, connection: 'wifi', save_data: 'true' }, { language: 'en', time_zone: 'UTC', pixel_ratio: 10, touch_points: 32, cores: 1024, connection: 'wifi' }],
  [{ language: 'en', time_zone: 'UTC', search: '', display: { width: 390, height: 844, extra: 1 }, pixel_ratio: 10.004, languages: [' en', 'en '] }, { language: 'en', time_zone: 'UTC', display: { width: 390, height: 844 }, pixel_ratio: 10 }],
]

const ROBOT_NETWORK: ReadonlyArray<readonly [number | string, boolean]> = [
  [15169, true],
  [396982, true],
  [19527, true],
  [36040, true],
  [13335, false],
  [0, false],
  ['15169', false],
  [15169.5, false],
]

const ID_OF_NAME: ReadonlyArray<readonly [string, string | null]> = [
  ['8234639999999-0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b', '0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b'],
  ['9999999999999-0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b', '0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b'],
  ['0000000000000-0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b', '0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b'],
  ['0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b', null],
  ['8234639999999-0B9E1F2A3C4D4E5F8A6B7C8D9E0F1A2B', null],
  ['123-0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b', null],
  ['9999999999998-b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b', null],
  ['x/0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b', null],
  ['8234639999999-0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2bx', null],
  ['', null],
  ['8234639999999-not-a-uuid', null],
  ['heads/8234639999999-0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b', null],
]

const SEQ_OF_KEY: ReadonlyArray<readonly [string, number | null]> = [
  ['chunks/0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b/00000', 0],
  ['chunks/0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b/00007', 7],
  ['chunks/0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b/00399', 399],
  ['chunks/0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b/9999', null],
  ['chunks/0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b/10000', 10000],
  ['chunks/0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b/12', null],
  ['chunks/0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b/-001', null],
  ['chunks/0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b/00a1', null],
  ['chunks/0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b/', null],
  ['chunks/0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b/0000.gz', null],
  ['chunks/0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b/1e3', null],
  ['chunks/0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b/0x10', null],
  ['0001', null],
  ['', null],
]

const BROWSER_OF: ReadonlyArray<readonly [string, TBrowser]> = [
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1', 'Safari'],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0', 'Edge'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'Chrome'],
  ['Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', 'Firefox'],
  ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36', 'Chrome'],
  ['Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', 'Other'],
  ['Mozilla/5.0 OPR/100 Chrome/1', 'Opera'],
  ['Mozilla/5.0 (Linux; Android 13) SamsungBrowser/20 Chrome/1 Mobile', 'Samsung'],
  ['Mozilla/5.0 (iPhone) CriOS/120', 'Chrome'],
  ['Mozilla/5.0 (iPhone) FxiOS/1', 'Firefox'],
  ['Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)', 'Other'],
  ['Trial/1.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) SessionReplayApp/1', 'App'],
  ['curl/8', 'Other'],
  ['', 'Other'],
  ['Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit Safari', 'Other'],
]

const OS_OF: ReadonlyArray<readonly [string, TSystem]> = [
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1', 'iOS'],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0', 'Windows'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'macOS'],
  ['Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', 'Linux'],
  ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36', 'Android'],
  ['Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', 'iOS'],
  ['Mozilla/5.0 OPR/100 Chrome/1', 'Other'],
  ['Mozilla/5.0 (Linux; Android 13) SamsungBrowser/20 Chrome/1 Mobile', 'Android'],
  ['Mozilla/5.0 (iPhone) CriOS/120', 'iOS'],
  ['Mozilla/5.0 (iPhone) FxiOS/1', 'iOS'],
  ['Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)', 'ChromeOS'],
  ['curl/8', 'Other'],
  ['', 'Other'],
  ['Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit Safari', 'Android'],
]

const DEVICE_OF: ReadonlyArray<readonly [string, TReplayWhere['device']]> = [
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1', 'phone'],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0', 'desktop'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'desktop'],
  ['Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', 'desktop'],
  ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36', 'phone'],
  ['Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', 'tablet'],
  ['Mozilla/5.0 OPR/100 Chrome/1', 'desktop'],
  ['Mozilla/5.0 (Linux; Android 13) SamsungBrowser/20 Chrome/1 Mobile', 'phone'],
  ['Mozilla/5.0 (iPhone) CriOS/120', 'phone'],
  ['Mozilla/5.0 (iPhone) FxiOS/1', 'phone'],
  ['Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)', 'desktop'],
  ['curl/8', 'desktop'],
  ['', 'desktop'],
  ['Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit Safari', 'tablet'],
]

const TAGS_OF: ReadonlyArray<readonly [typeof TagsSaid.Type, TReplayTags | undefined]> = [
  [{}, undefined],
  [{ plan: 'pro' }, { plan: 'pro' }],
  [{ plan: ' pro ', Plan: 'x', 'a-b': 'y', a_b: 'z', '': 'e', 'a b': 'f', '1a': 'g', ['x'.repeat(41)]: 'h' }, { plan: ' pro ', a_b: 'z' }],
  [{ plan: '', n: 1, b: true, o: { a: 1 }, l: [1], u: null, s: ' ' }, { s: ' ' }],
  [{ long: 'x'.repeat(200) }, { long: 'x'.repeat(120) }],
  [{ k0: 'v0', k1: 'v1', k2: 'v2', k3: 'v3', k4: 'v4', k5: 'v5', k6: 'v6', k7: 'v7', k8: 'v8', k9: 'v9', k10: 'v10', k11: 'v11', k12: 'v12', k13: 'v13', k14: 'v14', k15: 'v15', k16: 'v16', k17: 'v17', k18: 'v18', k19: 'v19', k20: 'v20', k21: 'v21', k22: 'v22', k23: 'v23', k24: 'v24', k25: 'v25', k26: 'v26', k27: 'v27', k28: 'v28', k29: 'v29' }, { k0: 'v0', k1: 'v1', k2: 'v2', k3: 'v3', k4: 'v4', k5: 'v5', k6: 'v6', k7: 'v7' }],
]

const IS_DOM_EVENT: ReadonlyArray<readonly [unknown, boolean]> = [
  [{ type: 3, timestamp: 1 }, true],
  [{ type: 3, timestamp: 1, data: { source: 0 } }, true],
  [{ type: '3', timestamp: 1 }, false],
  [{ type: 3, timestamp: '1' }, false],
  [{ type: 3 }, false],
  [{ timestamp: 1 }, false],
  [null, false],
  [3, false],
  ['x', false],
  [[], false],
  [[3, 1], false],
  [{ type: 3, timestamp: 1, delay: 'x' }, true],
  [{ type: 1.5, timestamp: -1 }, true],
]

const IS_LEFT_OUT: ReadonlyArray<readonly [unknown, boolean]> = [
  [{ attributes: { rr_width: '10px' } }, true],
  [{ attributes: { rr_height: '' } }, true],
  [{ attributes: { class: 'x' } }, false],
  [{ attributes: {} }, false],
  [{ attributes: null }, false],
  [{ attributes: 'rr_width' }, false],
  [{ attributes: ['rr_width'] }, false],
  [{}, false],
  [null, false],
  ['x', false],
  [{ attributes: { rr_width: undefined } }, true],
]

const LOG_CHUNK_OF: ReadonlyArray<readonly [unknown, { readonly some: TLogChunk } | 'none']> = [
  [{ format: 'eui-log', wire: 1, build: 'b', frames: [], side: [] }, { some: { format: 'eui-log', wire: 1, build: 'b', frames: [], side: [] } }],
  [{ format: 'eui-log', wire: 1, build: 'b', frames: [{ _tag: 'X' }, 1], side: [{ _tag: 'Scroll', at: 1, x: 0, y: 2 }, { _tag: 'Future', at: 1 }, { _tag: 'Page', at: 2, path: '/' }, { _tag: 'Scroll', at: -1, x: 0, y: 0 }], extra: 1 }, { some: { format: 'eui-log', wire: 1, build: 'b', frames: [{ _tag: 'X' }, 1], side: [{ _tag: 'Scroll', at: 1, x: 0, y: 2 }, { _tag: 'Page', at: 2, path: '/' }, { _tag: 'Scroll', at: -1, x: 0, y: 0 }] } }],
  [{ format: 'eui-log', wire: 1.5, build: 'b', frames: [], side: [] }, 'none'],
  [{ format: 'rrweb', wire: 1, build: 'b', frames: [], side: [] }, 'none'],
  [{ format: 'eui-log', wire: 1, build: 'b', frames: [] }, 'none'],
  [{ v: 1, frames: [] }, 'none'],
  [{ v: 1, frames: [], side: [] }, 'none'],
  [{ v: 1, frames: [{ t: 1 }] }, 'none'],
  [{ v: 2, frames: [] }, 'none'],
  [{ frames: [] }, 'none'],
  [{ v: 1 }, 'none'],
  [null, 'none'],
  ['x', 'none'],
  [[], 'none'],
  [{ v: 1, frames: {}, side: [] }, 'none'],
  [{ v: 1, frames: [], side: {} }, 'none'],
]

const PAGE_PROBLEM: ReadonlyArray<readonly [readonly [TDrawnDocument | null | undefined, number?], 'no-page' | 'blank' | undefined]> = [
  [[undefined], 'no-page'],
  [[null], 'no-page'],
  [[{ documentElement: null, body: null }], 'no-page'],
  [[{ documentElement: {}, body: null }], 'blank'],
  [[{ documentElement: {}, body: { childElementCount: 0 } }], 'blank'],
  [[{ documentElement: {}, body: { childElementCount: 3 } }], undefined],
  [[{ documentElement: {}, body: { childElementCount: 3 } }, 404], 'no-page'],
  [[{ documentElement: {}, body: { childElementCount: 3 } }, 399], undefined],
  [[undefined, 200], 'no-page'],
]

const SIZE_PAST: ReadonlyArray<readonly [readonly [unknown, number], number | null]> = [
  [[null, 10], null],
  [['x'.repeat(500), 100], 502],
  [[{ a: 'x'.repeat(100), b: [1, 2, 3] }, 50], 143],
  [[{ a: 'x'.repeat(100), b: [1, 2, 3] }, 1000], null],
  [[[1, 2, 3], 2], 3],
  [[true, 0], 5],
  [[{}, 1], 2],
  [[12345, 3], 8],
  [['é', 1], 3],
]


/** v0.8.4's exports of each entry, by name and kind: each is still there, as it was. */
const EXPORTS: Readonly<Record<string, ReadonlyArray<string>>> = {
  conformance: [
    'CONFORMANCE_ID:string',
    'SQL_ID:string',
    'conformance:function',
    'failures:function',
  ],
  conformance_marks: [
    'MARKS_CONFORMANCE_ID:string',
    'conformance_marks:function',
    'failures:function',
  ],
  domain: [
    'AD_CLICKS:object',
    'ALIVE_TAG:string',
    'BUILD_KEPT:number',
    'DETAILS:object',
    'DOM_CLICK:number',
    'DOM_EVENT:object',
    'DOM_INTERACTION:object',
    'DOM_NODE:object',
    'DOM_POINTER:object',
    'DOM_SOURCE:object',
    'DOM_WORDS_EN:object',
    'Display:function',
    'EMAIL:object',
    'FORMATS:object',
    'HEADS:string',
    'HEAD_HEADER:string',
    'HOVER_CLASS:string',
    'HeadStored:function',
    'LANGUAGE:object',
    'LANGUAGES_KEPT:number',
    'LOG_FORMAT:string',
    'LogChunk:function',
    'LogChunkJson:function',
    'MAX_CHUNK_BYTES:number',
    'MAX_HEAD_CHARS:number',
    'MAX_SEQ:number',
    'MAX_VALUE_BYTES:number',
    'PAGES_NAMED:number',
    'PATH_KEPT:number',
    'PHONE:object',
    'PHONE_DIGITS:number',
    'POINTER_MS:number',
    'REPLAY_ID:object',
    'REPLAY_NAME:object',
    'ROBOT_NETWORKS:object',
    'RRWEB_FORMAT:string',
    'Replay:function',
    'ReplayFormat:function',
    'ReplayHead:function',
    'ReplayId:function',
    'ReplayList:function',
    'ReplayOpened:function',
    'ReplayWhere:function',
    'SAME:object',
    'SCROLL_MS:number',
    'STAND_IN:string',
    'STORY_TAG:string',
    'Side:function',
    'StoryMark:function',
    'StorySummary:function',
    'TAGS_MOST:number',
    'TAG_KEPT:number',
    'TAG_NAME:object',
    'TIME_ZONE:object',
    'Tags:function',
    'UTM_KEPT:number',
    'UTM_KEYS:object',
    'Utm:function',
    'VISIT_GAP_MS:number',
    'ad_of:function',
    'any_marks:function',
    'browser_of:function',
    'chunk_key:function',
    'chunks_prefix:function',
    'clip:function',
    'contacts_masked:function',
    'data_field:function',
    'device_of:function',
    'filled:function',
    'head_header:function',
    'head_key:function',
    'head_opened:function',
    'held_none:function',
    'id_of_name:function',
    'is_dom_event:function',
    'is_left_out:function',
    'left_out:function',
    'log_chunk_of:function',
    'marked:function',
    'masked_text:function',
    'os_of:function',
    'referrer_of:function',
    'replay_name:function',
    'robot_network:function',
    'seq_of_key:function',
    'size_past:function',
    'stand_ins:function',
    'stars:function',
    'tags_of:function',
    'trimmed:function',
    'truncated:function',
    'utm_of:function',
    'visitor_of:function',
  ],
  untouched: [
    'ErrorUntouched:function',
    'MANIFEST:string',
    'MANIFEST_ROOTS:object',
    'PIN:object',
    'files_under:function',
    'hash_of:function',
    'ignored_by_git:function',
    'untouched:function',
    'untouched_problems:function',
  ],
}

/** The pinned rows, each as v0.8.4 answered: the same value, its keys in the same order (a head's JSON is the wire). */
const each = <I, O>(rows: ReadonlyArray<readonly [I, O]>, of: (input: I) => O) =>
  Arr.forEach(rows, ([input, expected]) => {
    const said = of(input)
    assert.deepStrictEqual(said, expected, found_json(input))
    assert.strictEqual(found_json(said), found_json(expected))
  })

describe('pinned: the Schemas say what the hand parsing said', () => {
  it('a landing link’s tags and its ad click (utm_of, ad_of)', () => {
    each(UTM_OF, utm_of)
    each(AD_OF, ad_of)
  })
  it('what a head keeps of the browser, in the order it keeps it (visitor_of)', () => each(VISITOR_OF, visitor_of))
  it('Google’s networks (robot_network)', () => each(ROBOT_NETWORK, robot_network))
  it('a visit’s id from its name, a chunk’s number from its key (id_of_name, seq_of_key)', () => {
    each(ID_OF_NAME, id_of_name)
    each(SEQ_OF_KEY, seq_of_key)
  })
  it('a browser, its system and its device from its agent (browser_of, os_of, device_of)', () => {
    each(BROWSER_OF, browser_of)
    each(OS_OF, os_of)
    each(DEVICE_OF, device_of)
  })
  it('the product’s own tags (tags_of)', () => each(TAGS_OF, tags_of))
  it('an rrweb event, a left-out node (is_dom_event, is_left_out)', () => {
    each(IS_DOM_EVENT, is_dom_event)
    each(IS_LEFT_OUT, is_left_out)
  })
  it('a log chunk, its side samples one by one (log_chunk_of)', () =>
    each(LOG_CHUNK_OF, (value) =>
      Option.match(log_chunk_of(value), { onNone: (): 'none' => 'none', onSome: (some) => ({ some }) }),
    ))
  it('a drawn page’s problem (page_problem)', () => each(PAGE_PROBLEM, ([doc, status]) => page_problem(doc, status)))
  it('a value’s size past a budget (size_past)', () => each(SIZE_PAST, ([value, most]) => size_past(value, most)))
  it.effect('what each entry exports, by name and kind', () =>
    Effect.gen(function* () {
      const entries = {
        domain,
        conformance: yield* Effect.promise(() => import('../src/conformance')),
        conformance_marks: yield* Effect.promise(() => import('../src/conformance-marks')),
        untouched: yield* Effect.promise(() => import('../src/conformance/untouched')),
      }
      Arr.forEach(Record.toEntries(EXPORTS), ([entry, names]) =>
        Arr.forEach(names, (named) => {
          const [name, kind] = Str.split(named, ':')
          assert.strictEqual(typeof Reflect.get(entries[entry as keyof typeof entries], name), kind, `${entry}: ${name}`)
        }),
      )
    }),
  )
})

/* ── Property: the Schemas and the guest’s checks agree ──────────────────── */

const ID = '0b9e1f2a3c4d4e5f8a6b7c8d9e0f1a2b'

/** An event as anything might send it: a kind and a moment of any of the kinds JSON has, or no number at all. */
const AnyEvent = Schema.Struct({
  // @effect-diagnostics-next-line schemaNumber:off NaN and Infinity are what the property must see turned away
  type: Schema.Union([Schema.Number, Schema.String, Schema.Null, Schema.Boolean]),
  // @effect-diagnostics-next-line schemaNumber:off as above
  timestamp: Schema.Union([Schema.Number, Schema.String, Schema.Null]),
  data: Schema.optionalKey(Schema.Unknown),
})

/** A head as a tab starts one, before what it says of the browser. */
const bare: TReplayHead = {
  started: 1_765_360_000_000,
  last: 1_765_360_000_000,
  pages: ['/'],
  opened: 1,
  events: 0,
  bytes: 0,
  width: 390,
  height: 844,
  signed_in: false,
  referrer: '',
}

describe('the Schemas and what a guest’s tab checks by hand agree', () => {
  it.prop('DomEvent decodes the events is_dom_event lets through, and no other', [AnyEvent], ([event]) => {
    assert.strictEqual(Schema.is(DomEvent)(event), is_dom_event(event))
  })
  it.prop('every DomEvent is an event', [DomEvent], ([event]) => {
    assert.isTrue(is_dom_event(event))
  })
  it.effect('DomEventsJson writes the events a conformance run sends as JSON.stringify did', () =>
    Effect.gen(function* () {
      const events: ReadonlyArray<TDomEvent> = [{ type: 4, timestamp: 1, data: { href: 'https://example.com/', width: 390, height: 844 } }]
      const json = yield* Schema.encodeEffect(DomEventsJson)(events)
      assert.strictEqual(json, '[{"type":4,"timestamp":1,"data":{"href":"https://example.com/","width":390,"height":844}}]')
      const back = yield* Schema.decodeEffect(DomEventsJson)(json)
      assert.deepStrictEqual(back, events)
    }),
  )
  it.prop('a head with what visitor_of keeps always decodes at the Worker', [BrowserSaid], ([said]) => {
    assert.isTrue(Schema.is(ReplayHead)({ ...bare, ...visitor_of(said) }))
  })
  it.prop('tags_of keeps only what Tags decodes, at most TAGS_MOST', [TagsSaid], ([said]) => {
    const tags = tags_of(said)
    assert.isTrue(tags === undefined || (Schema.is(Tags)(tags) && Record.keys(tags).length <= TAGS_MOST))
  })
  it.prop(
    'a chunk’s key gives back its number, branded',
    [Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 99_999 }))],
    ([seq]) => {
      const back = seq_of_key(chunk_key(ID, seq))
      assert.strictEqual(back, seq)
      assert.isTrue(Schema.is(ChunkSeq)(back))
    },
  )
  it.prop('a replay’s name gives back its id, branded', [Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 8.64e15 }))], ([started]) => {
    const id = id_of_name(replay_name(started, ID))
    assert.strictEqual(id, ID)
    assert.isTrue(Schema.is(ReplayId)(id))
  })
  it.prop('log_chunk_of reads back any chunk whole', [LogChunk], ([chunk]) => {
    assert.deepStrictEqual(Option.getOrThrow(log_chunk_of(chunk)), chunk)
  })
  it.prop('a drawn page has one of the problems, or none', [DrawnDocument, Schema.optional(Schema.Int)], ([doc, status]) => {
    const problem = page_problem(doc, status)
    assert.isTrue(problem === undefined || REPLAY_PROBLEMS.includes(problem))
  })
  it.prop('marked says every mark, and only when there is one', [TrimMarks], ([marks]) => {
    const frame = { _tag: 'Update', props: { a: 1 }, source: { _tag: 'Mount', args: [1] } }
    const out = marked(frame, marks)
    assert.strictEqual(any_marks(marks), Reflect.ownKeys(marks).length > 0)
    Arr.forEach(['props', 'model', 'message', 'queries', 'result', 'args'] as const, (field) =>
      assert.deepStrictEqual(Reflect.get(out, field), marks[field] ?? Reflect.get(frame, field)),
    )
    assert.deepStrictEqual(out.source.args, marks.source_args ?? [1])
  })
})

/* ── Each export, by what it is for ─────────────────────────────────────── */

describe('shape', () => {
  it('a name, a head’s key, a chunk’s prefix and key', () => {
    const name = replay_name(1_765_360_000_000, ID)
    assert.strictEqual(name, `8234639999999-${ID}`)
    assert.strictEqual(replay_name(-5, ID), replay_name(0, ID))
    assert.isTrue(replay_name(2, ID) < replay_name(1, ID), 'newest first')
    assert.strictEqual(head_key(name), `heads/${name}`)
    assert.strictEqual(chunks_prefix(ID), `chunks/${ID}/`)
    assert.strictEqual(chunk_key(ID, 7), `chunks/${ID}/00007`)
  })
  it('browser_of and os_of name only what BROWSERS and SYSTEMS list', () => {
    Arr.forEach(BROWSER_OF, ([agent]) => assert.include(BROWSERS, browser_of(agent)))
    Arr.forEach(OS_OF, ([agent]) => assert.include(SYSTEMS, os_of(agent)))
  })
  it('robot_network is the list it says', () => {
    Arr.forEach(ROBOT_NETWORKS, (asn) => assert.isTrue(robot_network(asn)))
    assert.isFalse(robot_network(13335))
  })
  it('the DOM and drawn Schemas decode what the recorder and the players send', () => {
    const node: TDomNode = {
      type: DOM_NODE.Document,
      id: 1,
      childNodes: [
        { type: DOM_NODE.DocumentType, id: 2, name: 'html', publicId: '', systemId: '' },
        {
          type: DOM_NODE.Element,
          id: 3,
          tagName: 'div',
          attributes: { class: 'x', rr_width: '10px', hidden: true, tabindex: 1, title: null },
          childNodes: [{ type: DOM_NODE.Text, id: 4, textContent: 'hi', isStyle: true }],
          isSVG: true,
        },
        { type: DOM_NODE.Comment, id: 5, textContent: '' },
      ],
    }
    assert.isTrue(Schema.is(DomNode)(node))
    assert.isFalse(Schema.is(DomNode)({ type: 2, id: 3, tagName: 'div', attributes: { a: {} }, childNodes: [] }))
    assert.isTrue(Schema.is(DomAttribute)(null))
    assert.isTrue(Schema.is(DomOffset)({ left: 0, top: 10 }))
    assert.isTrue(Schema.is(DomWords)({ hidden: 'Hidden' }))
    assert.isTrue(Schema.is(DrawnReport)({ player: 'conformance', problem: 'blank' }) && PLAYER_NAME.test('conformance'))
    assert.isFalse(Schema.is(DrawnReport)({ player: 'conformance', problem: 'grey' }))
    assert.isTrue(Schema.is(DrawnDocument)({ documentElement: {}, body: null }))
  })
})

describe('plain', () => {
  const head = (over: Partial<TReplayHead> = {}): TReplayHead => ({ ...bare, ...over })
  it('head_opened names a page while there is room, counts each, and not one opened again', () => {
    const opened = head()
    assert.strictEqual(head_opened(opened, '/'), opened, 'the same page: the same head')
    assert.deepStrictEqual(head_opened(head(), `/${'a'.repeat(PATH_KEPT + 10)}`).pages.at(-1)?.length, PATH_KEPT)
    const full = head({ pages: Array.from({ length: PAGES_NAMED }, (_, i) => `/${i}`) })
    assert.deepStrictEqual(head_opened(full, '/next'), { ...full, opened: 2 })
  })
  it('referrer_of: the host, never our own, nothing for what is not an address', () => {
    assert.strictEqual(referrer_of('https://www.google.com/search?q=x', 'example.com'), 'www.google.com')
    assert.strictEqual(referrer_of('https://example.com/a', 'example.com'), '')
    assert.strictEqual(referrer_of('not an address', 'example.com'), '')
  })
  it('clip never leaves half a character', () => {
    assert.strictEqual(clip('a😀b', 2), 'a')
    assert.strictEqual(clip('a😀b', 3), 'a😀')
    assert.strictEqual(clip('abc', 10), 'abc')
  })
  it('head_header is ASCII and, past MAX_HEAD_CHARS, lets the details go first', () => {
    const heavy = head({
      language: 'th',
      languages: ['th'],
      tags: Record.fromEntries(Arr.makeBy(8, (i) => [`k${i}`, 'ก'.repeat(120)] as const)),
    })
    const text = head_header(heavy)
    assert.isTrue(text.length <= MAX_HEAD_CHARS)
    assert.match(text, /^[\x20-\x7e]*$/)
    const back = Option.getOrThrow(Schema.decodeOption(Schema.fromJsonString(ReplayHead))(text))
    assert.isUndefined(back.languages)
    assert.strictEqual(head_header(head()), found_json(head()))
  })
  it('tags_of: none for nothing said', () => assert.isUndefined(tags_of({ '': 'x', 'a b': 'y' })))
  it('the formats a head says', () => assert.strictEqual(LOG_FORMAT, 'eui-log'))
})

describe('dom', () => {
  const event = (data: TDomEvent['data']): TDomEvent => ({ type: DOM_EVENT.IncrementalSnapshot, timestamp: 1, data })
  it('data_field reads a field of whatever the data is', () => {
    assert.strictEqual(data_field(event({ source: DOM_SOURCE.Mutation }), 'source'), DOM_SOURCE.Mutation)
    assert.isUndefined(data_field(event(null), 'source'))
    assert.isUndefined(data_field(event('x'), 'length'))
    assert.strictEqual(data_field(event([1, 2]), 'length'), 2, 'an array’s too, as Reflect.get reads it')
  })
  it('left_out: a left-out part is a panel, and nothing added into it is sent', () => {
    const parts = left_out()
    const snapshot: TDomEvent = {
      type: DOM_EVENT.FullSnapshot,
      timestamp: 1,
      data: {
        node: {
          type: 0,
          id: 1,
          childNodes: [{ type: 2, id: 2, tagName: 'iframe', attributes: { rr_width: '10px' }, childNodes: [] }],
        },
        initialOffset: { left: 0, top: 0 },
      },
    }
    assert.strictEqual(parts.kept(snapshot), snapshot)
    assert.isTrue(parts.panel(2))
    assert.isFalse(parts.panel(1))
    const into = event({ source: DOM_SOURCE.Mutation, adds: [{ parentId: 2, nextId: null, node: { type: 0, id: 3, childNodes: [] } }], removes: [], texts: [], attributes: [] })
    assert.isUndefined(parts.kept(into))
    assert.isTrue(parts.panel(3) === false && is_left_out({ attributes: { rr_height: '' } }))
  })
  it('left_out: a page that leaves nothing out passes whole, and a change is cut only of what is inside', () => {
    const parts = left_out()
    const change = (data: object) => event({ source: DOM_SOURCE.Mutation, adds: [], removes: [], texts: [], attributes: [], ...data })
    const text = change({ texts: [{ id: 3, value: 'x' }] })
    assert.strictEqual(parts.kept(text), text, 'the same event, before anything is left out')
    const panel = { type: 2, id: 2, tagName: 'div', attributes: { rr_height: '9px' }, childNodes: [] }
    const added = change({ adds: [{ parentId: 1, nextId: null, node: panel }] })
    assert.strictEqual(parts.kept(added), added, 'a panel is sent')
    assert.isTrue(parts.panel(2))
    const inside = { parentId: 2, nextId: null, node: { type: 2, id: 3, tagName: 'p', attributes: {}, childNodes: [{ type: 3, id: 4, textContent: 'secret' }] } }
    assert.isUndefined(parts.kept(change({ adds: [inside] })))
    const mixed = parts.kept(change({ texts: [{ id: 4, value: 'secret' }, { id: 9, value: 'open' }] }))
    assert.deepStrictEqual(mixed, change({ texts: [{ id: 9, value: 'open' }] }))
    const moved = parts.kept(event({ source: DOM_SOURCE.MouseMove, positions: [{ id: 3, x: 1, y: 1 }, { id: 9, x: 2, y: 2 }] }))
    assert.deepStrictEqual(moved, event({ source: DOM_SOURCE.MouseMove, positions: [{ id: 9, x: 2, y: 2 }] }))
    assert.isUndefined(parts.kept(event({ source: DOM_SOURCE.Scroll, id: 4, x: 0, y: 5 })))
    const again: TDomEvent = { type: DOM_EVENT.FullSnapshot, timestamp: 2, data: { node: { type: 0, id: 1, childNodes: [] } } }
    parts.kept(again)
    assert.isFalse(parts.panel(2), 'a new picture starts again')
    assert.strictEqual(parts.kept(text), text)
  })
  it('the tags the recorder sets', () => assert.notStrictEqual(ALIVE_TAG, ''))
})

describe('log', () => {
  it('filled puts back a ~same as its instance’s last props, and stand_ins a redacted value', () => {
    const frames: TLogChunk['frames'] = [
      { _tag: 'Mounted', instance: 1, props: { a: 1 } },
      { _tag: 'Update', instance: 1, props: { '~same': true } },
      { _tag: 'Unmounted', instance: 1 },
      { _tag: 'Update', instance: 1, props: { '~same': true } },
    ]
    assert.deepStrictEqual(filled(frames), [frames[0], { _tag: 'Update', instance: 1, props: { a: 1 } }, frames[2], frames[3]])
    assert.deepStrictEqual(stand_ins({ a: { '~redacted': true }, b: [{ '~redacted': true }, 1] }), { a: STAND_IN, b: [STAND_IN, 1] })
  })
  it.effect('a chunk’s JSON decodes as LogChunkJson', () =>
    Effect.gen(function* () {
      const chunk: TLogChunk = { format: LOG_FORMAT, wire: 1, build: 'b', frames: [], side: [{ _tag: 'Page', at: 1, path: '/' }] }
      const read = yield* Schema.decodeEffect(LogChunkJson)(found_json(chunk))
      assert.deepStrictEqual(read, chunk)
    }),
  )
})

describe('trim', () => {
  it('a value past the budget is said as its size; one within it, not at all', () => {
    assert.isNull(size_past({ a: 1 }, MAX_VALUE_BYTES))
    const self: Record<string, unknown> = {}
    self['self'] = self
    assert.isNotNull(size_past(self, 1_000), 'a value that holds itself stops at the budget')
    assert.deepStrictEqual(truncated(12), { '~truncated': 12 })
    assert.isTrue(Schema.is(TruncatedMark)(truncated(12)) && Schema.is(SameMark)(SAME))
  })
  it('trimmed: props an instance already had are SAME, a large value truncated, an Unmounted lets go', () => {
    const held = held_none()
    assert.isTrue(Schema.is(Held)(held))
    const props = { a: 1 }
    assert.deepStrictEqual(trimmed(held, { _tag: 'Mounted', instance: 1, props })[1], {})
    assert.deepStrictEqual(trimmed(held, { _tag: 'Update', instance: 1, props })[1], { props: SAME }, 'the very props it was given')
    assert.deepStrictEqual(trimmed(held, { _tag: 'Update', instance: 1, props: { a: 1 } })[1], {}, 'equal is not the same')
    const [out, marks] = trimmed(held, { _tag: 'Log', message: 'x'.repeat(100) }, 10)
    assert.isUndefined(out.message)
    assert.deepStrictEqual(Reflect.ownKeys(marks), ['message'])
    trimmed(held, { _tag: 'Unmounted', instance: 1 })
    assert.deepStrictEqual(held, held_none())
  })
})

describe('mask and story', () => {
  it('stars every letter; contacts_masked only emails and phone numbers', () => {
    assert.strictEqual(stars('ab c'), '** *')
    assert.strictEqual(contacts_masked('mail a.b@c.no now'), `mail ${stars('a.b@c.no')} now`)
    assert.strictEqual(contacts_masked('plain words'), 'plain words')
  })
  it.prop(
    'contacts_masked masks the emails EMAIL finds, and nothing else, in any text',
    [Schema.Array(Schema.Literals(['a', 'ก', '@', '.', ' ', '<', ')', '\n', '1', 'x@y.no', '😀']))],
    ([parts]) => {
      const text = Arr.join(parts, '')
      assert.strictEqual(contacts_masked(text), text.replace(EMAIL, stars))
    },
  )
  it('contacts_masked reads a long text without a space once, not once a letter', { timeout: 2_000 }, () => {
    const thai = 'ก'.repeat(100_000)
    assert.strictEqual(contacts_masked(`${thai} a@b.no`), `${thai} ${stars('a@b.no')}`)
  })
  it('masked_text masks every letter inside a personal element', () => {
    const inside = { closest: (selectors: string) => (selectors === '.personal' ? {} : null) }
    assert.strictEqual(masked_text('.personal')('Ada', inside), '***')
    assert.strictEqual(masked_text('.personal')('Ada', null), 'Ada')
  })
  it('a story’s marks and summary decode', () => {
    assert.isTrue(Schema.is(StoryMark)({ k: 'error', at: 1, what: 'x', where: 'y' }))
    assert.isTrue(Schema.is(StorySummary)({ errors: 0, failed: 0, slow: 0, rage: 0, dead: 0, steps: [], load: 0 }))
  })
})
