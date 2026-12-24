/**
 * The viewer's heatmaps: a page and a period chosen, and where its visitors tapped, how far down they got and where
 * they tapped in vain, drawn over the page as the newest of those visits had it.
 *
 * The visits are asked for a part at a time and each answer is drawn as it lands, so a month's map is on the screen at
 * the first of them, and says how many visits it is of.
 *
 * @see ../heat/layer.ts — the drawing
 */
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Ref from 'effect/Ref'
import * as Result from 'effect/Result'
import type * as Scope from 'effect/Scope'

import {
  HEAT_DEVICES,
  HEAT_KINDS,
  HEAT_NONE,
  heat_counts,
  heat_depths,
  heat_device,
  heat_fold,
  heat_named,
  heat_shown_at,
  heat_sum,
  heat_window,
  start_heat_layer,
  type THeat,
  type THeatDevice,
  type THeatKind,
  type THeatLayer,
  type THeatSpot,
} from '../heat'
import { censor_rules, censorer, dom_player } from '../player-dom'
import type { TAsk } from './ask'
import { heard_on, place, type TEdge } from './edge'
import { blank, el } from './parts'

const DAY_MS = 86_400_000
/** The periods to choose from, in days: a visit is kept thirty. */
const DAYS = [1, 7, 30] as const
/** The answers one map asks for, at most: some forty visits each. */
const ANSWERS_MOST = 25

const DEVICES: Readonly<Record<THeatDevice, string>> = { phone: 'Phone', tablet: 'Tablet', desktop: 'Desktop' }
const KINDS: Readonly<Record<THeatKind, string>> = { taps: 'Taps', scroll: 'Scroll', vain: 'In vain' }

