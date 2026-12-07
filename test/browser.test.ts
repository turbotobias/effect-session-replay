import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

/**
 * What a guest's browser loads stays small: the DOM recorder and player, and the seams a page
 * provides, never reach `effect/Schema` at run time (about 42 KB a product would ship to every
 * visitor; v0.3.0's marks seams brought it into Keawloon's recorder through `effect-session-replay/seams`).
 * A type-only import costs nothing and is allowed. Read from the source, as a bundler follows it.
 */

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../src')

/** The subpaths a product's page imports. */
const BROWSER_ENTRIES = ['record-dom/index.ts', 'player-dom/index.ts', 'seams/index.ts', 'gate/index.ts', 'say/index.ts', 'story/index.ts', 'health/index.ts']

/** Every specifier a file imports or re-exports at run time (not `import type`, not `export type`). */
const imports_of = (text: string): ReadonlyArray<string> =>
  [...text.matchAll(/^\s*(?:import|export)(?!\s+type\b)[^'"]*?from\s+['"]([^'"]+)['"]/gm)].map(
    (match) => match[1] ?? '',
  )

/** A relative specifier as the file it names. */
const file_of = (from: string, specifier: string): string | null => {
  const base = resolve(dirname(from), specifier)
  const found = [`${base}.ts`, join(base, 'index.ts'), base].find((path) => existsSync(path) && path.endsWith('.ts'))
  return found ?? null
}

/** Each file reached from the entries, with what it imports from outside the core. */
const reached = (entries: ReadonlyArray<string>) => {
  const seen: Array<string> = []
  const outside: Array<{ readonly file: string; readonly specifier: string }> = []
  const visit = (file: string): void => {
    if (seen.includes(file)) return
    seen.push(file)
    for (const specifier of imports_of(readFileSync(file, 'utf8'))) {
      if (specifier.startsWith('.')) {
        const next = file_of(file, specifier)
        if (next !== null) visit(next)
      } else outside.push({ file: file.slice(SRC.length + 1), specifier })
    }
  }
  for (const entry of entries) visit(join(SRC, entry))
  return { seen, outside }
}

describe('what a page loads', () => {
  it('reads runtime imports and skips type-only ones', () => {
    expect(
      imports_of(
        [
          "import * as Schema from 'effect/Schema'",
          "import type * as Option from 'effect/Option'",
          "import type { A } from './a'",
          "export * from './marks'",
          "export type { B } from './b'",
          "export { C, type D } from '../c'",
        ].join('\n'),
      ),
    ).toEqual(['effect/Schema', './marks', '../c'])
  })

  it('never reaches effect/Schema from the DOM recorder, its player or the seams', () => {
    const { seen, outside } = reached(BROWSER_ENTRIES)
    expect(seen.length).toBeGreaterThan(BROWSER_ENTRIES.length)
    expect(outside.filter(({ specifier }) => specifier.startsWith('effect/Schema'))).toEqual([])
  })
})
