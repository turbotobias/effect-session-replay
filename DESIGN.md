# The replay core

One session replay, written once, used by **Pace** first and later by **Keawloon**, **Setyang** and **Desk**. Each
product pins a version and adds only what is its own (who it never records, its pages, its console's sign-in, its
words) through typed seams. Nobody edits the core from inside a product, so it is always clear who answers for what.

It starts as Pace's D598 replay (2026-12-05): Effect UI's message log recorded in the tab, trimmed, gzipped, kept in
the product's own bucket, and played in its console as states, not pixels.

## Two rules

- **Nothing of a product lives in the core.** If something is needed, add a seam.
- **A product never edits the pinned core.** A fix goes into the core, then the product moves its pin.

## Why one source, not a copy

D598 was one day old and lived inside Pace's `apps/web`: tied to Pace's gate, account and console, and recording only
`@effect/ui` apps. Keawloon records with rrweb, which it hardened the same day. Copies drift (chat-core's DESIGN.md
counts Desk's copy of Counter's chat: 59 files different and 42 missing two weeks later). So this is one repository, a
pinned version in each product, and customisation only through the seams below. chat-core already proves the shape.

## The stack

| Piece | What for | Pinned |
| --- | --- | --- |
| `effect` 4 | Schemas, services, the recorder's fibres, the ingest's `HttpApi`, the store | Exact peer, the same as Pace's catalog (`4.1.5`) |
| `@effect/ui` | `MessageLog`: what the recorder records, and the Wire version a chunk is in | Exact, optional peer, the snapshot Pace pins (`pkg.pr.new … @9a74c82`) |

The DOM format took `@rrweb/record` as a peer from v0.2.0 to v0.5.2. From v0.6.0 its recorder and player are the core's
own (`record-dom/watch.ts`, `player-dom/play.ts`), on the same wire, so nothing but `effect` is needed.

Effect only, and from v0.6.0 nothing else. No framework code: no React, no Tailwind, no product's design system. The player's *model* is the core's;
drawing it is the product's, with its own components.

The `@effect/ui` pin matters more than most. A chunk carries `MessageLog.wireVersion`, and a frame is the Wire of the
snapshot that recorded it. A product on another snapshot would record another Wire, so the peer is exact. Moving it is
a core release before it is a product's bump.

## What the core owns

| Subpath | What | Effect pieces |
| --- | --- | --- |
| `effect-session-replay/domain` | The versioned Schemas: the head (`ReplayHead`, `ReplayWhere`, `Replay`), the chunk (`LogChunk`: format, Wire version, build, frames, the side samples), ids, names and keys, what the head keeps of a browser, the head's header and what it lets go when it is too heavy. `trim`: what the recorder leaves out before it encodes, and its marks (`~same`, `~moved`, `~truncated`). `filled` and `stand_ins` for a reader | `Schema`, brands, tagged unions; plain functions (R1) |
| `effect-session-replay/gate` | Who is never recorded, decided before the page mounts: machines, a reader who asked not to be followed (GPC, DNT), a tab that cannot gzip or keep its visit, a browser marked as the owner's, a private page. In every page's first load, so no Schema and no Effect, a few hundred bytes | Plain functions |
| `effect-session-replay/who`, `/who-mark` | Who made a visit, or anything else a product writes down: a person, the owner, an agent, a test, a robot, and what said so (v0.15.0); and the owner's signed mark |
| `effect-session-replay/record` | The recorder: the log the runtime is mounted with, the stream beside it (scroll, pointer, presses, the window, the tab hidden, the page), encoding in the browser's idle moments, a gzipped chunk every ten seconds and when the tab is hidden, the visit kept across pages in the tab, the owner's tab stopping and deleting what it sent | `MessageLog.makeEncoder`, `HttpClient`, `Scope` |
| `effect-session-replay/api` | `ReplayApi`, the wire: the `ingest` group (a chunk, a tab forgetting its replay) and the `watch` group (a page of the list, one replay opened, one chunk, a replay deleted), behind `ReplayWatcher` | `HttpApi`, `HttpApiGroup`, `HttpApiMiddleware`; `Schema.TaggedError` with statuses |
| `effect-session-replay/server` | The store (`Replays`) over the product's bucket; the handlers of both groups; what the Worker reads off the address (`where_of`); retention | `Context.Service`, `Effect.fn` on every method, `HttpApiBuilder` |
| `effect-session-replay/player` | The player's model: a visit's chunks as one log, its span, its parts, a part's state at a moment, the moments on its line, the stage (window, page, scroll, pointer, presses, hidden), the build notice, the clock | Plain functions (R1) |
| `effect-session-replay/record-dom` | The DOM recorder (v0.2.0): a page recorded as it was drawn (the core's own capture from v0.6.0: the picture with its stylesheets whole, every change, the pointer, taps, scrolls, fields, dialogs, popovers, adopted styles), on the same gate, visit, transport and head; masked, held until a person's touch, sent in chunks, stopped at 2 h or a 410 | `Effect.fn` on every send, `Scope`; no Schema, no `HttpClient` |
| `effect-session-replay/player-dom` | The DOM player (v0.6.0, `dom_player`: the visit drawn in a sandboxed frame at any moment, played, followed live; hover found under the pointer as a browser finds it) and its model (v0.2.0): chunks to events, the line, where a live follow starts, what was kept back drawn as kept back | Plain functions, one `Effect.fn` (unzip) |
| `effect-session-replay/story` | A visit's story (v0.4.0): its marks (our errors, requests failed or slow, rage and dead taps, loads, the product's steps), the summary a list filters by, and what a console says of them. No DOM: a Worker reads it (`tsconfig.worker.json`); the collector every recorder runs is the recorders' own (`src/story/collect.ts`) | Plain functions, no Schema |
| `effect-session-replay/say` | What a product's page says of itself (v0.4.0): `say_step`, `say_problem`, `hear_early` | Plain, a few hundred bytes |
| `effect-session-replay/sources` | Where a visit came from and signs of how it went (v0.14.0): `source_of`, `signals_of`, `sources_of`, over a head or a marks product's row | Plain functions |
| `effect-session-replay/funnel` · `/funnel-answer` · `/funnel-api` | How far visits got along named steps (v0.14.0): `funnel_of`, `left_at` · the answers a console decodes · its wire, `FunnelApi` | Plain functions · `Schema` · `HttpApi` |
| `effect-session-replay/heat` · `/server-heat` · `/heat-answer` · `/heat-api` | Heatmaps (v0.14.0): a visit's taps and depth, their sums, and the layer that draws them · the two routes, over `HeatVisits` · the answers a console decodes · their wire | Plain functions · `Context.Service` · `Schema` · `HttpApi` |
| `Package.swift`, `swift/` | The iPhone recorder (v0.14.0), a Swift package of its own: it meets the core at the wire | None |
| `effect-session-replay/seams` | The seams below, each a service with the core's default where one is safe | `Context.Service`, `Context.Reference` |
| `effect-session-replay/conformance` | The suite a product runs against its own seams | Effect |
| `effect-session-replay/testing` | A bucket in memory, a sample product's seams | Layers |

