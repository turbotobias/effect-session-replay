/**
 * The viewer's heatmaps: a page and a period chosen, and where its visitors tapped, how far down they got and where
 * they tapped in vain, drawn over the page as the newest of those visits had it.
 *
 * The visits are asked for a part at a time and each answer is drawn as it lands, so a month's map is on the screen at
 * the first of them, and says how many visits it is of.
 *
 * What is being asked for, and what is said of it, is `./heat.machine.ts`'s to say; the taps, the scroll or the taps in
 * vain are only how it is drawn.
 *
 * @see ../heat/layer.ts — the drawing
 */
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Ref from 'effect/Ref'
import * as Result from 'effect/Result'

import {
  HEAT_DEVICES,
  HEAT_KINDS,
  HEAT_UNREAD,
  heat_counts,
  heat_device,
  heat_device_most,
  heat_far,
  heat_named,
  heat_path,
  heat_read,
  heat_shown_at,
  start_heat_layer,
  type THeatDevice,
  type THeatKind,
  type THeatLayer,
  type THeatRead,
  type THeatSpot,
} from '../heat'
import { start } from '../host'
import { censor_rules, censorer, dom_player } from '../player-dom'
import type { TAsk } from './ask'
import { heard_on, place, type TEdge } from './edge'
import { Heat, type Event } from './heat.written'
import { blank, el } from './parts'

const DAY_MS = 86_400_000
/** The periods to choose from, in days: a visit is kept thirty. */
const DAYS = [1, 7, 30] as const

const UNREAD = 'The heatmap could not be read.'

const DEVICES: Readonly<Record<THeatDevice, string>> = { phone: 'Phone', tablet: 'Tablet', desktop: 'Desktop' }
const KINDS: Readonly<Record<THeatKind, string>> = { taps: 'Taps', scroll: 'Scroll', vain: 'In vain' }

