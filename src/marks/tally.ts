/**
 * What a recording says the reader did, counted as it goes: clicks and the
 * bursts that say something did not work, the time they were active, each
 * page and how far down it, and the moments worth a line (a link to another
 * site, the chat, a copy, the tab left and come back to).
 *
 * The recorder counts as it records and sends the summary with every chunk,
 * for a product's list; it keeps the count itself in the tab between pages
 * (`MarksTallyState`). A player counts the whole recording again.
 *
 * A recording turbotobias.com made with rrweb before December 2026 is counted
 * too (`tally_rrweb`), from rrweb's own events and the marks its recorder
 * added then.
 *
 * Total and synchronous, so plain functions (R1). The counting itself is `./count.ts`, which a visitor's
 * page loads with its recorder; here are its Schemas, and rrweb's events.
 *
 * @see ./format.ts — the events
 */
import * as Arr from 'effect/Array'
import * as Num from 'effect/Number'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'

import { MAX_LEFT_FOR, MAX_MOMENTS, MAX_PAGES, MAX_RECENT, NEVER, counter } from './count'
import { Whole, maybe } from './fields'
import { Text } from './format'
import { MAX_MS } from './plain'

export { IDLE_MS, new_tally, type TMarksTally } from './count'

/** A page of the visit: when it opened, how long they were on it, and how far down they got, in %, when said. */
export const MarksPage = Schema.Struct({ path: Text(300), at: Whole(0, MAX_MS), ms: Whole(0, MAX_MS), depth: Schema.NullOr(Whole(0, 100)) })
export type TMarksPage = typeof MarksPage.Type

/** A moment worth a line on the visit's timeline. */
export const MarksMoment = Schema.Struct({
  at: Whole(0, MAX_MS),
  kind: Schema.Literals(['link', 'chat', 'wrote', 'copy', 'hidden', 'back', 'rage']),
  text: Schema.optional(Text(80)),
  href: Schema.optional(Text(300)),
})
export type TMarksMoment = typeof MarksMoment.Type

/** The tally so far, as plain data: the recorder keeps it in the tab while the visit goes from page to page. */
export const MarksTallyState = Schema.Struct({
  last: Whole(0, MAX_MS),
  lastActive: Whole(NEVER, MAX_MS),
  clicks: Whole(0, 100_000),
  rage: Whole(0, 100_000),
  activeMs: Whole(0, MAX_MS),
  copies: Whole(0, 100_000),
  hidden: Whole(0, 100_000),
  mouse: Schema.Boolean,
  touch: Schema.Boolean,
  chat: Schema.Literals([0, 1, 2]),
  recent: Schema.Array(Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite])).check(Schema.isMaxLength(MAX_RECENT)),
  pages: Schema.Array(MarksPage).check(Schema.isMaxLength(MAX_PAGES)),
  moments: Schema.Array(MarksMoment).check(Schema.isMaxLength(MAX_MOMENTS)),
  leftFor: Schema.Array(Text(100)).check(Schema.isMaxLength(MAX_LEFT_FOR)),
})
export type TMarksTallyState = typeof MarksTallyState.Type

/* ── rrweb, before December 2026 ─────────────────────────────────────────── */

// rrweb's numbers.
const INCREMENTAL = 3
const META = 4
const CUSTOM = 5
const MOUSE_MOVE = 1
const MOUSE_INTERACTION = 2
const TOUCH_MOVE = 6
const CLICK = 2
const TOUCH_START = 7

/** The marks turbotobias.com's recorder added to rrweb's events then. */
const RrwebTag = Schema.Literals(['navigate', 'depth', 'link', 'chat', 'wrote', 'copy', 'hidden', 'visible'])

/**
 * What a tally reads of an rrweb event's `data`: a page's address, a mark the recorder added (`tag`,
 * `payload`), a pointer's doing. Odd values are left out, not the event: a recording says what it says.
 */
const RrwebData = Schema.Struct({
  href: maybe(Schema.String),
  tag: maybe(RrwebTag),
  payload: maybe(
    Schema.Struct({ path: maybe(Schema.String), text: maybe(Schema.String), pct: maybe(Schema.Finite), href: maybe(Schema.String) }),
  ),
  source: maybe(Schema.Finite),
  type: maybe(Schema.Finite),
  pointerType: maybe(Schema.Finite),
  x: maybe(Schema.Finite),
  y: maybe(Schema.Finite),
})

