#!/usr/bin/env node
/**
 * The live demo (`demo/`): an app on the left, its replay on the right as it happens, every part
 * the library's own and all of it in the visitor's page, the server too (`demo/server.ts`).
 *
 *   node scripts/demo.mjs            build it into .demo/
 *   node scripts/demo.mjs --serve    build, and serve it at http://localhost:5299/effect-session-replay/
 *   node scripts/demo.mjs --publish  build, and push it to the gh-pages branch (GitHub Pages)
 */
import { execSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { build } from 'esbuild'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, '.demo')
const BASE = '/effect-session-replay'

rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
// Effect's API documentation pages, 7 MB: split off as chunks although nothing here asks for them
const UNUSED = ['*/httpApiScalar.js', '*/httpApiSwagger.js']
const common = { bundle: true, minify: true, target: 'es2022', logLevel: 'warning', legalComments: 'none' }
await build({ ...common, entryPoints: [join(ROOT, 'demo', 'index.ts'), join(ROOT, 'demo', 'app.ts')], outdir: OUT, format: 'esm', splitting: true, chunkNames: 'chunk-[hash]', platform: 'browser', external: UNUSED })
for (const page of ['index.html', 'app.html']) copyFileSync(join(ROOT, 'demo', page), join(OUT, page))
writeFileSync(join(OUT, '.nojekyll'), '')
process.stdout.write(`built ${OUT}\n`)

if (process.argv.includes('--serve')) {
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript' }
  createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url ?? '/', 'http://x').pathname)
    if (!path.startsWith(`${BASE}/`)) return void response.writeHead(302, { location: `${BASE}/` }).end()
    const file = join(OUT, path.slice(BASE.length + 1) || 'index.html')
    if (!file.startsWith(OUT) || !existsSync(file)) return void response.writeHead(404).end('Not found')
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file))
  }).listen(5299, '127.0.0.1', () => process.stdout.write(`http://localhost:5299${BASE}/\n`))
}

if (process.argv.includes('--publish')) {
  const pages = join(ROOT, '.release', 'gh-pages')
  const sh = (command, cwd = ROOT) => execSync(command, { cwd, stdio: 'inherit' })
  rmSync(pages, { recursive: true, force: true })
  sh('git worktree prune')
  const remote = execSync('git ls-remote --heads origin gh-pages', { cwd: ROOT, encoding: 'utf8' }).trim()
  if (remote === '') sh(`git worktree add --orphan -b gh-pages "${pages}"`)
  else {
    sh('git fetch -q origin gh-pages')
    sh(`git worktree add -B gh-pages "${pages}" origin/gh-pages`)
  }
  sh('git rm -rq --ignore-unmatch .', pages)
  cpSync(OUT, pages, { recursive: true })
  const commit = execSync('git rev-parse --short HEAD', { cwd: ROOT, encoding: 'utf8' }).trim()
  sh('git add -A', pages)
  sh(`git commit -qm "The demo, built from ${commit}" --allow-empty`, pages)
  sh('git push -q origin gh-pages', pages)
  sh(`git worktree remove --force "${pages}"`)
  process.stdout.write('published to gh-pages\n')
}
