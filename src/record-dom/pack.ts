/**
 * A chunk's text gzipped off the page's thread, where it is big enough to be felt there: a page's
 * first picture, a view drawn whole. The browser's own `CompressionStream` works on the thread that
 * asks: 6 ms for 500 kB and 23 ms for 2 MB on a fast Mac, 0.2 and 0.4 ms when a worker is asked
 * (measured, 2026-12-22).
 *
 * The worker is four lines, made from a `blob:` address when the first such chunk comes and ended once
 * it has rested (`./pack.machine.ts`): it is 4 MB while it lives, and a page mostly has none. A page whose
 * Content-Security-Policy has no `worker-src blob:` refuses it: the tab remembers, and gzips on the
 * page's thread, 64 kB at a time.
 */
// effect-allow-file(no-let, no-nullish-compare, no-listener, no-try, no-promise): the recorder a page loads carries no Effect (docs/effect-rules.md, hot paths)
// @effect-diagnostics newPromise:off the same
import { start } from '../host'
import { Packs } from './pack.written'
import { gzipped, kept_text, text_kept } from './page'

/** Text this long is worth a worker: about 1 ms of the page's thread, and 1 kB sent. */
export const WORKER_CHARS = 32_000

/** Said in the tab once its page refused the worker. */
const REFUSED_KEY = 'effect-session-replay-no-worker'

/** The worker, whole: text in, its gzip out, handed over and not copied. */
const SOURCE = `onmessage=async({data})=>{const body=await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();postMessage(body,[body])}`

/** The worker made: throws where the page refuses it. */
const made = (): Worker => {
  const address = URL.createObjectURL(new Blob([SOURCE], { type: 'text/javascript' }))
  try {
    return new Worker(address)
  } finally {
    URL.revokeObjectURL(address)
  }
}

/** A chunk whose turn it is: its text, and who waits for its gzip. */
type TChunk = { readonly text: string; readonly give: (bytes: ArrayBuffer | Promise<ArrayBuffer>) => void }

const NOTHING: TChunk = { text: '', give: () => {} }

/** Gzip for one recorder; `worker` false keeps it all on the page's thread. Nothing to stop: the worker ends itself. */
export const packer = (worker: boolean): ((text: string) => Promise<ArrayBuffer>) => {
  let chunk = NOTHING
  let ask = (_text: string) => {}
  /** Its chunks go through one by one, so an answer is always the one waited for. */
  let turn: Promise<void> = Promise.resolve()

  const packs = start(Packs, {
    start: worker && kept_text(window, REFUSED_KEY) === null ? { _tag: 'None', silent: 0 } : { _tag: 'Alone' },
    work: {
      worker: (_, answer) => {
        try {
          const at = made()
          at.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
            chunk.give(data)
            answer({ _tag: 'Answered' })
          }
          at.onerror = (event) => {
            // The recorder's own: not an error of the page's.
            event.preventDefault()
            answer({ _tag: 'Refused' })
          }
          ask = (text) => at.postMessage(text)
          return () => {
            // Nothing late of it is taken for another chunk's.
            at.onmessage = null
            at.terminate()
          }
        } catch {
          return answer({ _tag: 'Refused' })
        }
      },
    },
    tell: ({ _tag }) => {
      switch (_tag) {
        case 'Ask':
          return ask(chunk.text)
        case 'Gzip':
          return chunk.give(gzipped(chunk.text))
        case 'Remember':
          return void text_kept(window, REFUSED_KEY, '1')
      }
    },
  })

  return (text) => {
    if (packs.state._tag === 'Alone' || text.length < WORKER_CHARS) return gzipped(text)
    const packed = turn.then(
      () =>
        new Promise<ArrayBuffer>((give) => {
          chunk = { text, give }
          packs.send({ _tag: 'Asked' })
        }),
    )
    const done = () => {
      chunk = NOTHING
    }
    turn = packed.then(done, done)
    return packed
  }
}
