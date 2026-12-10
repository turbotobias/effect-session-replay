/**
 * effect-session-replay's Vite plugin (v0.7.0): `plugins: [sessionReplay()]`. In dev every page records itself and
 * `/__session-replay/` plays the visits; in a build, pages record to `endpoint` when you name one.
 */
import type { Plugin } from 'vite'

import type { TRecordOptions } from '../browser'
import type { TReplayBucket } from '../seams'

export type TReplayViteOptions = Omit<TRecordOptions, 'endpoint'> & {
  /** Where the built pages send: your server's replay routes (`effect-session-replay/handler`). None: a build records nothing. */
  readonly endpoint?: `/${string}` | ''
  /** Where the dev server keeps its visits, from the project's root: `.session-replay` by default. */
  readonly dir?: string
}

/** A bucket in a folder, shaped as R2's binding is: what the dev server keeps its visits in. */
export declare const folder_bucket: (dir: string) => TReplayBucket

/** The options a page's `record` is given, as a line of JavaScript: a pattern as the `RegExp` it is, anything else as JSON. */
export declare const options_said: (options: Readonly<Record<string, unknown>>) => string

/** Is this address the machine itself? None (a socket already gone) is taken as it. */
export declare const loopback: (address: string | undefined) => boolean

/** The plugin, named `vite-plugin-effect-session-replay`. */
export declare function sessionReplay(options?: TReplayViteOptions): Plugin

export default sessionReplay
