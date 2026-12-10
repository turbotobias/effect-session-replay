// Built from src/ by scripts/build.mjs: edit the TypeScript, never this.
import {
  BucketMeta,
  ErrorBucket,
  ReplayObjects,
  bucket_of_layer,
  handler,
  memory_bucket,
  routes
} from "./chunk-B5SLX3M6.js";

// src/node/index.ts
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
var LIST_DEFAULT = 1e3;
var MetaFile = Schema.fromJsonString(BucketMeta);
var encode_meta = Schema.encodeEffect(MetaFile);
var decode_meta = Schema.decodeUnknownEffect(MetaFile);
var GITIGNORE = "# effect-session-replay's visits, never committed\n*\n";
var folder_objects = Effect.fn("replay.folder")(function* (dir) {
  const file = (key) => join(dir, encodeURIComponent(key));
  const fs = (call, key) => (attempt) => Effect.tryPromise({ try: attempt, catch: (cause) => new ErrorBucket({ call, key, cause }) });
  yield* fs("put", dir)(() => mkdir(dir, { recursive: true }));
  yield* fs("put", ".gitignore")(() => writeFile(join(dir, ".gitignore"), GITIGNORE));
  yield* Effect.annotateCurrentSpan({ "replay.dir": dir });
  const meta_of = (key) => Effect.tryPromise(() => readFile(`${file(key)}.json`, "utf8")).pipe(
    Effect.orElseSucceed(() => "{}"),
    Effect.flatMap(decode_meta),
    Effect.mapError((cause) => new ErrorBucket({ call: "read", key, cause }))
  );
  const objects = {
    put: Effect.fn("replay.folder.put")(function* (key, body, meta) {
      yield* Effect.annotateCurrentSpan({ "replay.key": key, "replay.bytes": body?.byteLength ?? 0 });
      const said = yield* encode_meta(meta ?? {}).pipe(Effect.mapError((cause) => new ErrorBucket({ call: "put", key, cause })));
      yield* fs("put", key)(
        () => writeFile(
          `${file(key)}.bin`,
          Option.match(Option.fromNullOr(body), { onNone: () => new Uint8Array(), onSome: (bytes) => new Uint8Array(bytes) })
        )
      );
      yield* fs("put", key)(() => writeFile(`${file(key)}.json`, said));
    }),
    get: Effect.fn("replay.folder.get")(function* (key) {
      yield* Effect.annotateCurrentSpan({ "replay.key": key });
      const bytes = yield* Effect.option(fs("get", key)(() => readFile(`${file(key)}.bin`)));
      return Option.map(bytes, (read) => new Uint8Array(read).buffer);
    }),
    list: Effect.fn("replay.folder.list")(function* ({ prefix, limit, cursor, include }) {
      const names = yield* fs("list", prefix)(() => readdir(dir));
      const keys = yield* Effect.try({
        try: () => names.filter((name) => name.endsWith(".bin")).map((name) => decodeURIComponent(name.slice(0, -4))).filter((key) => key.startsWith(prefix)).sort(),
        catch: (cause) => new ErrorBucket({ call: "list", key: prefix, cause })
      });
      const from = Option.match(Option.fromUndefinedOr(cursor), { onNone: () => 0, onSome: Number });
      const taken = keys.slice(from, from + (limit ?? LIST_DEFAULT));
      const truncated = from + taken.length < keys.length;
      const metadata = include?.includes("customMetadata") ?? false;
      const objects2 = yield* Effect.forEach(
        taken,
        (key) => metadata ? Effect.map(meta_of(key), (customMetadata) => ({ key, customMetadata })) : Effect.succeed({ key }),
        { concurrency: "unbounded" }
      );
      yield* Effect.annotateCurrentSpan({ "replay.prefix": prefix, "replay.keys": objects2.length });
      return { objects: objects2, truncated, ...truncated ? { cursor: String(from + taken.length) } : {} };
    }),
    delete: Effect.fn("replay.folder.delete")(function* (keys) {
      yield* Effect.annotateCurrentSpan({ "replay.keys": keys.length });
      yield* Effect.forEach(
        keys,
        (key) => Effect.andThen(
          fs("delete", key)(() => rm(`${file(key)}.bin`, { force: true })),
          fs("delete", key)(() => rm(`${file(key)}.json`, { force: true }))
        ),
        { discard: true }
      );
    })
  };
  return objects;
});
var folder_bucket = (dir) => bucket_of_layer(Layer.effect(ReplayObjects, folder_objects(dir)));
var header_value = (value) => Predicate.isString(value) ? value : value.join(", ");
var body_of = (req) => Stream.toReadableStream(
  Stream.fromAsyncIterable(req, (cause) => new ErrorBucket({ call: "read", key: req.url ?? "/", cause })).pipe(
    Stream.filter(Predicate.isUint8Array)
  )
);
var web_request = (req) => {
  const url = new URL(req.originalUrl ?? req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  const headers = new Headers(
    Object.entries(req.headers).flatMap(
      ([name, value]) => Predicate.isUndefined(value) || name.startsWith(":") ? [] : [[name, header_value(value)]]
    )
  );
  const bodied = req.method !== "GET" && req.method !== "HEAD";
  const init = {
    method: req.method ?? "GET",
    headers,
    ...bodied ? { body: body_of(req), duplex: "half" } : {}
  };
  return new Request(url, init);
};
var response_sent = Effect.fn("replay.node.send")(function* (res, response) {
  res.statusCode = response.status;
  response.headers.forEach((value, name) => res.setHeader(name, value));
  const body = yield* Effect.tryPromise(() => response.arrayBuffer());
  yield* Effect.annotateCurrentSpan({ "http.status": response.status, "replay.bytes": body.byteLength });
  res.end(new Uint8Array(body));
});
var send_response = (res, response) => (
  // effect-allow(no-run): a Promise for a caller outside Effect, who awaits the response written
  Effect.runPromise(response_sent(res, response))
);
var ErrorMiddleware = class extends Schema.TaggedError()("ErrorMiddleware", {
  cause: Schema.Defect()
}) {
};
var answered = Effect.fn("replay.node.middleware", { kind: "server" })(
  function* (replay, req, res, next) {
    const on = (error) => Option.match(Option.fromUndefinedOr(next), {
      onSome: (go_on) => go_on(Option.getOrUndefined(error)),
      onNone: () => {
        res.statusCode = Option.isNone(error) ? 404 : 500;
        res.end();
      }
    });
    const answer = yield* Effect.tryPromise({
      try: () => replay(web_request(req)),
      catch: (cause) => new ErrorMiddleware({ cause })
    }).pipe(Effect.tapError((error) => Effect.sync(() => on(Option.some(error)))));
    yield* Option.match(Option.fromUndefinedOr(answer), {
      onNone: () => Effect.sync(() => on(Option.none())),
      onSome: (response) => response_sent(res, response).pipe(
        Effect.ignore({ log: "Warn", message: "replay response could not be written to Node" })
      )
    });
  },
  Effect.catchTag("ErrorMiddleware", (error) => Effect.logWarning("replay middleware could not answer", error.cause))
);
var middleware = (options) => {
  const replay = handler(options);
  return (req, res, next) => {
    Effect.runFork(answered(replay, req, res, next));
  };
};
export {
  ErrorMiddleware,
  folder_bucket,
  folder_objects,
  handler,
  memory_bucket,
  middleware,
  response_sent,
  routes,
  send_response,
  web_request
};
