/**
 * The pinned core, untouched: what every product's own test asserts beside
 * its conformance, so that a product customises the core only through its
 * seams, and a fix reaches every product only through a release.
 *
 * Node only (it reads the product's files): its own subpath,
 * `effect-session-replay/untouched`, never imported by anything a browser loads.
 *
 * It says what it found wrong, one line each; a product's test asserts none:
 *
 * - **the pin** is a tag, `github:turbotobias/effect-session-replay#v<x.y.z>`: not a
 *   branch, a commit, a fork or a folder. A release's own check
 *   (`scripts/release.mjs`) pins the candidate's commit and says so in
 *   `EFFECT_SESSION_REPLAY_CANDIDATE`, the one other pin allowed;
 * - **no other way in**: no patch, override or resolution names the core, in
 *   the package, the workspace root or `pnpm-workspace.yaml`, and no file
 *   under `patches/` is the core's;
 * - **the installed copy** is the release's, byte for byte: every file
 *   `MANIFEST.json` lists has its hash, and nothing is added beside them;
 * - **no fork**: no file of the product's declares one of the core's services
 *   (`…)('effect-session-replay/…'`), which only a copy of the core would; what the
 *   product builds into a folder git ignores is the pin bundled, not a copy.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'

/** The release's own list of its files and their hashes, written by `scripts/release.mjs`. */
export const MANIFEST = 'MANIFEST.json'

/** What `MANIFEST.json` lists: what products run. */
export const MANIFEST_ROOTS = ['src', 'dist'] as const

/** The one pin a product may hold. */
export const PIN = /^github:turbotobias\/effect-session-replay#v(\d+\.\d+\.\d+)$/

/** A release candidate's pin, in a release's own check only. */
const CANDIDATE = /^github:turbotobias\/effect-session-replay#([0-9a-f]{40})$/

