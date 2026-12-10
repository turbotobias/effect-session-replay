#!/usr/bin/env node
/**
 * effect-lint: finds code in the core that Effect would do better, by the rules in docs/effect-rules.md, and holds the
 * count of each rule in each file to a ratchet (`.effect-lint.json`): a count may only fall.
 *
 *   node scripts/effect-lint.mjs            the counts; fails when any (rule, file) count rose, naming each new place
 *   node scripts/effect-lint.mjs --list     every place, rule by rule
 *   node scripts/effect-lint.mjs --update   lower the baseline to today's counts (it never raises one; the first run writes it)
 *
 * A place that must stay as it is says so on its line or the line above, with its reason:
 *   // effect-allow(no-loop): the recorder's per-mutation loop, measured hot (docs/effect-rules.md, "Hot paths")
 * An allowance without a reason does not count as one. A measured hot path may allow rules for its whole file, in its
 * first 60 lines: // effect-allow-file(no-loop, no-let): runs once per DOM node; Effect here cost 3× (scripts/cost.mjs)
 *
 * It parses with Vite's own parser (oxc, `vite`'s `parseAst`), so it needs no dependency of its own.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BASELINE = join(ROOT, '.effect-lint.json')

/** Every rule: its id and what to use instead. docs/effect-rules.md says why, and how, for each. */
export const RULES = {
  'no-async': 'async/await: Effect.gen, Effect.fn; a Promise API through Effect.tryPromise at its edge',
  'no-try': 'try/catch: Effect.try, Effect.tryPromise, Schema decoding, Effect.catchTag',
  'no-throw': 'throw: a Schema.TaggedError, `return yield* new Err(…)`',
  'no-promise': 'new Promise, Promise.*: Effect.callback, Effect.promise, Effect.all',
  'no-json': 'JSON.parse/stringify: Schema.fromJsonString(S) to decode and encode',
  'no-cast': '`as T`, `<T>x`: Schema decoding, Predicate guards, `satisfies`, a precise type',
  'no-non-null': '`x!`: Option, Predicate.isNotNullish, a type that holds it',
  'no-any': '`any`: the precise type, or a Schema',
  'no-unknown': '`unknown` that drops a type: the precise type, or a Schema decoding it',
  'no-timer': 'setTimeout/setInterval: Effect.sleep, Effect.delay, Effect.repeat(Schedule.spaced), Effect.timeout',
  'no-date': 'Date.now, new Date: Clock.currentTimeMillis, DateTime.now, DateTime.formatIso',
  'no-random': 'Math.random: Random.next, Random.nextIntBetween',
  'no-console': 'console.*: Effect.log, Effect.logWarning, Effect.logError',
  'no-fetch': 'fetch: HttpClient (effect/http) with FetchHttpClient.layer',
  'no-nullish-compare': '=== null / === undefined: Option.fromNullishOr, Predicate.isNotNullish, Option.match',
  'no-typeof': 'typeof x === …: Predicate.isString, isNumber, isObject, …, or a Schema',
  'no-in': '`"k" in x`: a Schema, Predicate.hasProperty',
  'no-let': 'let: const, with Ref, Array.reduce or Effect.reduce for what changes',
  'no-loop': 'for/while: Array.map/filterMap/reduce, Effect.forEach, Effect.repeat, Stream',
  'no-run': 'Effect.run*: compose and run once, at the program’s edge',
  'no-gen-wrapper': 'a function that only returns Effect.gen: Effect.fn("name") or Effect.fnUntraced',
  'no-data-error': 'Data.TaggedError, extends Error: Schema.TaggedError',
  'no-base64': 'atob/btoa, Buffer base64: Base64 from effect/encoding',
  'no-listener': 'addEventListener: Stream.fromEventListener, or Effect.acquireRelease to remove it',
  'prefer-schema': 'a data shape as a plain type literal: a Schema, its type as `typeof S.Type`',
  'no-ts-comment': '@ts-ignore, @ts-expect-error: fix the type',
  'fn-boundary': 'an exported function returning an Effect without a span: Effect.fn("name")',
  'untested-module': 'a src module no test imports: a test for it',
}

const ALLOW = /effect-allow\(([a-z-]+(?:\s*,\s*[a-z-]+)*)\):\s*\S.{3,}/
/** A whole file's allowance, in its first 60 lines, for a hot path measured as such (docs/effect-rules.md). */
const ALLOW_FILE = /effect-allow-file\(([a-z-]+(?:\s*,\s*[a-z-]+)*)\):\s*\S.{3,}/

