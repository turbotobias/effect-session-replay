/**
 * A left-out part holds nothing (v0.3.3): what rrweb records inside a blocked frame is never sent
 * nor drawn, and a player can say when what it drew is white. The drawing itself, in a real
 * browser, is `play.test.ts`.
 */
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'

import { left_out, type TDomEvent } from '../src/domain/dom'
import { CENSORED, censorer, drawn_problem } from '../src/player-dom'
import { FRAME, FRAME_VISIT } from './fixtures/frame'

const as_json = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

const kept_all = (events: ReadonlyArray<TDomEvent>) => {
  const parts = left_out()
  return Arr.flatMap(events, (event) => {
    const kept = parts.kept(event)
    return kept === undefined ? [] : [kept]
  })
}

describe('left_out', () => {
  it.effect('drops a left-out frame’s page and everything after inside it, and keeps the rest as it came', () =>
    Effect.gen(function* () {
      const kept = kept_all(FRAME_VISIT)
      const said = yield* as_json(kept)
      assert.notInclude(said, 'isAttachIframe')
      assert.notInclude(said, 'inside the frame')
      assert.notInclude(said, `"id":${FRAME.frame_body}`)
      assert.include(said, 'Beside it')
      // The meta, the snapshot, the change beside it, the panel's own change, the last click: the
      // attach and the click inside the frame are gone.
      assert.lengthOf(kept, FRAME_VISIT.length - 2)
      // What had nothing inside a left-out part is the very event it was.
      assert.strictEqual(kept[0], FRAME_VISIT[0])
      assert.strictEqual(kept[1], FRAME_VISIT[1])
      assert.strictEqual(kept.at(-1), FRAME_VISIT.at(-1))
    }),
  )

  it('learns a left-out part added later, and starts again at each full picture', () => {
    const parts = left_out()
    const added: TDomEvent = {
      type: 3,
      timestamp: 2,
      data: { source: 0, texts: [], attributes: [], removes: [], adds: [{ parentId: 5, nextId: null, node: { type: 2, id: 40, tagName: 'iframe', attributes: { rr_width: '1px' }, childNodes: [] } }] },
    }
    const attach: TDomEvent = {
      type: 3,
      timestamp: 3,
      data: { source: 0, isAttachIframe: true, texts: [], attributes: [], removes: [], adds: [{ parentId: 40, nextId: null, node: { type: 0, id: 41, childNodes: [] } }] },
    }
    assert.strictEqual(parts.kept(added), added)
    assert.isTrue(parts.panel(40))
    assert.isUndefined(parts.kept(attach))
    assert.isUndefined(parts.kept({ type: 3, timestamp: 4, data: { source: 3, id: 41, x: 0, y: 9 } }))
    assert.deepStrictEqual(parts.kept({ type: 3, timestamp: 5, data: { source: 1, positions: [{ id: 41, x: 1, y: 1 }, { id: 5, x: 2, y: 2 }] } })?.data, {
      source: 1,
      positions: [{ id: 5, x: 2, y: 2 }],
    })
    const full: TDomEvent = { type: 2, timestamp: 6, data: { node: { type: 0, id: 1, childNodes: [] } } }
    assert.strictEqual(parts.kept(full), full)
    assert.isFalse(parts.panel(40))
  })
})

describe('the censorer, on a visit whose frame’s page was recorded', () => {
  it.effect('draws the frame as a panel with nothing in it, and every event of the type and moment it came as', () =>
    Effect.gen(function* () {
      const drawn = Arr.map(FRAME_VISIT, censorer())
      assert.lengthOf(drawn, FRAME_VISIT.length)
      for (const [at, event] of drawn.entries()) {
        assert.strictEqual(event.type, FRAME_VISIT[at]?.type)
        assert.strictEqual(event.timestamp, FRAME_VISIT[at]?.timestamp)
      }
      const said = yield* as_json(drawn)
      assert.notInclude(said, 'isAttachIframe')
      assert.notInclude(said, 'inside the frame')
      assert.include(said, 'Beside it')
      const panel = yield* as_json(drawn[5])
      assert.include(panel, `chat open ${CENSORED}`)
      // The recorded events stay as they came.
      const attach = yield* as_json(FRAME_VISIT[2])
      assert.include(attach, 'isAttachIframe')
    }),
  )
})

describe('drawn_problem', () => {
  const body = (children: number) => ({ documentElement: {}, body: { childElementCount: children } })
  it('says a white page, a missing page and a visit with no picture; nothing when the page is drawn', () => {
    assert.isUndefined(drawn_problem(body(3), FRAME_VISIT))
    assert.strictEqual(drawn_problem(body(0), FRAME_VISIT), 'blank')
    assert.strictEqual(drawn_problem({ documentElement: {}, body: null }, FRAME_VISIT), 'blank')
    assert.strictEqual(drawn_problem({ documentElement: null, body: null }, FRAME_VISIT), 'no-page')
    assert.strictEqual(drawn_problem(null, FRAME_VISIT), 'no-page')
    assert.strictEqual(drawn_problem(body(3), Arr.filter(FRAME_VISIT, (event) => event.type !== 2)), 'no-picture')
    // A page that was empty when recorded is not a white page of the player's.
    const empty: TDomEvent = { type: 2, timestamp: 1, data: { node: { type: 0, id: 1, childNodes: [{ type: 2, id: 2, tagName: 'body', attributes: {}, childNodes: [] }] } } }
    assert.isUndefined(drawn_problem(body(0), [empty]))
  })
})
