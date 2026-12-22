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
// @effect-diagnostics-next-line nodeBuiltinImport:off `scripts/release.mjs` hashes synchronously; `effect/crypto` digests only asynchronously
import { createHash } from 'node:crypto'
// @effect-diagnostics-next-line nodeBuiltinImport:off `scripts/release.mjs` walks synchronously, with no `FileSystem` to give it
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
// @effect-diagnostics-next-line nodeBuiltinImport:off the same walk's paths
import { dirname, join, relative } from 'node:path'

import * as Arr from 'effect/Array'
import * as Config from 'effect/Config'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Order from 'effect/Order'
import * as Predicate from 'effect/Predicate'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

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

/** The core's name, in a pin, a patch or a key that changes what is installed. */
const CORE = 'effect-session-replay'

/** A file of the product's, or of the installed core's, that could not be read or is not what it should be: `path`, and why. */
export class ErrorUntouched extends Schema.TaggedError<ErrorUntouched, { readonly brand: unique symbol }>()(
  'ErrorUntouched',
  { path: Schema.String, reason: Schema.String },
) {
  override get message() {
    return `${this.path}: ${this.reason}`
  }
}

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

/** What reading the product's files at `path` finds: what it throws is a failure that names the path. */
const found = <A>(path: string, look: () => A) =>
  Effect.try({ try: look, catch: (cause) => ErrorUntouched.make({ path, reason: String(cause) }) })

const read = (path: string): string => readFileSync(path, 'utf8')

/** A JSON file, decoded by `schema`: one that is not that is a failure that names it. */
const read_as = <A>(schema: Schema.Codec<A, string>) => {
  const decode = Schema.decodeEffect(schema)
  return Effect.fnUntraced(function* (path: string) {
    const text = yield* found(path, () => read(path))
    return yield* Effect.mapError(decode(text), (error) => ErrorUntouched.make({ path, reason: String(error) }))
  })
}

const read_manifest = read_as(Schema.fromJsonString(ManifestFile))

/** A package.json, whatever it holds: each part of it is read after. */
const read_package = read_as(Schema.fromJsonString(Schema.Unknown))

/** The core's pin in a package.json, when its dependencies name the core with a string. */
const decode_pin = Schema.decodeUnknownOption(
  Schema.Struct({ dependencies: Schema.Struct({ 'effect-session-replay': Schema.String }) }),
)

/** A block of a package.json that names packages: its names. Anything else names none. */
const decode_names = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown))

/** sha256 of a file's bytes, as `MANIFEST.json` says them. */
export const hash_of = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex')

/** A path as `MANIFEST.json` and git write it, whatever the system's own separator. */
const slashed = Str.replaceAll('\\', '/')

/** Every file under `dir`, as paths relative to `root`, in order; `skip` names folders not walked. */
export const files_under = (root: string, dir: string, skip: (name: string) => boolean = () => false): Array<string> => {
  const walk = (at: string): Array<string> =>
    Arr.flatMap(Arr.sort(Order.String)(readdirSync(at)), (name) => {
      const path = join(at, name)
      if (!statSync(path).isDirectory()) return [slashed(relative(root, path))]
      return skip(name) ? [] : walk(path)
    })
  const from = join(root, dir)
  return existsSync(from) ? walk(from) : []
}

/** A folder a `.gitignore` names, as a path in the product's package: anchored to it, or any folder of that name. */
const IgnoredFolder = Schema.Struct({ anchored: Schema.Boolean, path: Schema.String })
type TIgnoredFolder = typeof IgnoredFolder.Type

