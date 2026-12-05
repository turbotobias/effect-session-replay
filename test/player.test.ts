/**
 * A visit recorded as the message log, as the console reads it
 * (`src/player`): the chunks made one log, each part's state at
 * a moment, the line of what happened, and the reader's window. On an invented
 * visit (`fixtures/visit.ts`).
 */
import { assert, describe, it } from '@effect/vitest'

import {
  PRESS_MS,
  WINDOW_FIRST,
  build_said,
  moments_of,
  part_name,
  parts_of,
  span_of,
  stage_at,
  state_at,
  visit_log_of,
} from '../src/player'
import { VISIT_BUILD, VISIT_CHUNKS, VISIT_LOG } from './fixtures/visit'
import { STAND_IN } from '../src/domain/log'

const T = 1_793_000_000_000
const ATLAS = '/App/AtlasPage'
const RACE = '/App/EventPage[/e/morning-ten]/EventView'

describe('a visit read as one log', () => {
  it('is its chunks in order, every `~same` filled and every redacted value a stand-in', () => {
    const log = visit_log_of(VISIT_CHUNKS)
    assert.strictEqual(
      log.frames.length,
      VISIT_CHUNKS.reduce((sum, chunk) => sum + chunk.frames.length, 0),
    )
    assert.strictEqual(log.build, VISIT_BUILD)
    const text = JSON.stringify(log.frames)
    assert.notInclude(text, '~same')
    assert.notInclude(text, '~redacted')
    assert.include(text, STAND_IN)
    assert.deepStrictEqual(visit_log_of([]), { frames: [], side: [], build: '' })
  })

  it('spans the log and the samples beside it', () => {
    assert.deepStrictEqual(span_of(VISIT_LOG), { start: T, end: T + 14_000 })
    assert.deepStrictEqual(span_of({ frames: [], side: [], build: '' }), { start: 0, end: 0 })
  })

  it('names a part by the end of its path, its keys left out', () => {
    assert.strictEqual(part_name(RACE), 'EventView')
    assert.strictEqual(part_name('/App'), 'App')
    assert.deepStrictEqual(
      parts_of(VISIT_LOG).map((part) => part.name),
      ['App', 'AtlasPage', 'FilterChips', 'RaceList', 'EventView'],
    )
  })
})

describe('a part’s state at a moment', () => {
  it('is its Model from the mount, stepped by each update, its props as they last came', () => {
    assert.isNull(state_at(VISIT_LOG, ATLAS, T + 10))
    const mounted = state_at(VISIT_LOG, ATLAS, T + 100)
    assert.deepStrictEqual(mounted?.model, { trail: false, query: '', races: 3 })
    assert.strictEqual(mounted?.updates, 0)
    const chipped = state_at(VISIT_LOG, ATLAS, T + 2_500)
    assert.deepStrictEqual(chipped?.model, { trail: true, query: '', races: 1 })
    // An update sent `~same`: the props the mount gave.
    assert.deepStrictEqual(chipped?.props, { path: '/' })
    assert.strictEqual(chipped?.updates, 1)
    const typed = state_at(VISIT_LOG, ATLAS, T + 4_500)
    assert.deepStrictEqual(typed?.model, { trail: true, query: STAND_IN, races: 1 })
    assert.isTrue(typed?.mounted)
    assert.isFalse(state_at(VISIT_LOG, ATLAS, T + 12_000)?.mounted)
  })

  it('takes its props from a `PropsChanged` too', () => {
    const chips = '/App/AtlasPage/FilterChips'
    assert.deepStrictEqual(state_at(VISIT_LOG, chips, T + 2_405)?.props, { trail: false })
    assert.deepStrictEqual(state_at(VISIT_LOG, chips, T + 2_425)?.props, { trail: true })
  })

  it('keeps the last query results while an update sends none', () => {
    const log = {
      build: '',
      side: [],
      frames: [
        { _tag: 'Mounted', at: 1, path: '/A', model: 1, props: {}, queries: { 0: 'first' } },
        { _tag: 'Update', at: 2, path: '/A', model: 2, props: {} },
        { _tag: 'Update', at: 3, path: '/A', model: 3, props: {}, queries: { 0: 'moved' } },
      ],
    }
    assert.deepStrictEqual(state_at(log, '/A', 2)?.queries, { 0: 'first' })
    assert.deepStrictEqual(state_at(log, '/A', 3)?.queries, { 0: 'moved' })
    // An update before any mount is no state.
    assert.isNull(state_at({ ...log, frames: log.frames.slice(1) }, '/A', 3))
  })
})

describe('the line and the window', () => {
  it('is each message by its tag, each page, press and the tab left, in order', () => {
    const moments = moments_of(VISIT_LOG)
    const at = moments.map((moment) => moment.at)
    assert.deepStrictEqual(
      at,
      at.toSorted((a, b) => a - b),
    )
    const said = moments.map((moment) => moment.what)
    assert.include(said, 'FilterChips · PressedChip')
    assert.include(said, 'AtlasPage · ChangedQuery')
    assert.include(said, '/e/morning-ten')
    assert.include(said, 'Left the tab')
    assert.include(said, 'Back to the tab')
    // A message's tag, never what it carried.
    assert.notInclude(JSON.stringify(moments), 'ridge-twenty')
  })

  it('is the window as last sampled, a press drawn for a moment, and the tab out of sight', () => {
    const first = stage_at(VISIT_LOG, T - 1)
    assert.strictEqual(first.width, WINDOW_FIRST.width)
    assert.isNull(first.pointer)
    const scrolled = stage_at(VISIT_LOG, T + 1_400)
    assert.deepStrictEqual(
      { width: scrolled.width, height: scrolled.height, path: scrolled.path, y: scrolled.scroll.y },
      { width: 390, height: 844, path: '/', y: 260 },
    )
    const pressed = stage_at(VISIT_LOG, T + 2_400)
    assert.deepStrictEqual(pressed.presses, [{ x: 96, y: 210, age: 20 }])
    assert.deepStrictEqual(stage_at(VISIT_LOG, T + 2_380 + PRESS_MS).presses, [])
    assert.isFalse(stage_at(VISIT_LOG, T + 6_000).visible)
    assert.isTrue(stage_at(VISIT_LOG, T + 10_500).visible)
    assert.strictEqual(stage_at(VISIT_LOG, T + 12_000).path, '/e/morning-ten')
  })

  it('says when the visit was recorded on another build, and only then', () => {
    assert.isNull(build_said(VISIT_BUILD, VISIT_BUILD))
    assert.isNull(build_said('', VISIT_BUILD))
    assert.isNull(build_said(VISIT_BUILD, ''))
    assert.include(build_said(VISIT_BUILD, 'miq9z0b1') ?? '', `build ${VISIT_BUILD}`)
  })
})
