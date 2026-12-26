/**
 * The viewer's heatmap: a period's pages asked for, then one page's visits, an answer at a time, over the page as they had
 * it. The page beneath is that of the path and the device in the state, so it goes as either is left. Written out as
 * `./heat.written.ts`.
 */
import { eq, if_else, Machine, not } from '@turbotobias/interlock'
import * as Schema from 'effect/Schema'

const Device = Schema.Literals(['phone', 'tablet', 'desktop'])
/** `picked`: by hand, and kept from then on; until then, the kind of device most of a page's visits had. */
const Aim = Schema.Struct({ device: Device, picked: Schema.Boolean })
const Path = Schema.NonEmptyString
const Page = { aim: Aim, path: Path }
const Why = Schema.Literals(['unasked', 'none', 'unread'])

export const Heat = Machine.make({
  name: 'Heat',
  states: {
    /** No page to draw a map of, and why: never asked for, none visited in this period, or an ask that got nothing. */
    Bare: { aim: Aim, why: Why },
    /** The period's pages asked for. `turn` tells it from the ask before it. */
    Listing: { aim: Aim, turn: Schema.Boolean },
    /** A page's visits asked for, and none come yet. */
    Reading: Page,
    /** Some came, and there is more. */
    Filling: Page,
    Whole: Page,
    /** Some came, and the rest could not be read. */
    Short: Page,
    /** None of them could be. */
    Unread: Page,
  },
  events: {
    /** Shown, or another period chosen. */
    Open: {},
    Listed: { path: Path },
    /** None were visited in this period. */
    NoPages: {},
    Choose: { path: Path },
    /** One more answer, and the device most of the visits so far had. */
    Some: { most: Device },
    /** The last one. */
    All: { most: Device },
    /** What was asked for, the pages or a page's visits, could not be read. */
    Broke: {},
    Pick: { device: Device },
  },
  commands: { Draw: {} },
  work: { pages: { turn: Schema.Boolean }, sum: { path: Path }, lay: { path: Path, device: Device } },
}).handle({
  Bare: {
    Open: ({ state, to }) => to.Listing({ aim: state.aim, turn: false }).tell.Draw(),
    Choose: ({ state, event, to }) => to.Reading({ aim: state.aim, path: event.path }).tell.Draw(),
    Pick: ({ state, event, to }) => to.Bare({ ...state, aim: { device: event.device, picked: true } }).tell.Draw(),
    else: 'ignore',
  },
  Listing: {
    Open: ({ state, to }) => to.Listing({ aim: state.aim, turn: not(state.turn) }).tell.Draw(),
    Listed: ({ state, event, to }) => to.Reading({ aim: state.aim, path: event.path }).tell.Draw(),
    NoPages: ({ state, to }) => to.Bare({ aim: state.aim, why: 'none' }).tell.Draw(),
    Broke: ({ state, to }) => to.Bare({ aim: state.aim, why: 'unread' }).tell.Draw(),
    Pick: ({ state, event, to }) => to.Listing({ ...state, aim: { device: event.device, picked: true } }).tell.Draw(),
    run: ({ state, run }) => run.pages({ turn: state.turn }),
    else: 'ignore',
  },
  Reading: {
    Open: ({ state, to }) => to.Listing({ aim: state.aim, turn: false }).tell.Draw(),
    Choose: ({ state, event, to }) => to.Reading({ aim: state.aim, path: event.path }).tell.Draw(),
    Pick: ({ state, event, to }) => to.Reading({ ...state, aim: { device: event.device, picked: true } }).tell.Draw(),
    Some: ({ state, event, to }) =>
      to.Filling({ path: state.path, aim: { device: if_else(state.aim.picked, state.aim.device, event.most), picked: state.aim.picked } }).tell.Draw(),
    All: ({ state, event, to }) =>
      to.Whole({ path: state.path, aim: { device: if_else(state.aim.picked, state.aim.device, event.most), picked: state.aim.picked } }).tell.Draw(),
    Broke: ({ state, to }) => to.Unread({ ...state }).tell.Draw(),
    run: ({ state, run }) => run.sum({ path: state.path }),
    else: 'ignore',
  },
  Filling: {
    Open: ({ state, to }) => to.Listing({ aim: state.aim, turn: false }).tell.Draw(),
    // The same page goes on being read.
    Choose: ({ state, event, to, when, stay }) => when(eq(event.path, state.path), stay, to.Reading({ aim: state.aim, path: event.path }).tell.Draw()),
    Pick: ({ state, event, to }) => to.Filling({ ...state, aim: { device: event.device, picked: true } }).tell.Draw(),
    Some: ({ stay }) => stay.tell.Draw(),
    All: ({ state, to }) => to.Whole({ ...state }).tell.Draw(),
    Broke: ({ state, to }) => to.Short({ ...state }).tell.Draw(),
    run: ({ state, run }) => [run.sum({ path: state.path }), run.lay({ path: state.path, device: state.aim.device })],
    else: 'ignore',
  },
  Whole: {
    Open: ({ state, to }) => to.Listing({ aim: state.aim, turn: false }).tell.Draw(),
    Choose: ({ state, event, to }) => to.Reading({ aim: state.aim, path: event.path }).tell.Draw(),
    Pick: ({ state, event, to }) => to.Whole({ ...state, aim: { device: event.device, picked: true } }).tell.Draw(),
    run: ({ state, run }) => run.lay({ path: state.path, device: state.aim.device }),
    else: 'ignore',
  },
  Short: {
    Open: ({ state, to }) => to.Listing({ aim: state.aim, turn: false }).tell.Draw(),
    Choose: ({ state, event, to }) => to.Reading({ aim: state.aim, path: event.path }).tell.Draw(),
    Pick: ({ state, event, to }) => to.Short({ ...state, aim: { device: event.device, picked: true } }).tell.Draw(),
    run: ({ state, run }) => run.lay({ path: state.path, device: state.aim.device }),
    else: 'ignore',
  },
  Unread: {
    Open: ({ state, to }) => to.Listing({ aim: state.aim, turn: false }).tell.Draw(),
    Choose: ({ state, event, to }) => to.Reading({ aim: state.aim, path: event.path }).tell.Draw(),
    Pick: ({ state, event, to }) => to.Unread({ ...state, aim: { device: event.device, picked: true } }).tell.Draw(),
    else: 'ignore',
  },
})