const TIMERS = new Set(['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'])
const RUNS = new Set(['runPromise', 'runFork', 'runSync', 'runCallback', 'runPromiseExit', 'runSyncExit', 'runPromiseWith', 'runForkWith', 'runSyncWith', 'runCallbackWith', 'runPromiseExitWith', 'runSyncExitWith'])

/** The name a callee reads as: `a.b.c`, or `undefined` for anything computed. */
const dotted = (node) => {
  if (!node) return undefined
  if (node.type === 'Identifier') return node.name
  if (node.type === 'MemberExpression' && !node.computed) {
    const left = dotted(node.object)
    return left === undefined ? undefined : `${left}.${node.property.name}`
  }
  if (node.type === 'ThisExpression') return 'this'
  return undefined
}

const isNullish = (node) =>
  (node?.type === 'Literal' && node.value === null && node.raw === 'null') ||
  (node?.type === 'Identifier' && node.name === 'undefined') ||
  (node?.type === 'UnaryExpression' && node.operator === 'void')

const isTypeof = (node) => node?.type === 'UnaryExpression' && node.operator === 'typeof'

/** `Effect.gen(…)` itself. */
const isGen = (node) => node?.type === 'CallExpression' && dotted(node.callee) === 'Effect.gen'

/** A function whose whole body returns `Effect.gen(…)`. */
const onlyGen = (fn) => {
  if (isGen(fn.body)) return true
  const body = fn.body?.type === 'BlockStatement' ? fn.body.body : undefined
  return body?.length === 1 && body[0].type === 'ReturnStatement' && isGen(body[0].argument)
}

/** Does this expression build an Effect at its top: `Effect.x(…)`, `Effect.x(…).pipe(…)`, `pipe(Effect…)`? */
const buildsEffect = (node) => {
  if (node?.type !== 'CallExpression') return false
  const name = dotted(node.callee)
  if (name?.startsWith('Effect.') && !name.startsWith('Effect.fn') && !RUNS.has(name.slice(7))) return true
  if (node.callee.type === 'MemberExpression' && node.callee.property?.name === 'pipe') return buildsEffect(node.callee.object)
  return false
}

/** A type literal that only holds data: no member is a function. */
const isDataShape = (literal) =>
  literal.members.length > 0 &&
  literal.members.every(
    (member) =>
      member.type === 'TSPropertySignature' &&
      member.typeAnnotation?.typeAnnotation?.type !== 'TSFunctionType' &&
      member.typeAnnotation?.typeAnnotation?.type !== 'TSConstructorType',
  )

/**
 * The places one file breaks a rule, from its source: `[{ rule, line }]`, allowances already taken out.
 * `lang` is 'ts' or 'js'.
 */
