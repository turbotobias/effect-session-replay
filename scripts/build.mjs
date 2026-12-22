/**
 * The core built to JavaScript, for Node: `dist/`, what the package's `node` exports and its Vite
 * plugin point to, so `effect-session-replay/handler`, `effect-session-replay/node` and
 * `effect-session-replay/vite` run under plain Node with no bundler. Bundlers and Workers read the
 * TypeScript in `src/`. Committed, and `test/dist.test.ts` fails when it is not this build of
 * today's `src/`.
 *
 * node scripts/build.mjs [--check]
 */
import { build } from 'esbuild'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const CORE = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIST = join(CORE, 'dist')

/** What Node is given: the server's halves and the Vite plugin, each its own file, what they share in chunks. */
export const ENTRIES = { handler: 'src/handler/index.ts', node: 'src/node/index.ts', vite: 'src/vite/index.ts' }

/** The build, in memory: each file's path under `dist/` and its text. */
export const built = async () => {
  const result = await build({
    absWorkingDir: CORE,
    entryPoints: ENTRIES,
    outdir: DIST,
    bundle: true,
    splitting: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    external: ['effect', 'effect/*', '@effect/ui', '@effect/ui/*', 'vite'],
    chunkNames: 'chunk-[hash]',
    legalComments: 'none',
    banner: { js: '// Built from src/ by scripts/build.mjs: edit the TypeScript, never this.' },
    write: false,
    logLevel: 'silent',
  })
  return result.outputFiles.map((file) => ({ path: relative(DIST, file.path), text: file.text })).sort((a, b) => a.path.localeCompare(b.path))
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const files = await built()
  if (process.argv.includes('--check')) {
    const kept = readdirSync(DIST).sort()
    const stale = files.filter((file) => readFileSync(join(DIST, file.path), 'utf8') !== file.text).length
    if (stale > 0 || kept.join() !== files.map((file) => file.path).join()) {
      console.error('dist/ is not the build of src/: node scripts/build.mjs')
      process.exit(1)
    }
  } else {
    rmSync(DIST, { recursive: true, force: true })
    mkdirSync(DIST, { recursive: true })
    for (const file of files) writeFileSync(join(DIST, file.path), file.text)
    console.log(files.map((file) => `dist/${file.path} ${(file.text.length / 1024).toFixed(1)} kB`).join('\n'))
  }
}