### The log, versioned

- **A chunk says what it is in:** `format: 'eui-log'`, `wire` (`MessageLog.wireVersion`) and `build` (the product's
  build name). A head says `format` and `build` too. A head without `format` is a product's older recorder (Pace's
  rrweb, before 2026-12-05), which the core does not read and does not refuse.
- **Every frame is the Wire `MessageLog.makeEncoder` wrote:** each Model, message, prop and query result encoded
  through its component's own Schemas. **Every `Schema.Redacted` is sent as `{ "~redacted": true }`.** Privacy
  follows the types: what a product redacts in its Schemas never leaves the tab.
- **A message keeps its `_tag` in clear**, so what readers did can be counted across visits.
- **Schemas only grow.** A new field on the head is `Schema.optionalKey`; a new side sample is a new member of the
  union. A player reads every chunk it was ever sent: a frame it cannot read is left out, never the chunk.

### The recorder

- **It costs a tab that is not recorded nothing:** the gate is decided before the page mounts, and only then is the
  recorder's chunk fetched. `@effect/ui`'s no-op log stays in place otherwise.
- **It costs a recorded tab little:** an entry is pushed on a list; encoding waits for the browser's idle moments, a
  few milliseconds at a time. Pace measured it under a millisecond per update on a slow phone (D598's commit).
- **It never sends what it should not:** a private page's entries and samples are dropped; anything past 200 kB is
  sent as its size; the owner's tab marks the browser, stops, and deletes what it sent.

### The ingest

- **Public**, because every reader's tab sends there, so everything a tab says is checked: the id is 32 hex digits,
  the number at most 4,999, the head decodes and is under 2,048 characters, a chunk weighs at most 2 MB, and an address
  sends at most what the product's `ReplayGate.admits` lets it.
- **A browser marked as the owner's is answered as though kept**, and nothing is kept.
- **The chunk first, then the head:** a head that names a chunk the bucket lost would open to a gap; a chunk without
  its head is only not listed yet.
- **A visit's first chunk kept is told** to the product's `ReplayEvents`, after the answer.

### Retention

- **Thirty days** (`RETENTION_DAYS`). On R2, a lifecycle rule on the product's own bucket does it:
  `wrangler r2 bucket lifecycle add <bucket> replay-30d --expire-days 30` (`RETENTION_RULE` says it).
- **A store with no lifecycle rule** runs `Replays.sweep(before)` from its own schedule: every head whose visit ended
  before the moment goes, with its chunks.
- **Its own bucket**, never a prefix of a public one: a replay is somebody's visit.

### The player's model

- **It draws the states, not the page.** The log is the reader's Models, never their pixels; drawing the page again
  would mean mounting the reader's whole app inside the console. A part's state is read as the reader's build sent it
  and never run again, so a visit from an older build reads as it was. The build notice says when they differ.
- **Plain functions** over a visit's chunks: `visit_log_of`, `span_of`, `parts_of`, `state_at`, `moments_of`,
  `stage_at`, `build_said`, `clock_said`, `play_said`. The words they say are `ReplayWords`'.

## The seams, as services

A product implements the core by providing Layers; the compiler names whatever is missing.

| Service | What it decides | Kind | Pace gives |
| --- | --- | --- | --- |
| `ReplayGate` | **Who may record:** the cookie a browser's choice is kept in (`off`, never recorded; `on`, recorded all the same), and how much an address may send (`admits`) | `Context.Service`; its first-load half is plain `TGateRules` | `pace_replay`; `REPLAY_LIMIT`, sixty a minute an address |
| `ReplayWatcher` | **Who may watch:** the console's sign-in, in front of every `watch` endpoint | `HttpApiMiddleware` | `watched_behind`: its admin gate (`run_admin`) already stands around the routes |
| `ReplayIdentity` | **Who the page found signed in**, told to the recorder: a reader, or the owner, whose tab stops | `Context.Reference`, default hears nothing | The session read (`ReadSession`) tells it |
| `ReplayStorage` | **Where replays are kept:** the bucket the chunks and heads go in (R2's binding, or anything shaped like it), or the product's own database (`sql_storage` over its `SqlClient`, the core's table `replay_object`, v0.2.0) | `Context.Service` | `pace-replays`, heads as R2 metadata |
| `ReplayTransport` | **Where the tab sends:** the ingest's base path, which the product mounts the `ingest` group under, and the `HttpClient` | `Context.Service`, plus `HttpClient` | `/api` (so `/api/replay/:id/:seq`) |
| `ReplayPages` | **How the product names its screens:** where the tab is (`here`), which screens are never recorded (`private`), and what the console calls a screen (`label`) | `Context.Service` | The path; `/admin`, `/orders`, `/settings`, the shop … |
| `ReplayWords` | **The player's words**, in each language the console speaks: a missing key is a type error | `Context.Reference`, English by default | English |
| `ReplayEvents` | **A visit begun:** told once, as the first of its chunks is kept, whatever its number | `Context.Reference`, default does nothing | Yes's `session_replay` event, unless from Google's network (D419) |
| `ReplayOurs` | **Whose visit it is** (v0.15.0): a person's, the owner's, an agent's, a test's or a robot's, and what said so; kept with the visit, which is left out of every count of people | `Context.Reference`, default by what the browser says of itself; `ours_layer` reads the owner's signed marks | `ours_layer`, its admin session |
| `ReplayShare` | **Which visit the DOM recorder records** (v0.2.0): its own, the product's by its id (a reader who ticked "share my visit"), or none; and when the product changes its mind | `Context.Reference`, default its own | — (Keawloon: the chat's box) |
| `ReplayMask` | **What a DOM recording never shows:** the reader's own details (`personal`), the parts left out (`blocked`), the keys cut from each chunk's JSON (`cut`) | `Context.Reference`, default `[data-replay-mask]`, `[data-replay-block]`, nothing cut | — |
| `ReplayTags` | **What the tab tells beside its head**: whose visit, its language | `Context.Reference`, default none | — |
| `ReplayStory` | **A visit's story** (v0.4.0): whether its recorders collect it, and how a request's path is cut | `Context.Reference`, default on, `cut_path` | — (Keawloon: its `cutPath`) |
| `ReplayVisits` | **The product's say over each chunk at its Worker**: before it is kept (`over` answers 410 and the tab stops), after, which tags the store keeps, and a visit a tab forgot | `Context.Reference`, default keeps all | — (Keawloon: its `visit` rows, its caps, its robots) |

What the core reads off the request — the browser, the device, the country and town, the network — is the core's
(`where_of`): Cloudflare's `request.cf`, never the postal code or the coordinates.

## Conformance

`effect-session-replay/conformance` runs the core's promises through a product's own Layers, in-process, and answers a list of
checks. A product runs it in its own tests. It proves that:

- the product's gate never records a machine, a reader who asked not to be followed, or its own private screens,
  and records its public ones;
- a browser marked with the product's cookie is answered as though kept, and nothing is kept;
- a visit says who made it: an AI agent's browser is labelled by its name, and a mark nobody signed changes nothing;
- a chunk sent through the product's mounted ingest is kept, listed newest first, opened, read back byte for byte,
  and forgotten whole, in the product's bucket;
- a head that is not one, a chunk too large and an address past its rate are refused with the right status;
- the product's words cover every key;
- a visit's first chunk is told once, and its second is not.

## Did it draw: the checks, the reports and the nightly probe (v0.5.0)

A replay that does not draw is a failure someone must hear of, never a page a person looks at and gives up on.
On 2026-12-06 every Keawloon replay had played white for a day, and every test, walk and check was green, because
none of them drew a visit. Three things stand against it now:

- **Every player checks what it drew**, with its format's check (`drawn_problem`, `marks_drawn_problem`,
  `log_problem` and `drawn_or_problem`; one list of problems, `REPLAY_PROBLEMS`), and **tells its product**
  (`tell_drawn`, `effect-session-replay/health`) at its watch wire's `…/drawn`. The Worker keeps each report once (a visit, a
  player, a problem) under `drawn/`, logs it, and counts the last day at `…/health`.