export const scan = async (source, lang = 'ts') => {
  const { parseAst } = await import('vite')
  const ast = parseAst(source, { lang })
  const starts = [0]
  for (let i = 0; i < source.length; i += 1) if (source.charCodeAt(i) === 10) starts.push(i + 1)
  const lineOf = (offset) => {
    let low = 0
    let high = starts.length - 1
    while (low < high) {
      const mid = (low + high + 1) >> 1
      if (starts[mid] <= offset) low = mid
      else high = mid - 1
    }
    return low + 1
  }
  const lines = source.split('\n')
  const wholeFile = new Set(
    lines
      .slice(0, 60)
      .map((text) => text.match(ALLOW_FILE))
      .filter((found) => found !== null)
      .flatMap((found) => found[1].split(/\s*,\s*/)),
  )
  const allowed = (rule, line) =>
    wholeFile.has(rule) ||
    [lines[line - 1], lines[line - 2]].some((text) => {
      const found = text?.match(ALLOW)
      return found !== null && found !== undefined && found[1].split(/\s*,\s*/).includes(rule)
    })

  const found = []
  const add = (rule, node) => {
    const line = lineOf(node.start)
    found.push({ rule, line, allowed: allowed(rule, line) })
  }

  const visit = (node) => {
    if (node === null || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const child of node) visit(child)
      return
    }
    if (typeof node.type !== 'string') return

    switch (node.type) {
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        if (node.async) add('no-async', node)
        if (node.type !== 'FunctionDeclaration' && onlyGen(node)) add('no-gen-wrapper', node)
        break
      case 'TryStatement':
        add('no-try', node)
        break
      case 'ThrowStatement':
        add('no-throw', node)
        break
      case 'NewExpression': {
        const name = dotted(node.callee)
        if (name === 'Promise') add('no-promise', node)
        if (name === 'Date') add('no-date', node)
        break
      }
      case 'CallExpression': {
        const name = dotted(node.callee)
        if (name === undefined) break
        if (/^Promise\.(all|allSettled|race|any|resolve|reject|withResolvers)$/.test(name)) add('no-promise', node)
        if (name === 'JSON.parse' || name === 'JSON.stringify') add('no-json', node)
        if (TIMERS.has(name) || /^(window|globalThis|self)\.(setTimeout|setInterval|clearTimeout|clearInterval)$/.test(name))
          add('no-timer', node)
        if (name === 'Date.now') add('no-date', node)
        if (name === 'Math.random') add('no-random', node)
        if (name.startsWith('console.')) add('no-console', node)
        if (name === 'fetch' || /^(window|globalThis|self)\.fetch$/.test(name)) add('no-fetch', node)
        if (name.startsWith('Effect.') && RUNS.has(name.slice(7))) add('no-run', node)
        if (name === 'atob' || name === 'btoa' || /^(window|globalThis)\.(atob|btoa)$/.test(name)) add('no-base64', node)
        if (name === 'Buffer.from' && node.arguments[1]?.type === 'Literal' && /base64/.test(String(node.arguments[1].value)))
          add('no-base64', node)
        if (name.endsWith('.addEventListener') || name === 'addEventListener') add('no-listener', node)
        if (name === 'Data.TaggedError' || name === 'Data.Error') add('no-data-error', node)
        break
      }
      case 'ClassDeclaration':
      case 'ClassExpression':
        if (dotted(node.superClass) === 'Error') add('no-data-error', node)
        break
      case 'TSAsExpression': {
        const annotation = node.typeAnnotation
        const isConst = annotation?.type === 'TSTypeReference' && dotted(annotation.typeName) === 'const'
        if (!isConst) add('no-cast', node)
        break
      }
      case 'TSTypeAssertion':
        add('no-cast', node)
        break
      case 'TSNonNullExpression':
        add('no-non-null', node)
        break
      case 'TSAnyKeyword':
        add('no-any', node)
        break
      case 'TSUnknownKeyword':
        add('no-unknown', node)
        break
      case 'BinaryExpression':
        if (['===', '!==', '==', '!='].includes(node.operator) && (isNullish(node.left) || isNullish(node.right)))
          add('no-nullish-compare', node)
        if (['===', '!==', '==', '!='].includes(node.operator) && (isTypeof(node.left) || isTypeof(node.right)))
          add('no-typeof', node)
        if (node.operator === 'in') add('no-in', node)
        break
      case 'VariableDeclaration':
        if (node.kind === 'let') add('no-let', node)
        break
      case 'ForStatement':
      case 'ForInStatement':
      case 'ForOfStatement':
      case 'WhileStatement':
      case 'DoWhileStatement':
        add('no-loop', node)
        break
      case 'TSTypeAliasDeclaration':
        if (node.typeAnnotation?.type === 'TSTypeLiteral' && isDataShape(node.typeAnnotation)) add('prefer-schema', node)
        break
      case 'ExportNamedDeclaration': {
        const declaration = node.declaration
        if (declaration?.type === 'VariableDeclaration') {
          for (const declarator of declaration.declarations) {
            const init = declarator.init
            if (
              (init?.type === 'ArrowFunctionExpression' || init?.type === 'FunctionExpression') &&
              (buildsEffect(init.body) ||
                (init.body?.type === 'BlockStatement' &&
                  init.body.body.at(-1)?.type === 'ReturnStatement' &&
                  buildsEffect(init.body.body.at(-1).argument)))
            )
              add('fn-boundary', declarator)
          }
        }
        break
      }
    }

    for (const key of Object.keys(node)) {
      if (key === 'type' || key === 'start' || key === 'end' || key === 'range' || key === 'loc') continue
      const child = node[key]
      if (child !== null && typeof child === 'object') visit(child)
    }
  }
  visit(ast)

  for (const [index, text] of lines.entries()) if (/@ts-(ignore|expect-error|nocheck)/.test(text)) found.push({ rule: 'no-ts-comment', line: index + 1, allowed: allowed('no-ts-comment', index + 1) })
  return found
}

/** Every file under `dir`, recursively, that `keep` keeps. */
const walk = (dir, keep) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walk(path, keep) : keep(path) ? [path] : []
  })

