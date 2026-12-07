# effect-session-replay

**Session replay you host yourself, built on Effect.** See what each user saw, with every click, scroll and failed
request, kept on your own server and sent to no one else.

**[▶ Live demo](https://turbotobias.github.io/effect-session-replay/)**: use an app on one side and watch its replay on
the other as it happens. All of it runs in your browser.

**[⚖️ How it compares](#how-it-compares)** with rrweb, PostHog, Sentry, LogRocket, FullStory and others.

> [!NOTE]
> **Alpha.** It runs in production in four products, but its API may change between minor versions until 1.0. Pin a
> tag, and read [CHANGES.md](CHANGES.md) before you move to a new one.

![A booking page on the left, its replay a moment behind on the right, and the visit's story below: load, POST /api/book · 500, error, rage tap](docs/replay.gif)

|  |  |
| --- | --- |
| 🧩 **Effect-native** | The recorder is an `Effect`, the server a layer of your `HttpRouter`, every decision a service you can replace |
| 🗄️ **Your storage** | A folder, Cloudflare R2, or anything with `put`, `get`, `list` and `delete`. No vendor |
| 🔒 **Private by default** | Typing is masked. Bots, Do Not Track and Global Privacy Control are never recorded |
| 🐞 **Bugs come marked** | Errors, failed requests and rage taps sit on the timeline. Click one to jump to it |
| ⚖️ **Cost on the label** | 23.3 kB at page load, and the recorder (10.7 kB) only for visitors who are recorded. Every example below shows what it costs |

```mermaid
flowchart LR
  T["Tab<br/>recording()"] -- "chunks, every 2.5 s" --> S["Your server<br/>routes() · handler() · middleware()"]
  S --> B[("Your bucket<br/>folder · R2 · yours")]
  V["Viewer<br/>viewer()"] -- "watch(request)" --> S
```

## Install

```bash
npm i github:turbotobias/effect-session-replay#v0.8.2 effect@4.1
```

## Set it up with an agent

Paste this one line into Claude Code, Cursor or any coding agent:

```text
Add session replay to this app by following https://raw.githubusercontent.com/turbotobias/effect-session-replay/v0.8.2/docs/setup.md
```

The steps it follows are in [docs/setup.md](docs/setup.md).

## With Effect

**1 · Record**, in the tab

```ts
import { Effect } from 'effect'
import { recording } from 'effect-session-replay'

Effect.runFork(recording({ tags: { user: user.id } }))

// ⚖️ on a mid phone
//    load      +5 kB over your Effect app, +10.7 kB once recorded
//    start     23 ms
//    CPU       138 ms per minute of use
//    memory    +0.8 MB
//    network   19.4 kB per minute
```

**2 · Keep**, on your server, as a layer of your `HttpRouter`

```ts
import { Layer } from 'effect'
import { HttpRouter } from 'effect/http'
import { routes } from 'effect-session-replay/handler'

const ReplayRoutes = routes({
  bucket: env.REPLAYS, // an R2 binding, folder_bucket(dir), or your own
  watch: is_admin,     // (request) => boolean: who may play visits
})

HttpRouter.serve(Layer.mergeAll(AppRoutes, ReplayRoutes))

// ⚖️ in Node, counting Effect's own load
//    start     183 ms
//    memory    +13.7 MB
//    CPU       0.39 ms per chunk kept
```

**3 · Watch**, on an admin page

```ts
import { viewer } from 'effect-session-replay/viewer'

viewer(document.querySelector('#replays')!, {
  headers: { authorization: `Bearer ${token}` }, // what watch() reads
})

// ⚖️ on a mid phone
//    load      33.5 kB, +14.6 kB over your Effect app
//    list      27 ms
//    open      17 ms per visit
//    CPU       9.7 ms per second of play
//    memory    +2.3 MB
```

`effect` is a peer, so the core runs on your app's copy: one runtime. Every decision underneath is a service you can
replace: the gate, the storage, the words, the console. Errors are `Schema.TaggedError`s with their HTTP status. The
seams, the full wiring and the typed errors: [docs/effect.md](docs/effect.md).

![The viewer: visits listed on the left with their problems counted, one playing on the right with the typed name masked, its story below](docs/viewer.png)

## Without Effect

The same three pieces as plain functions. `effect` still installs as a dependency, and its code is bundled in.

**Vite**, in dev: records every page and plays the visits at **`/__session-replay/`**

```ts
// vite.config.ts
import { defineConfig } from 'vite'
import sessionReplay from 'effect-session-replay/vite'

export default defineConfig({
  plugins: [sessionReplay()],
})

// ⚖️ dev only
//    first page  +93 ms, once, while Vite pre-bundles the recorder
//    build       0 kB, unless you set endpoint
```

**1 · Record**, in the tab

```ts
import { record } from 'effect-session-replay'

const stop = record({ tags: { user: user.id } })

// ⚖️ on a mid phone
//    load      23.3 kB, +10.7 kB once recorded
//    start     23 ms
//    CPU       138 ms per minute of use
//    memory    +0.8 MB
//    network   19.4 kB per minute
```

**2 · Keep**, on Node: Express, Connect or `node:http`, in a folder

```ts
import { folder_bucket, middleware } from 'effect-session-replay/node'

app.use(
  middleware({
    bucket: folder_bucket('.replays'),
    watch: is_admin,
  }),
)

// ⚖️ in Node, counting Effect's own load
//    start     121 ms
//    memory    +14.2 MB
//    CPU       1.27 ms per chunk written to disk
```

…or on Cloudflare Workers, Bun or Deno, as a `fetch` handler (R2 here)

```ts
import { env } from 'cloudflare:workers'
import { handler } from 'effect-session-replay/handler'

const replay = handler({ bucket: env.REPLAYS, watch: is_admin })

export default {
  fetch: async (request: Request) => (await replay(request)) ?? app.fetch(request),
}

// ⚖️ counting Effect's own load
//    bundle    +119.3 kB in your Worker
//    start     183 ms, in Node
//    memory    +13.7 MB
//    CPU       0.39 ms per chunk kept
```

**3 · Watch**: `viewer()` as above. It needs no Effect of yours.

## Options

### `record()` · `recording()`, in the tab

| | Option | Default | What it does |
| --- | --- | --- | --- |
| 📡 **Where** | `endpoint` | `'/api'` | Where your routes are mounted |
| 🏷️ **Who** | `tags` | none | `{ user: 'u_1' }`: shown on the visit and searchable in the viewer. A function is read again on every chunk |
| 🔒 **Privacy** | `private` | none | Pages never recorded: `/^\/(account\|checkout)/` |
| | `mask` | `[data-replay-mask]` | Elements masked letter by letter. `'body'` masks every letter on the page |
| | `block` | `[data-replay-block]` | Elements left out, drawn as an empty box of their size |
| | `cookie` | `'replay'` | A browser with `replay=off` is never recorded |
| 🏗️ **Build** | `build` | none | Which build recorded the visit, shown in the viewer |

### `routes()` · `handler()` · `middleware()`, on the server

| | Option | Default | What it does |
| --- | --- | --- | --- |
| 🗄️ **Storage** | `bucket` | required | `folder_bucket(dir)`, an R2 binding, `memory_bucket()`, or your own four methods |
| 🔑 **Access** | `watch` | nobody | `(request) => boolean \| Promise<boolean>`: who may list, play and forget visits |
| 🚦 **Limits** | `admits` | everyone | `(ip) => boolean \| Promise<boolean>`: a rate limit for tabs that send |
| 📡 **Where** | `endpoint` | `'/api'` | Where the routes are mounted, as the tab's `endpoint` |

### `viewer(element, { … })`

| | Option | Default | What it does |
| --- | --- | --- | --- |
| 📡 **Where** | `endpoint` | `'/api'` | As the server's |
| 🔑 **Access** | `headers` | none | Sent with every request: your sign-in, which `watch` reads |
| 🖼️ **Layout** | `list` | `true` | The list of visits beside the player; `false` for a small embed of one visit |
| 🔗 **Links** | `link` | `true` | The open visit kept in the address (`#replay=…`), so a link in a bug report opens it |

It answers `{ refresh(), open(name), follow(name?), destroy() }`. **`follow()`** plays a visit as it happens, a few
seconds behind (the newest one by default): what the [demo](https://turbotobias.github.io/effect-session-replay/) shows.

### `sessionReplay({ … })`, the Vite plugin

| | Option | Default | What it does |
| --- | --- | --- | --- |
| 📡 **Build** | `endpoint` | none | Where built pages send. None: a build records nothing |
| 🗄️ **Dev** | `dir` | `'.session-replay'` | Where dev visits are kept (it ignores itself in git) |
| | …and `record()`'s | | `tags` (as a value), `private`, `mask`, `block`, `cookie`, `build` |

## What is recorded

|  |  |
| --- | --- |
| ✅ **Recorded** | The page as drawn, the pointer, scrolls and taps; page loads; script errors; failed and slow requests (method, path with ids cut, status) |
| 🚫 **Never** | What is typed (stars), anything inside `data-replay-block` (an empty box of its size), frames, cookies |
| 🙅 **Not at all** | Bots, Do Not Track, Global Privacy Control, pages you mark `private`, a browser with `replay=off` |
| 📍 **Where it goes** | Only to your `endpoint`, into your bucket. The viewer's **Forget** deletes a visit for good |

For health or children's data, `record({ mask: 'body' })` masks every letter on the page and the layout still plays. If
your law asks for consent first, call `record()` after it.

## What it costs

Measured by [`scripts/cost.mjs`](scripts/cost.mjs) on 2026-12-07: the tab and the viewer in Chromium at a mid phone's
speed (CPU 4× slower), over one minute of scripted use against the same page recording nothing; the server in Node on
darwin arm64, Node 26.14.0, where start and memory include loading Effect itself. Sizes are minified and gzipped.

| Example | Payload | Start | CPU | Memory | Network |
| --- | --- | --- | --- | --- | --- |
| `recording()`, with Effect | +5 kB at load, +10.7 kB once recorded | 23 ms | 138 ms per minute | +0.8 MB | 19.4 kB, 26 requests per minute |
| `record()` | 23.3 kB at load, +10.7 kB once recorded | 23 ms | 138 ms per minute | +0.8 MB | 19.4 kB, 26 requests per minute |
| `routes()` · `handler()` | +119.3 kB in a Worker | 183 ms | 0.39 ms per chunk | +13.7 MB | Your bucket: one write per chunk |
| `middleware()`, Node | — | 121 ms | 1.27 ms per chunk | +14.2 MB | A file per chunk |
| `viewer()` | 33.5 kB (+14.6 kB with Effect) | 27 ms to list | 9.7 ms per second of play | +2.3 MB | A visit's chunks, once |
| `sessionReplay()`, Vite | 0 kB in a build without `endpoint` | +93 ms, first dev page | — | — | — |

**GPU: none.** The recorder draws nothing, and the viewer draws the page as DOM, scaled by one CSS transform. Stored: a
visit is about 70 kB (25–210 kB in production) in about 44 writes, so R2's free tier holds about 20,000 visits a month.

## How it compares

|  | License | Where it runs | Free | Recorder, gzipped | Masked by default | Do Not Track · GPC | On the timeline | Beyond replay |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **effect-session-replay** | Apache-2.0 | A library on your server, visits in your bucket. No database | Free; storage is yours | **23.3 kB**, +10.7 kB when recorded | Typing | ✅ · ✅ | Errors, failed requests, rage taps | — |
| [rrweb](https://github.com/rrweb-io/rrweb) | MIT | A library; you build the server and the viewer | Free | 22.6 kB (record only) | Passwords | ❌ · ❌ | With plugins, no viewer | — |
| [PostHog](https://posthog.com/pricing) | MIT, `ee/` apart | Cloud, or ~50 services (ClickHouse, Kafka…) self-hosted, unsupported | 5,000 a month | 129.8 kB, recorder extra | Inputs | Opt-in · ❌ | Console, network | Analytics, heatmaps, funnels, mobile |
| [OpenReplay](https://openreplay.com/pricing) | AGPL-3.0 | Cloud, or ~15 services on one VM | Self-hosted | 67.9 kB | Inputs | Opt-in · ❌ | Console, network, errors | Analytics, heatmaps, funnels, mobile |
| [Sentry](https://sentry.io/pricing) | FSL, Apache-2.0 after 2 years | Cloud, or ~70 services self-hosted | 50 a month | 55.1 kB | All text and inputs | Not documented | Errors, console, network | Tracing, mobile |
| [LaunchDarkly](https://launchdarkly.com/pricing) (was Highlight) | Proprietary; SDK Apache-2.0 | Cloud | 5,000 a month | 150.9 kB | All text and images | Not documented | ? | Flags, errors, logs, traces |
| [LogRocket](https://logrocket.com/pricing) | Proprietary | Cloud; self-hosted on Enterprise | 1,000 a month | 17.2 kB loader, recorder extra | Passwords | Not documented | Console, network, errors | Analytics, mobile |
| [FullStory](https://www.fullstory.com/pricing) | Proprietary | Cloud | 30,000 a month | 2.9 kB loader, recorder extra | Inputs | Not documented | Console, network, errors | Heatmaps, mobile |
| [Microsoft Clarity](https://learn.microsoft.com/en-us/clarity/faq) | Proprietary; SDK MIT | Cloud, kept 30 days | Free, no limit | 27.1 kB | Inputs, numbers, emails | ❌ · ❌ | Script errors | Heatmaps, mobile |
| [Datadog](https://www.datadoghq.com/pricing/list/) | Proprietary; SDK Apache-2.0 | Cloud, kept 30 days | Trial only | 70.1 kB | All text, inputs, images | Not documented | Console, network, errors | RUM, analytics, mobile |

**Choose this** for the replay and its marked bugs on your own storage, with no service to run. **Choose another** for
heatmaps, funnels, product analytics, mobile apps or someone else's cloud. They mix: keep PostHog or Sentry for those,
and tag a visit with their id (`tags: { trace }`) to go between them.

<sub>Checked 2026-12-07 on each product's pricing page, docs and repository; prices and limits change. Sizes:
this one as [`scripts/cost.mjs`](scripts/cost.mjs) measures what loads; the others by bundlephobia, the whole package
minified and gzipped, so a loader that fetches its recorder later looks smaller than it is. Hotjar takes no new
sign-ups; Contentsquare has replaced it.</sub>

## Good to know

- **Imports**: one entry for each place code runs: `effect-session-replay` (the tab), `/handler` (any server), `/node`,
  `/viewer`, `/vite`. A tab never loads server code. Import Effect in your app as its docs do
  (`import { Effect, Layer } from 'effect'`); your bundler drops what you don't use. The core itself imports
  `effect/Effect` and the like, so Node and Vitest load only the modules it uses.
- **Needs** `effect` 4.1. Any `4.1.x` installs; each release is tested on one (`4.1.5` now). Shadow DOM is not recorded yet.
- **Checks itself**: a replay that comes out blank says so, and tells your server.
- [CHANGES.md](CHANGES.md) · [DESIGN.md](DESIGN.md) · [docs/effect.md](docs/effect.md) · Apache-2.0
