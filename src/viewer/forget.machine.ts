/**
 * A visit forgotten for good, one at a time: asked for, and then done, refused for certain, or not known. It is no part of
 * the stage (`./stage.machine.ts`): another visit may be opened there meanwhile. Written out as `./forget.written.ts`.
 */
import { Machine } from '@turbotobias/interlock'
import * as Schema from 'effect/Schema'

const Name = Schema.NonEmptyString

export const Forget = Machine.make({
  name: 'Forget',
  states: { Idle: {}, Asking: { name: Name } },
  events: {
    Ask: { name: Name },
    Done: {},
    Refused: {},
    /** No answer came, or a server's failure did: the visit may be gone. */
    Unknown: {},
  },
  commands: { Gone: { name: Name }, Refused: {}, Unknown: {} },
  work: { forget: { name: Name } },
}).handle({
  Idle: { Ask: ({ event, to }) => to.Asking({ name: event.name }), else: 'ignore' },
  Asking: {
    Done: ({ state, to }) => to.Idle().tell.Gone({ name: state.name }),
    Refused: ({ to }) => to.Idle().tell.Refused(),
    Unknown: ({ to }) => to.Idle().tell.Unknown(),
    run: ({ state, run }) => run.forget({ name: state.name }),
    else: 'ignore',
  },
})
