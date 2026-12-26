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
import { afterAll, afterEach, assert, beforeAll, describe, it, vi } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'

import { film_on, frame_in, screen, type TFilm } from '../src/canvas/screen'
import { take_canvases } from '../src/canvas/take'
import { CanvasFrame, LOG_FORMAT } from '../src/domain/shape'
import { log_chunk_of, type TLogChunk, type TSide } from '../src/domain/log'
import { empty_picture, showing } from '../src/player-dom/film'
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

/* ── Drawn again ─────────────────────────────────────────────────────────── */

type TOut = { readonly timestamp: number; readonly displayWidth: number; readonly displayHeight: number; readonly close: () => void }
type TSaid = { readonly output: (frame: TOut) => void; readonly error: (why: Error) => void }

/** A browser's own canvas and video decoder, as a screen meets them: each decoder made, what it was given, and what it says. */
const decoders = () => {
  const made: Array<Decoder> = []
  class Decoder {
    state = 'unconfigured'
    readonly given: Array<{ readonly type: string; readonly timestamp: number }> = []
    readonly says: TSaid
    constructor(says: TSaid) {
      this.says = says
      made.push(this)
    }
    configure() {
      this.state = 'configured'
    }
    decode(chunk: { readonly type: string; readonly timestamp: number }) {
      this.given.push(chunk)
    }
    close() {
      if (this.state === 'closed') throw new DOMException('closed already', 'InvalidStateError')
      this.state = 'closed'
    }
    /** The last it was given comes out. */
    out() {
      this.says.output({ timestamp: this.given.at(-1)?.timestamp ?? -1, displayWidth: 60, displayHeight: 40, close: () => {} })
    }
    fail() {
      this.state = 'closed'
      this.says.error(new DOMException('not this codec', 'NotSupportedError'))
    }
  }
  class Chunk {
    readonly type: string
    readonly timestamp: number
    constructor({ type, timestamp }: { readonly type: string; readonly timestamp: number }) {
      this.type = type
      this.timestamp = timestamp
    }
  }
  vi.stubGlobal('VideoDecoder', Decoder)
  vi.stubGlobal('EncodedVideoChunk', Chunk)
  return made
}
class Offscreen {
  width: number
  height: number
  constructor(width: number, height: number) {
    this.width = width
    this.height = height
  }
  getContext() {
    return { drawImage: () => {} }
  }
  convertToBlob() {
    return Promise.resolve(new Blob(['picture']))
  }
}
const film_of = (...frames: ReadonlyArray<string>): TFilm => {
  const film = Arr.reduce(frames, null as TFilm | null, (before, bytes, n) => film_on(before, n === 0 ? { n, bytes, key: KEY } : { n, bytes }))
  return film ?? assert.fail('no frames')
}

describe('a screen', () => {
  afterEach(() => vi.unstubAllGlobals())
  const watched = () => {
    vi.stubGlobal('OffscreenCanvas', Offscreen)
    const said: Array<unknown> = []
    const drawn: Array<number> = []
    return { said, drawn, one: screen({ draw: ({ width }) => drawn.push(width), failed: (why) => said.push(why) }) }
  }

  it('reads on from what it has read, all of it again for a jump back, and another decoder for a film read otherwise', () => {
    const made = decoders()
    const { said, drawn, one } = watched()
    const second = film_of('AAAA', 'BBBB')
    one.show(second.before ?? assert.fail('it has one before it'))
    one.show(second)
    one.show(second)
    assert.deepStrictEqual(Arr.map(made[0]?.given ?? [], ({ type }) => type), ['key', 'delta'])
    made[0]?.out()
    assert.deepStrictEqual(drawn, [60])
    one.show(film_of('AAAA'))
    assert.lengthOf(made, 1)
    assert.lengthOf(made[0]?.given ?? [], 3)
    one.show({ before: null, n: 0, bytes: 'AAAA', key: { ...KEY, codec: 'vp09.00.40.08' } })
    assert.deepStrictEqual(Arr.map(made, ({ state }) => state), ['closed', 'configured'])
    made[0]?.out()
    assert.lengthOf(drawn, 1, 'nothing of the one before it')
    one.close()
    one.close()
    made[1]?.out()
    assert.deepStrictEqual([drawn.length, said.length, made[1]?.state], [1, 0, 'closed'])
  })

  it('tries a film this browser cannot read once, however often it is asked for', () => {
    const made = decoders()
    const { said, one } = watched()
    const film = film_of('AAAA')
    one.show(film)
    made[0]?.fail()
    for (let asked = 0; asked < 3; asked += 1) one.show(film)
    assert.deepStrictEqual([made.length, said.length], [1, 1])
  })

  it('says once that it cannot read, tries what comes next, and says it again only after a picture', () => {
    const made = decoders()
    const { said, drawn, one } = watched()
    one.show(film_of('AAAA'))
    made[0]?.fail()
    one.show(film_of('AAAA', 'BBBB'))
    assert.lengthOf(made[1]?.given ?? [], 2)
    made[1]?.fail()
    assert.lengthOf(said, 1)
    one.show(film_of('CCCC'))
    made[2]?.out()
    assert.deepStrictEqual(drawn, [60])
    made[2]?.fail()
    assert.deepStrictEqual([made.length, said.length], [3, 2])
  })

  it('says once that there is no video decoder', () => {
    const { said, one } = watched()
    one.show(film_of('AAAA'))
    one.show(film_of('AAAA', 'BBBB'))
    one.show(film_of('CCCC'))
    assert.lengthOf(said, 1)
  })
})