/** A core service's key, as only the core declares one: `Context.Service<…>()('effect-session-replay/…')`. */
const FORK = /\)\(\s*['"`]effect-session-replay\//

/** Folders of a product that are not its own code. */
const NOT_OURS: ReadonlyArray<string> = ['node_modules', 'dist', 'coverage', 'build', 'out']

const CODE = /\.(?:[cm]?[jt]sx?)$/

export class ErrorUntouched extends Schema.TaggedError<ErrorUntouched>()('ErrorUntouched', {
  reason: Schema.String,
}) {}

export interface TUntouched {
  /** The product's package that depends on `effect-session-replay` (Pace: `apps/web`). */
  readonly package_dir: string
  /** The commit a release's check pins: `EFFECT_SESSION_REPLAY_CANDIDATE` by default. */
  readonly candidate?: string | undefined
}

const ManifestFile = Schema.Struct({
  version: Schema.String,
  files: Schema.Record(Schema.String, Schema.String),
})
const decode_manifest = Schema.decodeUnknownSync(Schema.fromJsonString(ManifestFile))

const read = (path: string): string => readFileSync(path, 'utf8')

/** sha256 of a file's bytes, as `MANIFEST.json` says them. */
export const hash_of = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex')

/** Every file under `dir`, as paths relative to `root`, in order; `skip` names folders not walked. */
export const files_under = (root: string, dir: string, skip: (name: string) => boolean = () => false): Array<string> => {
  const found: Array<string> = []
  const walk = (at: string): void => {
    for (const name of readdirSync(at).sort()) {
      const path = join(at, name)
      if (statSync(path).isDirectory()) {
        if (!skip(name)) walk(path)
      } else found.push(relative(root, path).split('\\').join('/'))
    }
  }
  if (existsSync(join(root, dir))) walk(join(root, dir))
  return found
}

/**
 * What git ignores of a product's package, as its `.gitignore` files (the package's own and each up
 * to its repository's) name folders: what it builds, never its own code. Keawloon's guest scripts
 * are bundled into `public/v/`, the core's code in them, and that is the pin at work, not a fork
 * (2026-12-05). Only folder lines (`name/`, `/path/to/`) are read; a pattern with a wildcard or a
 * `!` is left alone, so a folder is skipped only when it is named.
 */
export const ignored_by_git = (package_dir: string): ((path: string) => boolean) => {
  const rules: Array<{ readonly anchored: boolean; readonly path: string }> = []
  let dir = package_dir
  while (true) {
    const file = join(dir, '.gitignore')
    const prefix = relative(dir, package_dir).split('\\').join('/')
    if (existsSync(file))
      for (const raw of read(file).split('\n')) {
        const line = raw.trim()
        if (line === '' || line.startsWith('#') || line.startsWith('!') || !line.endsWith('/') || /[*?[\]]/.test(line))
          continue
        const body = line.replace(/^\/+|\/+$/g, '')
        const anchored = line.startsWith('/') || body.includes('/')
        if (!anchored) rules.push({ anchored, path: body })
        else if (prefix === '') rules.push({ anchored, path: body })
        else if (body.startsWith(`${prefix}/`)) rules.push({ anchored, path: body.slice(prefix.length + 1) })
      }
    if (existsSync(join(dir, '.git')) || dirname(dir) === dir) break
    dir = dirname(dir)
  }
  return (path) =>
    rules.some((rule) =>
      rule.anchored ? path.startsWith(`${rule.path}/`) : path.split('/').slice(0, -1).includes(rule.path),
    )
}

/** The folder that holds the workspace: the nearest with `pnpm-workspace.yaml` or `.git`, else the package. */
const root_of = (package_dir: string): string => {
  let at = package_dir
  while (true) {
    if (existsSync(join(at, 'pnpm-workspace.yaml')) || existsSync(join(at, '.git'))) return at
    if (dirname(at) === at) return package_dir
    at = dirname(at)
  }
}

/** Keys of a package.json block that change what is installed: none may name the core. */
const CHANNELS: ReadonlyArray<string> = ['overrides', 'resolutions', 'patchedDependencies', 'packageExtensions']

const names_core = (block: unknown): boolean =>
  typeof block === 'object' &&
  block !== null &&
  Object.keys(block).some((key) => key.includes('effect-session-replay'))

const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined

/** Each way into the core a package.json opens, by its key. */
const channels_in = (manifest: unknown): Array<string> => [
  ...CHANNELS.filter((key) => names_core(field(manifest, key))),
  ...CHANNELS.filter((key) => names_core(field(field(manifest, 'pnpm'), key))).map((key) => `pnpm.${key}`),
]

/** The top-level blocks of `pnpm-workspace.yaml` that name the core under a key that changes what is installed. */
const yaml_channels = (text: string): Array<string> => {
  const said: Array<string> = []
  let block = ''
  for (const line of text.split('\n')) {
    const top = /^([A-Za-z][\w-]*):/.exec(line)
    if (top !== null) block = top[1] ?? ''
    else if (CHANNELS.includes(block) && line.includes('effect-session-replay') && !said.includes(block)) said.push(block)
  }
  return said
}

/** What is wrong, one line each: none when the product holds the release as it was made. */
export const untouched_problems = (options: TUntouched): Array<string> => {
  const problems: Array<string> = []
  const package_dir = options.package_dir
  const root = root_of(package_dir)
  const candidate = options.candidate ?? process.env['EFFECT_SESSION_REPLAY_CANDIDATE']
  const own: unknown = JSON.parse(read(join(package_dir, 'package.json')))

  // The pin.
  const pin = field(field(own, 'dependencies'), 'effect-session-replay')
  const tagged = typeof pin === 'string' ? PIN.exec(pin) : null
  const as_candidate = typeof pin === 'string' ? CANDIDATE.exec(pin) : null
  const version = tagged?.[1]
  if (tagged === null && !(as_candidate !== null && as_candidate[1] === candidate))
    problems.push(
      `the pin is ${typeof pin === 'string' ? `"${pin}"` : 'missing'}: a product pins a release, "github:turbotobias/effect-session-replay#v<x.y.z>"`,
    )

  // No other way in.
  const manifests = [join(package_dir, 'package.json'), join(root, 'package.json')].filter(
    (path, i, all) => all.indexOf(path) === i && existsSync(path),
  )
  for (const path of manifests) {
    const said: unknown = JSON.parse(read(path))
    for (const channel of channels_in(said))
      problems.push(`${relative(root, path) || 'package.json'} changes the core through "${channel}": a product changes the core only through its seams`)
  }
  const workspace = join(root, 'pnpm-workspace.yaml')
  if (existsSync(workspace))
    for (const channel of yaml_channels(read(workspace)))
      problems.push(`pnpm-workspace.yaml changes the core through "${channel}": a product changes the core only through its seams`)
  for (const patch of files_under(root, 'patches').filter((path) => path.includes('effect-session-replay')))
    problems.push(`${patch} patches the core: a fix goes into the core, then the product moves its pin`)

  // The installed copy.
  const installed = join(package_dir, 'node_modules', 'effect-session-replay')
  if (!existsSync(installed)) problems.push('effect-session-replay is not installed: run the install')
  else {
    const at = realpathSync(installed)
    if (!existsSync(join(at, MANIFEST)))
      problems.push(`the installed core has no ${MANIFEST}: it is older than v0.1.1, or not a release`)
    else {
      const manifest = decode_manifest(read(join(at, MANIFEST)))
      if (version !== undefined && manifest.version !== version)
        problems.push(`the pin says v${version}, the installed core is v${manifest.version}: run the install`)
      const listed = Object.keys(manifest.files)
      for (const [path, hash] of Object.entries(manifest.files))
        if (!existsSync(join(at, path))) problems.push(`the installed core lost ${path}`)
        else if (hash_of(join(at, path)) !== hash) problems.push(`the installed core's ${path} was edited`)
      for (const path of MANIFEST_ROOTS.flatMap((dir) => files_under(at, dir)))
        if (!listed.includes(path)) problems.push(`the installed core has ${path}, which its release does not`)
    }
  }

  // No fork: in the product's own code, not in what it builds (what git ignores).
  const built = ignored_by_git(package_dir)
  for (const path of files_under(package_dir, '.', (name) => NOT_OURS.includes(name) || name.startsWith('.')))
    if (CODE.test(path) && !built(path) && FORK.test(read(join(package_dir, path))))
      problems.push(`${path} declares a service of the core's: a copy of the core is a fork; use the pin and its seams`)

  return problems
}

/** The same, as an Effect: a file that cannot be read is a failure, not a pass. */
export const untouched = Effect.fn('Conformance.untouched')(function* (options: TUntouched) {
  return yield* Effect.try({
    try: () => untouched_problems(options),
    catch: (cause) => new ErrorUntouched({ reason: String(cause) }),
  })
})
