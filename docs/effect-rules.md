# Effect rules

How the core is written, and what holds it there. Effect's own guide is the authority: `node_modules/effect/AGENTS.md`
and its `ai-docs/src/`. Never write an Effect API from memory: read `node_modules/effect/dist/<Module>.d.ts`.

```bash
pnpm check    # types, Effect's checks, the lint and effect-lint, side by side
```

| Check | What it holds |
| --- | --- |
| `scripts/effect-check.mjs` | Types, and the Effect checker's 146 rules (`@effect/tsgo`, severities in `tsconfig.json`). No findings |
| `scripts/effect-lint.mjs` | What that checker has no rule for (below). No places |
| `oxlint` | Dropped promises |

## An error is caught at the earliest of

1. **The types.** A fixed set is a union of literals, never `string`. Ids and sequence numbers are branded. "None" is an
   `Option`, never `-1`, `''`, `0` or `NaN`. No cast, `any` or `!`: a value from outside is decoded by a Schema, once,
   and its type travels from there. A choice names every case, so a new one fails to compile.
2. **A test.** Every module has one; time is the `TestClock`, a service a fake in a `Layer`.
3. **A tagged error** raised where it goes wrong, with the fields that explain it. Never a bare string, never swallowed:
   an error that is dropped on purpose is logged, or says why not.
4. **A span.** Every operation is an `Effect.fn('replay.<area>.<verb>')`, its visit and sizes as attributes.

## How it is put together

- **Can it fail, wait or touch the outside world? Then it is an Effect.** Total, synchronous code stays a plain function,
  over Effect's data modules (`Array`, `Record`, `String`, `Number`) where they add a type.
- **A choice a product may make differently is a service** (`Context.Service`, `Context.Reference`), provided by a `Layer`.
- **One run, at the edge**: `record()`, `handler()`, `middleware()`, `viewer()`, the Vite plugin. Everything else composes.
- **A tab pays for every byte.** The recorder and the player load no `effect/Schema` and no `HttpClient`
  (`test/browser.test.ts`): their Schemas are types alone, and Predicate reads the values. `scripts/cost.mjs --payload`
  says what a change costs, and `CHANGES.md` says it when it rises.

## State that limits other state is a machine

Two or more values that decide what each other may be (a flag and a timer, a request under way and "stopped", a wait and
how often it was tried) are one state machine, said with [Interlock](https://github.com/turbotobias/interlock) in `<name>.machine.ts`
beside the code. One value that nothing else depends on stays a plain value.

- **What ships is written from it**: `pnpm machines` writes `<name>.written.ts` (and `swift/Machines/*.machine.ts` as Swift), which imports
  nothing: a product needs no Interlock, and a page downloads the answers alone. `test/machines.test.ts` holds them together.
- **`src/host.ts` runs it** where it waits or has work under way: one timer, the commands in order, work ended with its state. It is
  Interlock's own file, copied. A page's first load steps its machine by hand (`src/browser/late.ts`).
- **A test holds it**: `check` goes through every state it can reach (`problems` is `[]`), with what must never be as its laws, and `apart` asks
  the written file every case found.
- **What a machine cannot hold stays beside it** (a worker, an element, an answer): put there by a command or by work, never read to decide.
- What happens for every node, every draw or every move of a pointer stays plain: a machine is asked when something begins, ends or waits.

## effect-lint's rules

| Rule | Instead of | Use |
| --- | --- | --- |
| `no-try`, `no-throw` | `try`/`catch`, `throw` | `Effect.try({ try, catch })`, `yield*` a tagged error, `Effect.catchTag` |
| `no-promise` | `Promise.all` and the like | `Effect.all`, `Effect.forEach`, with their `concurrency` |
| `no-cast`, `no-non-null`, `no-any`, `no-unknown` | `x as T`, `x!`, `any`, `unknown` | a Schema decode, a Predicate, `satisfies`; `unknown` only as what a Schema decodes |
| `no-nullish-compare` | `x === null`, `x !== undefined` | `Option.fromNullishOr`, `Option.match`, `Predicate.isNotNullish` |
| `no-typeof`, `no-in` | `typeof x === …`, `'k' in x` | `Predicate.isString` …, `Predicate.hasProperty`, a Schema |
| `no-let`, `no-loop` | `let`, `for`, `while` | `Array.map`, `Array.reduce`, `Effect.forEach`, `Ref`, `Stream` |
| `no-run` | `Effect.run*` | compose; run once, at the edge |
| `no-base64` | `atob`, `btoa`, `Buffer` base64 | `Base64` from `effect/encoding` |
| `no-listener` | `addEventListener` | `Stream.fromEventListener`, or `Effect.acquireRelease` |
| `prefer-schema` | `type T = { a: string }` | `Schema.Struct`, its type as `typeof T.Type` |
| `no-ts-comment` | `@ts-ignore`, `@ts-expect-error` | the fix |
| `fn-boundary` | `export const f = (x) => Effect.…` | `export const f = Effect.fn('replay.area.verb')(function* (x) {…})` |
| `untested-module` | a `src/` module no test imports | a test for it |

## Allowances

Native stays where Effect adds no type, no guarantee and no telemetry, or where a tab would pay for it. The place says
why, with a number where there is one, on its line or the line above:

```ts
// effect-allow(no-run): the edge: record() is how a page without Effect starts the recorder
// @effect-diagnostics-next-line globalFetch:off the recorder's one request; HttpClient is 20 kB of a guest's page
```

Hot paths and what every visitor downloads are plain code, each file saying so in its first lines with
`effect-allow-file(…): <reason>`. Their types are as strict as anywhere else, and one Effect or one plain function enters
each:

- **In a recorded page**, with no Effect at all but its guards (`test/browser.test.ts` holds them to it):
  `src/browser/record.ts`, `marks.ts` and `marks-page.ts`, `src/record-dom/engine.ts`, `watch.ts`, `pack.ts`, `page.ts` and `touch.ts`,
  `src/record-marks/engine.ts`, `kept.ts` and `client.ts`, `src/marks/plain.ts` and `count.ts`, `src/story/gather.ts`,
  `src/canvas/take.ts`.
  `record_page`, `capture` and `start_marks` are the Effects around them.
- **In an Effect UI app**, whose page has Effect already: `src/record/frames.ts`, which every `update` goes through.
- **In the player**: `src/player-dom/page.ts`, `play.ts` and `film.ts`; `src/canvas/screen.ts`; the lookups of `src/player/index.ts`.

After a change to one, `node scripts/stress.mjs --base <the last release>` says what it costs on a big page,
`node scripts/formats.mjs --base <the last release>` the same for the marks and the log, and `node scripts/fuzz.mjs`
whether what is drawn is still what was there. After one to `src/canvas`, `node scripts/canvas.mjs --cost` says both, in
Chromium and in WebKit.

## What must not change

- **The wire and the log only grow.** A console on a newer core plays a visit an older one recorded. A Schema in place of
  hand parsing accepts exactly what the parsing did.
- **Every export a product imports keeps working**; its types may become more precise. Every product's tests run before a
  tag (`scripts/release.mjs`).