describe('a film in the player’s page', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })
  /** A page that has an image ready when it is told to, and the addresses there are. */
  const page_of = () => {
    vi.stubGlobal('OffscreenCanvas', Offscreen)
    const made = decoders()
    const ready: Array<{ readonly yes: () => void; readonly no: () => void }> = []
    const addresses: Array<string> = []
    const gone: Array<string> = []
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      addresses.push(`blob:${addresses.length}`)
      return addresses.at(-1) ?? ''
    })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((address) => {
      if (address !== '') gone.push(address)
    })
    vi.spyOn(HTMLImageElement.prototype, 'decode').mockImplementation(() => {
      const { promise, resolve, reject } = Promise.withResolvers<void>()
      ready.push({ yes: () => resolve(), no: () => reject(new DOMException('no picture', 'EncodingError')) })
      return promise
    })
    const shown: Array<string> = []
    const said: Array<unknown> = []
    const film = showing(document, (content) => shown.push(/blob:\d+/.exec(content)?.[0] ?? content), (why) => said.push(why))
    /** A frame more, and its picture drawn. */
    const frames: Array<string> = []
    const draw = () => {
      frames.push('AAAA')
      film.show(film_of(...frames))
      made[0]?.out()
    }
    return { film, draw, ready, addresses, gone, shown, said }
  }
  const settled = Effect.sleep('5 millis')

  it.live('shows each picture once it is ready, only the newest of those that waited, and lets each address go once', () =>
    Effect.gen(function* () {
      const { film, draw, ready, addresses, gone, shown, said } = page_of()
      draw()
      draw()
      draw()
      yield* settled
      assert.lengthOf(addresses, 1)
      ready[0]?.yes()
      yield* settled
      assert.deepStrictEqual([shown, gone, addresses.length], [['blob:0'], [], 2])
      ready[1]?.yes()
      yield* settled
      assert.deepStrictEqual([shown, gone, addresses.length], [['blob:0', 'blob:1'], ['blob:0'], 2])
      // One that cannot be made ready: said, let go, and the last stays.
      draw()
      yield* settled
      ready[2]?.no()
      yield* settled
      assert.deepStrictEqual([shown.length, gone, said.length], [2, ['blob:0', 'blob:2'], 1])
      film.close()
      film.close()
      assert.deepStrictEqual(gone, ['blob:0', 'blob:2', 'blob:1'])
    }),
  )

  it.live('shows nothing once it is closed: what was being made ready is let go, and what waited never made', () =>
    Effect.gen(function* () {
      const { film, draw, ready, addresses, gone, shown, said } = page_of()
      draw()
      draw()
      yield* settled
      film.close()
      ready[0]?.yes()
      yield* settled
      assert.deepStrictEqual([shown, gone, said], [[], ['blob:0'], []])
      assert.lengthOf(addresses, 1)
    }),
  )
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
