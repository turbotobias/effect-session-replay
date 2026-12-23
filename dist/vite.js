// Built from src/ by scripts/build.mjs: edit the TypeScript, never this.
import {
  ErrorMiddleware,
  folder_bucket,
  middleware,
  response_sent
} from "./chunk-A7Z5D2S3.js";
import "./chunk-DD7IOIKV.js";

// src/vite/index.ts
import { resolve } from "node:path";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as MutableRef from "effect/MutableRef";
import * as Predicate from "effect/Predicate";
import * as Record from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
var DEV_PATH = "/__session-replay";
var json = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));
var options_said = (options) => {
  const given = Arr.filter(Record.toEntries(options), ([, value]) => Predicate.isNotUndefined(value));
  const said = Arr.map(given, ([name, value]) => {
    const as_js = value instanceof RegExp ? `new RegExp(${json(value.source)},${json(value.flags)})` : json(value);
    return `${json(name)}:${as_js}`;
  });
  return `{${Arr.join(said, ",")}}`;
};
var recorder_tag = (options) => ({
  tag: "script",
  attrs: { type: "module" },
  children: `import { record } from 'effect-session-replay'
record(${options_said(options)})`,
  injectTo: "head"
});
var VIEWER_PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Replays</title>
    <style>html, body { margin: 0; height: 100%; }</style>
  </head>
  <body>
    <script type="module">
      import { viewer } from 'effect-session-replay/viewer'
      viewer(document.body, { endpoint: '${DEV_PATH}' })
    </script>
  </body>
</html>
`;
var loopback = (address) => Predicate.isUndefined(address) || address === "::1" || address.startsWith("127.") || address === "::ffff:127.0.0.1";
var viewer_page = Effect.fn("replay.vite.viewer", { kind: "server" })(function* (server, res) {
  const html = yield* Effect.tryPromise({
    try: () => server.transformIndexHtml(`${DEV_PATH}/`, VIEWER_PAGE),
    catch: (cause) => ErrorMiddleware.make({ step: "answer", cause })
  });
  yield* response_sent(res, new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } }));
});
function sessionReplay(options = {}) {
  const { endpoint, dir = ".session-replay", ...recorded } = options;
  const root = MutableRef.make(".");
  const building = MutableRef.make(false);
  return {
    name: "vite-plugin-effect-session-replay",
    config: (_config, env) => {
      MutableRef.set(building, env.command === "build");
      return MutableRef.get(building) ? {} : { optimizeDeps: { include: ["effect-session-replay", "effect-session-replay/viewer"] } };
    },
    configResolved: (config) => {
      MutableRef.set(root, config.root);
    },
    configureServer: (server) => {
      const routes = middleware({
        bucket: folder_bucket(resolve(MutableRef.get(root), dir)),
        endpoint: DEV_PATH,
        watch: () => true
      });
      server.middlewares.use((req, res, next) => {
        const [path] = Str.split(req.url ?? "/", "?");
        if (path !== DEV_PATH && !path.startsWith(`${DEV_PATH}/`)) return next();
        const page = path === DEV_PATH || path === `${DEV_PATH}/`;
        if ((page || path.startsWith(`${DEV_PATH}/admin/`)) && !loopback(req.socket.remoteAddress)) {
          res.statusCode = 403;
          return res.end("Replays are watched from this machine only.");
        }
        if (!page) return routes(req, res, next);
        Effect.runFork(viewer_page(server, res).pipe(Effect.catch((error) => Effect.sync(() => next(error.cause)))));
      });
      const printed = server.printUrls.bind(server);
      server.printUrls = () => {
        printed();
        const local = server.resolvedUrls?.local[0];
        if (Predicate.isNotUndefined(local))
          server.config.logger.info(`  \u279C  Replays: ${new URL(`${DEV_PATH.slice(1)}/`, local).href}`);
      };
    },
    transformIndexHtml: {
      order: "pre",
      handler: (_html, context) => {
        if (context.path === DEV_PATH || context.path.startsWith(`${DEV_PATH}/`)) return [];
        if (!MutableRef.get(building)) return [recorder_tag({ ...recorded, endpoint: DEV_PATH })];
        return Predicate.isUndefined(endpoint) ? [] : [recorder_tag({ ...recorded, endpoint })];
      }
    }
  };
}
var vite_default = sessionReplay;
export {
  vite_default as default,
  folder_bucket,
  loopback,
  options_said,
  sessionReplay
};
