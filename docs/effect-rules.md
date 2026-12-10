# Effect rules

How the core is written, and what `scripts/effect-lint.mjs` holds it to. Every rule names the Effect 4.1.5 API to use
instead; each was checked in `node_modules/effect/dist/*.d.ts`. The authority above this file is Effect's own guide,
`node_modules/effect/AGENTS.md` and its `ai-docs/src/`. Never write an Effect API from memory.

```bash
node scripts/effect-lint.mjs           # the counts; fails if any rule rose in any file (pnpm check runs it)
node scripts/effect-lint.mjs --list    # every place, rule by rule
node scripts/effect-lint.mjs --update  # lower the baseline (.effect-lint.json) once counts fell; it never raises one
```

## The principles

1. **Types are never deleted.** No `as`, no `any`, no `unknown` where the type is known, no `!`. A value from outside
   (the wire, storage, the DOM's strings, a header) is *decoded* by a Schema into its type; from then on the type
   travels with it.
2. **Schema for every shape.** A data shape is a Schema, and its type is `typeof Shape.Type`. Errors are
   `Schema.TaggedError`s. Domain values that must not mix are branded (`Schema.brand`).
3. **Effect for every effect.** Time, randomness, timers, logging, requests, storage, listeners and failure go through
   Effect: testable (`TestClock`), interruptible, typed in their error channel, traced.
4. **A span on every boundary.** An exported function that returns an Effect is `Effect.fn('module.name')`. Inside a
   library and on hot paths, `Effect.fnUntraced`. Never a function that only returns `Effect.gen` (AGENTS.md).
5. **Services for every decision.** A choice a product may make differently is a `Context.Service` or a
   `Context.Reference` with a default, provided by a `Layer`.
6. **One run, at the edge.** `Effect.runFork` / `runPromise` only where the outside world calls in: `record()`,
   `handler()`, `middleware()`, `viewer()`, the Vite plugin. Everything else composes.
7. **Tests on everything.** Every module has a test; an Effect is tested with `@effect/vitest`'s `it.effect`, time with
   `TestClock`.

## The rules

| Rule | Instead of | Use |
| --- | --- | --- |
| `no-async` | `async`/`await` | `Effect.gen`, `Effect.fn`; a Promise API once, at its edge, by `Effect.tryPromise({ try, catch })` |
| `no-try` | `try`/`catch` | `Effect.try`, `Effect.tryPromise`, `Schema.decodeUnknownEffect`, `Effect.catchTag` |
| `no-throw` | `throw` | `return yield* new SomeError(…)`, a `Schema.TaggedError` |
| `no-promise` | `new Promise`, `Promise.all` | `Effect.callback`, `Effect.promise`, `Effect.all`, `Effect.forEach` |
| `no-json` | `JSON.parse`, `JSON.stringify` | `Schema.fromJsonString(Shape)` with `Schema.decodeUnknownEffect` / `Schema.encodeEffect` |
| `no-cast` | `x as T`, `<T>x` | a Schema decode, a `Predicate` guard, `satisfies`, a type that already holds it |
| `no-non-null` | `x!` | `Option`, `Predicate.isNotNullish`, a type that holds it |
| `no-any` | `any` | the precise type, a Schema |
| `no-unknown` | `unknown` that drops a known type | the precise type; `unknown` only as the input a Schema decodes |
| `no-timer` | `setTimeout`, `setInterval` | `Effect.sleep`, `Effect.delay`, `Effect.repeat(Schedule.spaced(…))`, `Effect.timeout` |
| `no-date` | `Date.now()`, `new Date()` | `Clock.currentTimeMillis`, `DateTime.now`, `DateTime.formatIso` |
| `no-random` | `Math.random()` | `Random.next`, `Random.nextIntBetween` |
| `no-console` | `console.*` | `Effect.log`, `Effect.logWarning`, `Effect.logError`, with `Effect.annotateLogs` |
| `no-fetch` | `fetch` | `HttpClient` from `effect/http`, with `FetchHttpClient.layer` |
| `no-nullish-compare` | `x === null`, `x !== undefined` | `Option.fromNullishOr` then `Option.match` / `Option.map`; `Predicate.isNotNullish` |
| `no-typeof` | `typeof x === 'string'` | `Predicate.isString`, `isNumber`, `isObject`, `isFunction`; a Schema for a shape |
| `no-in` | `'key' in x` | a Schema; `Predicate.hasProperty` |
| `no-let` | `let` | `const`; `Ref` for state an Effect changes; `Array.reduce` for an accumulator |
| `no-loop` | `for`, `while` | `Array.map`, `Array.filterMap`, `Array.reduce`, `Effect.forEach`, `Effect.repeat`, `Stream` |
| `no-run` | `Effect.runFork` and the like, `Effect.runForkWith(services)` and the other `*With` forms too | compose; run once at the edge (principle 6), with an allowance saying so |
| `no-gen-wrapper` | `(x) => Effect.gen(function* () {…})` | `Effect.fn('name')(function* (x) {…})`, `Effect.fnUntraced` |
| `no-data-error` | `Data.TaggedError`, `extends Error` | `Schema.TaggedError<E>()('E', { … })` |
| `no-base64` | `atob`, `btoa`, `Buffer` base64 | `Base64.encode` / `Base64.decode` from `effect/encoding` |
| `no-listener` | `addEventListener` | `Stream.fromEventListener`; or `Effect.acquireRelease` that adds and removes it in a `Scope` |
| `prefer-schema` | `type T = { a: string }` | `const T = Schema.Struct({ a: Schema.String })`, `type T = typeof T.Type` |
| `no-ts-comment` | `@ts-ignore`, `@ts-expect-error` | the fix |
| `fn-boundary` | `export const f = (x) => Effect.…` | `export const f = Effect.fn('module.f')(function* (x) {…})` |
| `untested-module` | a `src/` module no test imports | a test for it |

More of Effect worth reaching for: `Match` for a choice over tags or literals; `Struct`, `Record` and `Array` for data;
`Duration` for every span of time; `Schedule` for retries and polling; `Redacted` for secrets; `Config` for settings;
`Stream` for anything that arrives over time; `Effect.cached` for a value made once; `Layer` to wire services.

## Allowances

A place that must stay as it is says why, on its line or the line above:

```ts
// effect-allow(no-run): the edge — record() is how a page without Effect starts the recorder
```

A hot path, measured as one, may allow rules for its whole file, in its first 60 lines:

```ts
// effect-allow-file(no-loop, no-let, no-nullish-compare): runs once per DOM node in every mutation; plain code inside one Effect.sync
```

What is hot here: the recorder's work per DOM node and per mutation (`src/record-dom/capture.ts`), and the player's
work per node it draws (`src/player-dom/play.ts`). The rule for them: the file is entered through one
`Effect.fnUntraced` / `Effect.sync`, its types are as strict as anywhere else (no casts, no `any`), and only the
per-node loop is plain. What the tab loads is measured by `scripts/cost.mjs`; a change that adds to it says by how
much in `CHANGES.md`.

## What must not change

- **The wire and the log are additive.** A console on a newer core reads a visit an older one recorded
  (`CHANGES.md`). A Schema that replaces hand parsing decodes exactly what the hand parsing accepted.
- **Every export a product imports keeps working.** Its types may only become more precise. The products' own tests
  run on every release (`scripts/release.mjs`).