const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`

/** What the sheet says where there is no page to draw a map of. */
const BARE = { unasked: '', none: 'No visits in this period.', unread: 'The pages could not be read.' } as const

const device_named = (said: string | undefined): Option.Option<THeatDevice> => Arr.findFirst(HEAT_DEVICES, (one) => one === said)

/** What is under the pointer, in words. */
const spot_said = ({ kind, taps, rage, dead, name, seen }: THeatSpot): string => {
  if (kind === 'scroll') return `${Math.round(seen * 100)}% got this far`
  const what = kind === 'taps' ? [counted(taps, 'tap')] : [...(rage > 0 ? [`${rage} rage`] : []), ...(dead > 0 ? [`${dead} dead`] : [])]
  return Arr.join([...what, ...Option.toArray(name)], ' · ')
}

/** The heatmaps in this Scope: what fills the stage's place, and how it is opened. */
export const heating = Effect.fnUntraced(function* (ask: TAsk, listening: TEdge['listening']) {
  const pages = el('select', { class: 'pages', 'aria-label': 'Page' })
  const days = el('select', { 'aria-label': 'Period' }, ...Arr.map(DAYS, (many) => el('option', { value: String(many) }, many === 1 ? 'Last day' : `Last ${many} days`)))
  days.value = '7'
  const choice = <A extends string>(name: 'device' | 'kind', all: ReadonlyArray<A>, words: Readonly<Record<A, string>>) =>
    el('div', { class: 'choice', role: 'group', 'aria-label': name }, ...Arr.map(all, (one) => el('button', { type: 'button', [`data-${name}`]: one }, words[one])))
  const devices = choice('device', HEAT_DEVICES, DEVICES)
  const kinds = choice('kind', HEAT_KINDS, KINDS)
  const covers = el('span', { class: 'muted covers', role: 'status' })
  const sheet = el('div', { class: 'sheet' })
  const named = el('div', { class: 'named' })
  const element = el('div', { class: 'heat' }, el('div', { class: 'tools' }, pages, days, devices, kinds, covers), sheet, named)

  const kind = yield* Ref.make<THeatKind>('taps')
  /** What came of the page being read, or read last. */
  const read = yield* Ref.make(HEAT_UNREAD)
  /** The map on the sheet, while there is one: put there and taken away by the work that lays it. */
  const layer = yield* Ref.make(Option.none<THeatLayer>())
  /** Where a period's pages are asked for, and then a page's visits; and where the page beneath them is drawn. */
  const asked = yield* place
  const laid = yield* place

  /** What the map is of, and how it is said, as it stands. */
  const standing = (): { readonly of: THeatRead; readonly said: string; readonly waits: boolean } => {
    const { state } = map
    const of = Ref.getUnsafe(read)
    const visits = ({ heat }: THeatRead) => counted(heat_counts(heat[state.aim.device]).visits, 'visit')
    const unread = of.unread > 0 ? ` · ${of.unread} could not be read` : ''
    switch (state._tag) {
      case 'Bare':
        return { of: HEAT_UNREAD, said: '', waits: false }
      case 'Listing':
        return { of: HEAT_UNREAD, said: 'Loading…', waits: true }
      case 'Reading':
        return { of: HEAT_UNREAD, said: `${visits(HEAT_UNREAD)}, reading on…`, waits: true }
      case 'Filling':
        return { of, said: `${visits(of)}, reading on…${unread}`, waits: true }
      case 'Whole':
        return { of, said: `${visits(of)}${unread}`, waits: false }
      case 'Short':
        return { of, said: UNREAD, waits: false }
      case 'Unread':
        return { of: HEAT_UNREAD, said: UNREAD, waits: false }
    }
  }

  /** All that the map says, as it stands. */
  const draw = (): void => {
    const { state } = map
    const { aim } = state
    const { of, said, waits } = standing()
    const what = Ref.getUnsafe(kind)
    const sum = of.heat[aim.device]
    Arr.forEach([devices, kinds], (group) =>
      group.querySelectorAll<HTMLElement>('button').forEach((button) => {
        const { device, kind: one } = button.dataset
        button.setAttribute('aria-pressed', String(device === aim.device || one === what))
        Option.map(device_named(device), (on) => (button.title = counted(of.heat[on].reach.length, 'visit')))
      }),
    )
    covers.textContent = said
    element.setAttribute('aria-busy', String(waits))
    // Where a page lies beneath, the sheet is its own.
    if (state._tag === 'Bare') blank(sheet, BARE[state.why])
    else if (state._tag === 'Listing' || state._tag === 'Reading' || state._tag === 'Unread') sheet.replaceChildren()
    layer.pipe(
      Ref.getUnsafe,
      Option.map((one) => one.draw(sum, what)),
    )
    named.replaceChildren(
      ...Arr.map(what === 'scroll' ? heat_far(sum) : [], ({ share, down }) =>
        el('div', { class: 'moment' }, el('span', { class: 'at' }, `${share * 100}%`), el('span', { class: 'what' }, `got ${Math.round(down * 100)}% of the way down`)),
      ),
      ...Arr.map(what === 'scroll' ? [] : heat_named(sum, what), (one) =>
        el(
          'div',
          { class: 'moment' },
          el('span', { class: 'at' }, String(one[what === 'vain' ? 'vain' : 'taps'])),
          el('span', { class: 'what' }, one.name),
          ...(what === 'taps' && one.vain > 0 ? [el('span', { class: 'bad' }, `${one.vain} in vain`)] : []),
        ),
      ),
    )
  }

  /** The page as the newest visit on such a window had it; an empty sheet, when none was recorded as pictures. */
  const beneath = Effect.fn('replay.viewer.heat_page')(function* (path: string, device: THeatDevice) {
    const { replays } = yield* ask.list({})
    const one = Arr.findFirst(replays, (replay) => replay.format === 'rrweb' && heat_device(replay.width) === device && Arr.some(replay.pages, (page) => heat_path(page) === path))
    if (Option.isNone(one)) return Option.none()
    const { events } = yield* ask.open(one.value.name)
    const censor = censorer()
    return Option.map(heat_shown_at(events, path), (at) => ({ at, events: Arr.map(events, (event) => censor(event)) }))
  })

  /** The map's layer made for a page on a device, over the page. */
  const under = Effect.fn('replay.viewer.heat_layer')(function* (path: string, device: THeatDevice) {
    blank(sheet, 'Loading…')
    // What could not be read is said in the console: the map is drawn on an empty sheet.
    const page = yield* beneath(path, device).pipe(Effect.option, Effect.map(Option.flatten))
    sheet.replaceChildren()
    const made = yield* start_heat_layer(sheet, {
      label: `${KINDS.taps}, ${path}`,
      words: spot_said,
      ...Option.match(page, {
        onNone: () => ({}),
        onSome: ({ at, events }) => ({
          beneath: (box: HTMLElement) => {
            const player = dom_player(events, { root: box, rules: [...censor_rules()], shell: false })
            player.pause(at)
            // The page alone: whose visit it was, and where their pointer stood, is not the map's to show.
            Arr.forEach(Arr.fromIterable(player.wrapper.children), (part) => {
              if (part !== player.iframe) part.setAttribute('style', 'display:none')
            })
            return player.iframe
          },
        }),
      }),
    })
    yield* Ref.set(layer, Option.some(made))
    yield* Effect.addFinalizer(() => Ref.set(layer, Option.none()))
    draw()
  })

  /** The time chosen, up to now. */
  const period = Effect.map(Clock.currentTimeMillis, (until) => ({ since: until - Number(days.value) * DAY_MS, until }))

  /** A page's visits summed, an answer at a time, each but the last told as it lands. */
  const summed = Effect.fn('replay.viewer.heat')(function* (path: string, told: (event: Event) => void): Effect.fn.Return<Event> {
    const { since, until } = yield* period
    const landed = Effect.fnUntraced(function* (now: THeatRead) {
      yield* Ref.set(read, now)
      if (now.more) told({ _tag: 'Some', most: heat_device_most(now.heat) })
    })
    const got = yield* Effect.result(heat_read((cursor) => ask.heat(path, since, until, cursor), landed))
    return Result.isFailure(got) ? { _tag: 'Broke' } : { _tag: 'All', most: heat_device_most(got.success.heat) }
  })

  /** The period's pages asked for, to choose from: the one chosen kept when it is among them, else the most visited. */
  const paged = Effect.fn('replay.viewer.heat_pages')(function* (): Effect.fn.Return<Event> {
    const { since, until } = yield* period
    const got = yield* Effect.result(ask.pages(since, until))
    if (Result.isFailure(got)) return { _tag: 'Broke' }
    const listed = got.success.pages
    const was = pages.value
    const path = Arr.findFirst(listed, (one) => one.path === was).pipe(
      Option.orElse(() => Arr.head(listed)),
      Option.map((one) => one.path),
    )
    pages.replaceChildren(...Arr.map(listed, (one) => el('option', { value: one.path }, `${one.path} (${one.visits})`)))
    if (Option.isNone(path)) return { _tag: 'NoPages' }
    pages.value = path.value
    return { _tag: 'Listed', path: path.value }
  })

  const broke = (): Event => ({ _tag: 'Broke' })
  const map = start(Heat, {
    start: { _tag: 'Bare', aim: { device: 'phone', picked: false }, why: 'unasked' },
    tell: draw,
    work: {
      pages: (_, answer) => asked.begin(paged(), answer, broke),
      sum: ({ path }, answer) => asked.begin(summed(path, answer), answer, broke),
      lay: ({ path, device }) =>
        laid.begin(
          under(path, device),
          () => {},
          () => blank(sheet, UNREAD),
        ),
    },
  })
  /** The period's pages asked for afresh, until they are here or asked for once more. */
  const opened = Effect.suspend(() => {
    map.send({ _tag: 'Open' })
    return asked.answered
  })

  yield* listening(pages, 'change', () => Effect.sync(() => map.send({ _tag: 'Choose', path: pages.value })))
  yield* listening(days, 'change', () => opened)
  yield* listening(element, 'click', (event) =>
    Option.match(heard_on(event, '[data-device], [data-kind]'), {
      onNone: () => Effect.void,
      onSome: ({ dataset }) => {
        const device = device_named(dataset['device'])
        if (Option.isSome(device)) return Effect.sync(() => map.send({ _tag: 'Pick', device: device.value }))
        const picked = Arr.findFirst(HEAT_KINDS, (one) => one === dataset['kind'])
        return Option.isSome(picked) ? kind.pipe(Ref.set(picked.value), Effect.andThen(Effect.sync(draw))) : Effect.void
      },
    }),
  )

  return { element, opened }
})
