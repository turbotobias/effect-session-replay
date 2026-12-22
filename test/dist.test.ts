/**
 * `dist/` is the build of today's `src/`: what Node runs is what the TypeScript says.
 * After a change under `src/`: `pnpm build`.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Order from 'effect/Order'

// @ts-expect-error: the build script is plain JavaScript, with no types of its own
import { built } from '../scripts/build.mjs'

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')

describe('dist', () => {
  it.live(
    'is the build of src, file for file',
    () =>
      Effect.gen(function* () {
        const files = yield* Effect.promise<ReadonlyArray<{ readonly path: string; readonly text: string }>>(() => built())
        assert.deepStrictEqual(Arr.sort(readdirSync(DIST), Order.String), Arr.map(files, (file) => file.path))
        for (const file of files)
          assert.strictEqual(readFileSync(join(DIST, file.path), 'utf8'), file.text, `dist/${file.path} is stale: pnpm build`)
      }),
    30_000,
  )
})
