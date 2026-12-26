/**
 * How what a tab gathers goes to the Worker, a chunk at a time: until the page has gone, too many sends in a
 * row did not land, or the tab turns out to be the owner's, whose visit is deleted. What is gathered, and the
 * visit with its numbers, is beside it (`./index.ts`). Written out as `./sends.written.ts`.
 *
 * A chunk refused and one nothing answered are one event here, `Failed`: either way it goes again under its own
 * number, over itself if it had landed, and a number is spent as its chunk goes, so the owner's visit is asked
 * to be deleted whatever was heard of it.
 */
import { add, all, any, gt, gte, Machine, not } from '@turbotobias/interlock'
import * as Schema from 'effect/Schema'

/** How many sends in a row did not land. */
const Failures = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 2 }))
const Yes = Schema.Boolean

export const Sends = Machine.make({
  name: 'Sends',
  constants: { MOST_FAILURES: 3 },
  states: {
    /** The tab gathers; nothing is under way. */
    Open: { failures: Failures },
    /** The tab gathers, and a chunk is under way; `again`: the page was hidden since, so what it gathered goes right after. */
    Sending: { failures: Failures, again: Yes },
    /** The page has gone, a chunk under way; `again`: what was gathered last goes after it. How it ended is not kept: the tab's visit is the next page's now. */
    Leaving: { failures: Failures, again: Yes },
    /** Nothing more is gathered or sent: the page has gone, or sending was given up. */
    Over: {},
    /** The owner's: deleted once the chunk under way has landed, or not. */
    Forgetting: {},
    /** The owner's, and the Worker was asked to delete what it has of it. */
    Forgotten: {},
  },
  events: {
    /** What is gathered goes, if there is any: its time is up, or the page is hidden (`leaving`). */
    Flush: { leaving: Yes, gathered: Yes },
    /** The page goes for good. */
    Left: { gathered: Yes },
    Landed: { gathered: Yes },
    /** Refused, or nothing says that it landed; `too_much`: more waits now than a tab holds. */
    Failed: { too_much: Yes },
    /** The reader is the owner; `sent`: a chunk of the visit has gone, from this page or one before. */
    Owner: { sent: Yes },
  },
  commands: {
    /** All that is gathered goes as one chunk; `retry`: the last did not land, and is in this one, under its number. */
    Send: { leaving: Yes, retry: Yes },
    /** The tab keeps the visit as it is now, for its next page. */
    Keep: {},
    /** What is gathered is let go. */
    Drop: {},
    /** This browser is marked as the owner's, and the tab keeps nothing of the visit. */
    Disown: {},
    Forget: {},
  },
}).handle({
  Open: {
    Flush: ({ state, event, to, when, stay }) =>
      when(
        event.gathered,
        to.Sending({ failures: state.failures, again: false }).tell.Send({ leaving: event.leaving, retry: gt(state.failures, 0) }),
        stay,
      ),
    Left: ({ state, event, to, when }) =>
      when(
        event.gathered,
        to.Leaving({ failures: state.failures, again: false }).tell.Send({ leaving: true, retry: gt(state.failures, 0) }),
        to.Over(),
      ),
    Owner: ({ event, to, when }) => when(event.sent, to.Forgotten().tell.Disown().tell.Forget(), to.Forgotten().tell.Disown()),
    else: 'ignore',
  },
  Sending: {
    Flush: ({ state, event, to, when, stay }) => when(event.leaving, to.Sending({ ...state, again: true }), stay),
    Left: ({ state, to }) => to.Leaving({ ...state, again: true }),
    Landed: ({ state, event, to, when }) =>
      when(
        all(state.again, event.gathered),
        to.Sending({ failures: 0, again: false }).tell.Send({ leaving: true, retry: false }),
        to.Open({ failures: 0 }).tell.Keep(),
      ),
    Failed: ({ state, event, k, to, when }) =>
      when(
        any(event.too_much, gte(add(state.failures, 1), k.MOST_FAILURES)),
        to.Over().tell.Drop().tell.Keep(),
        when(
          state.again,
          to.Sending({ failures: add(state.failures, 1), again: false }).tell.Send({ leaving: true, retry: true }),
          to.Open({ failures: add(state.failures, 1) }).tell.Keep(),
        ),
      ),
    Owner: ({ to }) => to.Forgetting().tell.Disown(),
  },
  Leaving: {
    Landed: ({ state, event, to, when }) =>
      when(
        all(state.again, event.gathered),
        to.Leaving({ failures: 0, again: false }).tell.Send({ leaving: true, retry: false }),
        to.Over(),
      ),
    Failed: ({ state, event, k, to, when }) =>
      when(
        all(state.again, not(event.too_much), not(gte(add(state.failures, 1), k.MOST_FAILURES))),
        to.Leaving({ failures: add(state.failures, 1), again: false }).tell.Send({ leaving: true, retry: true }),
        to.Over().tell.Drop(),
      ),
    Owner: ({ to }) => to.Forgetting().tell.Disown(),
    else: 'ignore',
  },
  Over: {
    Owner: ({ event, to, when }) => when(event.sent, to.Forgotten().tell.Disown().tell.Forget(), to.Forgotten().tell.Disown()),
    else: 'ignore',
  },
  Forgetting: {
    Landed: ({ to }) => to.Forgotten().tell.Forget(),
    Failed: ({ to }) => to.Forgotten().tell.Drop().tell.Forget(),
    else: 'ignore',
  },
  Forgotten: { else: 'ignore' },
})
