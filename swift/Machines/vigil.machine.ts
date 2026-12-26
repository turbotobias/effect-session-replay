/**
 * When the main thread of an iPhone app looks at its screen again: no sooner than from a moment on, woken for it once when
 * something came too soon, and not at all while the app is left. Written out as `../Sources/SessionReplay/Vigil.swift`, which
 * `Watch.swift` steps. How soon the next look may be is `Pace`'s to say.
 */
import { add, EpochMs, Machine } from '@turbotobias/interlock'
import * as Schema from 'effect/Schema'

const Wait = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))

export const Vigil = Machine.make({
  name: 'Vigil',
  constants: { BLIND_MS: 250 },
  states: {
    /** Nothing waits to be seen: the next time the main thread rests from `from` on, it looks. */
    Calm: { from: EpochMs },
    /** Something may have changed, too soon after the last look: the main thread is woken for it at `until`. */
    Waiting: { until: EpochMs },
    /** The app is left: nothing is on a screen. */
    Asleep: {},
    Ended: {},
  },
  events: {
    /** The main thread is about to rest, and may not look yet. */
    Early: {},
    /** A finger is on the screen: the next look is to be at `at`. */
    Touched: { at: EpochMs },
    /** It looked, and looks no more for `wait`. `more`: something is still to be seen, whether or not the app does anything. */
    Looked: { wait: Wait, more: Schema.Boolean },
    /** It could not look. `more` as above. */
    Blind: { more: Schema.Boolean },
    Left: {},
    Came: {},
    End: {},
  },
}).handle({
  '*': { Left: ({ to }) => to.Asleep(), Came: ({ now, to }) => to.Calm({ from: now }), End: ({ to }) => to.Ended() },
  Calm: {
    Early: ({ state, to }) => to.Waiting({ until: state.from }),
    Touched: ({ event, to }) => to.Calm({ from: event.at }),
    Looked: ({ event, now, to, when }) =>
      when(event.more, to.Waiting({ until: add(now, event.wait) }), to.Calm({ from: add(now, event.wait) })),
    Blind: ({ event, now, k, to, when }) =>
      when(event.more, to.Waiting({ until: add(now, k.BLIND_MS) }), to.Calm({ from: add(now, k.BLIND_MS) })),
    else: 'ignore',
  },
  Waiting: {
    // Woken for this one, and not as late as a still screen was to be looked at again.
    Touched: ({ event, to }) => to.Waiting({ until: event.at }),
    Looked: ({ event, now, to, when }) =>
      when(event.more, to.Waiting({ until: add(now, event.wait) }), to.Calm({ from: add(now, event.wait) })),
    Blind: ({ event, now, k, to, when }) =>
      when(event.more, to.Waiting({ until: add(now, k.BLIND_MS) }), to.Calm({ from: add(now, k.BLIND_MS) })),
    due: ({ state, at, to }) => at(state.until, to.Calm({ from: state.until })),
    else: 'ignore',
  },
  Asleep: { else: 'ignore' },
  Ended: { Left: ({ stay }) => stay, Came: ({ stay }) => stay, else: 'ignore' },
})
