# Changes

Every change to the core gets a line here (DESIGN.md, "Rules for anyone changing the core"). The log only grows: a console on a newer
core reads a visit an older one recorded. `adopt.mjs` prints what lies between a product's pin and the new one.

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
