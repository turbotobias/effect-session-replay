# effect-session-replay with Effect

Everything in the [README](../README.md) is built from Effect services, and every one of them is yours to replace.
This page is for when one line is not enough: your own gate, your own storage, your own console.

The one-line pieces as Effect values:

```ts
import { recording } from 'effect-session-replay'            // Effect<void>: fork it in the tab
import { routes } from 'effect-session-replay/handler'       // a Layer of HttpRouter routes: merge it into your router

yield* Effect.forkScoped(recording({ endpoint: '/api' }))
HttpRouter.serve(Layer.mergeAll(AppRoutes, routes({ bucket: env.REPLAYS, watch })))
```

## Why Effect

- **Every product decision is a seam, and every seam is a service.** You implement the core by providing Layers, and
  the compiler names whatever is missing: `record_page()` is an `Effect<never, never, ReplayTransport | ReplayPages |
  ReplayGate>` until you give it those three.
- **Every boundary is a span.** The send, the unzip, the store, the ingest and the drawn report are each an
  `Effect.fn`, so a visit shows up in your traces without extra code.
- **The wire is `HttpApi` and `Schema`.** The `ingest` and `watch` groups use typed endpoints, failures are
  `Schema.TaggedError`s with HTTP statuses, and chunks are versioned Schemas that only grow. Mount the groups with
  `HttpApiBuilder`, or use the ready routes with `HttpRouter`.
- **Conformance runs on your Layers.** `effect-session-replay/conformance` runs the core's promises through your own gate,
  bucket and words in your own tests. `untouched` fails if your installed copy differs from the release by a byte.
- **Plain code where it must be.** The gate runs on every first page load, so it is a few hundred bytes of plain
  functions, with no Effect runtime and no Schema. The players' models are total, synchronous functions.

## Three formats, one store

| Format | Records | Recorder → player model | For |
| --- | --- | --- | --- |
| `eui-log` | An `@effect/ui` app's message log: states, not pixels | `record` → `player` | Apps built on Effect UI |
| DOM | Any page as it was drawn, a film of it: every change, the pointer, the fields masked | `record-dom` → `player-dom` (`dom_player`) | Everything else, and any bug you cannot make again |
| marks (`tt1`) | Pointer, scroll and taps; the page itself is drawn from your site | `record-marks` → `player-marks` | Static sites |

All three share the gate, the visit, the transport, the head, the story and the store.

On a page that runs no Effect, `record()` and `record_marks()` (both from `effect-session-replay`) are the second and the
third as plain functions. `record_marks()` takes `endpoint`, `private`, `cookie`, `block`, `chat`, `language`, `wrote`, `here`,
`cut` and `visit_key`, each with a default.

## Install

```jsonc
// package.json: pin a release tag. The lockfile pins its commit.
"effect-session-replay": "github:turbotobias/effect-session-replay#v0.14.1",
"effect": "4.1.5"             // exact peer, and the only one (@effect/ui too, for eui-log)
```

There is no install script, and no build step for you: `src/` is what bundlers and Workers read, and `dist/` (Node's
`node` condition) is its build, committed. Imports carry no file extension, so your type checker reads the core as your
own source.

## Wire it in four parts

**1 · In the tab** ([`examples/tab.ts`](../examples/tab.ts)): the gate decides first, and only then is the recorder fetched.

```ts
const RULES: TGateRules = { cookie: 'shop_replay', private: /^\/(account|checkout)/ }
const seams = Layer.mergeAll(
  ReplayGate.layer({ cookie: RULES.cookie }),
  ReplayPages.layer({ private: RULES.private }),
  ReplayTransport.layer('/api'),
)
if (not_recorded(tab_now(), RULES) === null) {
  const { record_page } = await import('effect-session-replay/record-dom')
  Effect.runFork(record_page({ build: 'shop@2026-12-06' }).pipe(Effect.provide(seams)))
}
```

**2 · At the Worker** ([`examples/worker.ts`](../examples/worker.ts)): the ingest a tab sends to, and the watch routes a
console reads, behind your own sign-in.

```ts
const seams = Layer.mergeAll(
  Replays.layer.pipe(Layer.provideMerge(ReplayStorage.layer(env.REPLAYS))), // R2, or sql_storage over a SqlClient
  ReplayGate.layer({ cookie: 'shop_replay', admits: rate_limit }),
  signed_in(console_key), // your ReplayWatcher: an HttpApiMiddleware
)
HttpRouter.addAll([
  HttpRouter.route('POST', '/api/replay/:id/:seq([0-9]+)', chunk_route),
  HttpRouter.route('GET', '/api/admin/replays', list_route),
  // forget, open, a chunk, drawn: the whole list is in examples/worker.ts
]).pipe(HttpRouter.provideRequest(seams))
```

**3 · In the console:** read a visit with the format's player model (`events_in`, `censorer`, `story_of_dom`, …), draw
it with your own components, and say it in your own `ReplayWords`. The core ships the model; `effect-session-replay/viewer` is one ready page built on it, for those who want no console of their
own.

