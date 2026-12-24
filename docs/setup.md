# Set up effect-session-replay

For a coding agent adding session replay to an app. Do these steps in order, adapt the names to the app, and change
nothing else.

## 1 · Install

With the project's own package manager, at an exact version:

- `github:turbotobias/effect-session-replay#v0.14.0`
- `effect@4.1` (any `4.1.x`), unless the app already has it

## 2 · Record, in the tab

Once, at startup, in the browser entry. `tags.user` is the signed-in user's id; leave `tags` out when nobody is
signed in.

If the app uses Effect:

```ts
import { Effect } from 'effect'
import { recording } from 'effect-session-replay'

Effect.runFork(recording({ tags: { user: user.id } }))
```

Otherwise:

```ts
import { record } from 'effect-session-replay'

record({ tags: { user: user.id } })
```

## 3 · Keep, on the server

The routes live at `/api` (set `endpoint` on both sides to move them). Pick the one that fits the server:

| The server | Use |
| --- | --- |
| Effect `HttpRouter` | `routes({ bucket, watch })` from `effect-session-replay/handler`, merged into the router's layers |
| Cloudflare Workers, Bun, Deno, Hono | `handler({ bucket, watch })` from `effect-session-replay/handler`: in `fetch`, answer with it first; when it returns `undefined`, fall through to the app |
| Node: Express, Connect, `node:http` | `app.use(middleware({ bucket, watch }))` from `effect-session-replay/node` |

- **`bucket`**: on Cloudflare, an R2 binding (add an R2 bucket and bind it, e.g. `REPLAYS`). Elsewhere
  `folder_bucket('.replays')` from `effect-session-replay/node`, and add `.replays/` to `.gitignore`.
- **`watch(request)`**: `true` only for the app's admins, through the app's own auth. Never `() => true` outside local
  development.

## 4 · Watch, on an admin page

An admin-only page with one element for the viewer:

```ts
import { viewer } from 'effect-session-replay/viewer'

viewer(element, { headers: { authorization: `Bearer ${token}` } })
```

`headers` carries whatever `watch` reads; leave it out when the app signs in with a cookie.

For its Sources and Funnel, name the app's goal and the steps to it, `goals: ['paid']` and `funnel: ['/pricing', 'signed-up', 'paid']`: a page's
path, or a step the tab says with `say_step('paid')` from `effect-session-replay/say`, where it happens.

An iPhone app is recorded by the Swift package in this repository: [apps.md](apps.md).

## 5 · Vite

In a Vite project, also add the plugin. In dev it records every page and plays the visits at `/__session-replay/`:

```ts
import sessionReplay from 'effect-session-replay/vite'

export default defineConfig({ plugins: [sessionReplay()] })
```

## 6 · Privacy

- `data-replay-block` on payment and identity fields: they are drawn as empty boxes.
- `data-replay-mask` on text with personal data: masked letter by letter.
- `private: /^\/(account|checkout)/` in step 2's options, adapted, for pages that must never be recorded.

A `<canvas>` is recorded only when step 2's options name it: `canvas: '#map'`. It is a film of what is drawn, which nothing can
mask, so leave out one that shows personal data. It works in 2D, WebGL and WebGPU, for a game or a map in WebAssembly too, in
browsers with a video encoder (Chrome, Edge, Safari 16.4 and later). In any other its place stays empty.

Typing, bots, Do Not Track and Global Privacy Control are handled already.

With a Content-Security-Policy, add `blob:` to `worker-src` so that big pages are compressed off the main thread. Without
it, recording works all the same: pass `worker: false` in step 2's options, or the browser reports the refusal once a tab. Where the viewer is, `img-src` needs `blob:`
to play a recorded canvas.

## 7 · Check

Run the app, click around, open the viewer and play the visit. Then run the project's own type check and tests.
