/**
 * The server's half on Node (v0.7.0): replays kept in a folder on your own disk, and the routes as
 * middleware for Express, Connect, Fastify's middie or Node's own `http`.
 *
 * ```ts
 * import express from 'express'
 * import { folder_bucket, middleware } from 'effect-session-replay/node'
 *
 * const app = express()
 * app.use(middleware({ bucket: folder_bucket('./replays'), watch: (request) => is_admin(request) }))
 * ```
 *
 * Node runs it as it is: the package's `node` export is the core built to JavaScript (`dist/`).
 *
 * @see ../handler — the same routes as a `fetch` handler, and what each one is
 */
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { Readable } from 'node:stream'

import { handler, type THandlerOptions } from '../handler'
import type { TReplayBucket } from '../seams'

export { handler, memory_bucket, routes, type THandlerOptions } from '../handler'

/**
 * A bucket in a folder, shaped as R2's binding is: each object a file named by its key, its
 * metadata beside it. The folder ignores itself in git.
 */
export const folder_bucket = (dir: string): TReplayBucket => {
  const file = (key: string) => join(dir, encodeURIComponent(key))
  const ready = mkdir(dir, { recursive: true }).then(() =>
    writeFile(join(dir, '.gitignore'), "# effect-session-replay's visits, never committed\n*\n"),
  )
  return {
    put: async (key, body, options) => {
      await ready
      await writeFile(`${file(key)}.bin`, body === null ? new Uint8Array() : new Uint8Array(body))
      await writeFile(`${file(key)}.json`, JSON.stringify(options?.customMetadata ?? {}))
    },
    get: async (key) => {
      await ready
      const bytes = await readFile(`${file(key)}.bin`).catch(() => null)
      if (bytes === null) return null
      return { arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer }
    },
    list: async ({ prefix, limit, cursor, include }) => {
      await ready
      const keys = (await readdir(dir))
        .filter((name) => name.endsWith('.bin'))
        .map((name) => decodeURIComponent(name.slice(0, -4)))
        .filter((key) => key.startsWith(prefix))
        .sort()
      const from = cursor === undefined ? 0 : Number(cursor)
      const taken = keys.slice(from, from + (limit ?? 1000))
      const truncated = from + taken.length < keys.length
      const objects = await Promise.all(
        taken.map(async (key) => ({
          key,
          customMetadata: include?.includes('customMetadata')
            ? (JSON.parse(await readFile(`${file(key)}.json`, 'utf8').catch(() => '{}')) as Record<string, string>)
            : undefined,
        })),
      )
      return { objects, truncated, ...(truncated ? { cursor: String(from + taken.length) } : {}) }
    },
    delete: async (keys) => {
      await ready
      for (const key of typeof keys === 'string' ? [keys] : keys) {
        await rm(`${file(key)}.bin`, { force: true })
        await rm(`${file(key)}.json`, { force: true })
      }
    },
  }
}

/** Node's request as a web `Request`. */
export const web_request = (req: IncomingMessage & { readonly originalUrl?: string }): Request => {
  const url = new URL(req.originalUrl ?? req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) {
    if (value !== undefined && !name.startsWith(':')) headers.set(name, Array.isArray(value) ? value.join(', ') : value)
  }
  const bodied = req.method !== 'GET' && req.method !== 'HEAD'
  return new Request(url, {
    method: req.method ?? 'GET',
    headers,
    ...(bodied ? { body: Readable.toWeb(req) as ReadableStream<Uint8Array>, duplex: 'half' } : {}),
  } as RequestInit)
}

/** A web `Response` written to Node's. */
export const send_response = async (res: ServerResponse, response: Response): Promise<void> => {
  res.statusCode = response.status
  response.headers.forEach((value, name) => res.setHeader(name, value))
  res.end(Buffer.from(await response.arrayBuffer()))
}

/**
 * The replay routes as middleware: a replay route is answered, anything else goes on to `next`
 * (or a 404 when there is none, as Node's own `http` gives).
 */
export const middleware = (options: THandlerOptions) => {
  const replay = handler(options)
  return (req: IncomingMessage, res: ServerResponse, next?: (error?: unknown) => void): void => {
    const on = (error?: unknown) => {
      if (next !== undefined) return next(error)
      res.statusCode = error === undefined ? 404 : 500
      res.end()
    }
    replay(web_request(req)).then(
      (answer) => (answer === undefined ? on() : send_response(res, answer)),
      (error: unknown) => on(error),
    )
  }
}
