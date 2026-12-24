/** The README and the setup guide say what is so: every snippet is a file that compiles, every pin is this version. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'
import { describe, expect, it } from '@effect/vitest'

const ROOT = join(import.meta.dirname, '..')
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8')

/** The README's snippets in its order, by the file in examples/readme that holds each. */
const SNIPPETS = [
  'effect-record.ts',
  'effect-keep.ts',
  'watch.ts',
  'views.ts',
  'step.ts',
  'record.ts',
  'node.ts',
  'worker.ts',
  'vite.config.ts',
]

const Package = Schema.fromJsonString(Schema.Struct({ version: Schema.String }))

/** An example as the README shows it: without what brings in `given.ts`, and without a note to the checker. */
const shown = (example: string) =>
  Str.trim(
    read(`examples/readme/${example}`)
      .replace(/^import .* from '\.\/given'\n\n?/m, '')
      .replace(/^ *\/\/ @effect-diagnostics.*\n/gm, '')
      .replace(/<HTMLElement>/g, ''),
  )

describe('the README', () => {
  it('shows each example as it compiles', () => {
    const blocks = Arr.fromIterable(read('README.md').matchAll(/^```ts\n([\s\S]*?)^```$/gm))
    expect(Arr.map(blocks, ([, code = '']) => Str.trim(code))).toEqual(Arr.map(SNIPPETS, shown))
  })

  it.effect.each(['README.md', 'docs/setup.md', 'docs/effect.md'])('%s pins this version', (path) =>
    Effect.gen(function* () {
      const { version } = yield* Schema.decodeEffect(Package)(read('package.json'))
      const pins = Arr.fromIterable(read(path).matchAll(/effect-session-replay[#/]v(\d+\.\d+\.\d+)/g))
      expect(pins.length).toBeGreaterThan(0)
      expect(Arr.dedupe(Arr.map(pins, ([, pin]) => pin))).toEqual([version])
    }),
  )
})
