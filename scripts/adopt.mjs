#!/usr/bin/env node
/**
 * Move a product onto another version of the core:
 *
 *   node ../effect-session-replay/scripts/adopt.mjs <version> [product dir] [--test "<command>"]
 *   node ../effect-session-replay/scripts/adopt.mjs --ref <commit> [product dir] [--test "<command>"]
 *
 * `--ref` pins a release candidate's commit, for `release.mjs`'s check in a scratch worktree only:
 * a product's own test refuses any pin but a tag (`effect-session-replay/untouched`).
 *
 * 1. finds the package.json under the product dir that depends on `effect-session-replay` (the dir's own,
 *    or one of its workspace's packages) and moves its pin to `github:turbotobias/effect-session-replay#v<version>`;
 * 2. refuses unless that package is on the core's `effect` exactly, and on its `@effect/ui`
 *    exactly when it uses it (its own version, or its workspace catalog's when it says
 *    `catalog:`): the core's peers are exact, `@effect/ui` optional (a product that records the
 *    DOM or marks has none). From v0.6.0 the DOM format needs nothing but `effect`;
 * 3. prints CHANGES.md from the product's version up to the new one — what to read before moving;
 * 4. installs (where the package keeps its lockfile: the workspace's root, or a package that stands
 *    alone), and runs the product's conformance test: `--test` names the command, or the test
 *    file under the package's `test/` that imports `effect-session-replay/conformance` is run with vitest;
 * 5. checks the installed core is the release's, untouched (`verify.mjs`).
 *
 * It reads and writes package.json and nothing else of the product's; the install writes its
 * lockfile. Exit 1 when a peer differs or the conformance run fails.
 */
import { execSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const CORE = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const value_of = (flag) => {
  const at = args.indexOf(flag)
  return at === -1 ? undefined : args[at + 1]
}
const test = value_of('--test')
const ref = value_of('--ref')
const positional = args.filter((arg, i) => !arg.startsWith('--') && !['--test', '--ref'].includes(args[i - 1]))
const say = (line) => process.stdout.write(`${line}\n`)
const fail = (line) => {
  process.stderr.write(`adopt: ${line}\n`)
  process.exit(1)
}

if (ref !== undefined && !/^[0-9a-f]{40}$/.test(ref)) fail('--ref takes a whole commit id')
const [version, dir = '.'] =
  ref === undefined ? positional : [JSON.parse(readFileSync(join(CORE, 'package.json'), 'utf8')).version, positional[0] ?? '.']
if (version === undefined || !/^\d+\.\d+\.\d+$/.test(version))
  fail('usage: adopt.mjs <x.y.z> [product dir] [--test "<command>"], or --ref <commit> [product dir]')
const PIN = ref === undefined ? `github:turbotobias/effect-session-replay#v${version}` : `github:turbotobias/effect-session-replay#${ref}`

const read_json = (path) => JSON.parse(readFileSync(path, 'utf8'))
const product = resolve(dir)

/** The product's package.json that pins the core: the dir's own, or a workspace package's. */
const pinned_in = () => {
  const candidates = [join(product, 'package.json')]
  for (const group of ['apps', 'libs', 'packages'])
    if (existsSync(join(product, group)))
      for (const name of readdirSync(join(product, group))) candidates.push(join(product, group, name, 'package.json'))
  return candidates.find((path) => existsSync(path) && read_json(path).dependencies?.['effect-session-replay'] !== undefined)
}

const manifest = pinned_in()
if (manifest === undefined)
  fail(
    existsSync(join(product, 'package.json')) && readFileSync(join(product, 'package.json'), 'utf8').includes('"replay-core"')
      ? 'this product still pins the core by its old name, replay-core: rename the dependency, its imports and its test first (CHANGES.md, v0.8.0)'
      : `nothing under ${product} depends on effect-session-replay`,
  )
const pkg = read_json(manifest)
const before = /#v(\d+\.\d+\.\d+)$/.exec(pkg.dependencies['effect-session-replay'])?.[1] ?? '0.0.0'

/** What the workspace's catalog says of a dependency, for a package that says `catalog:`. */
const catalog_of = (name) => {
  let at_dir = dirname(manifest)
  while (true) {
    const file = join(at_dir, 'pnpm-workspace.yaml')
    if (existsSync(file)) {
      const line = readFileSync(file, 'utf8')
        .split('\n')
        .find((each) => each.replace(/['"]/g, '').trim().startsWith(`${name}:`))
      return line?.split(/:\s+/).slice(1).join(': ').replace(/['"]/g, '').trim()
    }
    if (dirname(at_dir) === at_dir) return undefined
    at_dir = dirname(at_dir)
  }
}
const version_of = (name) => {
  const said = pkg.dependencies?.[name] ?? pkg.devDependencies?.[name]
  return said === 'catalog:' ? catalog_of(name) : said
}

// The core's peers, exactly: what the core is checked and tested on (its own dev dependency, from v0.7.0, when the
// peer is a range others may install it within). An optional one only when used; `vite` is the plugin's, a range.
const core = read_json(join(CORE, 'package.json'))
const optional = core.peerDependenciesMeta ?? {}
const differ = Object.keys(core.peerDependencies).filter((name) => name !== 'vite').flatMap((name) => {
  const wants = core.devDependencies[name] ?? core.peerDependencies[name]
  const has = version_of(name)
  if (has === undefined && optional[name]?.optional === true) return []
  return has === wants ? [] : [`${name}: the core is on ${wants}, ${relative(product, manifest)} on ${has ?? 'nothing'}`]
})
if (differ.length > 0) fail(`move these first, then adopt:\n  ${differ.join('\n  ')}`)

// What changed between the two versions, newest first, as CHANGES.md says it.
const older = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}
const sections = readFileSync(join(CORE, 'CHANGES.md'), 'utf8').split(/^(?=## )/m)
const read = sections.filter((section) => {
  const said = /^## v(\d+\.\d+\.\d+)/.exec(section)?.[1]
  return said !== undefined && older(said, before) > 0 && older(said, version) <= 0
})
say(`effect-session-replay ${before} → ${version} in ${relative(product, manifest) || 'package.json'}\n`)
say(read.length === 0 ? '(CHANGES.md says nothing between them)\n' : read.join('\n'))

pkg.dependencies['effect-session-replay'] = PIN
writeFileSync(manifest, `${JSON.stringify(pkg, null, 2)}\n`)

const run = (command, cwd) => {
  say(`\n$ ${command}`)
  execSync(command, { cwd, stdio: 'inherit' })
}
const conformance_file = () => {
  const tests = join(dirname(manifest), 'test')
  if (!existsSync(tests)) return undefined
  const file = readdirSync(tests).find((name) => name.endsWith('.test.ts') && readFileSync(join(tests, name), 'utf8').includes('effect-session-replay/conformance'))
  return file === undefined ? undefined : join('test', file)
}
/** Where the package's install runs: the nearest folder up from it, within the product, with a lockfile. */
const install_dir = () => {
  let at_dir = dirname(manifest)
  while (true) {
    if (existsSync(join(at_dir, 'pnpm-lock.yaml'))) return at_dir
    if (at_dir === product || dirname(at_dir) === at_dir) return product
    at_dir = dirname(at_dir)
  }
}
try {
  run('pnpm install', install_dir())
  const file = conformance_file()
  if (test !== undefined) run(test, product)
  else if (file !== undefined) run(`npx vitest run ${file}`, dirname(manifest))
  else fail('no test imports effect-session-replay/conformance: a product runs it against its seams (DESIGN.md, "Conformance")')
  run(`node "${join(CORE, 'scripts', 'verify.mjs')}" "${dirname(manifest)}"`, product)
} catch {
  fail('the install or the conformance run failed: the pin is moved, nothing else is; read the output above')
}
say(ref !== undefined ? `\nGreen on ${ref.slice(0, 7)}.` : `\nOn v${version}. Commit package.json and the lockfile with what CHANGES.md asked of you.`)
