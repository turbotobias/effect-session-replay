/**
 * The guard every product's test runs: a product as it should be passes, and
 * each way of changing the core from inside a product is named.
 */
import { assert, describe, it } from '@effect/vitest'
import * as Effect from 'effect/Effect'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { found_json } from '../src/conformance'
import { hash_of, untouched } from '../src/conformance/untouched'

const RECORD = "export const record = () => 'recorded'\n"
const SERVICE = "export class Replays extends Context.Service<Replays, {}>()('effect-session-replay/Replays') {}\n"

const write = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

/** A product as a release leaves it: pinned at v0.1.1, the release installed as its manifest says. */
const product = (pin = 'github:turbotobias/effect-session-replay#v0.1.1') => {
  const root = mkdtempSync(join(tmpdir(), 'effect-session-replay-untouched-'))
  write(join(root, '.git', 'HEAD'), 'ref: refs/heads/main\n')
  write(join(root, 'package.json'), found_json({ name: 'shop', dependencies: { 'effect-session-replay': pin } }))
  write(join(root, 'src', 'page.ts'), "import { record } from 'effect-session-replay/record'\nconst lazy = import('effect-session-replay/player')\n")
  const core = join(root, 'node_modules', 'effect-session-replay')
  write(join(core, 'src', 'record', 'index.ts'), RECORD)
  write(join(core, 'src', 'server', 'store.ts'), SERVICE)
  write(
    join(core, 'MANIFEST.json'),
    found_json({
      version: '0.1.1',
      files: {
        'src/record/index.ts': hash_of(join(core, 'src', 'record', 'index.ts')),
        'src/server/store.ts': hash_of(join(core, 'src', 'server', 'store.ts')),
      },
    }),
  )
  return { root, core }
}

const problems = (root: string, candidate?: string) => untouched({ package_dir: root, candidate: candidate ?? 'none' })

describe('untouched', () => {
  it.effect('a product pinned at a release, installed as made, passes', () =>
    Effect.gen(function* () {
      const { root } = product()
      const said = yield* problems(root)
      assert.deepStrictEqual(said, [])
    }),
  )

  it.effect('a pin that is not a release is named; a release check’s own candidate is allowed', () =>
    Effect.gen(function* () {
      const branch = product('github:turbotobias/effect-session-replay#main')
      const [on_a_branch] = yield* problems(branch.root)
      assert.match(on_a_branch ?? '', /the pin is "github:turbotobias\/effect-session-replay#main"/)
      const commit = 'a'.repeat(40)
      const candidate = product(`github:turbotobias/effect-session-replay#${commit}`)
      const not_named = yield* problems(candidate.root)
      assert.lengthOf(not_named, 1)
      const named = yield* problems(candidate.root, commit)
      assert.deepStrictEqual(named, [])
    }),
  )

  it.effect('an installed file edited, lost or added is named', () =>
    Effect.gen(function* () {
      const { root, core } = product()
      write(join(core, 'src', 'record', 'index.ts'), "export const record = () => 'mine'\n")
      write(join(core, 'src', 'record', 'extra.ts'), 'export {}\n')
      const said = yield* problems(root)
      assert.deepStrictEqual(said, [
        "the installed core's src/record/index.ts was edited",
        'the installed core has src/record/extra.ts, which its release does not',
      ])
    }),
  )

  it.effect('a patch, an override or a resolution of the core is named', () =>
    Effect.gen(function* () {
      const { root } = product()
      write(
        join(root, 'package.json'),
        found_json({
          dependencies: { 'effect-session-replay': 'github:turbotobias/effect-session-replay#v0.1.1' },
          pnpm: { patchedDependencies: { 'effect-session-replay': 'patches/effect-session-replay.patch' } },
          resolutions: { 'effect-session-replay': 'file:../effect-session-replay' },
        }),
      )
      write(join(root, 'patches', 'effect-session-replay.patch'), '')
      write(join(root, 'pnpm-workspace.yaml'), "overrides:\n  effect-session-replay: link:../effect-session-replay\ncatalog:\n  effect: 4.1.5\n")
      const said = yield* problems(root)
      assert.deepStrictEqual(said, [
        'package.json changes the core through "resolutions": a product changes the core only through its seams',
        'package.json changes the core through "pnpm.patchedDependencies": a product changes the core only through its seams',
        'pnpm-workspace.yaml changes the core through "overrides": a product changes the core only through its seams',
        'patches/effect-session-replay.patch patches the core: a fix goes into the core, then the product moves its pin',
      ])
    }),
  )

  it.effect('a block of pnpm-workspace.yaml that names the core on its own line is named, once', () =>
    Effect.gen(function* () {
      const { root } = product()
      const at = join(root, 'pnpm-workspace.yaml')
      write(at, 'packages:\n  - effect-session-replay\noverrides: { effect-session-replay: "link:../effect-session-replay" }\n')
      const said = yield* problems(root)
      assert.deepStrictEqual(said, [
        'pnpm-workspace.yaml changes the core through "overrides": a product changes the core only through its seams',
      ])
      write(at, 'packages:\n  - effect-session-replay\noverrides:\n  effect: 4.1.5\n')
      const none = yield* problems(root)
      assert.deepStrictEqual(none, [])
    }),
  )

  it.effect('a copy of a core service in the product is named; an import of the core is not', () =>
    Effect.gen(function* () {
      const { root } = product()
      write(join(root, 'src', 'replays.ts'), SERVICE)
      const said = yield* problems(root)
      assert.deepStrictEqual(said, [
        "src/replays.ts declares a service of the core's: a copy of the core is a fork; use the pin and its seams",
      ])
    }),
  )

  it.effect('a bundle the product builds into a folder git ignores is the pin at work, not a fork', () =>
    Effect.gen(function* () {
      const { root } = product()
      write(join(root, '.gitignore'), 'node_modules/\npublic/v/\n# a note\n*.log\n')
      write(join(root, 'public', 'v', 'record.abc.js'), SERVICE)
      write(join(root, 'public', 'own.js'), SERVICE)
      const said = yield* problems(root)
      assert.deepStrictEqual(said, [
        "public/own.js declares a service of the core's: a copy of the core is a fork; use the pin and its seams",
      ])
    }),
  )

  it.effect('a manifest that does not read fails the check, never passes it', () =>
    Effect.gen(function* () {
      const { root, core } = product()
      write(join(core, 'MANIFEST.json'), '')
      const said = yield* Effect.result(problems(root))
      assert.isTrue(said._tag === 'Failure' || (said._tag === 'Success' && said.success.length > 0))
    }),
  )
})
