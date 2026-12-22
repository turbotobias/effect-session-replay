/**
 * Every source file reads as a module to the products' bundlers (v0.5.1).
 *
 * The core ships TypeScript sources. A product's Vite pre-bundles the entries
 * it finds and reads each one's exports with es-module-lexer. A file the lexer
 * cannot read is retried as JSX, which fails on TypeScript. In v0.5.0,
 * `marks_problem`'s inline return type (`Extract<…> | undefined =>`) stopped
 * the lexer, and Setyang's deploy failed at its link previews, a Vite server
 * over the console's pages. The lexer is vitest's own, the one Vite's
 * optimizer runs.
 */
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Result from 'effect/Result'
import { globSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const from_vitest = createRequire(createRequire(import.meta.url).resolve('vitest/package.json'))
const lexer: { readonly init: Promise<void>; readonly parse: (source: string) => unknown } = await import(
  from_vitest.resolve('es-module-lexer')
)

describe('the sources, as a bundler lexes them', () => {
  it.effect('every file under src/ lexes', () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => lexer.init)
      const files = globSync('src/**/*.ts', { cwd: ROOT })
      assert.isAbove(files.length, 40)
      const unread = Arr.filter(files, (file) => Result.isFailure(Result.try(() => lexer.parse(readFileSync(`${ROOT}${file}`, 'utf8')))))
      assert.deepStrictEqual(unread, [])
    }),
  )
})
