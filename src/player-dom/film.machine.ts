/**
 * The pictures of a film made ready in the page, one at a time. Each is made at an address of the browser's, which
 * holds its bytes until it is let go: so an answer that comes late is heard too, and what it made is dropped.
 * Written out as `./film.written.ts`.
 */
import { Machine } from '@turbotobias/interlock'
import * as Schema from 'effect/Schema'

/** Where a picture is, and how many of its pixels there are to one of the canvas's. */
const Made = { address: Schema.String, scale: Schema.Finite.check(Schema.isGreaterThan(0)) }

export const Showing = Machine.make({
  name: 'Showing',
  states: {
    /** What was drawn last is shown, or nothing was drawn yet. */
    Idle: {},
    /** What was drawn last is made ready. */
    Making: {},
    /** One is made ready, and another has been drawn since. */
    Behind: {},
    Closed: {},
  },
  events: { Drew: {}, Ready: Made, Broke: {}, Close: {} },
  commands: { Make: {}, Show: Made, Drop: { address: Schema.String }, Say: {}, End: {} },
}).handle({
  '*': {
    Ready: ({ event, stay }) => stay.tell.Drop({ address: event.address }),
    Close: ({ to }) => to.Closed().tell.End(),
  },
  Idle: { Drew: ({ to }) => to.Making().tell.Make(), else: 'ignore' },
  Making: {
    Drew: ({ to }) => to.Behind(),
    Ready: ({ event, to }) => to.Idle().tell.Show({ address: event.address, scale: event.scale }),
    Broke: ({ to }) => to.Idle().tell.Say(),
    else: 'ignore',
  },
  Behind: {
    Ready: ({ event, to }) => to.Making().tell.Show({ address: event.address, scale: event.scale }).tell.Make(),
    Broke: ({ to }) => to.Making().tell.Say().tell.Make(),
    else: 'ignore',
  },
  Closed: { Close: ({ stay }) => stay, else: 'ignore' },
})