/** The src modules (`src/<name>/`) no test imports, by a relative path into it or by its package subpath. */
export const untested = (root = ROOT) => {
  const modules = readdirSync(join(root, 'src')).filter((name) => statSync(join(root, 'src', name)).isDirectory())
  const exportsMap = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).exports
  const bySubpath = new Map()
  for (const [subpath, target] of Object.entries(exportsMap)) {
    const file = typeof target === 'string' ? target : (target.default ?? target.types)
    const module = file?.match(/^\.\/src\/([^/]+)\//)?.[1]
    if (module !== undefined) bySubpath.set(subpath === '.' ? 'effect-session-replay' : `effect-session-replay/${subpath.slice(2)}`, module)
  }
  const reached = new Set()
  for (const file of walk(join(root, 'test'), (path) => /\.(ts|js|mjs)$/.test(path))) {
    const text = readFileSync(file, 'utf8')
    for (const [, specifier] of text.matchAll(/(?:from|import\()\s*['"]([^'"]+)['"]/g)) {
      const relativeTo = specifier.match(/(?:^|\/)src\/([^/'"]+)/)?.[1]
      if (relativeTo !== undefined) reached.add(relativeTo)
      const viaPackage = bySubpath.get(specifier)
      if (viaPackage !== undefined) reached.add(viaPackage)
    }
  }
  return modules.filter((module) => !reached.has(module)).map((module) => `src/${module}`)
}

/** Every place in the core, `{ file: [{ rule, line, allowed }] }`. */
export const lintCore = async (root = ROOT) => {
  const files = walk(join(root, 'src'), (path) => /\.(ts|js)$/.test(path) && !path.endsWith('.d.ts'))
  const out = {}
  for (const file of files) {
    const places = await scan(readFileSync(file, 'utf8'), file.endsWith('.js') ? 'js' : 'ts')
    if (places.length > 0) out[relative(root, file)] = places
  }
  for (const module of untested(root)) (out[module] ??= []).push({ rule: 'untested-module', line: 0, allowed: false })
  return out
}

/** `{ rule: { file: count } }`, allowed places left out. */
export const countsOf = (places) => {
  const counts = {}
  for (const [file, list] of Object.entries(places))
    for (const { rule, allowed } of list) {
      if (allowed) continue
      counts[rule] ??= {}
      counts[rule][file] = (counts[rule][file] ?? 0) + 1
    }
  return counts
}

const main = async () => {
  const args = new Set(process.argv.slice(2))
  const places = await lintCore()
  const counts = countsOf(places)
  const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : {}

  const total = (rule) => Object.values(counts[rule] ?? {}).reduce((sum, n) => sum + n, 0)
  const allowedCount = Object.values(places)
    .flat()
    .filter((place) => place.allowed).length
  const width = Math.max(...Object.keys(RULES).map((rule) => rule.length))

  if (args.has('--list')) {
    for (const rule of Object.keys(RULES)) {
      const rows = Object.entries(places).flatMap(([file, list]) =>
        list.filter((place) => place.rule === rule && !place.allowed).map((place) => `  ${file}:${place.line}`),
      )
      if (rows.length > 0) console.log(`${rule} (${rows.length}): ${RULES[rule]}\n${rows.join('\n')}`)
    }
    return
  }

  const rises = []
  for (const [rule, files] of Object.entries(counts))
    for (const [file, n] of Object.entries(files)) {
      const was = baseline[rule]?.[file] ?? 0
      if (n > was) rises.push({ rule, file, was, now: n })
    }

  const lines = Object.keys(RULES)
    .filter((rule) => total(rule) > 0 || Object.keys(baseline[rule] ?? {}).length > 0)
    .map((rule) => {
      const was = Object.values(baseline[rule] ?? {}).reduce((sum, n) => sum + n, 0)
      const now = total(rule)
      const move = now < was ? `  ↓ ${was - now}` : now > was ? `  ↑ ${now - was}` : ''
      return `  ${rule.padEnd(width)}  ${String(now).padStart(4)}${move}`
    })
  const sum = Object.keys(RULES).reduce((all, rule) => all + total(rule), 0)
  console.log(`effect-lint  ${sum} places to move to Effect · ${allowedCount} allowed with a reason\n${lines.join('\n')}`)

  if (args.has('--update')) {
    if (rises.length > 0 && existsSync(BASELINE)) {
      console.error(`\nNot written: ${rises.length} count(s) rose. Fix them, or allow each with its reason.`)
      process.exitCode = 1
      return
    }
    writeFileSync(BASELINE, `${JSON.stringify(counts, null, 2)}\n`)
    console.log('\nwritten to .effect-lint.json')
    return
  }

  if (rises.length > 0) {
    console.error(`\n✗ ${rises.length} count(s) rose: write it the Effect way (docs/effect-rules.md), or allow it with a reason.`)
    for (const { rule, file, was, now } of rises) {
      const where = places[file]
        .filter((place) => place.rule === rule && !place.allowed)
        .map((place) => place.line)
        .join(', ')
      console.error(`  ${rule}  ${file}  ${was} → ${now}  (lines ${where})  ${RULES[rule]}`)
    }
    process.exitCode = 1
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
