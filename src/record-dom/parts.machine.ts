/** A big page's picture, sent in parts: its first nodes at once, the rest whenever the browser is idle. Written out as `./parts.written.ts`. */
import { EpochMs, Machine } from '@turbotobias/interlock'

export const Parts = Machine.make({
  name: 'Parts',
  states: {
    /** Nothing of it waits. */
    Whole: {},
    /** The rest waits, and the page is as it was at `at`: it is told as of then. */
    Same: { at: EpochMs },
    /** The rest waits, and the page has changed since: each part is told as of when it is read. */
    Changed: {},
  },
  events: { Cut: { at: EpochMs }, Changed: {}, Said: {} },
  work: { slices: {} },
}).handle({
  Whole: { Cut: ({ event, to }) => to.Same({ at: event.at }), else: 'ignore' },
  Same: {
    Changed: ({ to }) => to.Changed(),
    Said: ({ to }) => to.Whole(),
    run: ({ run }) => run.slices(),
    else: 'ignore',
  },
  Changed: { Said: ({ to }) => to.Whole(), run: ({ run }) => run.slices(), else: 'ignore' },
})
