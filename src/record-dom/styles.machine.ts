/**
 * When the styles a script adopted are read again: no event says that they changed, only that a script reached for them,
 * or that the page changed while one may hold them. Written out as `./styles.written.ts`.
 */
import { add, EpochMs, Machine } from '@turbotobias/interlock'
import * as Schema from 'effect/Schema'

export const Styles = Machine.make({
  name: 'Styles',
  constants: { AGAIN_MS: 500 },
  states: {
    /** As they were last read, for all anybody said. */
    Read: {},
    /** A script reached for them, and may hold their rules; or it changed those (`changed`): read as soon as it is done. */
    Soon: { changed: Schema.Boolean },
    /** The page changed, and a script holds their rules: read again at `until`, which is how often a busy page has them read. */
    Waiting: { until: EpochMs },
    /** The same, and a script reached for them: whether they are others is asked as soon as it is done. */
    Listing: { until: EpochMs },
  },
  events: {
    /** A script asked for the list of them, set it, or asked for a sheet's rules, and may hold them still. */
    Reached: {},
    /** A script changed a sheet's rules. */
    Touched: {},
    /** The page changed, while a script holds their rules. */
    Changed: {},
    /** The script that reached for them is done. */
    Done: {},
    /** The page may be going: what waits is read now. */
    Leave: {},
  },
  commands: {
    /** Read them, if they are others than before, a script holds the rules of one, or some were `changed`. */
    Look: { changed: Schema.Boolean },
    /** Read them, if they are others than before. */
    Compare: {},
  },
  work: { script: {} },
}).handle({
  Read: {
    Reached: ({ to }) => to.Soon({ changed: false }),
    Touched: ({ to }) => to.Soon({ changed: true }),
    Changed: ({ now, k, to }) => to.Waiting({ until: add(now, k.AGAIN_MS) }),
    else: 'ignore',
  },
  Soon: {
    Touched: ({ to }) => to.Soon({ changed: true }),
    Done: ({ state, to }) => to.Read().tell.Look({ changed: state.changed }),
    Leave: ({ state, to }) => to.Read().tell.Look({ changed: state.changed }),
    run: ({ run }) => run.script(),
    else: 'ignore',
  },
  Waiting: {
    Reached: ({ state, to }) => to.Listing({ until: state.until }),
    Leave: ({ to }) => to.Read().tell.Look({ changed: true }),
    due: ({ state, at, to }) => at(state.until, to.Read().tell.Look({ changed: true })),
    else: 'ignore',
  },
  Listing: {
    Done: ({ state, to }) => to.Waiting({ until: state.until }).tell.Compare(),
    Leave: ({ to }) => to.Read().tell.Look({ changed: true }),
    run: ({ run }) => run.script(),
    else: 'ignore',
  },
})
