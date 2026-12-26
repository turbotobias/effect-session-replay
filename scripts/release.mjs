#!/usr/bin/env node
/**
 * Make a release, only if every product stays green on it:
 *
 *   node scripts/release.mjs <x.y.z> [--only <product>] [--keep] [--branch <product>=<branch>]
 *
 * 1. refuses unless the core is on `main`, clean, level with origin, and CHANGES.md has a
 *    `## v<x.y.z>` section above every older one;
 * 2. sets package.json's version and the pin in every guide, writes MANIFEST.json (the hash of every file a product runs:
 *    what `effect-session-replay/untouched` compares an installed copy with) and commits them as the
 *    release's commit;
 * 3. the core's own types and tests;
 * 4. pushes that commit as the branch `release-candidate`, never main, so no product can pin it
 *    by accident (a product pins only tags), then for every product in products.json: a scratch
 *    worktree of its own branch, the pin moved to the candidate's commit (`adopt.mjs --ref`), its
 *    install, its tests (the conformance among them) and the untouched check;
 *    One that `stays` on an older release is not checked: none of this reaches it.
 * 5. only when every product is green: main moves to the release's commit, the tag `v<x.y.z>`
 *    is made and pushed. A red product leaves no tag, main where it was and the release's commit
 *    on the candidate branch: fix the core, or the product's seam first, and run it again.
 *
 * `--only` checks one product and makes no tag (a look before a release); `--keep` leaves the
 * scratch worktrees under `~/Library/Caches/effect-session-replay/release` to read (outside the core: inside it, a
 * product's tools found the core's own, and Setyang's lint ran on our oxlint). `--branch` checks a product on another of its
 * branches than products.json's: a product that joins with this release, on the branch that moves
 * it onto the core, since its main has no core to move yet (Keawloon, v0.2.0). Then `pins check`
 * (~/.local/bin/pins) moves every product onto the tag with the same `adopt.mjs` run, and lands
 * each move once that product's own checks pass; its own test keeps it honest after. Exit 0 released, 1 not.
 */
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { files_under, hash_of, MANIFEST, MANIFEST_ROOTS } from '../src/conformance/untouched.ts'

const CORE = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SCRATCH = join(homedir(), 'Library', 'Caches', 'effect-session-replay', 'release')
const CANDIDATE_BRANCH = 'release-candidate'
/** The guides that name the tag to install: `test/readme.test.ts` holds each to this version. */
const PINNED = ['README.md', 'docs/setup.md', 'docs/effect.md']

