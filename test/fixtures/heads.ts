/** Visits kept as their heads and a chunk of nothing each, for what reads heads alone: a funnel. Invented. */
import * as Effect from 'effect/Effect'

import { replay_name, type TReplayHead } from '../../src/domain/shape'
import { Replays } from '../../src/server'
import { STORY_NONE } from '../../src/story'
import { memory_bucket } from '../../src/testing/bucket'

/** A visit's head, with nothing in particular in it. */
export const head = (started: number, more: Partial<TReplayHead> = {}): TReplayHead => ({
  started,
  last: started + 1,
  pages: ['/'],
  opened: 1,
  events: 1,
  bytes: 1,
  width: 390,
  height: 844,
  signed_in: false,
  referrer: '',
  format: 'rrweb',
  ...more,
})
const id_of = (at: number) => String(at).padStart(32, '0')

export type TKept = { readonly started: number; readonly steps?: ReadonlyArray<string>; readonly device?: 'phone' | 'desktop'; readonly bot?: boolean }

/** A bucket with these visits' heads and a chunk each. */
export const keeping = Effect.fnUntraced(function* (visits: ReadonlyArray<TKept>) {
  const bucket = memory_bucket()
  yield* Effect.forEach(
    visits,
    ({ started, steps, device = 'phone', bot }, at) =>
      Replays.use((replays) =>
        replays.put({
          name: replay_name(started, id_of(at)),
          seq: 0,
          body: new ArrayBuffer(1),
          head: {
            ...head(started, steps === undefined ? {} : { story: { ...STORY_NONE, steps } }),
            chunks: 1,
            country: 'NO',
            browser: 'Safari',
            device,
            ...(bot === undefined ? {} : { bot }),
          },
        }),
      ),
    { concurrency: 1, discard: true },
  ).pipe(Effect.provide(Replays.layerFrom(bucket)))
  return bucket
})
