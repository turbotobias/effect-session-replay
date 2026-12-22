/**
 * What the marks recorder knows of its format without a Schema (`./format.ts`, `./visit.ts`, which give
 * all of it too): its name, its limits, where its chunks go. A visitor's page loads this with its recorder.
 */

/** The format of what the marks recorder writes: in its first event, each chunk's address and each chunk kept. */
export const MARKS_FORMAT = 'tt1'

/** A recording stops at 30 minutes. */
export const MAX_RECORDING_MS = 30 * 60 * 1000

/** What a summary allows: up to 4 hours, as recordings before allowed. */
export const MAX_MS = 4 * 60 * 60 * 1000

/** How many chunks a visit may send: 400 is over half an hour, at one every 5 seconds. */
export const MARKS_MAX_CHUNKS = 400

/** Where a visit's chunks go, under the transport's base: the address carries the rest. */
export const marks_path = (base: string): string => `${base}/replays`
