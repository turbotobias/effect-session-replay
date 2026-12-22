/**
 * Session replay on a page, in one line and with no Effect of your own:
 *
 * ```ts
 * import { record } from 'effect-session-replay'
 * record()
 * ```
 *
 * The page is recorded as it was drawn (the DOM format) and sent to your server's replay routes
 * (`effect-session-replay/handler`, under `/api` by default). A tab that is not recorded — a machine, a
 * reader who sent GPC or DNT, a private page, a browser holding the opt-out cookie — loads this
 * file and the gate, and never fetches the recorder.
 *
 * `recording(options)` is the same as an Effect, to fork in your own runtime; a page that calls only
 * `record` downloads no Effect at all. This file only names them, so that a bundler leaves out the
 * one you do not use, and all it imports.
 *
 * @see ../record-dom — the recorder, and everything it never sends
 * @see ../handler — the server's half
 */
export { DEFAULT_COOKIE, DEFAULT_ENDPOINT } from '../seams/defaults'
export { record, type TRecordOptions } from './record'
export { ErrorReplayLoad, recording } from './recording'
