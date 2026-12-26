// Built from src/ by scripts/build.mjs: edit the TypeScript, never this.
import {
  AT_ONCE,
  BucketMeta,
  ErrorBucket,
  LIST_MOST,
  ReplayObjects,
  bucket_of_layer,
  handler,
  page_of
} from "./chunk-QB6A5ZPB.js";

// src/node/index.ts
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Record from "effect/Record";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
var MetaFile = Schema.fromJsonString(BucketMeta);
var encode_meta = Schema.encodeEffect(MetaFile);
var decode_meta = Schema.decodeEffect(MetaFile);
var GITIGNORE = "# effect-session-replay's visits, never committed\n*\n";
var is_absent = (error) => Predicate.hasProperty(error.cause, "code") && error.cause.code === "ENOENT";
var folder_objects = Effect.fn("replay.folder.open")(function* (dir) {
  const file = (key) => `${dir}/${encodeURIComponent(key)}`;
  const fs = (call, key) => (attempt) => Effect.tryPromise({ try: attempt, catch: (cause) => ErrorBucket.make({ call, key, cause }) });
  yield* Effect.annotateCurrentSpan({ "replay.dir": dir });
  yield* fs("put", dir)(() => mkdir(dir, { recursive: true }));
  yield* fs("put", ".gitignore")(() => writeFile(`${dir}/.gitignore`, GITIGNORE));
  const read = (call, key, kind) => fs(call, key)(() => readFile(`${file(key)}.${kind}`)).pipe(
    Effect.asSome,
    Effect.catchIf(is_absent, () => Effect.succeedNone)
  );
  const meta_of = Effect.fnUntraced(function* (key) {
    const said = yield* read("read", key, "json");
    if (Option.isNone(said)) return {};
    return yield* Effect.mapError(
      decode_meta(said.value.toString("utf8")),
      (cause) => ErrorBucket.make({ call: "read", key, cause })
    );
  });
  const objects = {
    put: Effect.fn("replay.folder.put")(function* (key, body, meta) {
      const bytes = Option.match(Option.fromNullOr(body), {
        onNone: () => new Uint8Array(),
        onSome: (given) => new Uint8Array(given)
      });
      yield* Effect.annotateCurrentSpan({ "replay.key": key, "replay.bytes": bytes.byteLength });
      const said = yield* Effect.mapError(encode_meta(meta ?? {}), (cause) => ErrorBucket.make({ call: "put", key, cause }));
      yield* fs("put", key)(() => writeFile(`${file(key)}.bin`, bytes));
      yield* fs("put", key)(() => writeFile(`${file(key)}.json`, said));
    }),
    get: Effect.fn("replay.folder.get")(function* (key) {
      yield* Effect.annotateCurrentSpan({ "replay.key": key });
      const bytes = yield* read("get", key, "bin");
      return Option.map(bytes, (found) => new Uint8Array(found).buffer);
    }),
    list: Effect.fn("replay.folder.list")(function* (listing) {
      const names = yield* fs("list", listing.prefix)(() => readdir(dir));
      const keys = yield* Effect.try({
        try: () => Arr.map(
          Arr.filter(names, (name) => name.endsWith(".bin")),
          (name) => decodeURIComponent(name.slice(0, -4))
        ),
        catch: (cause) => ErrorBucket.make({ call: "list", key: listing.prefix, cause })
      });
      const { taken, rest } = yield* page_of(keys, listing, listing.limit ?? LIST_MOST);
      yield* Effect.annotateCurrentSpan({ "replay.prefix": listing.prefix, "replay.keys": taken.length });
      if (listing.include?.includes("customMetadata") !== true) return { objects: Arr.map(taken, (key) => ({ key })), ...rest };
      const objects2 = yield* Effect.forEach(
        taken,
        (key) => Effect.map(meta_of(key), (customMetadata) => ({ key, customMetadata })),
        { concurrency: AT_ONCE }
      );
      return { objects: objects2, ...rest };
    }),
    delete: Effect.fn("replay.folder.delete")(function* (keys) {
      yield* Effect.annotateCurrentSpan({ "replay.keys": keys.length });
      yield* Effect.forEach(
        keys,
        (key) => Effect.andThen(
          fs("delete", key)(() => rm(`${file(key)}.bin`, { force: true })),
          fs("delete", key)(() => rm(`${file(key)}.json`, { force: true }))
        ),
        { concurrency: AT_ONCE, discard: true }
      );
    })
  };
  return objects;
});
var folder_bucket = (dir) => folder_objects(dir).pipe(Layer.effect(ReplayObjects), bucket_of_layer);
var ErrorMiddleware = class extends Schema.TaggedError()(
  "ErrorMiddleware",
  { step: Schema.Literals(["read", "answer", "send"]), cause: Schema.Defect() }
) {
};
var header_value = (value) => Predicate.isString(value) ? value : Arr.join(value, ", ");
var body_of = (req) => Stream.fromAsyncIterable(req, (cause) => ErrorMiddleware.make({ step: "read", cause })).pipe(
  Stream.filter(Predicate.isUint8Array),
  Stream.toReadableStream()
);
var web_request = (req) => {
  const url = new URL(req.originalUrl ?? req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  const headers = new Headers(
    Arr.flatMap(
      Record.toEntries(req.headers),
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
  const failed = (cause) => ErrorMiddleware.make({ step: "send", cause });
  const body = yield* Effect.tryPromise({ try: () => response.arrayBuffer(), catch: failed });
  yield* Effect.annotateCurrentSpan({ "http.status": response.status, "replay.bytes": body.byteLength });
  yield* Effect.try({
    try: () => {
      res.statusCode = response.status;
      response.headers.forEach((value, name) => res.setHeader(name, value));
      res.end(new Uint8Array(body));
    },
    catch: failed
  });
});
var send_response = (res, response) => (
  // effect-allow(no-run): a Promise for a caller outside Effect, who awaits the response written
  Effect.runPromise(response_sent(res, response))
);
var gone_on = (res, next, error) => Effect.sync(
  () => Option.match(Option.fromUndefinedOr(next), {
    onSome: (go_on) => go_on(Option.getOrUndefined(error)),
    onNone: () => {
      res.statusCode = Option.isNone(error) ? 404 : 500;
      res.end();
    }
  })
);
var answered = Effect.fn("replay.node.answer", { kind: "server" })(
  function* (replay, req, res, next) {
    const answer = yield* Effect.tryPromise({
      try: () => replay(web_request(req)),
      catch: (cause) => ErrorMiddleware.make({ step: "answer", cause })
    });
    if (Predicate.isUndefined(answer)) return yield* gone_on(res, next, Option.none());
    yield* response_sent(res, answer);
  },
  (answering, _replay, _req, res, next) => Effect.catchTag(
    answering,
    "ErrorMiddleware",
    (error) => Effect.andThen(
      Effect.logWarning("replay middleware could not answer", error.cause).pipe(
        Effect.annotateLogs({ "replay.step": error.step })
      ),
      gone_on(res, next, Option.some(error))
    )
  )
);
var middleware = (options) => {
  const replay = handler(options);
  return (req, res, next) => {
    Effect.runFork(answered(replay, req, res, next));
  };
};

export {
  folder_objects,
  folder_bucket,
  ErrorMiddleware,
  web_request,
  response_sent,
  send_response,
  middleware
};