const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`

const device_named = (said: string | undefined): Option.Option<THeatDevice> => Arr.findFirst(HEAT_DEVICES, (one) => one === said)
/** The kind of device most visits had. */
const device_most = (heat: THeat): THeatDevice =>
  Arr.reduce(HEAT_DEVICES, 'phone', (most: THeatDevice, one) => (heat[one].reach.length > heat[most].reach.length ? one : most))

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
  const element = el('div', { class: 'heat', hidden: '' }, el('div', { class: 'tools' }, pages, days, devices, kinds, covers), sheet, named)

  /** `picked`: by hand, and kept from then on; until then, the kind of device most of a page's visits had. */
  const chosen = yield* Ref.make<{ readonly device: THeatDevice; readonly picked: boolean; readonly kind: THeatKind }>({ device: 'phone', picked: false, kind: 'taps' })
  /** What the map is of so far, and whether there is more to come. */
  const read = yield* Ref.make<{ readonly heat: THeat; readonly unread: number; readonly more: boolean }>({ heat: HEAT_NONE, unread: 0, more: false })
  const layer = yield* Ref.make(Option.none<THeatLayer>())
  /** Where a page's sum is asked for, and where the page under it is drawn: another one ends what was there. */
  const summing = yield* place
  const drawing = yield* place

  /** All that the map says, as it stands. */
  const shown = Effect.gen(function* () {
    const { device, kind } = yield* Ref.get(chosen)
    const { heat, unread, more } = yield* Ref.get(read)
    const sum = heat[device]
    const { visits } = heat_counts(sum)
    Arr.forEach([devices, kinds], (group) =>
      group.querySelectorAll<HTMLElement>('button').forEach((button) => {
        const { device: of, kind: what } = button.dataset
        button.setAttribute('aria-pressed', String(of === device || what === kind))
        Option.map(device_named(of), (one) => (button.title = counted(heat[one].reach.length, 'visit')))
      }),
    )
    covers.textContent = `${counted(visits, 'visit')}${more ? ', reading on…' : ''}${unread > 0 ? ` · ${unread} could not be read` : ''}`
    element.setAttribute('aria-busy', String(more))
    const map = yield* Ref.get(layer)
    Option.map(map, (one) => one.draw(sum, kind))
    const depths = Option.map(heat_window(sum), (window) => {
      const page = Option.getOrElse(window.page, () => window.height)
      return { page, depths: heat_depths(sum, { ...window, page }) }
    })
    const far = Arr.flatMap(kind === 'scroll' ? [0.75, 0.5, 0.25] : [], (share) =>
      depths.pipe(
        Option.flatMap(({ page, depths: got }) => Option.map(heat_fold(got, share), (y) => ({ share, down: Math.round((y / page) * 100) }))),
        Option.toArray,
      ),
    )
    named.replaceChildren(
      ...Arr.map(far, ({ share, down }) =>
        el('div', { class: 'moment' }, el('span', { class: 'at' }, `${share * 100}%`), el('span', { class: 'what' }, `got ${down}% of the way down`)),
      ),
      ...Arr.map(kind === 'scroll' ? [] : heat_named(sum, kind), (one) =>
        el(
          'div',
          { class: 'moment' },
          el('span', { class: 'at' }, String(one[kind === 'vain' ? 'vain' : 'taps'])),
          el('span', { class: 'what' }, one.name),
          ...(kind === 'taps' && one.vain > 0 ? [el('span', { class: 'bad' }, `${one.vain} in vain`)] : []),
        ),
      ),
    )
  })

  /** The page as the newest visit on such a window had it; an empty sheet, when none was recorded as pictures. */
  const beneath = Effect.fn('replay.viewer.heat_page')(function* (path: string, device: THeatDevice) {
    const { replays } = yield* ask.list(false)
    const one = Arr.findFirst(replays, (replay) => replay.format === 'rrweb' && heat_device(replay.width) === device && replay.pages.includes(path))
    if (Option.isNone(one)) return Option.none()
    const { events } = yield* ask.open(one.value.name)
    const censor = censorer()
    return Option.map(heat_shown_at(events, path), (at) => ({ at, events: Arr.map(events, (event) => censor(event)) }))
  })

  /** The map's layer made for a page on a device, over the page. */
  const under = Effect.fn('replay.viewer.heat_layer')(function* (path: string, device: THeatDevice) {
    yield* Ref.set(layer, Option.none())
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
    yield* shown
  })

  const drawn = Effect.fnUntraced(function* (path: string) {
    const { device } = yield* Ref.get(chosen)
    yield* under(path, device).pipe(Effect.asVoid, drawing)
  })

  /** A page's visits summed, an answer at a time; the page under them once the first says what they had. */
  const summed = Effect.fn('replay.viewer.heat')(function* (path: string) {
    const until = yield* Clock.currentTimeMillis
    const since = until - Number(days.value) * DAY_MS
    yield* Ref.set(read, { heat: HEAT_NONE, unread: 0, more: true })
    yield* shown
    const on = Effect.fnUntraced(function* (cursor: string | null, asked: number): Effect.fn.Return<void, never, Scope.Scope> {
      const got = yield* Effect.result(ask.heat(path, since, until, cursor))
      if (Result.isFailure(got)) {
        yield* Ref.update(read, (was) => ({ ...was, more: false }))
        yield* shown
        covers.textContent = 'The heatmap could not be read.'
        return
      }
      const { heat, unread, cursor: next } = got.success
      const more = Predicate.isNotNull(next) && asked < ANSWERS_MOST
      yield* Ref.update(read, (was) => ({ heat: heat_sum([was.heat, heat]), unread: was.unread + unread, more }))
      if (asked === 1) {
        yield* Ref.update(chosen, (was) => (was.picked ? was : { ...was, device: device_most(heat) }))
        yield* Effect.forkScoped(drawn(path))
      }
      yield* shown
      if (more) yield* on(next, asked + 1)
    })
    yield* on(null, 1)
  })

  /** The chosen page's map, from nothing. */
  const mapped = Effect.suspend(() => (pages.value === '' ? Effect.void : summing(summed(pages.value))))

  /** The period's pages asked for, the one chosen kept when it is among them, and its map drawn. */
  const opened = Effect.fn('replay.viewer.heat_pages')(function* () {
    const until = yield* Clock.currentTimeMillis
    covers.textContent = 'Loading…'
    const got = yield* Effect.result(ask.pages(until - Number(days.value) * DAY_MS, until))
    if (Result.isFailure(got)) return blank(sheet, 'The pages could not be read.')
    const was = pages.value
    pages.replaceChildren(...Arr.map(got.success.pages, ({ path, visits }) => el('option', { value: path }, `${path} (${visits})`)))
    if (got.success.pages.length === 0) {
      covers.textContent = ''
      return blank(sheet, 'No visits in this period.')
    }
    if (Arr.some(got.success.pages, ({ path }) => path === was)) pages.value = was
    yield* mapped
  })

  yield* listening(pages, 'change', () => mapped)
  yield* listening(days, 'change', () => opened())
  yield* listening(element, 'click', (event) =>
    Option.match(heard_on(event, '[data-device], [data-kind]'), {
      onNone: () => Effect.void,
      onSome: (button) =>
        Effect.gen(function* () {
          const device = device_named(button.dataset['device'])
          const kind = Arr.findFirst(HEAT_KINDS, (one) => one === button.dataset['kind'])
          yield* Ref.update(chosen, (was) => ({ device: Option.getOrElse(device, () => was.device), picked: was.picked || Option.isSome(device), kind: Option.getOrElse(kind, () => was.kind) }))
          yield* shown
          if (Option.isSome(device)) yield* drawn(pages.value)
        }),
    }),
  )

  return { element, opened: opened() }
})
