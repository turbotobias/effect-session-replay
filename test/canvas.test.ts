/**
 * What is drawn on a canvas, recorded and replayed (`src/canvas`):
 *
 *   - **in a browser** (`scripts/canvas.mjs`, Chromium): canvases of every kind in both formats, their colours at each
 *     moment compared with what was drawn, and nothing of one that is masked, left out or not asked for;
 *   - **the film** — a frame follows the one before it, or is left out until one that stands by itself;
 *   - **the wire** — a frame is read field by field, and what is not one is nothing;
 *   - **a visit's log** — which canvases were on the page at a moment, and where in the window.
 */
import { execFile } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, assert, beforeAll, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'

import { film_on, frame_in } from '../src/canvas/screen'
import { take_canvases } from '../src/canvas/take'
import { CanvasFrame, LOG_FORMAT } from '../src/domain/shape'
import { log_chunk_of, type TLogChunk, type TSide } from '../src/domain/log'
import { empty_picture } from '../src/player-dom/film'
import { canvases_at, moments_of, visit_log_of } from '../src/player'
import { canvases } from '../src/record/canvases'
import { DomIncremental } from '../src/record-dom/shapes'

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'canvas.mjs')

const KEY = { codec: 'vp8', width: 600, height: 400 } as const
const alone = { n: 0, bytes: 'AAAA', key: KEY }

beforeAll(() => {
  GlobalRegistrator.register({ url: 'https://sample.test/' })
})
afterAll(() => GlobalRegistrator.unregister())

describe('a canvas in a browser', () => {
  it.live(
    'is replayed as it was drawn, at every moment, in both formats',
    () =>
      Effect.gen(function* () {
        const { code, said } = yield* Effect.callback<{ readonly code: number; readonly said: string }>((resume) => {
          const child = execFile(process.execPath, [SCRIPT, '--only', 'chromium'], (_error, out, err) =>
            resume(Effect.succeed({ code: child.exitCode ?? -1, said: `${out}${err}` })),
          )
          return Effect.sync(() => void child.kill())
        })
        assert.strictEqual(code, 0, said)
        assert.match(said, /✓ chromium: \d+ right, 0 wrong/)
        assert.include(said, '✓ chromium, the message log: 10 right, 0 wrong')
      }),
    90_000,
  )
})

describe('a film', () => {
  it('goes on from the frame before it, and holds how it is read', () => {
    const first = film_on(null, alone)
    const second = film_on(first, { n: 1, bytes: 'BBBB' })
    assert.deepStrictEqual(second, { before: first, n: 1, bytes: 'BBBB', key: KEY })
  })

  it('stays as it was past a frame that was lost, until one that stands by itself', () => {
    const first = film_on(null, alone)
    assert.strictEqual(film_on(first, { n: 2, bytes: 'CCCC' }), first)
    assert.isNull(film_on(null, { n: 1, bytes: 'BBBB' }))
    assert.isNull(film_on(first, { ...alone, bytes: 'DDDD' })?.before)
  })

  it('is read from the wire as its Schema reads it', () => {
    const is_frame = Schema.is(CanvasFrame)
    const colours = { matrix: 'bt709', primaries: 'bt709', transfer: 'iec61966-2-1', fullRange: true }
    for (const said of [alone, { n: 3, bytes: 'AA' }, { ...alone, key: { ...KEY, alpha: true } }, { ...alone, key: { ...KEY, colours } }]) {
      assert.deepStrictEqual(frame_in(said), said)
      assert.isTrue(is_frame(said))
    }
    // rrweb's own canvas events among them.
    for (const said of [null, {}, { type: 0, commands: [] }, { n: 0, bytes: 1 }, { ...alone, key: { ...KEY, codec: 'gif' } }, { ...alone, key: { ...KEY, width: -1 } }])
      assert.isUndefined(frame_in(said))
  })

  it('is a change of the DOM format', () => assert.isTrue(Schema.is(DomIncremental)({ source: 9, id: 7, ...alone })))

  it('leaves a canvas with nothing recorded as large as it was', () => {
    assert.include(empty_picture('640', '480'), "width='640' height='480'")
    assert.include(empty_picture(null, 'wide'), "width='300' height='150'")
  })
})

describe('a browser with no video encoder', () => {
  it('records no canvas, and says nothing of it', () => {
    const missed: Array<string> = []
    const { found, stop } = take_canvases({ select: 'canvas', name: () => 1, say: () => {}, seen: () => true, later: () => {}, missed: () => missed.push('missed') })
    stop()
    assert.isFunction(found)
    assert.deepStrictEqual(missed, [])
  })
})

/* ── Beside the message log ──────────────────────────────────────────────── */

const AT = 1_790_000_000_000
const place = { x: 10, y: 500, width: 300, height: 200 }
const drawn = (at: number, id: number, frame: typeof CanvasFrame.Type): TSide => ({ _tag: 'Canvas', at: AT + at, id, ...place, ...frame })
const log_of = (side: ReadonlyArray<TSide>) => visit_log_of([{ format: LOG_FORMAT, wire: 1, build: '', frames: [], side } satisfies TLogChunk])

describe('canvases beside the message log', () => {
  const log = log_of([
    { _tag: 'Scroll', at: AT, x: 0, y: 0 },
    drawn(100, 1, alone),
    drawn(200, 1, { n: 1, bytes: 'BBBB' }),
    { _tag: 'Scroll', at: AT + 250, x: 0, y: 450 },
    drawn(300, 2, alone),
    { _tag: 'CanvasGone', at: AT + 400, id: 1 },
  ])
  const ids = (at: number) => Arr.map(canvases_at(log, AT + at), ({ id, film }) => [id, film.n])

  it('are those on the page at a moment, each by its last frame', () => {
    assert.deepStrictEqual(ids(50), [])
    assert.deepStrictEqual(ids(150), [[1, 0]])
    assert.deepStrictEqual(ids(260), [[1, 1]])
    assert.deepStrictEqual(ids(350), [[1, 1], [2, 0]])
    assert.deepStrictEqual(ids(500), [[2, 0]])
  })

  it('are where the page was scrolled to by then', () => {
    assert.strictEqual(canvases_at(log, AT + 200)[0]?.y, 500)
    assert.strictEqual(canvases_at(log, AT + 260)[0]?.y, 50)
  })

  it('make no moments of their own on the visit’s line', () => assert.deepStrictEqual(moments_of(log), []))

  it('are read from a chunk, and one that cannot be leaves the rest', () => {
    const side = [drawn(1, 1, alone), { _tag: 'Canvas', at: AT, id: 1 }]
    const read = log_chunk_of({ format: LOG_FORMAT, wire: 1, build: '', frames: [], side })
    assert.deepStrictEqual(read._tag === 'Some' ? read.value.side : [], [drawn(1, 1, alone)])
  })
})

describe('a page with no canvas asked for', () => {
  it('loads nothing', () => {
    const loads: Array<string> = []
    const { look, stop } = canvases({
      select: '',
      tab: { window, document, now: () => 0, path: () => '/' },
      private: () => false,
      unnamed: '',
      later: () => {},
      load: () => loads.push('loaded'),
      missed: () => {},
      say: () => {},
    })
    look()
    stop()
    assert.deepStrictEqual(loads, [])
  })
})
