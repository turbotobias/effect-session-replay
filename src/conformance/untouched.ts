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
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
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

/** What the check is told: the product's package, and the commit a release's check pins. */
export const UntouchedOptions = Schema.Struct({
  /** The product's package that depends on `effect-session-replay` (Pace: `apps/web`). */
  package_dir: Schema.String,
  /** The commit a release's check pins: `EFFECT_SESSION_REPLAY_CANDIDATE` by default. */
  candidate: Schema.optional(Schema.String),
})
export type TUntouched = typeof UntouchedOptions.Type

const ManifestFile = Schema.Struct({
  version: Schema.String,
  files: Schema.Record(Schema.String, Schema.String),
})
const decode_manifest = Schema.decodeUnknownSync(Schema.fromJsonString(ManifestFile))

/** A file's JSON, whatever it holds: what a package.json is read as, before each part of it is. */
const decode_json = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown))

/** The core's pin in a package.json, when its dependencies name the core with a string. */
const decode_pin = Schema.decodeUnknownOption(
  Schema.Struct({ dependencies: Schema.Struct({ 'effect-session-replay': Schema.String }) }),
)

/** A block of a package.json that names packages: its names. Anything else names none. */
const decode_names = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown))

const read = (path: string): string => readFileSync(path, 'utf8')

/** sha256 of a file's bytes, as `MANIFEST.json` says them. */
export const hash_of = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex')

/** Every file under `dir`, as paths relative to `root`, in order; `skip` names folders not walked. */
export const files_under = (root: string, dir: string, skip: (name: string) => boolean = () => false): Array<string> => {
  const walk = (at: string): Array<string> =>
    readdirSync(at)
      .sort()
      .flatMap((name) => {
        const path = join(at, name)
        if (!statSync(path).isDirectory()) return [relative(root, path).split('\\').join('/')]
        return skip(name) ? [] : walk(path)
      })
  return existsSync(join(root, dir)) ? walk(join(root, dir)) : []
}

/** A folder a `.gitignore` names, as a path in the product's package: anchored to it, or any folder of that name. */
const IgnoredFolder = Schema.Struct({ anchored: Schema.Boolean, path: Schema.String })
type TIgnoredFolder = typeof IgnoredFolder.Type

/** The folder lines of the `.gitignore` in `dir`, as folders of the package at `package_dir`. */
const ignored_in = (dir: string, package_dir: string): Array<TIgnoredFolder> => {
  const file = join(dir, '.gitignore')
  if (!existsSync(file)) return []
  const prefix = relative(dir, package_dir).split('\\').join('/')
  return read(file)
    .split('\n')
    .flatMap((raw) => {
      const line = raw.trim()
      if (line === '' || line.startsWith('#') || line.startsWith('!') || !line.endsWith('/') || /[*?[\]]/.test(line))
        return []
      const body = line.replace(/^\/+|\/+$/g, '')
      const anchored = line.startsWith('/') || body.includes('/')
      if (!anchored || prefix === '') return [{ anchored, path: body }]
      return body.startsWith(`${prefix}/`) ? [{ anchored, path: body.slice(prefix.length + 1) }] : []
    })
}

/**
 * What git ignores of a product's package, as its `.gitignore` files (the package's own and each up
 * to its repository's) name folders: what it builds, never its own code. Keawloon's guest scripts
 * are bundled into `public/v/`, the core's code in them, and that is the pin at work, not a fork
 * (2026-12-05). Only folder lines (`name/`, `/path/to/`) are read; a pattern with a wildcard or a
 * `!` is left alone, so a folder is skipped only when it is named.
 */
export const ignored_by_git = (package_dir: string): ((path: string) => boolean) => {
  const up = (dir: string): Array<TIgnoredFolder> => [
    ...ignored_in(dir, package_dir),
    ...(existsSync(join(dir, '.git')) || dirname(dir) === dir ? [] : up(dirname(dir))),
  ]
  const rules = up(package_dir)
  return (path) =>
    rules.some((rule) =>
      rule.anchored ? path.startsWith(`${rule.path}/`) : path.split('/').slice(0, -1).includes(rule.path),
    )
}

/** The folder that holds the workspace: the nearest with `pnpm-workspace.yaml` or `.git`, else the package. */
const root_of = (package_dir: string): string => {
  const from = (at: string): string =>
    existsSync(join(at, 'pnpm-workspace.yaml')) || existsSync(join(at, '.git'))
      ? at
      : dirname(at) === at
        ? package_dir
        : from(dirname(at))
  return from(package_dir)
}

/** Keys of a package.json block that change what is installed: none may name the core. */
const CHANNELS: ReadonlyArray<string> = ['overrides', 'resolutions', 'patchedDependencies', 'packageExtensions']

/** Does this block name the core: an object with a key that says `effect-session-replay`. */
const names_core = <A>(block: A): boolean =>
  Option.exists(decode_names(block), (names) => Object.keys(names).some((key) => key.includes('effect-session-replay')))

/** A field of a JSON value, whatever the value is: nothing of what is not an object. */
const field = <A>(value: A, key: string) => (Predicate.isObject(value) ? value[key] : undefined)

