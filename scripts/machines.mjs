/**
 * The core's state machines, written out: each `*.machine.ts` says one with Interlock, and what ships is the file
 * written from it, which imports nothing: `x.written.ts` beside it for a page, a console or the player, and
 * `swift/Sources/SessionReplay/X.swift` from `swift/Machines/x.machine.ts`. `src/host.ts` runs those a page holds:
 * Interlock's own file, copied, so that no product needs Interlock.
 *
 * node scripts/machines.mjs [--check]
 */
import { swift } from '@turbotobias/interlock/emit/Swift'
import { typescript } from '@turbotobias/interlock/emit/TypeScript'
import * as Effect from 'effect/Effect'
import { existsSync, globSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const CORE = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Every file made from another, by its path, and its text. */
export const machines_written = async () => {
  const host = readFileSync(fileURLToPath(import.meta.resolve('@turbotobias/interlock/Host.ts')), 'utf8')
  const files = [{ path: 'src/host.ts', text: host }]
  for (const path of globSync(['src/**/*.machine.ts', 'swift/Machines/*.machine.ts'], { cwd: CORE }).toSorted()) {
    const [machine, ...more] = Object.values(await import(join(CORE, path))).filter((one) => one?.shape !== undefined)
    if (machine === undefined || more.length > 0) throw new Error(`${path}: one machine a file`)
    files.push(
      path.startsWith('swift/')
        ? { path: `swift/Sources/SessionReplay/${machine.shape.name}.swift`, text: await Effect.runPromise(swift(machine)) }
        : { path: path.replace('.machine.ts', '.written.ts'), text: await Effect.runPromise(typescript(machine, { imports: false })) },
    )
  }
  return files
}

/** Those kept that are not what is written today, or that nothing writes any more. */
export const machines_stale = async () => {
  const files = await machines_written()
  const kept = globSync('src/**/*.written.ts', { cwd: CORE })
  return [
    ...files.filter(({ path, text }) => !existsSync(join(CORE, path)) || readFileSync(join(CORE, path), 'utf8') !== text).map(({ path }) => path),
    ...kept.filter((path) => files.every((file) => file.path !== path)),
  ]
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const stale = await machines_stale()
    if (stale.length > 0) {
      console.error(`not what its machine says: ${stale.join(', ')}. pnpm machines`)
      process.exit(1)
    }
  } else for (const { path, text } of await machines_written()) writeFileSync(join(CORE, path), text)
}
