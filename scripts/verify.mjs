#!/usr/bin/env node
/**
 * Is a product's pinned core untouched?
 *
 *   node ../effect-session-replay/scripts/verify.mjs [package dir]
 *
 * The same check a product's own test makes (`effect-session-replay/untouched`, read it for what is
 * checked): the pin a release's tag, no patch or override of the core, the installed copy the
 * release's byte for byte, no copy of the core's services. `adopt.mjs` and `release.mjs` run it.
 * Exit 0 untouched, 1 what is wrong is printed.
 */
import { resolve } from 'node:path'
import * as Effect from 'effect/Effect'
import { untouched } from '../src/conformance/untouched.ts'

const dir = resolve(process.argv[2] ?? '.')
const problems = await Effect.runPromise(untouched({ package_dir: dir }))
for (const problem of problems) process.stderr.write(`✗ ${problem}\n`)
process.stdout.write(problems.length === 0 ? `✓ effect-session-replay untouched in ${dir}\n` : '')
process.exit(problems.length === 0 ? 0 : 1)