/** Each way into the core a package.json opens, by its key. */
const channels_in = <A>(manifest: A): Array<string> => [
  ...CHANNELS.filter((key) => names_core(field(manifest, key))),
  ...CHANNELS.filter((key) => names_core(field(field(manifest, 'pnpm'), key))).map((key) => `pnpm.${key}`),
]

/** The top-level blocks of `pnpm-workspace.yaml` that name the core under a key that changes what is installed. */
const yaml_channels = (text: string): Array<string> =>
  text
    .split('\n')
    .reduce<readonly [string, Array<string>]>(
      ([block, said], line) => {
        const top = /^([A-Za-z][\w-]*):/.exec(line)
        if (Predicate.isNotNull(top)) return [top[1] ?? '', said]
        return CHANNELS.includes(block) && line.includes('effect-session-replay') && !said.includes(block)
          ? [block, [...said, block]]
          : [block, said]
      },
      ['', []],
    )[1]

/** What is wrong, one line each: none when the product holds the release as it was made. */
export const untouched_problems = (options: TUntouched): Array<string> => {
  const package_dir = options.package_dir
  const root = root_of(package_dir)
  const candidate = options.candidate ?? process.env['EFFECT_SESSION_REPLAY_CANDIDATE']
  const own = decode_json(read(join(package_dir, 'package.json')))

  // The pin.
  const pin = Option.map(decode_pin(own), (said) => said.dependencies['effect-session-replay'])
  const tagged = Option.flatMap(pin, (said) => Option.fromNullOr(PIN.exec(said)))
  const as_candidate = Option.flatMap(pin, (said) => Option.fromNullOr(CANDIDATE.exec(said)))
  const version = Option.flatMap(tagged, (match) => Option.fromUndefinedOr(match[1]))
  const pinned = Option.isSome(tagged) || Option.exists(as_candidate, (match) => match[1] === candidate)
  const pin_problems = pinned
    ? []
    : [
        `the pin is ${Option.match(pin, { onNone: () => 'missing', onSome: (said) => `"${said}"` })}: a product pins a release, "github:turbotobias/effect-session-replay#v<x.y.z>"`,
      ]

  // No other way in.
  const manifests = [join(package_dir, 'package.json'), join(root, 'package.json')].filter(
    (path, i, all) => all.indexOf(path) === i && existsSync(path),
  )
  const channel_problems = manifests.flatMap((path) =>
    channels_in(decode_json(read(path))).map(
      (channel) =>
        `${relative(root, path) || 'package.json'} changes the core through "${channel}": a product changes the core only through its seams`,
    ),
  )
  const workspace = join(root, 'pnpm-workspace.yaml')
  const workspace_problems = existsSync(workspace)
    ? yaml_channels(read(workspace)).map(
        (channel) => `pnpm-workspace.yaml changes the core through "${channel}": a product changes the core only through its seams`,
      )
    : []
  const patch_problems = files_under(root, 'patches')
    .filter((path) => path.includes('effect-session-replay'))
    .map((patch) => `${patch} patches the core: a fix goes into the core, then the product moves its pin`)

  // The installed copy.
  const installed_problems = ((): Array<string> => {
    const installed = join(package_dir, 'node_modules', 'effect-session-replay')
    if (!existsSync(installed)) return ['effect-session-replay is not installed: run the install']
    const at = realpathSync(installed)
    if (!existsSync(join(at, MANIFEST)))
      return [`the installed core has no ${MANIFEST}: it is older than v0.1.1, or not a release`]
    const manifest = decode_manifest(read(join(at, MANIFEST)))
    const listed = Object.keys(manifest.files)
    return [
      ...Option.match(version, {
        onNone: () => [],
        onSome: (pinned) =>
          manifest.version === pinned ? [] : [`the pin says v${pinned}, the installed core is v${manifest.version}: run the install`],
      }),
      ...Object.entries(manifest.files).flatMap(([path, hash]) =>
        !existsSync(join(at, path))
          ? [`the installed core lost ${path}`]
          : hash_of(join(at, path)) !== hash
            ? [`the installed core's ${path} was edited`]
            : [],
      ),
      ...MANIFEST_ROOTS.flatMap((dir) => files_under(at, dir))
        .filter((path) => !listed.includes(path))
        .map((path) => `the installed core has ${path}, which its release does not`),
    ]
  })()

  // No fork: in the product's own code, not in what it builds (what git ignores).
  const built = ignored_by_git(package_dir)
  const fork_problems = files_under(package_dir, '.', (name) => NOT_OURS.includes(name) || name.startsWith('.'))
    .filter((path) => CODE.test(path) && !built(path) && FORK.test(read(join(package_dir, path))))
    .map((path) => `${path} declares a service of the core's: a copy of the core is a fork; use the pin and its seams`)

  return [
    ...pin_problems,
    ...channel_problems,
    ...workspace_problems,
    ...patch_problems,
    ...installed_problems,
    ...fork_problems,
  ]
}

/** The same, as an Effect: a file that cannot be read is a failure, not a pass. */
export const untouched = Effect.fn('Conformance.untouched')(function* (options: TUntouched) {
  return yield* Effect.try({
    try: () => untouched_problems(options),
    catch: (cause) => new ErrorUntouched({ reason: String(cause) }),
  })
})
