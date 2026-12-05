# replay-core

One session replay for Pace, Keawloon, Setyang and Desk. It records a reader's visit as `@effect/ui`'s message log,
each update with its Model and what changed, plus a stream beside it: the pointer, presses, the window and the scroll.
A product's Worker keeps the visit in R2. Its console plays the visit back as each part's state over time. It is
written in Effect 4. A product pins a version and adds its gate, sign-in, storage, address, pages and words through
typed seams. It never edits the core.

**Read [DESIGN.md](DESIGN.md) first.** It covers what the core owns, the log and its versions, the seams,
conformance, how a product adopts it, and what Keawloon needs before it can switch.

Status (2026-12-05): **v0.1.0**, taken out of Pace's D598 ([CHANGES.md](CHANGES.md)). Pace is the first product on
the pin.

```bash
pnpm install && pnpm check && pnpm test                       # types, every test (the sample product's conformance too)
node scripts/adopt.mjs 0.1.0 ../pace                          # move a product's pin, check its peers, run its conformance
```

```ts
import { not_recorded } from 'replay-core/gate'          // first load: never imports Effect
import { recorded } from 'replay-core/record'            // the browser: the recorder, after the gate said yes
import { chunk_route, Replays } from 'replay-core/server' // the Worker: ingest, the console's routes, the store
import { moments_of, stage_at } from 'replay-core/player' // the console: the visit as states over time
import { conformance } from 'replay-core/conformance'    // a product's test, over its own seams
```