**4 · In your tests:** `assert.deepStrictEqual(failures(yield* conformance(PRODUCT)), [])`, plus
`untouched({ package_dir })`. [`src/testing/door.ts`](../src/testing/door.ts) is a complete sample product, and
[`test/door.test.ts`](../test/door.test.ts) runs conformance on it.

## The seams

| Service | What you decide | Default |
| --- | --- | --- |
| `ReplayGate` | Your opt-out cookie, and how much an address may send (`admits`) | Required |
| `ReplayPages` | Where the tab is, which pages are never recorded, what the console calls a page | Required |
| `ReplayTransport` | The ingest's base path | Required |
| `ReplayStorage` | Where replays are kept: an R2 binding, or your SQL (`sql_storage`) | Required at the Worker |
| `ReplayWatcher` | Who may watch: your console's sign-in (`HttpApiMiddleware`) | Required at the Worker |
| `ReplayMask` | What a DOM recording never shows | `[data-replay-mask]`, `[data-replay-block]` |
| `ReplayStory` | Whether the story is collected, and how a request path is cut | On |
| `ReplayVisits` | Your say over each chunk: keep it, or `over` (410, and the tab stops) | Keep all |
| `ReplayShare` | Which visit the DOM recorder records: its own, one a reader shared, or none | Its own |
| `ReplayEvents` · `ReplayIdentity` · `ReplayTags` · `ReplayWords` | A visit begun · who is signed in · tags on the head · the player's words, per language | No-op / English |

Each seam is a `Context.Service` (required) or a `Context.Reference` (with a safe default). The table in
[DESIGN.md](../DESIGN.md#the-seams-as-services) gives the full contract of each.

## A visit's story

Every recorder collects the same marks beside its format: our script's errors, requests to your site that failed or
were slow, rage taps (three within a second), dead taps (a tap on something tappable that changed nothing), page
loads, and your own steps (`say_step('paid')`, `say_problem(what)` from `effect-session-replay/say`). The head counts them, so a
console can list "visits with a failed request" without opening any.

## When a replay draws nothing, it says so

![The replay goes white mid-visit; the player names the problem, drawn_problem → 'blank', and tells the site](white.gif)

Each player checks what it drew against the visit: `drawn_problem` (DOM), `marks_drawn_problem` and `log_problem`.
It then reports to your watch routes with `tell_drawn` (`POST …/replays/:name/drawn`), and the store keeps the report.
`scripts/probe.mjs` records and plays one real visit in each product every night, through production, and pages a
person if any player drew nothing.

## Privacy, by construction

- **Not recorded at all:** machines, readers who sent GPC or DNT, your private pages, and your own browser (the cookie).
- **What is typed is always masked**: a field's value is stars, a value a script set too. Blocked parts and every
  frame are left out of the recording entirely.
  `Schema.Redacted` fields leave the tab as `{ "~redacted": true }`.
- **What is drawn on a canvas is recorded only if you name it**: `canvas: '#map'`, an option of `record()`, `record_page` and
  `start_recording` alike. Nothing in a picture can be masked; one in a part `ReplayMask` names, or on a private page, is
  never taken. A console of your own, over the log, draws it with `canvases_at(log, at)` and `draw_film(canvas, film)`
  (`effect-session-replay/player`).
- **Your own bucket**, never a public one. Thirty days, by a lifecycle rule or `Replays.sweep`.
- **The core never stores a postal code or coordinates.** It reads the browser, the device, the country and the
  town (`where_of`).

## Subpaths

`domain` `gate` `seams` `api` `server` · `record` `player` (eui-log) · `record-dom` `player-dom` · `marks`
`record-marks` `player-marks` `server-marks` · `story` `say` `health` · `conformance` `conformance-marks` `untouched`
`testing` (a bucket in memory and a sample product's seams). [DESIGN.md](../DESIGN.md#what-the-core-owns) says what each
one owns.

## For agents

1. Read [`examples/`](../examples) first: both files type-check with the core (`pnpm check`). Then read
   [DESIGN.md](../DESIGN.md) for the why, and [CHANGES.md](../CHANGES.md) for what each version asks of a product.
2. **Never write an Effect API from memory.** Use `node_modules/effect/AGENTS.md`, `ai-docs/src/` and
   `dist/*.d.ts`.
3. If something can fail, block or touch the outside world, it is an Effect with a named `Effect.fn` span. If it is
   total and synchronous, it stays a plain function.
4. **Nothing of a product goes in the core.** If a product needs something, add a seam with a default. A product
   never edits its pinned copy.
5. The log and the wire only grow: a console on a newer core must read what an older one recorded.

## Develop

```bash
pnpm install
pnpm check                      # types, Effect's checks, the lint and effect-lint (docs/effect-rules.md)
pnpm lint                       # oxlint alone, its type-aware rules on tsrs (`tsrs --lint`)
pnpm test                       # vitest, Chromium for the players
node scripts/film.mjs           # the films above: the core's own recorder and player, filmed with scrawl
node scripts/release.mjs 0.5.2  # tags only if every product in products.json stays green on it
```

