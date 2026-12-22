#!/usr/bin/env node
/**
 * Runs commands side by side, and fails if any of them fails: `node scripts/together.mjs "vp check" "tsrs …"`.
 * Each one's output is printed whole when it ends, so two never interleave; the slowest decides how long it takes
 * (`pnpm check`: the types with Effect's checks, the Worker's types, the lint and effect-lint at once).
 */
import { spawn } from 'node:child_process'

const commands = process.argv.slice(2)
if (commands.length === 0) {
  console.error('usage: node scripts/together.mjs "<command>" ["<command>" …]')
  process.exit(2)
}

const runOne = (command) =>
  new Promise((resolve) => {
    const started = performance.now()
    const child = spawn(command, { shell: true, env: { ...process.env, FORCE_COLOR: '1' } })
    const out = []
    child.stdout.on('data', (chunk) => out.push(chunk))
    child.stderr.on('data', (chunk) => out.push(chunk))
    child.on('close', (status) => {
      const seconds = ((performance.now() - started) / 1000).toFixed(1)
      const text = Buffer.concat(out).toString('utf8').trimEnd()
      process.stdout.write(
        `${status === 0 ? '✓' : '✗'} ${command} (${seconds}s)\n${text ? `${text}\n` : ''}`,
      )
      resolve(status ?? 1)
    })
  })

const statuses = await Promise.all(commands.map(runOne))
process.exitCode = statuses.some((status) => status !== 0) ? 1 : 0
