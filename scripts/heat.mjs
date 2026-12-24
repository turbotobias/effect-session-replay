#!/usr/bin/env node
/**
 * What a heatmap costs the server, both ways it could be made: read out of the visits on demand, or summed as each
 * chunk comes in. Forty made-up visits of three minutes over four pages, in each format.
 *
 *   node scripts/heat.mjs [--runs 3] [--latency 30]
 *
 * `--latency` is what one call to the bucket takes, in ms: a Worker's to R2, about.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { build } from 'esbuild'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const dir = mkdtempSync(join(tmpdir(), 'replay-heat-'))
const outfile = join(dir, 'heat.mjs')
await build({ entryPoints: [join(ROOT, 'bench', 'heat.ts')], bundle: true, outfile, platform: 'node', format: 'esm', target: 'node22', logLevel: 'error' })
const { status } = spawnSync(process.execPath, [outfile], {
  stdio: 'inherit',
  env: { ...process.env, HEAT_RUNS: arg('--runs', '3'), HEAT_MS: arg('--latency', '30') },
})
rmSync(dir, { recursive: true, force: true })
process.exit(status ?? 1)
