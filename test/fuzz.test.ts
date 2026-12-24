/**
 * Pages made up and changed at random, recorded and replayed in Chromium: each time, what is drawn is
 * the page as it stood, however its moment is come to, and nothing private was sent
 * (`scripts/fuzz.mjs`, which says what it compares). A few pages here; run it with more seeds after a
 * change to the capture or the player.
 */
import { execFile } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { assert, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'fuzz.mjs')

/** What the script said of these pages, and how it ended. */
const fuzzed = (from: number, seeds: number) =>
  Effect.callback<{ readonly code: number; readonly said: string }>((resume) => {
    const child = execFile(process.execPath, [SCRIPT, '--from', String(from), '--seeds', String(seeds), '--show', '1'], (_error, out, err) =>
      resume(Effect.succeed({ code: child.exitCode ?? -1, said: `${out}${err}` })),
    )
    return Effect.sync(() => void child.kill())
  })

describe('a page made up at random', () => {
  it.live(
    'is replayed as it was, at every moment',
    () =>
      Effect.gen(function* () {
        const { code, said } = yield* fuzzed(4, 4)
        assert.strictEqual(code, 0, said)
        assert.include(said, '✓ here records: nothing private sent: 4 right, 0 wrong')
      }),
    240_000,
  )
})
