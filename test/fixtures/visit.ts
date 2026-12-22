/**
 * A visit written by hand as Effect UI's message log (D598), in the two
 * chunks a recorder would have sent: a phone opens the atlas, presses the
 * Trail chip, types in the search, leaves the tab and comes back, and opens a
 * race. So a test can read the player's model without a bucket.
 *
 * Fourteen seconds, two pages. What the reader typed is `~redacted`, as the
 * recorder sends a `Schema.Redacted`; an update whose props did not move
 * sends `~same` (`src/domain/trim.ts`). The race and its line are invented;
 * nothing in it is a real reader's.
 */
import * as Str from 'effect/String'

import { visit_log_of, type TVisitLog } from '../../src/player'
import type { TLogChunk } from '../../src/domain/log'
import { LOG_FORMAT } from '../../src/domain/shape'

const T = 1_793_000_000_000

/** The build the visit was recorded on: a build's name, as `vite.config.ts` makes one. */
export const VISIT_BUILD = 'mipt3k2a'

const SESSION = 'design-visit'
const REDACTED = { '~redacted': true } as const
const SAME = { '~same': true } as const

const ATLAS = '/App/AtlasPage'
const CHIPS = '/App/AtlasPage/FilterChips'
const LIST = '/App/AtlasPage/RaceList'
const RACE = '/App/EventPage[/e/morning-ten]/EventView'

const RACES = [
  { slug: 'morning-ten', name: 'Morning Ten', distance_m: 10_000, trail: false },
  { slug: 'ridge-twenty', name: 'Ridge Twenty', distance_m: 21_100, trail: true },
  { slug: 'lake-loop', name: 'Lake Loop', distance_m: 5_000, trail: false },
] as const

let seq = 0

/** One frame, as `MessageLog.makeEncoder` writes it: where, when, which instance. */
const frame = (at: number, tag: string, path: string, instance: number, rest: object) => {
  seq += 1
  return {
    _tag: tag,
    seq,
    at: T + at,
    session: SESSION,
    path,
    instance,
    component:
      Str.split(path.replaceAll(/\[[^\]]*\]/g, ''), '/').at(-1) ?? path,
    commands: [],
    events: [],
    ...rest,
  }
}

const mounted = (at: number, path: string, instance: number, props: unknown, model: unknown) =>
  frame(at, 'Mounted', path, instance, { props, model, adopted: true })

const update = (
  at: number,
  path: string,
  instance: number,
  message: unknown,
  props: unknown,
  model: unknown,
) => frame(at, 'Update', path, instance, { message, props, model, source: { _tag: 'DomEvent' } })

const FIRST: TLogChunk = {
  format: LOG_FORMAT,
  wire: 1,
  build: VISIT_BUILD,
  frames: [
    mounted(0, '/App', 1, {}, { path: '/' }),
    mounted(40, ATLAS, 2, { path: '/' }, { trail: false, query: '', races: RACES.length }),
    mounted(60, CHIPS, 3, { trail: false }, { open: false }),
    mounted(80, LIST, 4, { races: RACES }, { shown: 3 }),
    update(2_400, CHIPS, 3, { _tag: 'PressedChip', chip: 'trail' }, SAME, { open: false }),
    update(2_410, ATLAS, 2, { _tag: 'ChangedTrail', trail: true }, SAME, {
      trail: true,
      query: '',
      races: 1,
    }),
    frame(2_420, 'PropsChanged', CHIPS, 3, { props: { trail: true } }),
    update(2_430, LIST, 4, { _tag: 'Filtered' }, { races: [RACES[1]] }, { shown: 1 }),
    update(4_100, ATLAS, 2, { _tag: 'ChangedQuery', value: REDACTED }, SAME, {
      trail: true,
      query: REDACTED,
      races: 1,
    }),
  ],
  side: [
    { _tag: 'Viewport', at: T, width: 390, height: 844 },
    { _tag: 'Page', at: T, path: '/' },
    { _tag: 'Scroll', at: T + 900, x: 0, y: 120 },
    { _tag: 'Scroll', at: T + 1_300, x: 0, y: 260 },
    { _tag: 'Press', at: T + 2_380, x: 96, y: 210 },
    { _tag: 'Press', at: T + 3_900, x: 200, y: 96 },
    { _tag: 'Visibility', at: T + 5_200, visible: false },
  ],
}

const SECOND: TLogChunk = {
  format: LOG_FORMAT,
  wire: 1,
  build: VISIT_BUILD,
  frames: [
    update(11_200, ATLAS, 2, { _tag: 'ClickedRace', slug: 'ridge-twenty' }, SAME, {
      trail: true,
      query: REDACTED,
      races: 1,
    }),
    update(11_220, '/App', 1, { _tag: 'Navigated', path: '/e/morning-ten' }, SAME, {
      path: '/e/morning-ten',
    }),
    frame(11_240, 'Unmounted', LIST, 4, {}),
    frame(11_241, 'Unmounted', CHIPS, 3, {}),
    frame(11_242, 'Unmounted', ATLAS, 2, {}),
    mounted(11_300, RACE, 5, { slug: 'morning-ten' }, { way: 'run', open: null }),
    update(13_100, RACE, 5, { _tag: 'PickedWay', way: 'walk' }, SAME, {
      way: 'walk',
      open: null,
    }),
  ],
  side: [
    { _tag: 'Visibility', at: T + 10_400, visible: true },
    { _tag: 'Press', at: T + 11_180, x: 180, y: 520 },
    { _tag: 'Page', at: T + 11_220, path: '/e/morning-ten' },
    { _tag: 'Scroll', at: T + 11_230, x: 0, y: 0 },
    { _tag: 'Scroll', at: T + 12_400, x: 0, y: 340 },
    { _tag: 'Press', at: T + 13_080, x: 150, y: 400 },
    { _tag: 'Scroll', at: T + 14_000, x: 0, y: 360 },
  ],
}

/** The chunks as the bucket holds them, unzipped. */
export const VISIT_CHUNKS: ReadonlyArray<TLogChunk> = [FIRST, SECOND]

/** The visit, as `ReadReplay` answers it: what `LogPlayer` is given. */
export const VISIT_LOG: TVisitLog = visit_log_of(VISIT_CHUNKS)
