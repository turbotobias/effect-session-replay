/**
 * One visit's part of the heatmaps of the pages it opened, from what it did (`HeatDoing`), whatever its format: each
 * tap where it was, those in vain among them, and how far down each page it got.
 *
 * Total and synchronous (R1). One visit is followed at a time, its few hundred taps and scrolls: what it knows so far
 * is kept in place, not made anew at each.
 */
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Order from 'effect/Order'
import * as Predicate from 'effect/Predicate'

import { RAGE_MS, RAGE_PX, RAGE_TAPS, burst_of, type TTap } from '../story/mark'
import type { THeatDevice, THeatDoing, THeatPart, THeatTap, THeatVain } from './shape'
import { heat_device, sum_of } from './sum'

/** The most taps one visit gives one page: a few hundred of one person's would be all a map shows. */
export const TAPS_MOST = 100

/** A story's mark is of the tap this near it, in place and in time: a press is told before its click. */
const OF_TAP_PX = 12
const OF_TAP_MS = 800

/** A page this much higher than it said when it opened has grown: less is only how the share was rounded. */
const GROWN = 1.05

/** A page as an address says it, its query and its fragment left out: one heatmap, whatever the campaign. */
export const heat_path = (address: string): string => {
  const path = address.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, '').replace(/[?#].*$/s, '')
  return path === '' ? '/' : path
}

/** A tap as it is gathered: when it was, which its sum never says. */
// effect-allow(prefer-schema): kept while one visit is followed, and gone with it: never handed on nor decoded
type TGathered = {
  readonly at: number
  /** Where in the window, as the story's marks say it too. */
  readonly x: number
  readonly y: number
  readonly tap: Omit<THeatTap, 'vain' | 'page'>
  vain: Option.Option<THeatVain>
}

/** One page on one kind of device, as this visit had it. */
// effect-allow(prefer-schema): kept while one visit is followed, and gone with it: never handed on nor decoded
type TCell = {
  readonly path: string
  readonly device: THeatDevice
  readonly taps: Array<TGathered>
  w: number
  h: number
  page: number
  y: number
}

/** A mark of the story, and where it would be a tap of its own. */
// effect-allow(prefer-schema): kept while one visit is followed, and gone with it: never handed on nor decoded
type TMark = {
  readonly vain: THeatVain
  readonly at: number
  readonly x: number
  readonly y: number
  readonly made: Option.Option<{ readonly cell: TCell; readonly tap: TGathered }>
}

const whole = (value: number): number => Math.round(value)

/**
 * A visit's doings, in time's order, as its parts. `rage` says what a burst of quick taps on one spot is: `bursts`,
 * rage by itself, as the marks format counts it; `said`, only where the story says so, which has seen whether the
 * page answered (a stepper's "+" tapped four times).
 */
export const heat_parts = (doings: ReadonlyArray<THeatDoing>, rage: 'bursts' | 'said'): ReadonlyArray<THeatPart> => {
  const cells = new Map<string, TCell>()
  /** The page they are on, their window over it, and how far down it they got since it opened. */
  const now = { path: Option.none<string>(), w: 0, h: 0, x: 0, top: 0, page: 0, y: 0 }
  const burst: { taps: ReadonlyArray<TTap>; readonly of: Map<TTap, TGathered>; drawn: boolean } = { taps: [], of: new Map(), drawn: false }
  const marks: Array<TMark> = []

  /** The page and the kind of device they are on now; none before a page is open in a window. */
  const here = (): Option.Option<TCell> =>
    now.path.pipe(
      Option.filter(() => now.w > 0 && now.h > 0),
      Option.map((path) => {
        const device = heat_device(now.w)
        const key = `${device} ${path}`
        const cell = cells.get(key) ?? { path, device, taps: [], w: 0, h: 0, page: 0, y: 0 }
        cells.set(key, cell)
        return cell
      }),
    )
  /** What is in the window is seen. */
  const seen = (): void => {
    now.y = Math.max(now.y, now.top + now.h)
    Option.map(here(), (cell) => {
      cell.w = whole(now.w)
      cell.h = whole(now.h)
      cell.y = Math.max(cell.y, whole(now.top + now.h))
      cell.page = Math.max(cell.page, whole(now.page))
    })
  }
  const sized = (said: { readonly w?: number; readonly h?: number; readonly page?: number }): void => {
    now.w = said.w ?? now.w
    now.h = said.h ?? now.h
    now.page = said.page ?? now.page
  }
  const gathered = (doing: { readonly at: number; readonly x: number; readonly y: number; readonly name?: string; readonly fixed?: boolean }): TGathered => ({
    at: doing.at,
    x: doing.x,
    y: doing.y,
    tap: {
      x: whole(doing.x + now.x),
      y: whole(doing.y),
      top: whole(now.top),
      w: whole(now.w),
      h: whole(now.h),
      ...(doing.fixed === true ? { fixed: true } : {}),
      ...((doing.name ?? '') === '' ? {} : { name: (doing.name ?? '').slice(0, 60) }),
    },
    vain: Option.none(),
  })
  /** One more tap: of the burst before it, or the first of the next. */
  const tapped = (doing: Extract<THeatDoing, { readonly k: 'tap' }>, cell: TCell): void => {
    const tap = gathered(doing)
    cell.taps.push(tap)
    const at: TTap = [doing.at, doing.x, doing.y]
    burst.taps = burst_of(burst.taps, at)
    burst.of.set(at, tap)
    burst.drawn = burst.taps.length > 1 && burst.drawn ? true : doing.drawn === true
    if (rage === 'said' || burst.drawn || burst.taps.length < RAGE_TAPS) return
    Arr.forEach(burst.taps, (one) => {
      const of = burst.of.get(one)
      if (Predicate.isNotUndefined(of)) of.vain = Option.some('rage')
    })
  }

  Arr.forEach(doings, (doing) => {
    // A key's click (Enter in a form) is nowhere, which a browser says as the window's corner.
    if ((doing.k === 'tap' || doing.k === 'dead') && doing.x === 0 && doing.y === 0) return
    switch (doing.k) {
      case 'page':
        now.path = Option.some(heat_path(doing.path))
        now.page = 0
        now.x = 0
        now.top = 0
        now.y = 0
        burst.taps = []
        sized(doing)
        return seen()
      case 'view':
        sized(doing)
        return seen()
      case 'scroll':
        now.x = doing.x
        now.top = Math.max(0, doing.y)
        sized(Predicate.isUndefined(doing.page) ? {} : { page: doing.page })
        return seen()
      case 'depth': {
        // How much of the page they had seen says how high it had grown.
        const page = doing.pct > 0 && doing.pct < 100 ? (now.y * 100) / doing.pct : now.y
        if (Option.contains(now.path, heat_path(doing.path)) && page > now.page * GROWN) now.page = page
        return seen()
      }
      case 'tap':
        sized(Predicate.isUndefined(doing.page) ? {} : { page: doing.page })
        seen()
        return void Option.map(here(), (cell) => tapped(doing, cell))
      case 'rage':
      case 'dead':
        return void marks.push({ vain: doing.k, at: doing.at, x: doing.x, y: doing.y, made: Option.map(here(), (cell) => ({ cell, tap: gathered(doing) })) })
    }
  })

  const all = Arr.flatMap(Arr.fromIterable(cells.values()), (cell) => cell.taps)
  const apart = (tap: TGathered, mark: TMark): number => Math.hypot(tap.x - mark.x, tap.y - mark.y)
  // Dead first: a control tapped again and again in vain is rage.
  Arr.forEach(
    Arr.sort(marks, Order.mapInput(Order.Number, (mark: TMark) => (mark.vain === 'dead' ? 0 : 1))),
    (mark) => {
      if (mark.vain === 'rage') {
        // The mark is the third tap's: those before it on its spot, and those that went on.
        const of = Arr.filter(all, (tap) => apart(tap, mark) < RAGE_PX && Math.abs(tap.at - mark.at) <= RAGE_MS)
        return Arr.forEach(of, (tap) => {
          tap.vain = Option.some('rage')
        })
      }
      const near = Arr.filter(all, (tap) => apart(tap, mark) <= OF_TAP_PX && Math.abs(tap.at - mark.at) <= OF_TAP_MS)
      const nearest = Arr.head(Arr.sort(near, Order.mapInput(Order.Number, (tap: TGathered) => Math.abs(tap.at - mark.at))))
      Option.match(nearest, {
        onSome: (tap) => {
          tap.vain = Option.some('dead')
        },
        // A dead tap no event says: the story's own word of where it was.
        onNone: () =>
          void Option.map(mark.made, ({ cell, tap }) => {
            tap.vain = Option.some('dead')
            cell.taps.push(tap)
          }),
      })
    },
  )

  return Arr.map(Arr.fromIterable(cells.values()), (cell) => {
    const page = cell.page > 0 ? { page: Math.max(cell.page, cell.y) } : {}
    return {
      path: cell.path,
      device: cell.device,
      sum: sum_of([
        {
          taps: Arr.map(Arr.take(cell.taps, TAPS_MOST), ({ tap, vain }): THeatTap => ({
            ...tap,
            ...page,
            ...Option.match(vain, { onNone: () => ({}), onSome: (said) => ({ vain: said }) }),
          })),
          reach: [{ y: cell.y, w: cell.w, h: cell.h, ...page }],
        },
      ]),
    }
  })
}
