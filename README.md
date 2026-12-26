# effect-session-replay

**Replay what a user did on your website.** Every click, scroll, error and failed request, kept on your own server.
Ported from rrweb to [Effect](https://effect.website).

**[▶ Live demo](https://turbotobias.github.io/effect-session-replay/)** · [Compare](#how-it-compares) · [Options](#options)

![A booking page on the left, its replay a moment behind on the right, and the visit's story below: load, POST /api/book · 500, error, rage tap](docs/replay.gif)

- 🔒 **Private.** What is typed is always masked. Bots, Do Not Track and Global Privacy Control are never recorded.
- 🐞 **Problems marked.** Click an error, a failed request or a rage tap on the timeline.
- 📊 **Sources, funnels, heatmaps.** Counted from the same visits: a tap on a number plays the visits behind it.
- 📱 **Websites and iPhone apps**, in one list.
- 🗄️ **No database.** A folder, Cloudflare R2, or anything with `put`, `get`, `list` and `delete`.
- ⚖️ **2.1 kB** at page load, 20 kB more once a visitor is recorded.

**Alpha:** four products run it in production, but its API may change until 1.0. Pin a tag, and read
[CHANGES.md](CHANGES.md) before you upgrade.

## Install

```bash
npm i github:turbotobias/effect-session-replay#v0.15.2 effect@4.1
```

Or paste this into your coding agent:

```text
Add session replay to this app by following https://raw.githubusercontent.com/turbotobias/effect-session-replay/v0.15.2/docs/setup.md
```

## With Effect

**1 · Record**, in the tab

```ts
import { Effect } from 'effect'
import { recording } from 'effect-session-replay'

Effect.runFork(recording({ tags: { user: user.id } }))
```

**2 · Keep**, on your server

```ts
import { Layer } from 'effect'
import { HttpRouter } from 'effect/http'
import { routes } from 'effect-session-replay/handler'

const ReplayRoutes = routes({
  bucket: env.REPLAYS, // R2, folder_bucket(dir), or your own
  watch: is_admin, // (request) => boolean: who may play visits
})

HttpRouter.serve(Layer.mergeAll(AppRoutes, ReplayRoutes))
```

**3 · Watch**, on an admin page

```ts
import { viewer } from 'effect-session-replay/viewer'

viewer(document.querySelector('#replays')!, {
  headers: { authorization: `Bearer ${token}` }, // what watch() reads
})
```

![The viewer: visits listed on the left with their problems counted, one playing on the right with the typed email masked, its story below](docs/viewer.png)

Storage, privacy rules, words and console are each a service you can replace: [docs/effect.md](docs/effect.md).

## Sources, funnels, heatmaps

In the viewer, from the visits you already have:

```ts
import { viewer } from 'effect-session-replay/viewer'

viewer(document.querySelector('#replays')!, {
  goals: ['paid'], // what each source is measured by
  funnel: ['/pricing', 'signed-up', 'paid'], // a page's path, or a step your pages say
})
```

```ts
import { say_step } from 'effect-session-replay/say'

say_step('paid') // in the tab, as it happens
```

![Three views of the viewer on a phone. Sources: each with its visits and how many stayed, met a problem and reached the goal. Funnel: a bar for each step and how many left after it. Heatmap: taps glowing on a pricing page](docs/views.png)

They count recorded visits, not all visitors: a browser that asks not to be tracked is never recorded.

## Without Effect

The same pieces as plain functions. The viewer is the one above.

**In the tab**

```ts
import { record } from 'effect-session-replay'

record({ tags: { user: user.id } })
```

A site whose pages are the same for everyone can record the pointer, scrolls and taps alone, and never the page, with
`record_marks()`: 1.2 kB, and 11 kB once recorded ([docs/effect.md](docs/effect.md#three-formats-one-store)).

**Node**: Express, Connect or `node:http`

```ts
import { folder_bucket, middleware } from 'effect-session-replay/node'

app.use(middleware({ bucket: folder_bucket('.replays'), watch: is_admin }))
```

**Cloudflare Workers, Bun, Deno**

```ts
import { env } from 'cloudflare:workers'
import { handler } from 'effect-session-replay/handler'

const replay = handler({ bucket: env.REPLAYS, watch: is_admin })

export default {
  fetch: async (request: Request) => (await replay(request)) ?? app.fetch(request),
}
```

**Vite**, in dev: records every page, and plays the visits at `/__session-replay/`

```ts
import { defineConfig } from 'vite'
import sessionReplay from 'effect-session-replay/vite'

export default defineConfig({ plugins: [sessionReplay()] })
```

## iPhone apps

Add this repository as a Swift package (`SessionReplay`, iOS 17 and later), and start it before the first screen:

```swift
import SessionReplay

ReplayRecorder.start(
  ReplayOptions(endpoint: URL(string: "https://example.com/api")!, app: "Example", build: "1.4 (52)") {
    Settings.recordingAllowed // the person's own yes
  })

Text("Your orders").replayShown() // the app's own words: seen
Text(customer.name) // said nothing of: a grey bar
```

Its visits are in the same viewer. Every word and picture is a grey bar until you say it may be shown. Apple asks for the person's
consent first. Steps, screens and opt-out: [docs/apps.md](docs/apps.md).

## Options

| | Option | Default | |
| --- | --- | --- | --- |
| **Everywhere** | `endpoint` | `'/api'` | Where the routes are. The same in the tab, on the server and in the viewer |
| **Tab** | `tags` | none | `{ user: 'u_1' }`, shown on the visit and searchable. May be a function |
| | `private` | none | Pages never recorded: `/^\/(account\|checkout)/` |
| | `mask` | `[data-replay-mask]` | Text masked letter by letter. `'body'` masks the whole page |
| | `block` | `[data-replay-block]` | Parts left out, drawn as an empty box |
| | `canvas` | none | Canvases recorded too, as a film: `'#map'`. What is drawn cannot be masked, so name them |
| | `cookie` | `'replay'` | A browser with `replay=off` is never recorded |
| | `build` | none | Your build's name, shown on the visit |
| | `worker` | `true` | Big pages compressed off the main thread. Your CSP's `worker-src` needs `blob:` |
| **Server** | `bucket` | required | `folder_bucket(dir)`, an R2 binding, `memory_bucket()`, or your own |
| | `watch` | nobody | `(request) => boolean`: who may list, play and forget visits |
| | `admits` | everyone | `(ip) => boolean`: a rate limit for tabs that send |
| **Viewer** | `headers` | none | Your sign-in, which `watch` reads |
| | `list` | `true` | `false` embeds one visit alone |
| | `link` | `true` | Keeps the open visit in the address, to paste into a bug report |
| | `goals` | picked in the viewer | The steps that are your goal, any of them: `['paid']` |
| | `funnel` | the steps your visits say | The funnel's steps, in order: `['/pricing', 'signed-up', 'paid']` |
| **Vite** | `dir` | `'.session-replay'` | Where dev visits are kept. Takes the tab's options too |
| | `endpoint` | none | Where built pages send. None: a build records nothing |

`viewer()` returns `{ refresh, open, follow, destroy }`. `follow()` plays a visit while it happens.

## What is recorded

- **Recorded:** the page as drawn, the pointer, scrolls and taps, page loads, script errors, failed and slow requests.
- **If you name it:** what is drawn on a `<canvas>`, 2D, WebGL or WebGPU, WebAssembly's too: four frames a second while it moves.
- **Never:** what is typed, blocked parts, frames, cookies, request bodies.
- **Sent** only to your `endpoint`. **Forget** in the viewer deletes a visit for good.

If your law asks for consent, call `record()` after it.

## What it costs

| | Download | Start | While it runs | Memory |
| --- | --- | --- | --- | --- |
| `recording()`, in an Effect app | +6.4 kB, +20.1 kB once recorded | 6 ms | 80–100 ms CPU and 19 kB sent a minute | +0.4 MB |
| `record()` | 2.1 kB, +20.4 kB once recorded | 6 ms | the same | +0.4 MB |
| `viewer()` | 63.3 kB, +43 kB in an Effect app | 33 ms | 8.4 ms CPU a second of play | +2.7 MB |
| `handler()`, `routes()` | 142.1 kB in a Worker | 133 ms | 0.3 ms a chunk | +15.2 MB |
| `middleware()` | | 145 ms | 1–3 ms a chunk | +15.7 MB |
| An iPhone app, in the simulator | +0.3 MB | | 1 % of the main thread and 108 kB sent a minute while a list scrolls | +1.6 MB |

Gzipped. On a mid phone (CPU 4× slower), and in Node with Effect's own load counted, by [`scripts/cost.mjs`](scripts/cost.mjs).
A visit is about 70 kB, so R2's free tier holds about 20,000 a month.

## How it compares

| | Runs | Free | License | Recorder | Masks |
| --- | --- | --- | --- | --- | --- |
| **This** | A library on your server | Yes | Apache‑2.0 | **2.1 kB**, +20 kB | Typing |
| [rrweb](https://github.com/rrweb-io/rrweb) | A library, without server or viewer | Yes | MIT | 22.6 kB | Passwords |
| [PostHog](https://posthog.com/pricing) | Cloud, or ~50 services | 5,000/month | MIT | 129.8 kB | Inputs |
| [OpenReplay](https://openreplay.com/pricing) | Cloud, or ~15 services | Self-hosted | AGPL‑3.0 | 67.9 kB | Inputs |
| [Sentry](https://sentry.io/pricing) | Cloud, or ~70 services | 50/month | FSL | 55.1 kB | All text |
| [LogRocket](https://logrocket.com/pricing) | Cloud | 1,000/month | Proprietary | 17.2 kB loader | Passwords |
| [FullStory](https://www.fullstory.com/pricing) | Cloud | 30,000/month | Proprietary | 2.9 kB loader | Inputs |
| [Clarity](https://learn.microsoft.com/en-us/clarity/faq) | Cloud | Yes | Proprietary | 27.1 kB | Inputs |

Recorders are gzipped. **Choose another** for Android, people followed from visit to visit, or someone else's cloud. More products, and
what each does beside replay: [docs/compare.md](docs/compare.md).

---

[Changes](CHANGES.md) · [Design](DESIGN.md) · [With Effect in depth](docs/effect.md) · Apache-2.0
