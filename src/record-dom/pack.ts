/**
 * A chunk's text gzipped off the page's thread, where it is big enough to be felt there: a page's
 * first picture, a view drawn whole. The browser's own `CompressionStream` works on the thread that
 * asks: 6 ms for 500 kB and 23 ms for 2 MB on a fast Mac, 0.2 and 0.4 ms when a worker is asked
 * (measured, 2026-12-22).
 *
 * The worker is four lines, made from a `blob:` address when the first such chunk comes and ended
 * {@link REST_MS} after the last: it is 4 MB while it lives, and a page mostly has none. A page whose
 * Content-Security-Policy has no `worker-src blob:` refuses it: the tab remembers, and gzips on the
 * page's thread, 64 kB at a time.
 */
// effect-allow-file(no-let, no-nullish-compare, no-listener, no-try, no-promise): the recorder a page loads carries no Effect (docs/effect-rules.md, hot paths)
// @effect-diagnostics newPromise:off globalTimers:off the same
import { gzipped, kept_text, text_kept } from './page'

/** Text this long is worth a worker: about 1 ms of the page's thread, and 1 kB sent. */
export const WORKER_CHARS = 32_000

/** How long the worker waits for another chunk before it is ended. */
export const REST_MS = 5_000

/** How long a chunk waits for its worker before the page gzips it itself. */
const ANSWER_MS = 10_000

/** Said in the tab once its page refused the worker. */
const REFUSED_KEY = 'effect-session-replay-no-worker'

/** The worker, whole: text in, its gzip out, handed over and not copied. */
const SOURCE = `onmessage=async({data})=>{const body=await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();postMessage(body,[body])}`

/** Gzip for one recorder; `worker` false keeps it all on the page's thread. Nothing to stop: the worker ends itself. */
export const packer = (worker: boolean): ((text: string) => Promise<ArrayBuffer>) => {
  let refused = !worker || kept_text(window, REFUSED_KEY) !== null
  let one: Worker | null = null
  let rests: ReturnType<typeof setTimeout> | undefined
  /** Its chunks go through one by one, so an answer is always the one waited for. */
  let turn: Promise<ArrayBuffer | void> = Promise.resolve()

  const end = () => {
    clearTimeout(rests)
    one?.terminate()
    one = null
  }
  const made = (): Worker => {
    const address = URL.createObjectURL(new Blob([SOURCE], { type: 'text/javascript' }))
    try {
      return new Worker(address)
    } finally {
      URL.revokeObjectURL(address)
    }
  }
  const asked = (text: string): Promise<ArrayBuffer> =>
    new Promise((resolve, reject) => {
      clearTimeout(rests)
      one ??= made()
      const at = one
      const waits = setTimeout(() => reject(new Error('the gzip worker did not answer')), ANSWER_MS)
      at.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
        clearTimeout(waits)
        rests = setTimeout(end, REST_MS)
        resolve(data)
      }
      at.onerror = (event) => {
        // The recorder's own: not an error of the page's.
        event.preventDefault()
        clearTimeout(waits)
        reject(new Error('the page refuses the gzip worker'))
      }
      at.postMessage(text)
    })

  return (text) => {
    if (refused || text.length < WORKER_CHARS) return gzipped(text)
    const packed = turn
      .then(() => (refused ? gzipped(text) : asked(text)))
      .catch(() => {
        refused = true
        text_kept(window, REFUSED_KEY, '1')
        end()
        return gzipped(text)
      })
    turn = packed.catch(() => {})
    return packed
  }
}
