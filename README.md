# effect-session-replay

**Session replay you host yourself, built on Effect.** See what each user saw, with every click, scroll and failed
request, kept on your own server and sent to no one else.

**[▶ Live demo](https://turbotobias.github.io/effect-session-replay/)**: use an app on one side and watch its replay on
the other as it happens. All of it runs in your browser.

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
| 🪶 **Light** | 23.3 kB at page load; the recorder (10.7 kB) loads only for visitors who are recorded |

```mermaid
flowchart LR
  T["Tab<br/>recording()"] -- "chunks, every 2.5 s" --> S["Your server<br/>routes() · handler() · middleware()"]
  S --> B[("Your bucket<br/>folder · R2 · yours")]
  V["Viewer<br/>viewer()"] -- "watch(request)" --> S
```

## Install

```bash
npm i github:turbotobias/effect-session-replay#v0.8.1 effect@4.1
```

## Set it up with an agent

Paste this into Claude Code, Cursor or any coding agent:

```text
Add session replay to this app with effect-session-replay (https://github.com/turbotobias/effect-session-replay).
1. Install github:turbotobias/effect-session-replay#v0.8.1 and effect 4.1 (if missing) with the project's package manager.
2. In the browser entry, once at startup: if the app uses Effect, Effect.runFork(recording({ tags })) from
   'effect-session-replay'; otherwise record({ tags }). tags = { user: <signed-in user id> } when there is one.
3. On the server, mount the routes at /api:
   - Effect HttpRouter: add routes({ bucket, watch }) from 'effect-session-replay/handler' as a layer.
   - Workers, Bun, Deno, Hono: in fetch, first `const answer = await handler({ bucket, watch })(request)`; if it is
     undefined, fall through to the app.
   - Node, Express, Connect: app.use(middleware({ bucket: folder_bucket('.replays'), watch })) from 'effect-session-replay/node'.
   bucket: the R2 binding on Cloudflare, else folder_bucket. watch(request) returns true only for the app's admins,
   through the app's own auth. Add .replays/ to .gitignore if a folder is used.
4. Add an admin-only page that calls viewer(element, { headers }) from 'effect-session-replay/viewer'.
5. In a Vite project, also add sessionReplay() from 'effect-session-replay/vite' to the plugins.
6. Privacy: add data-replay-block to payment and identity fields, data-replay-mask to text with personal data, and
   private: /^\/(account|checkout)/ (adapt) for pages that must never be recorded.
7. Run the app, click around, open the viewer and play the visit. Change nothing else.
```

## With Effect

**1 · Record**, in the tab:

```ts
import { Effect } from 'effect'
import { recording } from 'effect-session-replay'

Effect.runFork(recording({ tags: { user: user.id } }))
```

<sub>⚖️ **+5 kB** at load over your Effect app · **+10.7 kB** once recorded · **23 ms** to start · **138 ms** CPU per minute of use · **+0.8 MB** memory · **19.4 kB** sent per minute</sub>

**2 · Keep**, on your server: the routes as a layer of your `HttpRouter`.

```ts
import { routes } from 'effect-session-replay/handler'

HttpRouter.serve(Layer.mergeAll(AppRoutes, routes({ bucket: env.REPLAYS, watch: is_admin })))
```

<sub>⚖️ **183 ms** to start · **+13.7 MB** memory, Effect's own included · **0.39 ms** CPU per chunk kept</sub>

**3 · Watch**, on an admin page:

```ts
import { viewer } from 'effect-session-replay/viewer'

viewer(document.querySelector('#replays')!, { headers: { authorization: `Bearer ${token}` } })
```

<sub>⚖️ **33.5 kB** (**+14.6 kB** over your Effect app) · lists in **27 ms** · opens a visit in **17 ms** · **9.7 ms** CPU per second of play · **+2.3 MB** memory</sub>

`effect` is a peer, so the core runs on your app's copy: one runtime. Every decision underneath is a service you can
replace: the gate, the storage, the words, the console. Errors are `Schema.TaggedError`s with their HTTP status. The
seams, the full wiring and the typed errors: [docs/effect.md](docs/effect.md).

![The viewer: visits listed on the left with their problems counted, one playing on the right with the typed name masked, its story below](docs/viewer.png)

## Without Effect

The same three pieces as plain functions. `effect` still installs as a dependency, and its code is bundled in.

**Vite, in dev:** one plugin records every page and plays the visits at **`/__session-replay/`**.

```ts
// vite.config.ts
import sessionReplay from 'effect-session-replay/vite'

export default defineConfig({ plugins: [sessionReplay()] })
```

<sub>⚖️ dev only: the first page **+93 ms**, once, while Vite pre-bundles the recorder · a build adds **0 kB** unless you name an `endpoint`</sub>

**1 · Record**, in the tab:

```ts
import { record } from 'effect-session-replay'

record({ tags: { user: user.id } })
```

<sub>⚖️ **23.3 kB** at load · **+10.7 kB** once recorded · **23 ms** to start · **138 ms** CPU per minute of use · **+0.8 MB** memory · **19.4 kB** sent per minute</sub>

**2 · Keep**, on your server. Node with Express, Connect or `node:http`, in a folder:

```ts
import { folder_bucket, middleware } from 'effect-session-replay/node'

app.use(middleware({ bucket: folder_bucket('.replays'), watch: is_admin }))
```

<sub>⚖️ **121 ms** to start · **+14.2 MB** memory, Effect's own included · **1.27 ms** CPU per chunk written to disk</sub>

Cloudflare Workers, Bun or Deno, as a `fetch` handler (here over R2):

```ts
import { handler } from 'effect-session-replay/handler'

const replay = handler({ bucket: env.REPLAYS, watch: is_admin })
export default { fetch: async (request: Request) => (await replay(request)) ?? app.fetch(request) }
```

<sub>⚖️ **+119.3 kB** in your Worker · **183 ms** to start · **+13.7 MB** memory, Effect's own included · **0.39 ms** CPU per chunk kept</sub>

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

## Good to know

- **Next to LogRocket or FullStory**: the replay and its marked bugs, on your storage; no heatmaps, funnels or
  analytics. Keep PostHog or Sentry for those, and tag a visit with their id (`tags: { trace }`) to go between them.
- **Needs** `effect` 4.1. Any `4.1.x` installs; each release is tested on one (`4.1.5` now). Shadow DOM is not recorded yet.
- **Checks itself**: a replay that comes out blank says so, and tells your server.
- [CHANGES.md](CHANGES.md) · [DESIGN.md](DESIGN.md) · [docs/effect.md](docs/effect.md) · Apache-2.0