- **A probe plays a visit in every product every night** (`scripts/probe.mjs`, launchd `com.effect-session-replay.probe`,
  04:20). It records with the product's production recorder, sends to production's door, reads its visit back,
  plays it in that format's player in Chromium (and in the product's own where one plays without a sign-in), reads
  the count, and pages a person when anything is wrong. Its browser's gate cookie says `probe`: the gate records it
  though it is a machine, and the Worker keeps its visit apart under `probe/` — listed nowhere, told to nothing of
  the product's, read back once and gone. It opens the product's public pages, or an invented one where the product
  records only a visit a guest shares, and types nothing.
- **It checks the visit's story too** (v0.4.0's): three taps on a heading and a request to the probe's own missing
  page (answered by the probe, never the product) must come back as `rage` and a failed `request` in the story its
  format's player reads, and be counted in the summary that went with the chunks (for DOM and log, the head the
  Worker kept). A recorder that stopped collecting, or a door that dropped the summary, pages like a white page.
- **Every format plays in Chromium in the core's own tests** (`test/play.test.ts`), and both conformance suites hold
  every product to the probe's door and the count.

## How a product uses it

```
effect-session-replay/                github.com/turbotobias/effect-session-replay (public, Apache-2.0)
  package.json              one TS package; effect and @effect/ui as exact peer dependencies; subpath exports
  src/domain gate record api server player seams conformance testing
  products.json             every product on the core, and what each other one waits for
  MANIFEST.json             the release's files and their hashes (written by release.mjs)
  scripts/adopt.mjs release.mjs verify.mjs   CHANGES.md  DESIGN.md
```

- **The pin:** `"effect-session-replay": "github:turbotobias/effect-session-replay#v0.1.0"`, the commit pinned in the lockfile. It ships
  TS source with no build and no install script. Relative imports carry no extension, so a product's type checker reads it
  as its own source whether or not it allows `.ts` specifiers.
- **Wiring a product** takes four parts:
  1. the client asks the gate with the product's `TGateRules` and, for a tab it lets record, loads the recorder and
     mounts the page with its log;
  2. the Worker mounts the `ingest` group under the product's base, with its `ReplayGate`, `ReplayStorage` and
     `ReplayEvents`;
  3. the console mounts the `watch` group behind its own sign-in (`ReplayWatcher`), and draws the player's model with
     its own components and `ReplayWords`;
  4. a test runs conformance over the product's Layers, and `untouched` over its install (below).
- **Upgrading** is `node ../effect-session-replay/scripts/adopt.mjs 0.2.0 [product dir]`. It moves the pin, checks the product
  is on the core's `effect` exactly, and on `@effect/ui` exactly where it uses it, prints
  `CHANGES.md` from the product's version to the new one, runs the product's conformance test, and checks the install
  is the release's (`verify.mjs`).

## How a change reaches every product, and nothing else does

One core, several products, several sessions working at once. Two things must hold: a change to the core reaches
every product the same way, and no change made for one product can break another.

- **The core changes only by release.** `node scripts/release.mjs <x.y.z>` makes one, and makes it only if every
  product in `products.json` is green on it. It:
  1. refuses unless the core is on `main`, clean, level with origin, and `CHANGES.md` has the version's section;
  2. writes the version and `MANIFEST.json` (every file a product runs, hashed) as the release's commit;
  3. runs the core's types and tests;
  4. pushes that commit as `release-candidate` (never `main`), and for each product, in a scratch worktree of its own
     branch, moves the pin to it, installs, and runs the product's own tests and `untouched`;
  5. tags and pushes only when all of them are green. A red product leaves no tag and `main` as it was.

  A product that joins with a release has no core on its main to move yet: `--branch <product>=<branch>` checks it on
  the branch that moves it (Keawloon, v0.2.0), and products.json names its main from then on.

  Two sessions changing the core at once cannot both release blind: a release is made level with `origin/main`, so
  the second rebases onto the first and its release checks every product again, with both changes in it.
