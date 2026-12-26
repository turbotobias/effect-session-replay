/**
 * Who gzips a recorder's big chunks: a worker that lives while it is asked, or the page itself, for good where the
 * page refuses one. Written out as `./pack.written.ts`; the worker, and the chunk whose turn it is, are `./pack.ts`'s.
 *
 * A worker that says nothing in time is not refused: a page put to sleep hears nothing either. The page gzips that
 * chunk, and the next asks another worker; two silent one after the other, and this page asks none again, for each
 * holds its chunk back until its time is up.
 */
import { add, EpochMs, gte, Machine } from '@turbotobias/interlock'
import * as Schema from 'effect/Schema'

/** How many workers in a row said nothing. */
const Silent = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1 }))

export const Packs = Machine.make({
  name: 'Packs',
  constants: {
    /** How long a chunk waits for its worker before the page gzips it itself. */
    ANSWER_MS: 10_000,
    /** How long the worker waits for another chunk before it is ended. */
    REST_MS: 5_000,
    MOST_SILENT: 2,
  },
  states: {
    /** No worker: the next chunk makes one. */
    None: { silent: Silent },
    /** A chunk is at the worker, which has until `until` to answer. */
    Working: { silent: Silent, until: EpochMs },
    /** The worker waits for another chunk until `until`. */
    Resting: { until: EpochMs },
    /** The page gzips every chunk itself. */
    Alone: {},
  },
  events: {
    /** A chunk's turn has come. */
    Asked: {},
    Answered: {},
    /** The page lets no worker be made, or none load. */
    Refused: {},
  },
  commands: {
    /** The chunk goes to the worker. */
    Ask: {},
    /** The page gzips the chunk. */
    Gzip: {},
    /** The tab remembers that its page refuses a worker. */
    Remember: {},
  },
  work: { worker: {} },
}).handle({
  None: {
    Asked: ({ state, now, k, to }) => to.Working({ silent: state.silent, until: add(now, k.ANSWER_MS) }).tell.Ask(),
    else: 'ignore',
  },
  Working: {
    Answered: ({ now, k, to }) => to.Resting({ until: add(now, k.REST_MS) }),
    Refused: ({ to }) => to.Alone().tell.Remember().tell.Gzip(),
    due: ({ state, at, k, to, when }) =>
      at(
        state.until,
        when(gte(add(state.silent, 1), k.MOST_SILENT), to.Alone().tell.Gzip(), to.None({ silent: add(state.silent, 1) }).tell.Gzip()),
      ),
    run: ({ run }) => run.worker(),
    else: 'ignore',
  },
  Resting: {
    Asked: ({ now, k, to }) => to.Working({ silent: 0, until: add(now, k.ANSWER_MS) }).tell.Ask(),
    // Broken with nothing asked of it: the next chunk makes another.
    Refused: ({ to }) => to.None({ silent: 0 }),
    due: ({ state, at, to }) => at(state.until, to.None({ silent: 0 })),
    run: ({ run }) => run.worker(),
    else: 'ignore',
  },
  Alone: { Asked: ({ stay }) => stay.tell.Gzip(), else: 'ignore' },
})
