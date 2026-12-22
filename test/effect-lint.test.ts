/** The detector behind docs/effect-rules.md: each rule finds its pattern, allowances hold, Effect code is clean. */
import { describe, expect, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Rec from 'effect/Record'

import { RULES, countsOf, lintCore, scan } from '../scripts/effect-lint.mjs'

const rulesIn = Effect.fn(function* (source: string) {
  const places = yield* Effect.promise(() => scan(source))
  return Arr.map(
    Arr.filter(places, (place) => !place.allowed),
    (place) => place.rule,
  )
})

const CASES: ReadonlyArray<readonly [string, string]> = [
  ['no-try', 'try { a() } catch { b() }'],
  ['no-throw', 'throw new Error("x")'],
  ['no-promise', 'Promise.all([])'],
  ['no-cast', 'const a = b as string'],
  ['no-non-null', 'const a = b!'],
  ['no-any', 'const a: any = 1'],
  ['no-unknown', 'const a: unknown = 1'],
  ['no-nullish-compare', 'if (a === null) go()'],
  ['no-nullish-compare', 'if (a !== undefined) go()'],
  ['no-typeof', 'if (typeof a === "string") go()'],
  ['no-in', 'if ("k" in a) go()'],
  ['no-let', 'let a = 1'],
  ['no-loop', 'for (const a of b) go(a)'],
  ['no-loop', 'while (a) go()'],
  ['no-run', 'Effect.runFork(program)'],
  ['no-base64', 'btoa(text)'],
  ['no-base64', 'Buffer.from(text, "base64")'],
  ['no-listener', 'window.addEventListener("click", go)'],
  ['prefer-schema', 'type T = { readonly a: string }'],
  ['no-ts-comment', '// @ts-expect-error\nconst a = 1'],
  ['fn-boundary', 'export const f = (x: number) => Effect.succeed(x)'],
]

/** Effect code as this repository writes it: nothing in it is a place. */
const CLEAN = `
import { Clock, Effect, Option, Predicate, Schema } from 'effect'
const Visit = Schema.Struct({ id: Schema.String, at: Schema.Finite })
type TVisit = typeof Visit.Type
export const seen = Effect.fn('replay.visits.seen')(function* (raw: string) {
  const visit: TVisit = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Visit))(raw)
  const now = yield* Clock.currentTimeMillis
  return Option.fromNullishOr(visit.id).pipe(Option.filter(Predicate.isString), Option.map(() => now - visit.at))
})
const fixed = { a: 1 } as const
type TWith = { readonly go: () => void }
`

/** What a source is answered with: the rules it breaks. */
const ALLOWANCES: ReadonlyArray<readonly [string, string, ReadonlyArray<string>]> = [
  ['leaves Effect code alone', CLEAN, []],
  ['takes an allowance on the line above', '// effect-allow(no-let): a counter in a measured hot loop\nlet a = 1', []],
  ['takes an allowance on the line', 'let a = 1 // effect-allow(no-let): a counter in a measured hot loop', []],
  ['refuses an allowance without a reason', '// effect-allow(no-let):\nlet a = 1', ['no-let']],
  [
    'takes a whole-file allowance only for the rules it names',
    '// effect-allow-file(no-loop): once per DOM node, measured hot\nfor (const a of b) go(a)\nlet c = 1',
    ['no-let'],
  ],
]

describe('effect-lint', () => {
  it('knows every rule it reports', () => {
    expect(Rec.keys(RULES)).toEqual(expect.arrayContaining(Arr.map(CASES, ([rule]) => rule)))
  })

  it.effect.each(CASES)('%s finds %s', ([rule, source]) =>
    Effect.gen(function* () {
      const found = yield* rulesIn(source)
      expect(found).toContain(rule)
    }),
  )

  it.effect.each(ALLOWANCES)('%s', ([, source, rules]) =>
    Effect.gen(function* () {
      const found = yield* rulesIn(source)
      expect(found).toEqual(rules)
    }),
  )

  it.effect('counts the core, allowances left out', () =>
    Effect.gen(function* () {
      const places = yield* Effect.promise(() => lintCore())
      const counts = countsOf(places)
      const each = Arr.flatMap(Rec.values(counts), (files) => Rec.values(files))
      expect(Arr.filter(each, (count) => count <= 0)).toEqual([])
    }),
  )
})