- **Every product moves, by `pins`** (`~/.local/bin/pins`, the owner's Mac; owner, 2026-12-08: "move everything to
  the newest version all the time when it comes to internal dependencies"; until then each product moved by hand, and
  all four sat on v0.8.0 with v0.8.2 out). `release.mjs` ends with `pins check`, and launchd runs it every 30 minutes:
  each product that lags is moved in a worktree of its own by the same `adopt.mjs <x.y.z>` the release's check ran
  there, its lockfile must hold only that, its own checks run, and the move lands on its main by its own way (a push,
  or a pull request merged: Pace's `./pace merge`). Deploys stay the product's own. A product whose move fails lands
  nothing and stays on its tag: red in `heavy reds` for the next session there, the attempt on `pins/<target>`.
- **A product changes the core only through seams.** Its rules, words, storage and events are Layers in its own
  files. Its own test runs `untouched` (`effect-session-replay/untouched`), which fails when:
  - the pin is not a release's tag (a branch, a commit, a fork or a folder);
  - a patch, override or resolution names the core (package.json, the workspace root, `pnpm-workspace.yaml`,
    `patches/`);
  - the installed copy differs from `MANIFEST.json` by a byte, or has a file the release does not;
  - a file of the product's declares one of the core's services, as only a copy of the core would (what it builds
    into a folder git ignores is the pin bundled, and is not read).

  A seam that is missing is added to the core, by release, for every product.
- **Versions are semver**, read by what a product must do. A patch fixes; a minor adds (a seam with a default, a
  field, a subpath), and a product needs to do nothing; a major asks something of a product, and `CHANGES.md` says
  what. The log and the wire only grow, whatever the number: a console on a newer core reads what an older one
  recorded.

## Pace

Pace is the first product (v0.1.0). It keeps only its seams, in `apps/web`:

- `app/replay/gate.ts`: its rules (`PACE_RULES`: the `pace_replay` cookie, its private pages), for the first load.
- `app/replay/record.ts`: the recorder bound to its gate, pages and ingest (`REPLAY_INGEST`, `/api`, named in
  `app/eui/seam.ts` as every address is), its build and the key a tab keeps its visit under (`pace-replay`).
- `app/replay/signed.ts`: `ReplayIdentity` under the name its pages know (`SignedIn`), which `ReadSession` tells.
- `worker/api/replay.ts`: the core's ingest routes behind its limiter (`REPLAY_LIMIT`), telling Yes of a visit
  begun, unless from Google's network (D419).
- `worker/api/admin.ts`: the core's `watch` routes behind its admin gate, over its bucket (`REPLAYS`).
- `test/effect-session-replay.test.ts`: conformance over all of it.
- The rest (`app/replay/{shape,log,trim}.ts`, `worker/replays.ts`, `app/admin/replay-log.ts`, the clock in
  `replay-said.ts`) re-exports the core under the names Pace's pages and tests already import.

rrweb's player (`replay-player.ts`) and its words stay Pace's, for visits recorded before 2026-12-05, until they age
out (about 2027-01-02).

## Keawloon: the rrweb format (v0.2.0)

The owner's word on 2026-12-05 was to move the other products onto the core now, not after their pages are rebuilt.
Neither Keawloon nor Setyang draws its pages with `@effect/ui`: Keawloon's guest pages are its own HTML and scripts,
Setyang's are React. So the core takes a second format, `rrweb`, for any page that is not an Effect UI app (a head
with no `format` was already one: Pace's before 2026-12-05), with what Keawloon proved generic between 2026-11-06 and
2026-12-05: the DOM recorder, the DOM player's model with its hatched "Hidden for privacy" panel, and the store in the
product's own database.

Keawloon is the second product (v0.2.0), as chat-core's step 1 was. It keeps only its seams:

- `shared/replay.ts`: its gate's rules (`REPLAY_RULES`: a cookie never set, its staff's pages), the ingest's base
  (`/api`), the visit a tab shares (`rp-visit`, a uuid; the core's id is its 32 digits), the panel's words in English,
  Thai and Chinese.
- `client/record.ts`: `record_page` with `ReplayShare` from the chat's box, `ReplayMask` (`client/mask.ts`: a guest's
  own details, the chat, the card form, a booking's key) and `ReplayTags` (its language; the browser's key, a chat's
  code or a booking's token, which tie the visit to its guest and are never kept).
- `client/page.ts`: the core's gate (`not_recorded`) decides the box's default.
- `worker/replay.ts`: the core's `chunk_route` and `forget_route` under `/api`, behind its limiter (`VISIT_LIMIT`),
  with `ReplayVisits` over its `visit` rows (worker/visits.ts: its caps, its robots, whose visit it is).
- `worker/replay-store.ts`: `sql_storage` over its D1 (`D1Client`), migrations/0105 the core's table to the letter.
- `client/watch.ts`, `client/app-replay.ts`, `client/visit-thumbs.ts`: `player-dom`'s `dom_player` (rrweb's
  `Replayer` before v0.6.0) over its `censorer` and `censor_rules`.
- `test/effect-session-replay.test.ts`: conformance with `dom` and `sql`, and `untouched`.

Visits recorded before the move stay in R2 (`keawloon-visits`) and stay watchable until they age out (14 days,
2026-12-19). Its staff's JSON endpoints and the iPhone app's (`/app/replay`, protocol v1) read both.

**A left-out frame holds nothing** (v0.3.3). rrweb records a blocked frame's page once it loads, attached to the
frame; the players draw the frame as a panel, so that page was built into the replay's own and every visit played
white. `left_out` drops it in the recorder and in the `censorer`, and `test/play.test.ts` plays visits in Chromium
through rrweb's own player, as Keawloon's draw them. A player asks `drawn_problem` once rrweb has drawn and reports a
white page to the product's telemetry; it never shows one quietly.

Setyang followed on marks instead (v0.3.2, below): its pages are the same for every visitor, so the marks say all.

