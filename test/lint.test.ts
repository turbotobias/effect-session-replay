/** `pnpm lint`: oxlint's type-aware rules run on the project's tsrs (`tsrs --lint`), never tsgolint. */
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const Words = Schema.Record(Schema.String, Schema.String)
const Package = Schema.fromJsonString(Schema.Struct({ scripts: Words, devDependencies: Words }))
const pkg = Option.getOrThrow(Schema.decodeOption(Package)(readFileSync(join(ROOT, 'package.json'), 'utf8')))

describe('pnpm lint', () => {
  it('names tsrs-lint as the backend, and installs no tsgolint', () => {
    expect(pkg.scripts['lint']).toMatch(/^OXLINT_TSGOLINT_PATH=node_modules\/\.bin\/tsrs-lint TSRS_FAST=1 oxlint\b/)
    expect(pkg.scripts['check']).toContain('pnpm lint')
    expect(pkg.devDependencies).not.toHaveProperty('oxlint-tsgolint')
  })

  it('runs its type-aware rules on the backend it is given', () => {
    // A backend that is not there: the run fails naming it, so type-aware is on (.oxlintrc.json) and follows the variable.
    const run = spawnSync(join(ROOT, 'node_modules/.bin/oxlint'), ['vitest.config.ts'], {
      cwd: ROOT,
      env: { ...process.env, OXLINT_TSGOLINT_PATH: '/nowhere/tsrs-lint' },
      encoding: 'utf8',
    })
    expect(run.status).not.toBe(0)
    expect(`${run.stdout}${run.stderr}`).toContain("points to '/nowhere/tsrs-lint'")
  })
})
