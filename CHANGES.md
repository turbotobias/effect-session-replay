# Changes

Every change to the core gets a line here (DESIGN.md, "Rules for anyone changing the core"). The log only grows: a console on a newer
core reads a visit an older one recorded. `adopt.mjs` prints what lies between a product's pin and the new one.

## v0.3.3 — 2026-12-06 · A left-out frame holds nothing: no more white replays

Keawloon's every visit played white from v0.2.0 on (29 of its 32 recorded visits on their first chunk alone). rrweb
leaves out a blocked element's children, but not a blocked frame's page: once a same-origin frame loads, it records
the frame's document as a change attaching it to the frame (`isAttachIframe`). The player's `censorer` draws the
frame as a panel, a `div`, so rrweb had no frame to put that document in and built it into the replay's own page:
the page gone, white. Nothing said so: the players draw quietly, and no check drew a visit.

- **`left_out`** (`replay-core/domain`, re-exported by `player-dom`): what lies inside a left-out part, followed
  through a recording. The **recorder** never sends it (a frame's page was being sent, against "every frame is sent
  as its size alone"), and the **`censorer`** never draws it, so every visit already recorded plays.
- **`drawn_problem(doc, events)`** (`player-dom`): what is wrong with what a player drew — `no-picture`,
  `no-page`, `blank` — for a product's player to report to its own telemetry, never to show a white page quietly.
- **Played in a real browser** (`test/play.test.ts`): Chromium through Playwright, rrweb's own `Replayer`, the
  `censorer`, as a console draws a visit. A visit with a recorded frame page is drawn at every moment; one recorded
  here by the core's recorder sends nothing of its frame and plays drawn; and v0.3.2's drawing of it is caught
  white. Every release runs it (`release.mjs` runs the core's tests). Dev dependencies, for that test only:
  `@rrweb/replay` 2.1.7 (Keawloon's player), `playwright-core` 1.63.0 (Pace's), `esbuild` 0.28.2 (Keawloon's).

**A product must:**

- **Keawloon:** the pin (`adopt.mjs 0.3.3`), then deploy: its players and its recorder change. Its players
  should ask `drawn_problem` once rrweb has drawn (`fullsnapshot-rebuilded`), after a jump and while playing, and
  report what they hear.
- **Pace, turbotobias, Setyang:** nothing but the pin; none draws the DOM format.

## v0.3.2 — 2026-12-05 · Setyang joins, on marks

Setyang, the fourth product, records its marketing site as marks (`tt1`): its pages are server-drawn and the same for
every visitor, so its console draws today's page under the marks, as turbotobias.com does.

- **`record-marks`**: a copy out of a field, out of the product's `ReplayMarksBlocks.unnamed` or out of its chat
  names nothing (a `copy` mark with no text), as a click there already did. Setyang's hero shows the address a typed
  shop name makes; a copy of it said what was typed. `test/record-marks.test.ts` holds the three.
- **The server half type-checks without the DOM.** A Worker's own `tsconfig` (no `dom` lib) failed on the gate and
  the seams (`document`, `location`, `sessionStorage`) and on `masked_text`'s `Element`. The gate and the seams
  declare the little of the page they read, `masked_text` takes any `TMaskedIn` (`closest`), and the core's own
  `check` now proves the Worker's entry points under `tsconfig.worker.json` (no DOM). Types only: nothing runs
  differently.
- **`products.json`** lists Setyang, checked for this release on the branch that moves it
  (`--branch setyang=claude/replay-core-fc29a9`).

**A product must:**

- **Pace, Keawloon, turbotobias:** nothing but the pin (`adopt.mjs 0.3.2`).
- **Setyang:** pin `github:turbotobias/replay-core#v0.3.2`, add `replay-core` to vitest's `server.deps.inline`, give
  its seams (DESIGN.md, "Setyang: marks"), and run `conformance_marks` and `untouched` in `test/replay-core.test.ts`.

## v0.3.1 — 2026-12-05 · The seams page-light again

v0.3.0's marks seams defined `ErrorMarksVisits` with `Schema.TaggedError`, so every page that imports
`replay-core/seams` shipped `effect/Schema`: Keawloon's recorder, loaded by each guest who shares a visit, grew from
140 KB to 192 KB (45 to 63 KB zipped).

- **`ErrorMarksVisits`** is a `Data.TaggedError` with the same constructor (`new ErrorMarksVisits({ cause })`) and
  tag; the marks seams' `Context.Reference`s are marked pure. Keawloon's recorder is back to 144 KB.
- **`test/browser.test.ts`** follows the runtime imports of `record-dom`, `player-dom`, `seams` and `gate`, and fails
  if any reaches `effect/Schema`.

**A product must:** nothing but the pin (`adopt.mjs 0.3.1`). turbotobias: `ErrorMarksVisits` is no longer a Schema,
which it never used as one.

## v0.3.0 — 2026-12-05 · turbotobias.com's marks (`tt1`)

A third format, for a product that records what its reader did rather than its page: turbotobias.com's own, moved
in whole and under its own name, so the visits it kept still read (DESIGN.md, "turbotobias.com: marks").

- **New subpaths**, each its own, nothing of the log's or rrweb's changed: `replay-core/marks` (the events, a chunk's
  address, the tally), `record-marks` (the recorder), `server-marks` (the door, the watch wire, `MarksStore`),
  `player-marks` (the player's model), `conformance-marks` (the suite a marks product runs).
- **New seams**, with defaults: `ReplayMarksBlocks`, `ReplayMarksTags`, `ReplayMarksEvents`, `ReplayMarksWords`; and
  `ReplayMarksVisits`, which a marks product gives (its rows).
- **`adopt.mjs`** installs where the product's package keeps its lockfile: the workspace's root, or a package that
  stands alone (turbotobias's `apps/turbotobias`).
- **`products.json`** lists turbotobias, checked for this release on the branch that moves it
  (`--branch turbotobias=claude/replay-core-21bfca`).

**A product must:**

- **Pace, Keawloon:** nothing but the pin (`adopt.mjs 0.3.0`).
- **turbotobias:** pin `github:turbotobias/replay-core#v0.3.0` in `apps/turbotobias`, add `replay-core` to vitest's
  `server.deps.inline`, give its seams (above), and run `conformance_marks` and `untouched` in
  `test/replay-core.test.ts`.

## v0.2.0 — 2026-12-05 · The rrweb format, a DOM recorder and player, and the store in SQL

Keawloon joins. Its guest pages are not an `@effect/ui` app, so the core takes a second format, `rrweb`, for any page
that is not one. All of it is additive: a product on the log changes nothing.

**In it**

- **The format `rrweb`**: `ReplayHead.format` is `eui-log` or `rrweb`. A head may carry the product's **tags**
  (`tags`: at most 8, a name of lowercase letters, digits and `_`, a value up to 120 characters), which the header lets
  go first when it is too heavy.
- **`replay-core/record-dom`**: the DOM recorder over `@rrweb/record` 2.1.7, an exact and optional peer. It runs on
  the same gate, visit, transport and head as the log's recorder. Every field is masked, every email and run of nine
  digits or more anywhere, the product's `personal` parts every letter. Nothing is sent until a person's own touch. A
  chunk goes every 2.5 s or 400 events, gzipped, and an `alive` mark every 15 s while the page is in view. A closing
  page's small last chunk goes as it is, `keepalive`. It stops at 2 h, and when the Worker answers 410. Its chunk
  carries no Schema and no `HttpClient`: 45 kB gzipped with rrweb's 23 (Keawloon's bundle).
- **`replay-core/player-dom`**: a chunk's bytes to rrweb's events, the visit's line (pages, taps), where a live follow
  starts, and what was kept back drawn as kept back: a hatched panel in the product's words (`censor_rules`), every
  masked letter a bar (`censorer`). Drawing is rrweb's `Replayer`, the product's. 6 kB gzipped for a console that only
  draws.
- **`ReplayStorage`'s SqlClient half** (`replay-core/server` `sql_storage`, `sql_bucket`): heads and chunks in the
  product's own database, in the core's table `replay_object`. `REPLAY_MIGRATIONS` and `migration_sql()` are its
  migration, to put in the product's own migrations to the letter; `migrate()` runs it for a test.
- **Seams**: `ReplayShare` (which visit: the recorder's own, the product's by its id, or none), `ReplayMask`
  (`personal`, `blocked`, `cut`), `ReplayTags` (what the tab tells beside its head), `ReplayVisits` (the product's
  say over each chunk at its Worker: `coming` may answer **410, `ReplayOver`**, `kept`, which tags the store keeps
  (`stored`), and `forgotten`), `TDomWords` (the panel's words). Each has the core's default.
- **The ingest** gzips a chunk sent as it is (a closing page's), so every chunk a console reads is gzip.
- **`domain`** exports the DOM events' numbers (`dom.ts`) and the masks (`mask.ts`), plain.
- **Conformance**: 8 rrweb checks for a product that hands `dom` (its mask, its cuts, the tags it never keeps, its
  words), 2 SQL checks for one that hands `sql` (its `SqlClient`, migrations applied). A product that hands neither
  still answers its twenty.
- **`untouched`** skips what a product builds into a folder git ignores: a bundle of the pin is not a fork.
- **`adopt.mjs`** checks an optional peer (`@effect/ui`, `@rrweb/record`) only when the product uses it.
  **`release.mjs --branch <product>=<branch>`** checks a product joining with a release on the branch that moves it.

**What a product must do**

- **Pace**: nothing but the pin (`adopt.mjs 0.2.0`). Its conformance answers the same twenty.
- **Keawloon** (joins): pin `github:turbotobias/replay-core#v0.2.0`, with `@rrweb/record` 2.1.7 and no `@effect/ui`.
  Put `migration_sql()` in a migration of its own. Mount `chunk_route` and `forget_route` under `/api`. Give its
  seams (its gate's rules, `ReplayShare` from the chat's box, its mask, tags and visits). Run conformance with `dom`
  and `sql`, and `untouched`, in `test/replay-core.test.ts`.
- **A product recording the rrweb format**: give at least `ReplayTransport`, `ReplayPages` and `ReplayGate` to
  `record_page`, and read chunks with `replay-core/player-dom`.

## v0.1.1 — 2026-12-05 · Every product checked before a release, and none can edit its copy

Nothing a page or a Worker runs changed. What changed is how a release is made and kept.

- **`scripts/release.mjs <x.y.z>`** makes every release from now on. It writes the version and `MANIFEST.json`, and
  runs the core's checks. Then it runs every product in `products.json` on the candidate, each in a scratch worktree
  of its own branch. It tags only when all of them are green (DESIGN.md, "How a change reaches every product").
- **`replay-core/untouched`**, the guard a product's own test runs. It fails on a pin that is not a tag, on a patch,
  override or resolution of the core, on an installed copy that differs from `MANIFEST.json`, and on a copy of a core
  service in the product. `scripts/verify.mjs` runs the same check from a shell.
- **`adopt.mjs`** checks the install with the guard, and takes `--ref <commit>` for a release's check.
- **`products.json`** lists every product (Pace) and what each other one waits for (Keawloon, Setyang, Desk).

**A product must:** add the guard to the test that runs conformance:

```ts
import { untouched } from 'replay-core/untouched'
it.effect('the pinned core is untouched', () =>
  Effect.gen(function* () {
    assert.deepStrictEqual(yield* untouched({ package_dir: fileURLToPath(new URL('..', import.meta.url)) }), [])
  }),
)
```

## v0.1.0 — 2026-12-05 · Out of Pace

Pace's session replay (its D598, one day old) taken out of `apps/web`, with Pace's parts replaced by seams.

**In it**

- **`domain`**: the visit's Schemas: `ReplayHead`, `Replay`, the list and the opened visit, `LogChunk` (format
  `eui-log`, `MessageLog.wireVersion`, the build), the side stream, the trim that keeps a chunk light (`~same`,
  `~truncated`), and the names and keys in the bucket. A `Schema.Redacted` is sent as `~redacted` and played as a
  stand-in.
- **`gate`**: plain, with no Effect: who is never recorded (the owner's browser, machines, Do Not Track or GPC, a tab
  that cannot, a private page), from the product's `TGateRules`.
- **`record`**: the recorder over `MessageLog`. It sends gzipped chunks every 10 s and when the tab is hidden, keeps a
  visit across pages in `sessionStorage`, and deletes what it sent when the product says the owner signed in.
- **`api`**: `ReplayApi`, the wire as `HttpApi` (`ingest`, public; `watch`, behind `ReplayWatcher`), with errors that
  carry their status. `replay_api(ingest, watch)` is the wire as a product mounts it, for a client.
- **`server`**: the handlers as routes for a product's router, the core's `ReplayDoor`, `where_of` (what Cloudflare
  read off the address, never the postal code or the coordinates), and `Replays` over the bucket, with `sweep` for
  retention.
- **`player`**: the visit as each part's state at a moment, the line of what happened, the reader's window, and the
  clock.
- **`seams`**: `ReplayGate`, `ReplayWatcher`, `ReplayIdentity`, `ReplayStorage`, `ReplayTransport`, `ReplayPages`,
  `ReplayWords` and `ReplayEvents`.
- **`conformance`**: 20 checks a product runs against its own seams and Worker, in-process. **`testing`**: a bucket in
  memory, paged two at a time, and the sample product (its seams, its door, its conformance input).

**What a product must do**

- Pin `github:turbotobias/replay-core#v0.1.0`. Be on `effect` 4.1.5 and `@effect/ui` at
  `https://pkg.pr.new/Effect-TS/ui/@effect/ui@9a74c82`, exactly. Under vitest, add `replay-core` to
  `server.deps.inline`: the core ships TS source.
- Give the seams (DESIGN.md, "The seams, as services"), mount the routes, and run `conformance` in a test.
- Set the bucket's lifecycle rule (`RETENTION_RULE`), or call `Replays.sweep` on a schedule.

**Different from Pace's D598**

- The head travels in **`x-replay-head`** (was `x-pace-replay`). A tab that was open across the deploy that moved
  Pace onto the core has the rest of its visit refused (400); what it sent before is kept.
- The chunk's door is middleware (`ReplayDoor`) on the endpoint, so it runs before anything is decoded. A path or a
  head that does not decode is an empty 400, from `HttpApi`. A body with no content type is read as bytes.
- A visit from a robot's network is kept and passed to `ReplayEvents` with `where.bot`. Whom to tell is the
  product's choice.
- The console's routes are the core's (`watch`). The admin choice cookie and the rrweb player stay Pace's.

**Not yet**

- `ReplayStorage`'s SqlClient half (heads in SQL, for a list that filters) is not built. The bucket is the store.
- The player draws states, not the page. A product whose pages are not `@effect/ui` cannot record with it
  (DESIGN.md, "What Keawloon needs before it can switch").
