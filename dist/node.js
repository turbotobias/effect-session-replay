// Built from src/ by scripts/build.mjs: edit the TypeScript, never this.
import {
  handler,
  memory_bucket,
  routes
} from "./chunk-M5OE24OS.js";

// src/node/index.ts
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
var folder_bucket = (dir) => {
  const file = (key) => join(dir, encodeURIComponent(key));
  const ready = mkdir(dir, { recursive: true }).then(
    () => writeFile(join(dir, ".gitignore"), "# effect-session-replay's visits, never committed\n*\n")
  );
  return {
    put: async (key, body, options) => {
      await ready;
      await writeFile(`${file(key)}.bin`, body === null ? new Uint8Array() : new Uint8Array(body));
      await writeFile(`${file(key)}.json`, JSON.stringify(options?.customMetadata ?? {}));
    },
    get: async (key) => {
      await ready;
      const bytes = await readFile(`${file(key)}.bin`).catch(() => null);
      if (bytes === null) return null;
      return { arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
    },
    list: async ({ prefix, limit, cursor, include }) => {
      await ready;
      const keys = (await readdir(dir)).filter((name) => name.endsWith(".bin")).map((name) => decodeURIComponent(name.slice(0, -4))).filter((key) => key.startsWith(prefix)).sort();
      const from = cursor === void 0 ? 0 : Number(cursor);
      const taken = keys.slice(from, from + (limit ?? 1e3));
      const truncated = from + taken.length < keys.length;
      const objects = await Promise.all(
        taken.map(async (key) => ({
          key,
          customMetadata: include?.includes("customMetadata") ? JSON.parse(await readFile(`${file(key)}.json`, "utf8").catch(() => "{}")) : void 0
        }))
      );
      return { objects, truncated, ...truncated ? { cursor: String(from + taken.length) } : {} };
    },
    delete: async (keys) => {
      await ready;
      for (const key of typeof keys === "string" ? [keys] : keys) {
        await rm(`${file(key)}.bin`, { force: true });
        await rm(`${file(key)}.json`, { force: true });
      }
    }
  };
};
var web_request = (req) => {
  const url = new URL(req.originalUrl ?? req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value !== void 0 && !name.startsWith(":")) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
  }
  const bodied = req.method !== "GET" && req.method !== "HEAD";
  return new Request(url, {
    method: req.method ?? "GET",
    headers,
    ...bodied ? { body: Readable.toWeb(req), duplex: "half" } : {}
  });
};
var send_response = async (res, response) => {
  res.statusCode = response.status;
  response.headers.forEach((value, name) => res.setHeader(name, value));
  res.end(Buffer.from(await response.arrayBuffer()));
};
var middleware = (options) => {
  const replay = handler(options);
  return (req, res, next) => {
    const on = (error) => {
      if (next !== void 0) return next(error);
      res.statusCode = error === void 0 ? 404 : 500;
      res.end();
    };
    replay(web_request(req)).then(
      (answer) => answer === void 0 ? on() : send_response(res, answer),
      (error) => on(error)
    );
  };
};
export {
  folder_bucket,
  handler,
  memory_bucket,
  middleware,
  routes,
  send_response,
  web_request
};
