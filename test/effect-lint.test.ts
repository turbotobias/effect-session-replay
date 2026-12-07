/** The detector behind docs/effect-rules.md: each rule finds its pattern, allowances hold, Effect code is clean. */
import { describe, expect, it } from 'vitest'

import { RULES, countsOf, lintCore, scan } from '../scripts/effect-lint.mjs'

const rulesIn = async (source: string): Promise<ReadonlyArray<string>> =>
  (await scan(source)).filter((place) => !place.allowed).map((place) => place.rule)

const CASES: ReadonlyArray<readonly [string, string]> = [
  ['no-async', 'export const f = async () => 1'],
  ['no-try', 'try { a() } catch { b() }'],
  ['no-throw', 'throw new Error("x")'],
  ['no-promise', 'new Promise((done) => done(1))'],
  ['no-promise', 'Promise.all([])'],
  ['no-json', 'JSON.parse(text)'],
  ['no-json', 'JSON.stringify(value)'],
  ['no-cast', 'const a = b as string'],
  ['no-non-null', 'const a = b!'],
  ['no-any', 'const a: any = 1'],
  ['no-unknown', 'const a: unknown = 1'],
  ['no-timer', 'setTimeout(go, 10)'],
  ['no-timer', 'window.setInterval(go, 10)'],
  ['no-date', 'Date.now()'],
  ['no-date', 'new Date()'],
  ['no-random', 'Math.random()'],
  ['no-console', 'console.log(1)'],
  ['no-fetch', 'fetch("/x")'],
  ['no-nullish-compare', 'if (a === null) go()'],
  ['no-nullish-compare', 'if (a !== undefined) go()'],
  ['no-typeof', 'if (typeof a === "string") go()'],
  ['no-in', 'if ("k" in a) go()'],
  ['no-let', 'let a = 1'],
  ['no-loop', 'for (const a of b) go(a)'],
  ['no-loop', 'while (a) go()'],
  ['no-run', 'Effect.runFork(program)'],
  ['no-gen-wrapper', 'const f = (x: number) => Effect.gen(function* () { return x })'],
  ['no-data-error', 'class E extends Data.TaggedError("E")<{}> {}'],
  ['no-data-error', 'class E extends Error {}'],
  ['no-base64', 'btoa(text)'],
  ['no-base64', 'Buffer.from(text, "base64")'],
  ['no-listener', 'window.addEventListener("click", go)'],
  ['prefer-schema', 'type T = { readonly a: string }'],
  ['no-ts-comment', '// @ts-expect-error\nconst a = 1'],
  ['fn-boundary', 'export const f = (x: number) => Effect.succeed(x)'],
]

describe('effect-lint', () => {
  it('knows every rule it reports', () => {
    for (const [rule] of CASES) expect(Object.keys(RULES)).toContain(rule)
  })

  it.each(CASES)('%s finds %s', async (rule, source) => {
    expect(await rulesIn(source)).toContain(rule)
  })

  it('leaves Effect code alone', async () => {
    const source = [
      "import { Clock, Effect, Option, Predicate, Schema } from 'effect'",
      'const Visit = Schema.Struct({ id: Schema.String, at: Schema.Number })',
      'type TVisit = typeof Visit.Type',
      "export const seen = Effect.fn('visits.seen')(function* (raw: string) {",
      '  const visit: TVisit = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Visit))(raw)',
      '  const now = yield* Clock.currentTimeMillis',
      '  return Option.fromNullishOr(visit.id).pipe(Option.filter(Predicate.isString), Option.map(() => now - visit.at))',
      '})',
      'const fixed = { a: 1 } as const',
      'type TWith = { readonly go: () => void }',
    ].join('\n')
    expect(await rulesIn(source)).toEqual([])
  })

  it('takes an allowance with a reason, on the line or the one above', async () => {
    expect(await rulesIn('// effect-allow(no-let): a counter in a measured hot loop\nlet a = 1')).toEqual([])
    expect(await rulesIn('let a = 1 // effect-allow(no-let): a counter in a measured hot loop')).toEqual([])
  })

  it('refuses an allowance without a reason', async () => {
    expect(await rulesIn('// effect-allow(no-let):\nlet a = 1')).toEqual(['no-let'])
  })

  it('takes a whole-file allowance only for the rules it names', async () => {
    const source = '// effect-allow-file(no-loop): once per DOM node, measured hot\nfor (const a of b) go(a)\nlet c = 1'
    expect(await rulesIn(source)).toEqual(['no-let'])
  })

  it('counts the core, allowances left out', async () => {
    const counts = countsOf(await lintCore())
    for (const files of Object.values(counts)) for (const n of Object.values(files)) expect(n).toBeGreaterThan(0)
  })
})
