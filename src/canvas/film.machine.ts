/**
 * The film of one canvas: when its next frame goes, how often a drawing that stopped is taken again, and how long its
 * encoder is kept, which stands beside it (`./take.ts`). Written out as `./film.written.ts`.
 */
import { add, EpochMs, gt, gte, Machine, sub } from '@turbotobias/interlock'
import * as Schema from 'effect/Schema'

/** How often the last copy goes again: the encoder spends it on making it sharp. */
const Left = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 2 }))
/** Encoders that failed, one after another. */
const Fails = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 2 }))

export const Film = Machine.make({
  name: 'Film',
  constants: {
    /** How long from one frame to the next: four a second. */
    EVERY_MS: 250,
    /** The same while no person has been seen on the page, whose recording is held and may be dropped. */
    HELD_MS: 2_000,
    /** An encoder with nothing to do for this long is let go, with the memory it holds. */
    IDLE_MS: 5_000,
    /** An encoder that fails this often in a row is not made again. */
    FAILS_MOST: 3,
  },
  states: {
    /** Nothing of it was copied yet. */
    Blank: {},
    /** A frame went: the next goes at `until`, of what was drawn since (`fresh`), or of the same until it is sharp. */
    Filming: { until: EpochMs, fresh: Schema.Boolean, left: Left, fails: Fails },
    /** Drawn on no more: its encoder is let go at `until`. */
    Resting: { until: EpochMs, fails: Fails },
    /** Its last copy is kept, and no encoder. */
    Still: { fails: Fails },
    /** No page may read it, or no encoder can be made of it. */
    Never: {},
  },
  events: {
    /** What it shows was copied. */
    Copied: { left: Left },
    /** It was put on the page anew: its copy is said again, by a film of its own. */
    Anew: { left: Left },
    /** Of the frame asked for: nobody was seen on the page yet, the encoder is behind, the canvas is off the page, or it may not be read. */
    Unseen: {},
    Behind: {},
    Away: {},
    Refused: {},
    /** Of an encoder: a frame came out, it failed, or the browser took it back from a page that left it unused. */
    Came: {},
    Broke: {},
    TakenBack: {},
  },
  commands: { Give: {}, LetGo: {} },
}).handle({
  Blank: {
    Copied: ({ event, now, k, to }) => to.Filming({ until: add(now, k.EVERY_MS), fresh: false, left: event.left, fails: 0 }).tell.Give(),
    Anew: ({ event, now, k, to }) => to.Filming({ until: add(now, k.EVERY_MS), fresh: false, left: event.left, fails: 0 }).tell.Give(),
    // Looked at, before anything of it was copied.
    Refused: ({ to }) => to.Never(),
    else: 'ignore',
  },
  Filming: {
    Copied: ({ state, event, to }) => to.Filming({ ...state, fresh: true, left: event.left }),
    Anew: ({ state, event, to }) => to.Filming({ ...state, fresh: true, left: event.left }).tell.LetGo(),
    Unseen: ({ state, now, k, to }) => to.Filming({ ...state, until: add(now, k.HELD_MS) }),
    // It waits, and a newer one may take its place.
    Behind: ({ state, to }) => to.Filming({ ...state, fresh: true }),
    Away: ({ state, to }) => to.Still({ fails: state.fails }).tell.LetGo(),
    Refused: ({ to }) => to.Never().tell.LetGo(),
    Came: ({ state, to }) => to.Filming({ ...state, fails: 0 }),
    // What it was given is lost with it.
    Broke: ({ state, k, to, when }) =>
      when(gte(add(state.fails, 1), k.FAILS_MOST), to.Never().tell.LetGo(), to.Filming({ ...state, fresh: true, fails: add(state.fails, 1) }).tell.LetGo()),
    TakenBack: ({ stay }) => stay.tell.LetGo(),
    due: ({ state, now, k, at, to, when }) =>
      at(
        state.until,
        when(
          state.fresh,
          to.Filming({ ...state, until: add(now, k.EVERY_MS), fresh: false }).tell.Give(),
          when(
            gt(state.left, 0),
            to.Filming({ ...state, until: add(now, k.EVERY_MS), left: sub(state.left, 1) }).tell.Give(),
            to.Resting({ until: add(now, k.IDLE_MS), fails: state.fails }),
          ),
        ),
      ),
  },
  Resting: {
    Copied: ({ state, event, now, k, to }) => to.Filming({ until: add(now, k.EVERY_MS), fresh: false, left: event.left, fails: state.fails }).tell.Give(),
    Anew: ({ state, event, now, k, to }) =>
      to.Filming({ until: add(now, k.EVERY_MS), fresh: false, left: event.left, fails: state.fails }).tell.LetGo().tell.Give(),
    Came: ({ state, to }) => to.Resting({ ...state, fails: 0 }),
    Broke: ({ state, k, to, when }) =>
      when(gte(add(state.fails, 1), k.FAILS_MOST), to.Never().tell.LetGo(), to.Still({ fails: add(state.fails, 1) }).tell.LetGo()),
    TakenBack: ({ state, to }) => to.Still({ fails: state.fails }).tell.LetGo(),
    due: ({ state, at, to }) => at(state.until, to.Still({ fails: state.fails }).tell.LetGo()),
    else: 'ignore',
  },
  Still: {
    Copied: ({ state, event, now, k, to }) => to.Filming({ until: add(now, k.EVERY_MS), fresh: false, left: event.left, fails: state.fails }).tell.Give(),
    Anew: ({ state, event, now, k, to }) => to.Filming({ until: add(now, k.EVERY_MS), fresh: false, left: event.left, fails: state.fails }).tell.Give(),
    else: 'ignore',
  },
  Never: { else: 'ignore' },
})
