/**
 * How what is drawn on one canvas comes to be seen: the page's own drawing is heard, a worker's is looked at now and then,
 * and one that nothing was seen on is asked again, less and less. Written out as `./sight.written.ts`.
 */
import { add, EpochMs, Machine, min, mul } from '@turbotobias/interlock'
import * as Schema from 'effect/Schema'

const Wait = Schema.Int.check(Schema.isGreaterThan(0))

export const Sight = Machine.make({
  name: 'Sight',
  constants: {
    /** How soon one a worker draws on is looked at again, and how late at most while it stays as it was. */
    EVERY_MS: 250,
    STILL_MS: 1_000,
    /** How soon one with nothing on it is asked again, and how late at most: a quarter of an hour. */
    BLANK_MS: 1_000,
    BLANK_MOST_MS: 1_024_000,
  },
  states: {
    /** Not on the page, for all that is known; and nothing was seen to draw on it. */
    Away: {},
    /** On the page, with nothing on it that can be read: looked at again at `until`, after twice as long as the last time. */
    Blank: { until: EpochMs, wait: Wait },
    /** Drawn on by the page, which is heard each time. */
    Heard: {},
    /** Drawn on by a worker, which nothing on the page hears: looked at again at `until`. */
    Afar: { until: EpochMs, wait: Wait },
    /** The same, off the page. */
    AfarAway: {},
  },
  events: {
    /** The page has it: one that was not there, or one put elsewhere. */
    Found: {},
    /** The page drew on it. */
    Drawn: {},
    /** It was handed to a worker. */
    Handed: {},
    /** Looked at: it is off the page, shows something else than before, or the same. */
    Left: {},
    Moved: {},
    Same: {},
  },
  commands: {
    /** Is there anything on it, and who drew that? */
    Look: {},
    /** Its picture taken, whoever drew it. */
    Take: {},
    /** What it shows said again: to a player it is a canvas of its own now. */
    Again: {},
  },
}).handle({
  '*': { Handed: ({ now, k, to }) => to.Afar({ until: add(now, k.EVERY_MS), wait: k.EVERY_MS }).tell.Take() },
  Away: {
    Found: ({ now, k, to }) => to.Blank({ until: add(now, k.BLANK_MS), wait: k.BLANK_MS }).tell.Look(),
    Drawn: ({ to }) => to.Heard(),
    else: 'ignore',
  },
  Blank: {
    Found: ({ now, k, to }) => to.Blank({ until: add(now, k.BLANK_MS), wait: k.BLANK_MS }).tell.Look(),
    Drawn: ({ to }) => to.Heard(),
    Left: ({ to }) => to.Away(),
    due: ({ state, now, k, at, to }) =>
      at(
        state.until,
        to.Blank({ until: add(now, min(mul(state.wait, 2), k.BLANK_MOST_MS)), wait: min(mul(state.wait, 2), k.BLANK_MOST_MS) }).tell.Look(),
      ),
    else: 'ignore',
  },
  Heard: { Found: ({ stay }) => stay.tell.Again(), else: 'ignore' },
  Afar: {
    Found: ({ stay }) => stay.tell.Again(),
    Left: ({ to }) => to.AfarAway(),
    Moved: ({ now, k, to }) => to.Afar({ until: add(now, k.EVERY_MS), wait: k.EVERY_MS }),
    Same: ({ state, now, k, to }) =>
      to.Afar({ until: add(now, min(mul(state.wait, 2), k.STILL_MS)), wait: min(mul(state.wait, 2), k.STILL_MS) }),
    due: ({ state, now, at, to }) => at(state.until, to.Afar({ until: add(now, state.wait), wait: state.wait }).tell.Take()),
    else: 'ignore',
  },
  AfarAway: {
    Found: ({ now, k, to }) => to.Afar({ until: add(now, k.EVERY_MS), wait: k.EVERY_MS }).tell.Again(),
    else: 'ignore',
  },
})