const args = process.argv.slice(2)
const value_of = (flag) => {
  const at = args.indexOf(flag)
  return at === -1 ? undefined : args[at + 1]
}
const only = value_of('--only')
const keep = args.includes('--keep')
const branches = Object.fromEntries(
  args.flatMap((arg, i) => (args[i - 1] === '--branch' ? [arg.split('=')] : [])).filter((pair) => pair.length === 2),
)
const version = args.find((arg, i) => !arg.startsWith('--') && !['--only', '--branch'].includes(args[i - 1]))
const say = (line) => process.stdout.write(`${line}\n`)
const fail = (line) => {
  process.stderr.write(`release: ${line}\n`)
  process.exit(1)
}
const sh = (command, cwd = CORE, env = process.env) =>
  execSync(command, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const loud = (command, cwd = CORE, env = process.env) => {
  say(`\n$ ${command}   (${cwd})`)
  execSync(command, { cwd, env, stdio: 'inherit' })
}
const older = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

if (version === undefined || !/^\d+\.\d+\.\d+$/.test(version)) fail('usage: release.mjs <x.y.z> [--only <product>] [--keep]')

// 1. Where the core stands.
sh('git fetch -q origin')
if (sh('git rev-parse --abbrev-ref HEAD') !== 'main') fail('the core is not on main')
if (sh('git status --porcelain') !== '') fail('the core has uncommitted changes: commit them first')
if (sh('git rev-parse HEAD') !== sh('git rev-parse origin/main')) fail('main is not level with origin/main: push or pull first')
const tags = sh('git tag --list "v*"').split('\n').filter(Boolean).map((tag) => tag.slice(1))
if (tags.includes(version)) fail(`v${version} is already tagged`)
const newest = tags.sort(older).at(-1)
if (newest !== undefined && older(version, newest) <= 0) fail(`v${version} is not newer than v${newest}`)
const changes = readFileSync(join(CORE, 'CHANGES.md'), 'utf8')
const said = [...changes.matchAll(/^## v(\d+\.\d+\.\d+)/gm)].map((match) => match[1])
if (said[0] !== version) fail(`CHANGES.md's first section is v${said[0] ?? 'nothing'}: write v${version}'s, what a product must do, first`)

const products = JSON.parse(readFileSync(join(CORE, 'products.json'), 'utf8'))
  .products.filter((product) => (only === undefined ? product.stays === undefined : product.name === only))
  .map((product) => ({ ...product, branch: branches[product.name] ?? product.branch }))
if (only !== undefined && products.length === 0) fail(`products.json names no "${only}"`)
for (const name of Object.keys(branches))
  if (!products.some((product) => product.name === name)) fail(`--branch names "${name}", which products.json does not`)

// 2. The release's commit: its version and its manifest.
const pkg_path = join(CORE, 'package.json')
const pkg = JSON.parse(readFileSync(pkg_path, 'utf8'))
pkg.version = version
writeFileSync(pkg_path, `${JSON.stringify(pkg, null, 2)}\n`)
for (const guide of PINNED) {
  const text = readFileSync(join(CORE, guide), 'utf8')
  writeFileSync(join(CORE, guide), text.replaceAll(/(effect-session-replay[#/]v)\d+\.\d+\.\d+/g, `$1${version}`))
}
const files = Object.fromEntries(
  MANIFEST_ROOTS.flatMap((dir) => files_under(CORE, dir)).map((path) => [path, hash_of(join(CORE, path))]),
)
writeFileSync(join(CORE, MANIFEST), `${JSON.stringify({ version, files }, null, 2)}\n`)

// 3. The core's own checks.
try {
  // A release may bring new dev dependencies: the lockfile's, as it is.
  loud('pnpm install --frozen-lockfile')
  loud('pnpm run check')
  loud('pnpm test')
} catch {
  sh(`git checkout -- package.json ${PINNED.join(' ')}`)
  if (sh(`git ls-files ${MANIFEST}`) === '') sh(`command trash ${MANIFEST}`)
  else sh(`git checkout -- ${MANIFEST}`)
  fail('the core\'s own checks failed: nothing is committed')
}
if (sh('git status --porcelain') !== '') {
  sh(`git add package.json ${PINNED.join(' ')} ${MANIFEST}`)
  sh(`git commit -q -m "release: v${version}"`)
}
const commit = sh('git rev-parse HEAD')

// 4. Every product, on the candidate.
sh(`git push -q --force origin HEAD:refs/heads/${CANDIDATE_BRANCH}`)
mkdirSync(SCRATCH, { recursive: true })
const results = []
for (const product of products) {
  const checkout = product.checkout.replace(/^~/, homedir())
  const scratch = join(SCRATCH, product.name)
  say(`\n── ${product.name}: ${product.repo} ${product.branch}, on ${commit.slice(0, 7)}`)
  let ok = false
  try {
    sh(`git fetch -q origin ${product.branch}`, checkout)
    if (existsSync(scratch)) sh(`command trash "${scratch}"`)
    sh('git worktree prune', checkout)
    sh(`git worktree add -q --detach "${scratch}" origin/${product.branch}`, checkout)
    const env = { ...process.env, EFFECT_SESSION_REPLAY_CANDIDATE: commit }
    loud(`node "${join(CORE, 'scripts', 'adopt.mjs')}" --ref ${commit} . --test "${product.test.replaceAll('"', '\\"')}"`, scratch, env)
    ok = true
  } catch {
    ok = false
  }
  results.push({ name: product.name, ok, scratch })
  if (!keep && existsSync(scratch)) {
    sh(`command trash "${scratch}"`)
    sh('git worktree prune', checkout)
  }
}

say('\n── every product on the candidate')
for (const result of results) say(`${result.ok ? '✓' : '✗'} ${result.name}${result.ok || !keep ? '' : `  (left at ${result.scratch})`}`)
if (results.some((result) => !result.ok)) {
  say(`\nNo release: v${version}'s commit ${commit.slice(0, 7)} stays on ${CANDIDATE_BRANCH}; main and the tags are as they were.`)
  sh('git reset -q --hard origin/main')
  process.exit(1)
}
if (only !== undefined) {
  say(`\n${only} is green on ${commit.slice(0, 7)}. --only makes no tag.`)
  sh('git reset -q --hard origin/main')
  process.exit(0)
}

// 5. Released.
sh('git push -q origin HEAD:main')
sh(`git tag -a v${version} -m "effect-session-replay v${version}: every product green on it (${results.map((r) => r.name).join(', ')})"`)
sh(`git push -q origin v${version}`)
say(`\nReleased v${version} (${commit.slice(0, 7)}). Every product onto it, by pins:`)
try {
  loud('pins check')
} catch {
  say('pins did not queue them all (not on this machine, or a product unread): move those by hand:')
  for (const product of products) say(`  ${product.name}: node ../effect-session-replay/scripts/adopt.mjs ${version} . --test "${product.test}"`)
}
