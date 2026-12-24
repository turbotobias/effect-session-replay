/**
 * A page of the visits' list, filtered: how often it asks the bucket, and that every visit the filter keeps is on
 * one page, once, however the bucket cuts its listings.
 */
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Num from 'effect/Number'
import * as Option from 'effect/Option'
import * as Order from 'effect/Order'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'

import { HeadStored, head_key, replay_name } from '../src/domain/shape'
import { ReplayObjects, Replays, SCAN_MOST, bucket_of_layer, type TReplayObjects } from '../src/server'
import { STORY_NONE, story_filter_of } from '../src/story'

const STARTED = 1_800_000_000_000
const RAGE = Option.getOrThrow(Option.fromNullishOr(story_filter_of('rage')))

const encode_head = Schema.encodeOption(HeadStored)

/** The visit that began `at` minutes before the newest: its head as the bucket keeps it, raging or not. */
const head_of = (at: number, rage: boolean): readonly [string, string] => {
  const started = STARTED - at * 60_000
  const seen = { started, last: started + 1, pages: ['/'], opened: 1, events: 1, bytes: 1, chunks: 1 }
  const tab = { width: 390, height: 844, signed_in: false, referrer: '', country: '', device: 'phone', browser: '' } as const
  return [
    head_key(replay_name(started, String(at).padStart(32, '0'))),
    Option.getOrThrow(encode_head({ ...seen, ...tab, story: { ...STORY_NONE, rage: rage ? 1 : 0 } })),
  ]
}

/**
 * A bucket of heads whose cursor is the last key it gave, as R2's is, `most` a listing at the most. It writes down how
 * many each listing was asked for, and `before` runs ahead of the nth, from 0: what happens while a page is read.
 */
const bucket_of = (heads: Record<string, string>, most = 1_000, before: (nth: number) => void = () => {}) => {
  const asked: Array<number> = []
  const objects: TReplayObjects = {
    put: () => Effect.void,
    get: () => Effect.succeedNone,
    delete: () => Effect.void,
    list: ({ limit = 1_000, cursor = '' }) =>
      Effect.sync(() => {
        before(asked.length)
        asked.push(limit)
        const rest = Arr.filter(Arr.sort(Record.keys(heads), Order.String), (key) => key > cursor)
        const taken = rest.slice(0, Math.min(limit, most))
        return {
          objects: Arr.map(taken, (key) => ({ key, customMetadata: { head: heads[key] ?? '' } })),
          truncated: taken.length < rest.length,
          ...Option.match(Arr.last(taken), { onNone: () => ({}), onSome: (key) => ({ cursor: key }) }),
        }
      }),
  }
  return { asked, layer: Replays.layerFrom(bucket_of_layer(Layer.succeed(ReplayObjects, objects))) }
}

/** Every page of the raging, first to last, `size` a page: the visits of each, by when they began. */
const pages_of = Effect.fnUntraced(function* (size: number) {
  const replays = yield* Replays
  const pages: Array<ReadonlyArray<number>> = []
  let at: Option.Option<string> = Option.none()
  do {
    const page = yield* replays.list(Option.getOrNull(at), size, RAGE)
    pages.push(Arr.map(page.replays, (row) => row.started))
    at = Option.fromNullOr(page.cursor)
  } while (Option.isSome(at))
  return pages
})

/** When the visits that `rages` says began, newest first. */
const began = (count: number, rages: (at: number) => boolean) =>
  Arr.map(Arr.filter(Arr.range(0, count - 1), rages), (at) => STARTED - at * 60_000)

const heads_of = (count: number, rages: (at: number) => boolean) =>
  Record.fromEntries(Arr.map(Arr.range(0, count - 1), (at) => head_of(at, rages(at))))

describe('a filtered page', () => {
  it.effect('one row short, reads on in batches that grow, not a head at a time', () => {
    const { asked, layer } = bucket_of(heads_of(1_200, (at) => at < 49))
    return Effect.gen(function* () {
      const page = yield* (yield* Replays).list(null, 50, RAGE)
      assert.lengthOf(page.replays, 49)
      assert.isNotNull(page.cursor)
      assert.deepStrictEqual(asked, [50, 100, 200, 400, 250])
      assert.strictEqual(Num.sumAll(asked), SCAN_MOST)
    }).pipe(Effect.provide(layer))
  })

  it.effect('asks for just what it needs when nothing is left out', () => {
    const { asked, layer } = bucket_of(heads_of(120, () => true), 30)
    return Effect.gen(function* () {
      const replays = yield* Replays
      assert.lengthOf((yield* replays.list(null, 50)).replays, 50)
      assert.lengthOf((yield* replays.list(null, 50, RAGE)).replays, 50)
      assert.deepStrictEqual(asked, [50, 20, 50, 20])
    }).pipe(Effect.provide(layer))
  })

  it.effect('has every visit it keeps on one page, once, however the bucket cuts its listings', () =>
    Effect.forEach(
      Arr.cartesian(
        [(at: number) => at % 3 === 0, (at: number) => at % 40 === 39, (at: number) => at % 100 > 60, (at: number) => at === 299, () => false],
        Arr.cartesian([1, 7, 50], [3, 64, 1_000]),
      ),
      ([rages, [size, most]]) =>
        Effect.gen(function* () {
          const pages = yield* pages_of(size)
          assert.deepStrictEqual(Arr.flatten(pages), began(300, rages))
          assert.isTrue(Arr.every(pages, (page) => page.length <= size))
        }).pipe(Effect.provide(bucket_of(heads_of(300, rages), most).layer)),
      { concurrency: 1, discard: true },
    ),
  )

  it.effect('asks again for a listing with more than it has room for, as far as the last that fits', () => {
    const { asked, layer } = bucket_of(heads_of(300, (at) => at % 2 === 0))
    return Effect.gen(function* () {
      const page = yield* (yield* Replays).list(null, 50, RAGE)
      assert.lengthOf(page.replays, 50)
      // 25 of the first 50; then 50 of a hundred, and the 25th of those is its 49th head.
      assert.deepStrictEqual(asked, [50, 100, 49])
    }).pipe(Effect.provide(layer))
  })

  it.effect('skips none and has none twice when a visit is forgotten between the two', () => {
    const rages = (at: number) => at % 2 === 0
    const heads = heads_of(300, rages)
    const { layer } = bucket_of(heads, 1_000, (nth) => {
      if (nth === 2) delete heads[head_of(60, true)[0]]
    })
    return Effect.gen(function* () {
      const pages = yield* pages_of(50)
      assert.lengthOf(pages[0] ?? [], 50)
      assert.deepStrictEqual(Arr.flatten(pages), began(300, (at) => rages(at) && at !== 60))
    }).pipe(Effect.provide(layer))
  })
})