**The core's own recorder and player** (v0.6.0). The owner, 2026-12-07: the core is Effect only, and a DOM replay is
"picture perfect … like a movie", because it is for the bug that cannot be made again. Marks draw today's page under
the visitor's pointer, so they cannot show what their screen showed; the DOM format can, and keeps it. rrweb is gone
from it: `record-dom/capture.ts` takes the picture and every change, `player-dom/play.ts` (`dom_player`) draws them,
on rrweb 2's wire, so a visit kept before plays too. What it does that rrweb did not: a modal dialog drawn modal and
closed by `close()`, a popover shown (`rr_popover_open`), styles a script adopted and changed in place (kept as one
`<style>` of the wire's own after `<body>`, read every 100 ms), hover found under the pointer after a move, a scroll or
a change (and a phone's tap kept hovered), a pointer's resting place never dropped by its sampling, words in `alt`,
`title`, `placeholder` and `aria-label` masked as text is, anything editable masked as personal (in its `data-*`
and `aria-*` too), a part left out later sent again as its size, a selector it cannot read stopping it before it
starts, rules written by script and a stylesheet loaded late recorded, no frame's page ever looked at. A shadow root's
inside is not recorded: no product draws with one. `test/play.test.ts` records a booking page with all of it in Chromium and compares, at four moments, every
part's place and size, its colours, and the dialog, popover, fields and scrolls with what the player drew. A guest's
page loads 31 kB gzipped to record (47 kB with rrweb), 13 kB of it the recorder (30 kB).

## turbotobias.com: marks (`tt1`, v0.3.0)

turbotobias.com is not an Effect UI app (server HTML, a few parts that wake in the browser), and it never recorded
the page: it records **marks** — where the pointer went, what was clicked and scrolled, which pages, and what the
reader did that says something (a link out, the chat, copying, leaving the tab, how far down each page). Its format,
`tt1`, came into the core whole, under the same name, so every recording it kept still reads:

- **`marks`**: the events (`MarkEvent`, `{ k, t, … }`, one JSON array a chunk), what a chunk says of itself in its
  address (`MarksAddress`: a beacon sets no headers), the device and the summary, and the tally of what the reader
  did, which the recorder keeps in the tab from page to page and the player counts again from all of it.
  `tally_rrweb` counts what it can of an rrweb visit, for the product's visits from before December 2026.
- **`record-marks`**: the recorder. Nothing typed is ever in it: a key is only that, a click names what was clicked
  and never a field's value; a field, `ReplayMarksBlocks.unnamed` and the chat are never named. A chunk every 5 s,
  gzipped, by beacon when the page goes; at most 30 minutes; the visit kept in `sessionStorage` under the product's
  key.
- **`server-marks`**: the door (`POST <base>/replays?id&seq&…`, a plain route: the address is the query string and a
  beacon's body is `application/json`) and the watch wire (`MarksWatchApi`: a visit's manifest and its chunks,
  behind `ReplayWatcher`). Chunks in `ReplayStorage` as `<id>/<seq4>`, marked `format: tt1`; an rrweb chunk carries
  none. `MarksStore` is the store over the bucket.
- **`player-marks`**: the player's model. The frame at a moment (the page, the window, the scroll, the pointer gliding
  or the finger pressing, the clicks that ripple, away), where playing goes next (over idle stretches when asked),
  the visit's line, and a moment in the product's words.
- **`conformance-marks`**: the suite a marks product runs against its own Worker: the gate, its words, a chunk kept
  byte for byte, the visit told once, the manifest and the chunks read back, a stranger kept out, and every refusal.

Its seams (`seams/marks.ts`), each named apart from the log's: `ReplayMarksBlocks` (what is never named, and the
product's chat), `ReplayMarksTags` (the page's language, and whether the reader wrote in the chat before),
`ReplayMarksVisits` (the product's own rows: what each chunk says of the visit, for its list), `ReplayMarksEvents`
(a visit begun) and `ReplayMarksWords`. `ReplayGate`, `ReplayStorage`, `ReplayTransport`, `ReplayPages` and
`ReplayWatcher` are the core's own, as for the log.

turbotobias.com keeps only its seams, in `apps/turbotobias`:

- `src/shared/replay.ts`: its rules (`RULES`: the owner's pages; the cookie is the core's, never set: the owner's
  visits are left out by the session the Worker reads), the key a tab keeps its visit under (`tt-replay`, as before),
  and `Edge`, what Cloudflare knows of the connection.
- `src/client/main.ts`, `src/client/recorder.ts`: the gate, then `record_marks` with its chat (`data-yes-chat`), its
  blocks and its language.
- `src/server/replays.ts`: `ReplayMarksVisits` over D1 (`replays`, with the visitor's details and whether it was the
  owner), its rate limit as `ReplayGate`, its bucket, and Desk told of a visit begun.
- `src/server/routes/owner.ts`: the door behind its owner and bot checks; the watch routes behind its sign-in at
  `/admin/replays/:id/chunks/:seq` and behind Desk's key at `/api/yes/replays/:id(/chunks/:seq)`. Desk's list stays
  the site's.
- `src/client/parts/player.ts`, `src/ui/owner/panel.ts`: the player's model drawn with its own parts.
- `test/effect-session-replay.test.ts`: `conformance_marks` over its routes and a D1 made from its migrations, and `untouched`.

## Setyang: marks (v0.3.2)

Setyang (a white-label repair-shop app; React on a Cloudflare Worker, Durable Objects, D1) had no replay. It records
its marketing site on the apex, server-drawn and the same for every visitor, as marks (`tt1`): its console draws the
site's page as it is today, in a frame with no script, at the visitor's window, with the marks over it. Never a shop's
pages (there Setyang is the shop's processor under Thailand's PDPA), never signing in, making a shop or paying, never
the console or the admin. Its privacy notice says what is recorded and for how long (30 days). It keeps only its seams:

- `shared/replay.ts`: its rules (`REPLAY_RULES`: the cookie is the core's, never set; the console's staff are left
  out by their session at the Worker), the base (`/api/platform`), the watch (`/api/platform/console`), the key a
  tab keeps its visit under (`setyang-replay`), its chat (`.chat-sheet`, `setyang:chat-opened`).
- `site/main.tsx`, `site/replay.ts`: the gate on the first load, then `record_marks` in a chunk of its own with its
  blocks (`data-replay-block`: the address its hero makes of a typed name) and its tags (the page's language,
  whether the visitor wrote in its chat).
- `worker/platform/replays.ts`: the door and the watch routes on its platform router, `ReplayGate` over its
  per-place limiter, `ReplayMarksVisits` over its registry's `replays` rows (D1), `MarksStore` over its own bucket
  (`REPLAYS`), and the console's sign-in in front of the watch wire; the list and a visit deleted are its console API.
- `src/admin/visits.tsx`, `src/admin/visit-player.tsx`: the player's model drawn with its own parts, in Thai and
  English (`ReplayMarksWords` from its dictionaries).
- `test/effect-session-replay.test.ts`: `conformance_marks` through its whole router (a registry made from its migrations, a
  bucket in memory), and `untouched`.

## A visit's story (v0.4.0)

The owner asked (2026-12-06) what would make a replay most useful to collect and to play. A recording shows *what* a
guest saw; it does not say *where it went wrong*, and a console with a hundred visits has no way to find the ones that
did. So every recorder now collects a visit's **story** beside its format, and every player puts it on its line.

**What is collected** (`effect-session-replay/story`, plain, no Schema), each a mark at its moment:

| Mark | When | What it keeps |
| --- | --- | --- |
| `error` | a script **of ours** throws (by its file, or by its stack for a promise nobody caught), or the product says it caught one (`say_problem`) | the message (emails and long numbers masked), `path:line:column` |
| `request` | a request to **our own site** fails (≥ 400, or no answer) or takes 3 s or more | method, path with keys cut (`cut_path`, or the product's `ReplayStory.cut`), status, ms — never the query, never a body |
| `rage` | 3 taps or more on one spot within a second | where |
| `dead` | a tap on something that looks tappable (a link, a button, a pointer cursor) after which, for a second, nothing changed: no change to the page, no new page, no request, no scroll, no focus moved | where, the tag, a few words of the page's (never a field's, nor what the product masks) |
| `load` | the page loaded | path, ms to its load event |
| `step` | the product's own step (`say_step('deposit-asked')`, `effect-session-replay/say`) | its name: the product's word, never a guest's |

Another site's script, a browser extension, a request elsewhere, an aborted request and the recorder's own sends are
never marks. At most 120 marks a page and the same error three times; past either a mark is only counted.

**How each format keeps it**, so a player that does not know a mark leaves it out, never the chunk:

- **rrweb**: a custom event, `{ tag: 'story', payload: mark }` (`STORY_TAG`);
- **the log**: a side sample, `{ _tag: 'Story', at, mark }`, beside Effect UI's log. `log_chunk_of` reads a chunk's
  side samples one by one, so the next new sample never drops a chunk;
- **`tt1`**: the marks' own kinds, `error`, `request`, `dead`, `load`, `step`; rage is the clicks' own, counted from
  them as the tally always has, so older visits have theirs too.

**The summary**: each recorder counts the visit's marks (`story_counted`) into `TStorySummary` — errors, requests
failed and slow, rage, dead taps, the slowest load, the steps reached in order — and sends it with every chunk: on the
head (`ReplayHead.story`) for the log and rrweb, in the address (`MarksSummary.story`) for `tt1`. The newest chunk kept
says the whole visit so far. A product keeps it where its list is: the core's store has it on the head (Pace), a
product with its own rows keeps it there (`ReplayVisits.kept`, `ReplayMarksVisits.kept`).

**What a console makes of it** (`effect-session-replay/story`'s model, and each player's reader: `story_of_log`, `story_of_dom`,
`story_of_marks`): the marks on the line in the player's own clock, each said in the console's words
(`story_said`, `STORY_WORDS_EN`, the product's step names), `first_problem` and `next_problem` to skip to, and the
list's filters (`TStoryFilter`: had a problem, an error, a request failed or slow, rage, a dead tap, reached a step,
left at a step), in an address as `?story=problem`, `?story=reached:booked`, `?story=left:deposit-asked`. The core's
store filters its list by them (`Replays.list(cursor, size, filter)`, the watch wire's `story` query).

**What it costs a guest's tab**, measured by `scripts/bench.mjs` (Chromium at a 4× slower CPU, one scripted visit of
12 s with 40 taps, 13 requests and an error, 7 runs each, interleaved with v0.3.3's): about 6 ms more script over the
whole visit for the DOM and the marks recorders, and 2.6–2.9 kB more gzipped code in each recorder's chunk. Listeners,
not polling: one each for clicks and errors, `fetch` wrapped so the page gets the very promise it would have, and a
`MutationObserver` that lives one second, only after a tap on something tappable.

## The viewer's three views (v0.14.0)

Sources, Funnel and Heatmap are one row of buttons beside the list, and fill the stage's place one at a time (`data-view` on the viewer);
opening a visit gives the stage back. The first two name visits, and the list holds those: `TSome`, the words said above the list and how
its pages are asked for. So there is one list, one More and one "All visits", whichever view named them. Each view is counted afresh when
it is shown. A viewer is an owner's page: what the three weigh is never a visitor's.

## Where visits come from (v0.14.0)

`src/sources/`. A visit's source is **read, never stored**: `source_of` takes what a head already holds (the referrer's host, the
landing link's `utm_*`, the *name* of an ad click's id, and the app, for a product that keeps it), so a better table of hosts names
old visits better too. What says most is read first: an ad's click or a paid tag, an email tag, a known tag, a known site, a known app,
then the visit's own words. A tag's words are masked as everything said by a page is: an address in one is never shown.

The channels and the signs are closed sets: a console that misses a word for one does not compile. The known hosts are one small table
(`known.ts`); a host it does not know is another site, by its own name, so nothing is ever guessed. No visitor's page loads any of it.

Counting is plain and takes any visits (`sum.ts`). `stayed + left = visits`, always. A share is of the visits that could say: `problem`,
`vain`, `step` and `goal` come from a visit's story, so one recorded without a story is in none of those shares.

**A line's number is its list's length.** The table and the list read the same heads by the same rule (`came_from`), the time and the
device in both, robots in neither. The server's half (`src/server/sources.ts`) reads heads, never a chunk, 5,000 at most, and `covers`
says how many it read and whether that was all.

What a page draws a table from (`table.ts`, `say.ts`) is apart from what reads a visit (`source.ts`, `known.ts`), so the viewer
carries neither the hosts nor Schema.

## A funnel (v0.14.0)

`src/funnel/`. Counting is plain and takes any visits (`count.ts`): a head, or a product's own row with the same `pages` and `story`.
The order is the funnel's, not the visit's, and a visit is as far as the furthest step it reached. The stricter rule, each step only
after the one before, would list a visit that paid among those that left; and a head could not say it, since it keeps the order of its
steps and the order of its pages, never the two together.

`visits = before + every left + those that got all the way`, always: each visit is in one place, and `left_at` finds that place again.
So a drop's list is the same rule over the same heads, and nothing is kept between the two.

The server's half (`serve.ts`) reads heads through `Replays.list`, never a chunk: five listings of a thousand at the most, one after
another. `since` and `until` in the answer are what it covered, and the drop is asked for with them.

The wire is a group of its own (`FunnelApi`), so a product that mounts `WatchApi` changes nothing. The viewer's drawing is `draw.ts`.

## Heatmaps (v0.14.0)

`src/heat/`. A visit in any format is first said the same way (`marks.ts`, `log.ts`, `dom.ts`: opened, scrolled, tapped, in
vain), then followed once (`follow.ts`) to its taps and its depth on each page. A sum (`sum.ts`) is the taps themselves and
one reach a visit, sorted, so its order says nothing of who came first: sums of sums are the sum of all, in any order and
however split.

- **Taps are kept as taps, not as squares of a grid.** A tap has its place in the window, the scroll, the window and the page's
  height, so it is placed when it is drawn, on the page drawn: another height moves nothing above it, another width moves
  it in proportion. A page's month is a few kB gzipped.
- **On what stays in the window** (a bar, a header) a tap is drawn there, however far down they were.
- **In vain** is the story's word (`story/mark.ts`), rage and dead; the marks format's own bursts too. Quick taps the page
  answered are none.
- **On demand, not at ingest.** Both were made and measured (below). A sum at ingest would have to be read, added to and
  written back at every chunk: two more calls to the bucket for each, while the visitor's tab waits, and two chunks at once
  would lose one of them, for maps that mostly nobody opens. It would also know nothing of the visits from before it, and a
  sum once kept is wrong for as long as it is kept if the way of counting is ever mended. On demand a map costs only who
  looks at it, is right for every visit still kept, and is gone with its visits.
- **An answer is bounded** (`HEAT_MOST`): 40 visits, 600 chunks, 6 MB gzipped, 4 visits at a time, and one visit larger than
  6 MB is said not to be read. It says of how many visits it is and where to go on from; `heat_read` asks until there is no
  more, at most 25 times, and every answer is drawn as it lands.
- **Which visits** is the store's to say (`HeatVisits`): the core's own store reads its heads (`of_replays`), a marks product its
  own table (`of_marks(list)`, two queries).
- **The page beneath runs nothing** (`heat_page`): a frame with no script, so it is no visit and records none; of the console's own
  site, or none: a visit's path is a visitor's word.

## iPhone apps (v0.14.0)

`swift/`, a package of its own beside `src/`. The two meet at the wire and nowhere else: a native visit is the DOM format, a
page of absolutely placed boxes, so the server, the store, the story, the viewer and any console that plays that format take it
as it is.

**A tree, not a film.** Both were tried on a real screen of each app (iPhone 17 Pro simulator, iOS 26.5, a debug build):

| The main thread, ms a look | Pace, races over its map | Setyang, its jobs |
| --- | --- | --- |
| The tree of layers, read | 0.8 (166 layers) | 5.0–5.8 (470 layers) |
| A picture, `drawHierarchy` | 32–42 | 40–48 |
| A picture, `layer.render`, at 1× | closes the app | 33–36, most of it black |

`drawHierarchy` must run on the main thread and takes two to three frames of it at every scale. Then a film needs an encoder,
and everything private painted over by somebody who knows where it is: one missed place is a leak. A tree is read in part of a
frame, sends 108 kB a minute while a list scrolls (a canvas's film, v0.13.0: 850 to 1,490), is sharp at any size, and holds only
what was put in it. What is hidden is never read.

**It fails closed.** SwiftUI says nobody which layer is which view, so the recorder does not guess what is private. Every layer
with something painted in it is a bar or a box, unless it lies between the two ends of a mark `replayShown()` laid round it, and
inside their frame. A field, a web view, a player, a camera, a drawing layer whose class is not known: never, marked or not. A finger that comes down on a part kept back,
or where the recorder does not know what is there now, is left out whole, to its lift: a pad's middle key is still a key. The
trial app holds 24 words of somebody's, typed, drawn, in pictures, in UIKit and in SwiftUI. The proof looks for each in every
byte that was sent and, by eye (Vision), in every picture. It then runs the same app with all of its screen marked shown, and
must find them.

**A Metal layer is never read.** `render(in:)` on one the app is drawing to closes the app: Pace's map did. A map, a game
or a video is a panel.

**It works when the app rests.** A look follows the app's own changes, as the main thread is about to sleep: ten a second at the
most while a finger is down, four otherwise, slower each time nothing changed, and never more than a fiftieth of the main
thread, but for one look as a finger comes down: it has to know what is there. A still screen wakes nobody. What changed is worked out, packed and sent by an actor off the main thread. Low Power
Mode and a hot phone make it look less; a server that is away costs 2 MB of memory at the most, then what waited goes and the next look is a whole page. So does what
waits behind a chunk the server refused; refused three times on end, the visit is given up.
Left, the app is held awake for what is still to be sent, 10 s at the most: iOS lends about 30, and closes an app that does not hand
them back.

**iOS 26's glass** is known by its views' and layers' class names (`Look.ofBars`, `Look.drawing`). One Apple renames is drawn
plainer, and hides as much. SwiftUI hangs its glass after what stands on it, and the recorder puts it under. A glass's tint cannot be
read: a red button of glass plays clear.

**What another platform must send** (Android has no recorder, and no product has an Android app). The same requests:

- `POST <endpoint>/replay/<id>/<seq>`: `id` 32 hex digits, random, new each visit and never kept; `seq` from 0. The body is a JSON
  list of events, gzipped, 2 MB at the most. The header `x-replay-head` is `ReplayHead` (`src/domain/shape.ts`) as ASCII JSON of
  at most 2,048 characters, with `format: "rrweb"`. The answer: 204 kept, 410 the visit is over (start another), 413 too large
  (drop it), 429 or 5xx (try later).
- The events, in the DOM format (`src/domain/dom.ts`): a `Meta` (4) with the screen's size and `href` as `app:///orders/12`, then a
  `FullSnapshot` (2) of `html`, `head` with one `style`, and `body` (id 5) with a box for each view; then `Mutation`s (3, source
  0), a finger as `TouchStart` (7), `TouchMove` (6), `TouchEnd` (9), a tap as `Click` (2) on the body, and `Custom` (5) events tagged `story` and
  `alive`. A screen opened is a `Meta` alone. After a chunk that was lost, the next look is a whole `FullSnapshot`.
- A part kept back is an element with `rr_width` and `rr_height`: the player draws its panel.
- Bars in the place of any text the app has not marked: never its letters, how many there are, or a hash of them.
- In the head's `story`, beside `steps`, `when`: whole seconds, the first step's since 1970 and each other's since the one before it.
  A funnel says the time between two steps by it.

`test/fixtures/app-visit.json` is such a visit, whole, and `test/app.test.ts` holds the reader to it.

## The one-line ways in (v0.7.0)

The seams stay the core, and a product with its own console wires them itself. For everyone else there is a default
for every seam, given in one call: `record()` in the tab, `handler()` or `middleware()` at the server, `viewer()` in an
admin page, and `replay()` in a Vite config that does all three in dev. They are built only from the public seams, so
nothing a product relies on moves. Two rules keep them honest:

- **Safe by default.** With no `watch`, nobody may see a visit. The Vite plugin lets only the machine itself watch.
- **Node runs them as they are.** `dist/` is `handler` and `node` built by esbuild, committed, and checked against
  `src/` by a test; the `node` export condition points at it. Everything else is read as TypeScript, as before.

**The demo and the costs (v0.8.1).** `demo/` is the README's first link: the library's own recorder, server and viewer
in one page, the server being `handler` in a service worker over the Cache API, so it is a static site (GitHub Pages,
the `gh-pages` branch, `node scripts/demo.mjs --publish`). `scripts/cost.mjs` measures what each README example costs;
the README's numbers are its output, measured again when a change could move them.

## How it is fast (v0.11.0)

The owner, 2026-12-22: "make it crazy fast … start at the fundamental level". Four decisions carry it, and a change to the
DOM recorder or its player keeps them:

- **No Effect in a page that calls `record()`.** The recorder's engine (`record-dom/engine.ts`) and its capture
  (`watch.ts`) are plain code with everything handed in: the clock, the waits, `fetch`, what to do with a failure.
  `record_page` hands in Effect's; `record()` hands in the browser's.
- **The recorder does the page's work once.** A change is only noted when it happens. When the page is done, what changed is
  read in one pass: a node added, moved ten times and taken out again costs nothing and sends nothing. The first picture is
  2,000 nodes; the rest follow when the browser is idle, before anything else that is sent, and go once all are read.
- **Off the main thread, what can be.** A chunk of 32 kB or more is gzipped in a worker of four lines that lives while it is
  needed (`pack.ts`). The rest cannot leave: only the page's own thread can read its DOM.
- **The player seeks in a model, and draws once.** `player-dom/page.ts` keeps the page as plain objects with what undoes each
  change. A seek walks the model there, forward or back, and the document gets only the difference, in one go.

`scripts/stress.mjs` measures it on a page of 6,000 nodes, beside the release before and rrweb. `scripts/fuzz.mjs` makes
pages up, changes them at random, and compares each moment replayed with the page as it was, node by node.

**The other two recorders** (v0.12.0). The owner, 2026-12-23: "rebuild them".

- **The log says what moved** (`record/frames.ts`). An `update` hands over the whole Model; what goes through the encoder
  and out is the fields that are not the very values they were (`~moved`). The encoder is still Effect UI's, shown the page's
  own component with a Schema of those fields alone, so what is redacted is its to say. An instance's first word in a chunk
  is whole, so a chunk that is lost takes no later one with it.
- **Marks are recorded with no Effect** (`record-marks/engine.ts`), entered by `record_marks()` and by `start_marks`.
  Nothing beats on a page where nothing happens: the first mark starts the wait for its chunk.
- **A moment of the log is found, not walked to** (`player/index.ts`): an index a log, each part's states made once.

`scripts/formats.mjs` measures both beside the release before. `test/frames.test.ts` makes up any sequence of entries and
holds the log said in part, read whole, to the log said whole; `test/marks-plain.test.ts` holds the visit a tab kept, read
with no Schema, to its Schema.

**What is drawn on a canvas** (v0.13.0, `canvas/take.ts`, `canvas/screen.ts`). The owner, 2026-12-23: "i have like rust app
running on WebAssembly and it uses a canvas for display and it's just blank … it needs to be performant as well".

- **A film, not pictures and not calls.** The browser's own video encoder works on its own thread and sends what moved: 4 to
  8 kB a frame, where a picture is 40 to 430. The calls that drew it, as rrweb keeps them for WebGL, are thousands a frame,
  need every texture beside them, and are nothing at all for WebGPU.
- **Taken as the page's drawing ends.** WebGL and WebGPU forget a picture once it is shown. The methods that draw are
  wrapped, and only say that something was drawn; the copy is made in the microtask after. Nothing is read back to memory.
- **Named by the product.** Nothing in a picture can be masked. One inside a masked or a left-out part is never taken.
- **Drawn as CSS `content`.** The player's frame runs no script, and there a browser draws no `<canvas>`, only the words in
  it. Its film's pictures take its place, with the canvas's own size and styles.
- **It gives way.** Past 2 % of the page's thread, or an encoder that is behind, frames are let go by. A still canvas costs
  nothing, but one a worker draws on, which nothing can hear: that is looked at once a second.

**What a private page put there is kept back while it stands** (v0.16.0, `record-dom/apart.ts`). A router says the next address
before the page of the one before is gone, and some of that page stays for good: a name in the header, a part the next page is
drawn in. So the address alone does not say what may be sent. What came while it was private is marked; marked, a part goes as its
size, a text as stars, and what the next page puts or changes there is its own. Waiting until all of it is gone would end the
recording of everybody who signs in on a private page.

**Somebody who taps before the recorder has loaded is a person** (`record-dom/touch.ts`). `record()` hears a first touch from
the page's first moment, and keeps only that there was one.

## What is a state machine

Values that decide what each other may be are one machine, said with [Interlock](https://github.com/turbotobias/interlock) (v0.16.0; how, and what
stays plain: docs/effect-rules.md). Each has a test that goes through every state it can reach.

| Machine | What it decides |
| --- | --- |
| `browser/late` | A recorder's second part: asked for, run once, stopped once, also while it is on its way |
| `record/sends` | A log's chunks: one on its way at a time, tried again, given up, the owner's forgotten |
| `record-dom/watched` | Which visit a page records: held until a person is seen, private, called over, closed |
| `record-dom/pack` | Who gzips a big chunk: a worker while it answers, or the page |
| `record-dom/parts` | A big page's picture in parts, and of which moment each is |
| `record-dom/styles` | When the styles a script adopted are read again |
| `record-dom/rest`, `record-dom/throttle` | What is said once, a while after; what is said at most so often |
| `record-marks/marking` | A page's marks, from the first to the last |
| `story/reaction` | Did the page answer a tap? |
| `canvas/sight`, `canvas/film` | How drawing on a canvas comes to be seen; its frames, and how long its encoder is kept |
| `canvas/screen` | A canvas's film read back: its decoder, and a second try |
| `player-dom/line`, `player-dom/film` | The player: still, playing, live, stuck, gone; a film's picture made |
| `viewer/stage`, `viewer/list`, `viewer/forget` | The visit on the stage, the list and its next page, a visit forgotten |
| `viewer/board`, `viewer/heat` | Numbers counted, a page's map: only ever of what is chosen |
| `swift/Machines`: `visit`, `vigil`, `press` | An iPhone app's visit and its chunks; when to look next; a finger |

## Rules for anyone changing the core

- **Nothing of a product lives in the core.** If something is needed, add a seam.
- **A product never edits the pinned core.** A fix goes into the core, then the product moves its pin.
- **What a visitor's page runs is measured, and what it draws is proved.** `scripts/stress.mjs` and `scripts/fuzz.mjs`
  after any change to the DOM recorder or its player, `scripts/formats.mjs` after one to the log's or the marks'; no slower
  than the release before, no page drawn wrong.
- **Types, then a test, then the code.** Every boundary gets a span (`Effect.fn`), and the core's tests pass before a
  tag.
- **Never write an Effect API from memory:** `node_modules/effect/AGENTS.md`, `ai-docs/src/`, `dist/*.d.ts`;
  `@effect/ui`'s own `AGENTS.md`.
- **Two values that limit each other are a machine**, and a fault found in one is a law its test gets.
- **Every change:**
  - passes the core's tests, and every product's own tests on it (`release.mjs`);
  - keeps the log and the wire additive;
  - gets a line in `CHANGES.md`, which says what a product must do.
- **Versions are semver.** One tag covers every subpath. A release is made only by `release.mjs`.