/** What a tally reads of an rrweb event: when, which kind, and its `data`. One without a time says nothing. */
export const RrwebEvent = Schema.Struct({ timestamp: Schema.Finite, type: maybe(Schema.Finite), data: maybe(RrwebData) })
export type TRrwebEvent = typeof RrwebEvent.Type

const decode_rrweb = Schema.decodeUnknownOption(RrwebEvent)

/** When an rrweb event happened, ms since 1970; 0 for one that says nothing, which comes before any other. Cheap: it orders a visit's every event. */
// effect-allow(no-unknown): the input it reads, an rrweb event as its chunk's JSON had it
export const rrweb_time = (event: unknown): number =>
  Predicate.hasProperty(event, 'timestamp') && Predicate.isNumber(event.timestamp) && Number.isFinite(event.timestamp) ? event.timestamp : 0

/** Words a mark says, when it says any. */
const said = (text: string | undefined): Option.Option<string> => Option.filter(Option.fromUndefinedOr(text), (words) => words !== '')

type TRrwebData = NonNullable<TRrwebEvent['data']>

/** One of the marks the recorder added then, counted; one without what it needs is nothing. */
const count_added = (c: ReturnType<typeof counter>, tag: typeof RrwebTag.Type, payload: NonNullable<TRrwebData['payload']>, t: number): void => {
  const { path, text, pct, href } = payload
  switch (tag) {
    case 'navigate':
      return void Option.map(said(path), (page) => c.page_at(page, t))
    case 'depth':
      return void Option.map(Option.all([said(path), Option.fromUndefinedOr(pct)]), ([page, down]) => c.depth(page, down))
    case 'link':
      return void Option.map(said(href), (to) => c.link(to, text, t))
    case 'chat':
      return c.chat(t)
    case 'wrote':
      return c.wrote(t)
    case 'copy':
      return c.copy(text, t)
    case 'hidden':
      return c.hidden(t)
    case 'visible':
      return c.visible(t)
  }
}

/** What the reader did, as rrweb counts it (moving, clicking, scrolling, resizing, typing, touching), counted. */
const count_doing = (c: ReturnType<typeof counter>, data: TRrwebData, t: number): void => {
  const source = data.source
  if (Predicate.isUndefined(source) || !Num.between(source, { minimum: MOUSE_MOVE, maximum: TOUCH_MOVE })) return
  c.active(t)
  if (source === MOUSE_MOVE) c.s.mouse = true
  if (source === TOUCH_MOVE) c.s.touch = true
  if (source !== MOUSE_INTERACTION) return
  if (data.type === TOUCH_START || data.pointerType === 2) c.s.touch = true
  if (data.type === CLICK) c.click(data.x ?? 0, data.y ?? 0, t)
}

/** One rrweb event counted, at `t` ms from the recording's first. */
const count_rrweb = (c: ReturnType<typeof counter>, { type, data }: TRrwebEvent, t: number): void => {
  c.at(t)
  if (Predicate.isUndefined(data)) return
  // A recording without its address starts without a page.
  if (type === META && c.s.pages.length === 0)
    said(data.href).pipe(
      Option.flatMap(Option.liftThrowable((href) => new URL(href))),
      Option.map((url) => c.page_at(url.pathname, t)),
    )
  if (type === CUSTOM && Predicate.isNotUndefined(data.tag) && Predicate.isNotUndefined(data.payload)) count_added(c, data.tag, data.payload, t)
  if (type === INCREMENTAL) count_doing(c, data, t)
}

/**
 * What an rrweb recording says the reader did: its pages, clicks, activity
 * and the marks the recorder added then (`navigate`, `link`, `chat`, `wrote`,
 * `copy`, `hidden`, `visible`, `depth`). Events in order of their time.
 */
// effect-allow(no-unknown): the input a Schema decodes (`RrwebEvent`): rrweb's events as their chunks' JSON had them
export const tally_rrweb = (events: ReadonlyArray<unknown>) => {
  const c = counter()
  const read = Arr.getSomes(Arr.map(events, (event) => decode_rrweb(event)))
  // The first time said, not 0: what every moment counts from.
  const first = Arr.findFirst(read, (event) => event.timestamp !== 0)
  const since = (at: number): number =>
    Option.match(first, {
      onNone: () => 0,
      onSome: ({ timestamp }) => Num.clamp(Math.round(at - timestamp), { minimum: 0, maximum: MAX_MS }),
    })
  Arr.forEach(read, (event) => count_rrweb(c, event, since(event.timestamp)))
  return { summary: c.summary, pages: c.pages, moments: c.moments, duration: c.duration }
}
