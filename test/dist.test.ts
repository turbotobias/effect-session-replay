/**
 * `dist/` is the build of today's `src/` (v0.7.0): what Node runs is what the TypeScript says.
 * After a change under `src/`: `pnpm build`.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assert, describe, it } from 'vitest'

// @ts-expect-error: the build script is plain JavaScript, with no types of its own
import { built } from '../scripts/build.mjs'

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')

describe('dist', () => {
  it('is the build of src, file for file', async () => {
    const files = (await built()) as ReadonlyArray<{ path: string; text: string }>
    assert.deepStrictEqual(readdirSync(DIST).sort(), files.map((file) => file.path))
    for (const file of files) assert.strictEqual(readFileSync(join(DIST, file.path), 'utf8'), file.text, `dist/${file.path} is stale: pnpm build`)
  }, 30_000)
})
