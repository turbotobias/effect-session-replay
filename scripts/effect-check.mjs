// The Effect ratchet for a repo's gate. Copy to scripts/effect-check.mjs; run from the package root.
// Types must be clean. Each Effect diagnostic is counted per file and rule against scripts/effect-baseline.json:
// a count may only go down, and a file or rule missing there allows none. `--update` rewrites the baseline,
// refusing while any count is above it (the first `--update`, with no baseline yet, records the debt as it is). Rules and severities live in tsconfig.json (~/.claude/effect/severity.json).
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const BASELINE = 'scripts/effect-baseline.json'
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const GAINFUL_STRING = /Returns Option|Returns a NonEmptyArray|Lowercase<|Uppercase<|literal result type|Returns an Ordering/

const run = spawnSync('node_modules/.bin/effect-tsgo', ['tsrs', '--noEmit', '-p', 'tsconfig.json', '--pretty', 'false'], {
  encoding: 'utf8',
  maxBuffer: 256 * 1024 * 1024,
})
if (run.error) {
  console.error(`effect-check: could not run effect-tsgo (${run.error.message}); is @effect/tsgo installed?`)
  process.exit(1)
}
const start = /^(.+?)\((\d+),\d+\): (\w+) TS(\d+): (.*)$/
const diagnostics = []
for (const line of `${run.stdout}${run.stderr}`.split('\n')) {
  const parts = start.exec(line)
  if (parts) diagnostics.push({ file: parts[1], at: Number(parts[2]), code: Number(parts[4]), text: parts[5], line })
  else if (diagnostics.length > 0 && line.trim() !== '') diagnostics[diagnostics.length - 1].text += ` ${line.trim()}`
}
const typeErrors = []
const found = []
for (const { file, at, code, text, line } of diagnostics) {
  const rule = /effect\((\w+)\)$/.exec(text)?.[1]
  if (code < 377000 || !rule) {
    if (code < 377000) typeErrors.push(line)
    continue
  }
  const message = text.replace(/ effect\(\w+\)$/, '')
  if (rule !== 'preferEffectString' || GAINFUL_STRING.test(message)) found.push({ file, at, rule, message })
}
if (typeErrors.length > 0) {
  console.error(typeErrors.join('\n'))
  console.error(`effect-check: ${typeErrors.length} type errors (above)`)
  process.exit(1)
}

const counts = {}
for (const { file, rule } of found) {
  counts[file] ??= {}
  counts[file][rule] = (counts[file][rule] ?? 0) + 1
}
const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : {}
const over = []
let shrunk = 0
for (const [file, rules] of Object.entries(counts)) {
  for (const [rule, count] of Object.entries(rules)) {
    const allowed = baseline[file]?.[rule] ?? 0
    if (count > allowed) over.push({ file, rule, count, allowed })
  }
}
for (const [file, rules] of Object.entries(baseline)) {
  for (const [rule, allowed] of Object.entries(rules)) shrunk += allowed - Math.min(allowed, counts[file]?.[rule] ?? 0)
}

if (process.argv.includes('--update') && !existsSync(BASELINE)) over.length = 0
if (over.length > 0) {
  for (const { file, rule, count, allowed } of over) {
    console.error(`${file}: ${rule} ${count} (allowed ${allowed})`)
    for (const hit of found.filter((f) => f.file === file && f.rule === rule)) console.error(`  ${hit.at}: ${hit.message}`)
  }
  console.error(`effect-check: new Effect findings (above). Write it the Effect way: ~/.claude/rules/effect.md`)
  process.exit(1)
}
if (process.argv.includes('--update')) {
  const sorted = Object.fromEntries(
    Object.keys(counts)
      .sort(byName)
      .map((file) => [file, Object.fromEntries(Object.entries(counts[file]).sort(([a], [b]) => byName(a, b)))]),
  )
  writeFileSync(BASELINE, `${JSON.stringify(sorted, null, 2)}\n`)
  console.log(`effect-check: baseline written, ${found.length} findings in ${Object.keys(counts).length} files`)
} else {
  console.log(`effect-check: ${found.length} findings, none new${shrunk > 0 ? `; ${shrunk} fewer than the baseline, run with --update` : ''}`)
}
