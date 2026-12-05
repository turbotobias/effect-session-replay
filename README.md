# replay-core

One session replay for Pace, Keawloon, Setyang and Desk. It records a reader's visit in one of two formats: as
`@effect/ui`'s message log (each update with its Model and what changed, plus the pointer, presses, the window and the
scroll), played back as each part's state over time; or, for a page that is not an Effect UI app, as rrweb's events
(v0.2.0), masked in the tab and played back as the page. A product's Worker keeps the visit in its bucket or its own
database. It is written in Effect 4. A product pins a version and adds its gate, sign-in, storage, address, pages and words through
typed seams. It never edits the core.

**Read [DESIGN.md](DESIGN.md) first.** It covers what the core owns, the log and its versions, the seams,
conformance, how a product adopts it, and how a change reaches every product.

Status (2026-12-06): **v0.4.0** ([CHANGES.md](CHANGES.md)). Pace records the log; Keawloon records the rrweb format
into its D1; turbotobias.com and Setyang record marks (`tt1`). `products.json` lists them, and what Desk waits for.

```bash
pnpm install && pnpm check && pnpm test                       # types, every test (the sample product's conformance too)
node scripts/adopt.mjs 0.2.0 ../pace                          # move a product's pin, check its peers, run its conformance
node scripts/release.mjs 0.2.0                                # a release, tagged only when every product is green
node scripts/bench.mjs --base ../replay-core                  # what recording costs a guest's tab, against another checkout
```

```ts
import { not_recorded } from 'replay-core/gate'          // first load: never imports Effect
import { recorded } from 'replay-core/record'            // the browser: the recorder, after the gate said yes
import { chunk_route, Replays } from 'replay-core/server' // the Worker: ingest, the console's routes, the store
import { moments_of, stage_at } from 'replay-core/player' // the console: the visit as states over time
import { record_page } from 'replay-core/record-dom'     // a page that is not an Effect UI app: rrweb's events
import { censorer } from 'replay-core/player-dom'        // its console: events as rrweb's Replayer should draw them
import { conformance } from 'replay-core/conformance'    // a product's test, over its own seams
import { say_step } from 'replay-core/say'               // any page: a step of the product's own, for the visit's story
import { first_problem } from 'replay-core/story'        // a console: what went wrong in a visit, and lists filtered by it
```