/** The folder lines of the `.gitignore` in `dir`, as folders of the package at `package_dir`. */
const ignored_in = (dir: string, package_dir: string): Array<TIgnoredFolder> => {
  const file = join(dir, '.gitignore')
  if (!existsSync(file)) return []
  const prefix = slashed(relative(dir, package_dir))
  return Arr.flatMap(Str.split(read(file), '\n'), (raw) => {
    const line = Str.trim(raw)
    // A blank line, a comment, a `!`, a file or a pattern names no folder.
    if (/^[#!]|[*?[\]]/.test(line) || !line.endsWith('/')) return []
    const body = line.replace(/^\/+|\/+$/g, '')
    const anchored = line.startsWith('/') || body.includes('/')
    if (!anchored || prefix === '') return [{ anchored, path: body }]
    return body.startsWith(`${prefix}/`) ? [{ anchored, path: body.slice(prefix.length + 1) }] : []
  })
}

/**
 * What git ignores of a product's package, as its `.gitignore` files (the package's own and each up
 * to its repository's) name folders: what it builds, never its own code. A guest script bundled into
 * `public/v/`, the core's code in it, is the pin at work, not a fork. Only folder lines (`name/`,
 * `/path/to/`) are read; a pattern with a wildcard or a `!` is left alone, so a folder is skipped
 * only when it is named.
 */
export const ignored_by_git = (package_dir: string): ((path: string) => boolean) => {
  const up = (dir: string): Array<TIgnoredFolder> => [
    ...ignored_in(dir, package_dir),
    ...(existsSync(join(dir, '.git')) || dirname(dir) === dir ? [] : up(dirname(dir))),
  ]
  const rules = up(package_dir)
  return (path) =>
    Arr.some(rules, (rule) => (rule.anchored ? path.startsWith(`${rule.path}/`) : `/${path}`.includes(`/${rule.path}/`)))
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
const CHANNELS = ['overrides', 'resolutions', 'patchedDependencies', 'packageExtensions'] as const

/** Does this block name the core: an object with a key that says `effect-session-replay`. */
const names_core = <A>(block: A): boolean =>
  Option.exists(decode_names(block), (names) => Arr.some(Record.keys(names), Str.includes(CORE)))

/** A field of a JSON value, whatever the value is: nothing of what is not an object. */
const field = <A>(value: A, key: string) => (Predicate.isObject(value) ? value[key] : undefined)

/** Each way into the core a package.json opens, by its key. */
const channels_in = <A>(manifest: A): ReadonlyArray<string> => {
  const naming = <B>(blocks: B) => Arr.filter(CHANNELS, (key) => names_core(field(blocks, key)))
  return [...naming(manifest), ...Arr.map(naming(field(manifest, 'pnpm')), (key) => `pnpm.${key}`)]
}

/** The top-level blocks of `pnpm-workspace.yaml` that name the core under a key that changes what is installed. */
const yaml_channels = (text: string): ReadonlyArray<string> => {
  const blocks = Str.split(text, /^(?=[A-Za-z][\w-]*:)/m)
  const naming = Arr.filter(blocks, Str.includes(CORE))
  return Arr.dedupe(Arr.flatMap(naming, (block) => Arr.filter(CHANNELS, (key) => block.startsWith(`${key}:`))))
}

/** What `file` does when it changes the core through one of `CHANNELS`. */
const channel_problem = (file: string) => (channel: string) =>
  `${file} changes the core through "${channel}": a product changes the core only through its seams`

/** What is wrong with the installed copy, when the pin says `version` (none for a candidate's commit). */
const installed_problems = Effect.fnUntraced(function* (package_dir: string, version: Option.Option<string>) {
  const installed = join(package_dir, 'node_modules', CORE)
  if (!existsSync(installed)) return ['effect-session-replay is not installed: run the install']
  const at = yield* found(installed, () => realpathSync(installed))
  const listing = join(at, MANIFEST)
  if (!existsSync(listing)) return [`the installed core has no ${MANIFEST}: it is older than v0.1.1, or not a release`]
  const manifest = yield* read_manifest(listing)
  const moved = Option.match(version, {
    onNone: () => [],
    onSome: (pinned) =>
      manifest.version === pinned
        ? []
        : [`the pin says v${pinned}, the installed core is v${manifest.version}: run the install`],
  })
  const changed = yield* found(at, () =>
    Arr.flatMap(Record.toEntries(manifest.files), ([path, hash]) => {
      const file = join(at, path)
      if (!existsSync(file)) return [`the installed core lost ${path}`]
      return hash_of(file) === hash ? [] : [`the installed core's ${path} was edited`]
    }),
  )
  const held = yield* found(at, () => Arr.flatMap(MANIFEST_ROOTS, (dir) => files_under(at, dir)))
  const added = Arr.filter(held, (path) => !Record.has(manifest.files, path))
  return [
    ...moved,
    ...changed,
    ...Arr.map(added, (path) => `the installed core has ${path}, which its release does not`),
  ]
})

/** What is wrong, one line each: none when the product holds the release as it was made. */
const problems = Effect.fnUntraced(function* ({ package_dir, candidate }: TUntouched) {
  const root = root_of(package_dir)
  const own = join(package_dir, 'package.json')
  const manifest = yield* read_package(own)

  // The pin.
  const from_env = yield* Config.option(Config.String('EFFECT_SESSION_REPLAY_CANDIDATE')).pipe(Effect.orDie)
  const allowed = Option.orElse(Option.fromUndefinedOr(candidate), () => from_env)
  const pin = Option.map(decode_pin(manifest), (said) => said.dependencies[CORE])
  const version = Option.flatMap(pin, (said) => Arr.get(PIN.exec(said) ?? [], 1))
  const commit = Option.flatMap(pin, (said) => Arr.get(CANDIDATE.exec(said) ?? [], 1))
  const pinned = Option.isSome(version) || Option.exists(commit, (said) => Option.contains(allowed, said))
  const held = Option.match(pin, { onNone: () => 'missing', onSome: (said) => `"${said}"` })

  // No other way in.
  const manifests = Arr.filter(Arr.dedupe([own, join(root, 'package.json')]), (path) => existsSync(path))
  const channels = yield* Effect.forEach(
    manifests,
    (path) => Effect.map(read_package(path), (said) => Arr.map(channels_in(said), channel_problem(relative(root, path)))),
    { concurrency: 1 },
  )
  const workspace = join(root, 'pnpm-workspace.yaml')
  const settings = yield* found(workspace, () => (existsSync(workspace) ? yaml_channels(read(workspace)) : []))
  const patches = yield* found(join(root, 'patches'), () => files_under(root, 'patches'))

  const installed = yield* installed_problems(package_dir, version)

  // No fork: in the product's own code, not in what it builds (what git ignores).
  const forks = yield* found(package_dir, () => {
    const built = ignored_by_git(package_dir)
    const files = files_under(package_dir, '.', (name) => Arr.contains(NOT_OURS, name) || name.startsWith('.'))
    return Arr.filter(files, (path) => CODE.test(path) && !built(path) && FORK.test(read(join(package_dir, path))))
  })

  return [
    ...(pinned
      ? []
      : [`the pin is ${held}: a product pins a release, "github:turbotobias/effect-session-replay#v<x.y.z>"`]),
    ...Arr.flatten(channels),
    ...Arr.map(settings, channel_problem('pnpm-workspace.yaml')),
    ...Arr.map(
      Arr.filter(patches, Str.includes(CORE)),
      (patch) => `${patch} patches the core: a fix goes into the core, then the product moves its pin`,
    ),
    ...installed,
    ...Arr.map(
      forks,
      (path) => `${path} declares a service of the core's: a copy of the core is a fork; use the pin and its seams`,
    ),
  ]
})

/** The same as {@link untouched}, at once: what cannot be read is thrown. */
export const untouched_problems = (options: TUntouched): Array<string> =>
  // effect-allow(no-run): the edge: a caller with no Effect asks here, and every read of it is synchronous
  Effect.runSync(problems(options))

/** What is wrong, one line each; a file that cannot be read is a failure, not a pass. */
export const untouched = Effect.fn('replay.conformance.untouched')(function* (options: TUntouched) {
  yield* Effect.annotateCurrentSpan({ package_dir: options.package_dir })
  return yield* problems(options)
})
