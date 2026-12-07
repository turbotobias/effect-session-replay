# effect-session-replay

**Session replay you host yourself.** Watch what a visitor saw — every click, scroll and failed request — kept on your
own server, sent to no one else. Like rrweb, with the storage, the viewer and the privacy already done.

![A booking page on the left, its replay a moment behind on the right, and the visit's story below: load, POST /api/book · 500, error, rage tap](docs/replay.gif)

- **One line to add**: a Vite plugin, or `record()` on any page. React, Vue, Svelte or none.
- **Your storage**: a folder on your server, Cloudflare R2, or anything with `put`/`get`/`list`/`delete`. No vendor.
- **Private by default**: everything typed is masked; bots, Do Not Track and Global Privacy Control are never recorded.
- **Bugs come marked**: errors, failed requests and rage taps sit on the timeline. Click one to jump there.
- **Small**: 31 kB gzipped in the page, fetched only for visitors who are recorded. About 70 kB stored per visit.

## Try it in 30 seconds

```bash
npm i github:turbotobias/effect-session-replay#v0.8.0
```

```ts
// vite.config.ts
import sessionReplay from 'effect-session-replay/vite'

export default defineConfig({ plugins: [sessionReplay()] })
```

Run `npm run dev`, click around your app, and open **http://localhost:5173/__session-replay/**.

![The viewer: visits listed on the left with their problems counted, one playing on the right with the typed name masked, its story below](docs/viewer.png)

## Put it in production

Three pieces. The page **records**, your server **keeps** the visits (the *handler*: a few routes that store them in
your *bucket*, the place files go), and an admin page **watches** them.

**1 · Record.** With the Vite plugin, name your server: `replay({ endpoint: '/api' })`. Without it, in your app's entry:

```ts
import { record } from 'effect-session-replay'

record({ tags: { user: user.id } }) // sends to /api/replay/…; tags let you find this user's visits
```

**2 · Keep.** On Node with Express or Connect, in a folder on disk:

```ts
import { folder_bucket, middleware } from 'effect-session-replay/node'

app.use(middleware({ bucket: folder_bucket('./replays'), watch: (request) => is_admin(request) }))
```

On Cloudflare Workers, Bun or Deno, the same routes as a `fetch` handler, here over an R2 bucket:

```ts
import { env } from 'cloudflare:workers'
import { handler } from 'effect-session-replay/handler'

const replay = handler({ bucket: env.REPLAYS, watch: (request) => is_admin(request) })

export default { fetch: async (request: Request) => (await replay(request)) ?? app.fetch(request) }
```

`watch` decides who may see visits. Leave it out and nobody can.

**3 · Watch.** On any page of your admin:

```ts
import { viewer } from 'effect-session-replay/viewer'

viewer(document.querySelector('#replays')!, { headers: { authorization: `Bearer ${token}` } })
```

The open visit stays in the address (`#replay=…`): paste the link into a bug report.

<details>
<summary><b>SvelteKit and Next.js</b></summary>

**SvelteKit**: `record()` in `hooks.client.ts`, and in `hooks.server.ts`:

```ts
const replay = handler({ bucket: folder_bucket('./replays'), watch: is_admin })
export const handle = async ({ event, resolve }) => (await replay(event.request)) ?? resolve(event)
```

**Next.js**: add `transpilePackages: ['effect-session-replay']` to `next.config`, `record()` in a client component, and
`app/api/[...replay]/route.ts`:

```ts
const replay = handler({ bucket: folder_bucket('./replays'), watch: is_admin })
const routes = async (request: Request) => (await replay(request)) ?? new Response(null, { status: 404 })
export { routes as GET, routes as POST }
```

</details>

## With Effect

The same pieces as Effect values: the recorder an `Effect`, the routes a layer of your `HttpRouter`.

```ts
import { recording } from 'effect-session-replay'
import { routes } from 'effect-session-replay/handler'

Effect.runFork(recording({ endpoint: '/api' }))                                  // in the tab
HttpRouter.serve(Layer.mergeAll(AppRoutes, routes({ bucket, watch: is_admin })))   // on the server
```

`effect` is a peer, so the core runs on your app's copy: one runtime. Any `4.1.x` installs; each release is tested on
one (`4.1.5` now). Every decision underneath is a service you can replace: your own gate, storage, words or console.
Errors are `Schema.TaggedError`s with their HTTP status. The seams, the full wiring and the typed errors:
[docs/effect.md](docs/effect.md).

## What is recorded

|  |  |
| --- | --- |
| **Recorded** | The page as drawn, the pointer, scrolls and taps; page loads; script errors; failed and slow requests (method, path with ids cut, status) |
| **Never** | What is typed (stars), anything inside `data-replay-block` (an empty box of its size), frames, cookies |
| **Not at all** | Bots, Do Not Track, Global Privacy Control, pages you mark `private`, a browser with `replay=off` |
| **Where it goes** | Only to your `endpoint`, into your bucket. The viewer's **Forget** deletes a visit for good |

Text in `data-replay-mask` is masked letter by letter. For health or children's data, `record({ mask: 'body' })` masks
every letter on the page and the layout still plays. If your law asks for consent first, call `record()` after it.

## Options

| `record({ … })` | Default | |
| --- | --- | --- |
| `endpoint` | `'/api'` | Where your handler is mounted |
| `tags` | none | `{ user: 'u_1' }`: shown on the visit, searchable in the viewer |
| `private` | none | Pages never recorded: `/^\/(account\|checkout)/` |
| `mask`, `block` | `[data-replay-mask]`, `[data-replay-block]` | Elements masked, and left out |

| `handler({ … })`, `middleware({ … })` | Default | |
| --- | --- | --- |
| `bucket` | required | `folder_bucket(dir)`, an R2 bucket, or `memory_bucket()` |
| `watch` | nobody | `(request) => boolean`: who may see visits |
| `admits` | everyone | `(ip) => boolean`: a rate limit for senders |

## Good to know

- **Cost**: a visit is about 70 kB stored (25–210 kB in production) and about 44 writes. R2's free tier holds about
  20,000 visits a month.
- **Next to LogRocket or FullStory**: the replay and its marked bugs, on your storage; no heatmaps, funnels or
  analytics. Keep PostHog or Sentry for those, and tag a visit with their id (`tags: { trace }`) to go between them.
- **Runs in production** in four products. Needs `effect` 4.1, installed with it. Shadow DOM is not recorded yet.
- **Checks itself**: a replay that comes out blank says so, and tells your server.
- [CHANGES.md](CHANGES.md) · [DESIGN.md](DESIGN.md) · [docs/effect.md](docs/effect.md) · Apache-2.0
