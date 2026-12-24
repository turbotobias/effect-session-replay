/**
 * A heatmap drawn over its page: where people tapped, how far down they got, or where they tapped in vain, one at a
 * time. It scrolls as the page did: a window as large as most visits had, the page under it moved along, so a header
 * that stays in place stays in place on the map as well.
 *
 * ```ts
 * const layer = heat_layer(element, { beneath: heat_page('/pricing'), words: (spot) => `${spot.taps} taps` })
 * layer.draw(heat.phone, 'taps')
 * ```
 *
 * The page beneath is anything drawn in a frame of the console's own origin: today's page (`heat_page`), a visit's
 * picture (`../player-dom`'s `dom_player`), or nothing, and the map lies on an empty sheet. It is drawn grey, so the
 * only colour is the map's: one hue, thicker where there is more, which reads on a light page and on a dark one.
 *
 * Its words are the console's own (`words`, `label`): the core has none in it but numbers. What it draws is a picture;
 * the numbers in it are `heat_counts`, `heat_named` and `heat_fold`, for a console to set beside it.
 *
 * @see ./grid.ts — how thick the taps lie
 * @see ./page.ts — the page under it, and its controls
 */
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Num from 'effect/Number'
import * as Option from 'effect/Option'
import * as Order from 'effect/Order'
import * as Record from 'effect/Record'
import * as Scope from 'effect/Scope'

import { heat_grid, type THeatGrid } from './grid'
import { heat_controls, heat_snapped, type THeatControl } from './page'
import type { THeatSum, THeatTap } from './shape'
import { HEAT_SHARES, SAME_PX, SUM_NONE, heat_depths, heat_fold, heat_seen, heat_window, type THeatOn, type THeatPlace, type THeatWindow } from './sum'

/** What a map shows: every tap; how far down they got; or the taps in vain, rage filled and dead a ring. */
export const HEAT_KINDS = ['taps', 'scroll', 'vain'] as const
export type THeatKind = (typeof HEAT_KINDS)[number]

/** A colour, as red, green and blue from 0 to 255. */
export type THeatInk = readonly [red: number, green: number, blue: number]
/** Each kind's own hue. */
export const HEAT_LOOK: Readonly<Record<THeatKind, THeatInk>> = { taps: [226, 82, 10], scroll: [37, 125, 224], vain: [220, 60, 61] }

/** What is under the pointer, for a console to say. */
// effect-allow(prefer-schema): told to a console's own code as the pointer moves, never kept nor decoded
export type THeatSpot = {
  readonly kind: THeatKind
  /** Taps close by, how many of them in vain, and the control most of them were on. */
  readonly taps: number
  readonly rage: number
  readonly dead: number
  readonly name: Option.Option<string>
  /** The share of the visits that saw this line, 0 to 1. */
  readonly seen: number
  /** How far down the page it is, in the page's pixels. */
  readonly y: number
}

// effect-allow(prefer-schema): handed over by a console's own code: functions and colours, nothing to decode
export type THeatLayerOptions = {
  /**
   * Draws the page into `box`, laid out for this window, and gives back its frame: `heat_page(address)`, or a
   * player's. Asked again when most visits turn out to have another window.
   */
  readonly beneath?: (box: HTMLElement, window: THeatWindow) => HTMLIFrameElement | undefined
  /** What to say of what is under the pointer: nothing is said without it. */
  readonly words?: (spot: THeatSpot) => string
  /** What the map is called, for whoever hears it instead. */
  readonly label?: string
  readonly look?: Partial<Record<THeatKind, THeatInk>>
}

/** A map, drawn into its element. */
export type THeatLayer = {
  /** Draw this sum: again as more of it comes, or as another kind is asked for. The page under it stays where it is. */
  readonly draw: (sum: THeatSum, kind: THeatKind) => void
}

/** How far round itself a tap colours the map, on the screen. */
const BLOT_PX = 22
/** A tap this near the pointer is told of. */
const NEAR_PX = 24
/** Lines this close are named together. */
const TOGETHER_PX = 18
const INK = '#191919'
const PAPER = '#ffffff'
const FONT = '600 12px system-ui, -apple-system, sans-serif'

/** How strong the colour is where the taps are `share` as thick as at the thickest: a lone tap still shows. */
const strength = (share: number): number => (share <= 0 ? 0 : 0.85 * share ** 0.6)

/** A mark on the map, and the tap it is. */
// effect-allow(prefer-schema): worked out from a sum already decoded, and drawn: never handed on
type TMark = { readonly tap: THeatTap; readonly place: THeatPlace }

/** All that is worked out once for a page, so that scrolling it only moves pictures. */
// effect-allow(prefer-schema): worked out from a sum already decoded, and drawn: never handed on
type TReady = {
  readonly on: THeatOn
  readonly marks: ReadonlyArray<TMark>
  readonly depths: ReadonlyArray<number>
  /** The taps on the page, and those on what stays in the window, as pictures of their grids. */
  readonly page: Option.Option<{ readonly grid: THeatGrid; readonly picture: HTMLCanvasElement }>
  readonly window: Option.Option<{ readonly grid: THeatGrid; readonly picture: HTMLCanvasElement }>
}

const rgba = ([red, green, blue]: THeatInk, alpha: number): string => `rgba(${red},${green},${blue},${alpha})`

/** A grid coloured, a pixel a cell, as strong as its thickness is of `most`. */
const coloured = (host: Document, grid: THeatGrid, most: number, [red, green, blue]: THeatInk) => {
  const picture = host.createElement('canvas')
  picture.width = grid.cols
  picture.height = grid.rows
  return Option.map(Option.fromNullishOr(picture.getContext('2d')), (context) => {
    const image = context.createImageData(grid.cols, grid.rows)
    grid.heat.forEach((thick, at) => {
      if (thick > 0) image.data.set([red, green, blue, Math.round(255 * strength(thick / most))], at * 4)
    })
    context.putImageData(image, 0, 0)
    return { grid, picture }
  })
}

/** The control most of some taps were on. */
const named_most = (marks: ReadonlyArray<TMark>): Option.Option<string> => {
  const groups = Record.toEntries(Arr.groupBy(marks, ({ tap }) => tap.name ?? ''))
  const most = Arr.sort(
    Arr.filter(groups, ([name]) => name !== ''),
    Order.mapInput(Order.flip(Order.Number), ([, taps]: (typeof groups)[number]) => taps.length),
  )
  return Option.map(Arr.head(most), ([name]) => name)
}

const div = (host: Document, style: string): HTMLElement => {
  const made = host.createElement('div')
  made.style.cssText = style
  return made
}

/**
 * A layer in `host`, in this Scope: gone from it, its listeners and its frame with it, as the Scope closes. `host` has a
 * size of its own; the map takes all of it, and scrolls inside.
 */
export const start_heat_layer = /* @__PURE__ */ Effect.fn('replay.heat.layer')(function* (host: HTMLElement, options: THeatLayerOptions = {}) {
  const doc = host.ownerDocument
  const look = { ...HEAT_LOOK, ...options.look }

  const sheet = div(doc, 'position:relative;width:100%;height:100%;overflow:hidden auto;overscroll-behavior:contain')
  sheet.tabIndex = 0
  sheet.setAttribute('role', 'region')
  const tall = div(doc, 'position:relative')
  const pane = div(doc, 'position:sticky;top:0;margin:0 auto;overflow:hidden;background:#fff')
  const box = div(doc, 'position:absolute;left:0;top:0;transform-origin:0 0;pointer-events:none;filter:grayscale(1)')
  const canvas = doc.createElement('canvas')
  canvas.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%'
  canvas.setAttribute('role', 'img')
  const tip = div(
    doc,
    `position:absolute;left:0;top:0;padding:4px 8px;border-radius:6px;background:${INK};color:${PAPER};font:${FONT};white-space:pre;pointer-events:none;visibility:hidden`,
  )
  if ((options.label ?? '') !== '') {
    sheet.setAttribute('aria-label', options.label ?? '')
    canvas.setAttribute('aria-label', options.label ?? '')
  }
  Arr.forEach([box, canvas, tip], (part) => pane.appendChild(part))
  tall.appendChild(pane)
  sheet.appendChild(tall)
  yield* Effect.acquireRelease(
    Effect.sync(() => host.appendChild(sheet)),
    () => Effect.sync(() => sheet.remove()),
  )

  /** What is drawn, as it stands. */
  const now: {
    sum: THeatSum
    kind: THeatKind
    window: Option.Option<THeatWindow>
    frame: Option.Option<HTMLIFrameElement>
    scale: number
    ready: Option.Option<TReady>
  } = { sum: SUM_NONE, kind: 'taps', window: Option.none(), frame: Option.none(), scale: 1, ready: Option.none() }

  /** The page in the frame; none where it may not be read (it would not be framed, or went to another site): the map is drawn all the same. */
  const page_in = () => Option.flatMap(now.frame, (frame) => Option.fromNullishOr(frame.contentDocument))
  const scrolled_to = (top: number) => Option.map(page_in(), (page) => page.defaultView?.scrollTo({ top, left: 0, behavior: 'instant' }))
  /** The page's own line at the top of the map's window. */
  const top_of = (on: THeatOn): number => Num.clamp(sheet.scrollTop / now.scale, { minimum: 0, maximum: Math.max(0, on.page - on.height) })

  /** What each share of the visits saw, lines that fall together as one. */
  const lines_of = ({ depths }: TReady): ReadonlyArray<{ readonly y: number; readonly shares: ReadonlyArray<number> }> =>
    Arr.reduce(HEAT_SHARES, Arr.empty<{ readonly y: number; readonly shares: ReadonlyArray<number> }>(), (lines, share) =>
      Option.match(heat_fold(depths, share), {
        onNone: () => lines,
        onSome: (y) => {
          const last = Option.filter(Arr.last(lines), (line) => (y - line.y) * now.scale < TOGETHER_PX)
          return Option.match(last, {
            onNone: () => [...lines, { y, shares: [share] }],
            onSome: (line) => [...lines.slice(0, -1), { y: line.y, shares: [...line.shares, share] }],
          })
        },
      }),
    )

  /** The map, as the page is scrolled now. */
  const painted = () => {
    // What was under the pointer has moved.
    tip.style.visibility = 'hidden'
    const context = Option.fromNullishOr(canvas.getContext('2d'))
    if (Option.isNone(now.ready)) return
    const ready = now.ready.value
    const { on } = ready
    const top = top_of(on)
    // Not smoothly, whatever the page's own style says of its scrolling: the map does not wait for it.
    scrolled_to(top)
    if (Option.isNone(context)) return
    const pen = context.value
    const { scale } = now
    const sharp = canvas.width / (on.width * scale)
    pen.setTransform(sharp, 0, 0, sharp, 0, 0)
    pen.clearRect(0, 0, on.width * scale, on.height * scale)
    const line_at = (y: number) => (y - top) * scale

    if (now.kind === 'scroll') {
      const ink = look.scroll
      // A band from each depth somebody stopped at to the next, on whole pixels: no seam shows between two.
      const stops = Arr.dedupe([top, ...Arr.filter(ready.depths, Num.between({ minimum: top, maximum: top + on.height })), top + on.height])
      const whole = (y: number) => Math.round(line_at(y) * sharp) / sharp
      Arr.forEach(Arr.zip(stops, stops.slice(1)), ([from, to]) => {
        pen.fillStyle = rgba(ink, 0.5 * heat_seen(ready.depths, to))
        pen.fillRect(0, whole(from), on.width * scale, whole(to) - whole(from))
      })
      Arr.forEach(lines_of(ready), ({ y, shares }) => {
        // On the last line of the page as well.
        const at = Math.min(line_at(y), line_at(on.page) - 1)
        const said = Arr.join(Arr.map(shares, (share) => `${share * 100}%`), ' · ')
        pen.font = FONT
        const wide = pen.measureText(said).width + 16
        pen.fillStyle = INK
        pen.fillRect(0, at - 0.75, on.width * scale, 1.5)
        // Named above its line: what is above it is what they saw.
        pen.beginPath()
        pen.roundRect(on.width * scale - wide - 6, at - 24, wide, 20, 6)
        pen.fill()
        pen.fillStyle = PAPER
        pen.textBaseline = 'middle'
        pen.fillText(said, on.width * scale - wide + 2, at - 13.5)
      })
      return
    }

    pen.imageSmoothingEnabled = true
    pen.imageSmoothingQuality = 'high'
    Option.map(ready.page, ({ grid, picture }) =>
      pen.drawImage(picture, 0, -top * scale, grid.cols * grid.cell * scale, grid.rows * grid.cell * scale),
    )
    Option.map(ready.window, ({ grid, picture }) => pen.drawImage(picture, 0, 0, grid.cols * grid.cell * scale, grid.rows * grid.cell * scale))
    Arr.forEach(ready.marks, ({ tap, place }) => {
      const [x, y] = [place.x * scale, (place.fixed ? place.y : place.y - top) * scale]
      if (!Num.between(y, { minimum: -10, maximum: on.height * scale + 10 })) return
      const circle = (radius: number) => {
        pen.beginPath()
        pen.arc(x, y, radius, 0, Math.PI * 2)
      }
      if (now.kind === 'taps') {
        circle(1.75)
        pen.fillStyle = rgba(look.taps, 0.9)
        return pen.fill()
      }
      // A ring in the page's colour round each, so those that touch stay apart.
      circle(7)
      pen.fillStyle = PAPER
      pen.fill()
      if (tap.vain === 'rage') {
        circle(5)
        pen.fillStyle = rgba(look.vain, 1)
        return pen.fill()
      }
      circle(4)
      pen.lineWidth = 2
      pen.strokeStyle = rgba(look.vain, 1)
      return pen.stroke()
    })
  }

  /** The page read, every tap placed on it, and the map drawn. */
  const placed = () => {
    if (Option.isNone(now.window)) return
    const window = now.window.value
    const page = page_in()
    const [width, height] = Option.match(now.frame, {
      onNone: () => [window.width, window.height],
      onSome: (frame) => [frame.offsetWidth || window.width, frame.offsetHeight || window.height],
    })
    const deepest = Arr.reduce(now.sum.reach, 0, (most, reach) => Math.max(most, reach.y))
    const said = page.pipe(
      Option.filter((one) => one.readyState !== 'loading' && one.URL !== 'about:blank'),
      Option.map((one) => one.documentElement.scrollHeight),
      Option.orElse(() => window.page),
      Option.getOrElse(() => deepest),
    )
    const on: THeatOn = { width, height, page: Math.max(height, said) }

    now.scale = Math.min(sheet.clientWidth / width, sheet.clientHeight / height, 1) || 1
    const size = { width: width * now.scale, height: height * now.scale }
    Object.assign(box.style, { width: `${width}px`, height: `${height}px`, transform: `scale(${now.scale})` })
    Object.assign(pane.style, { width: `${size.width}px`, height: `${size.height}px` })
    tall.style.height = `${(on.page - height) * now.scale + Math.max(size.height, sheet.clientHeight)}px`
    const sharp = doc.defaultView?.devicePixelRatio ?? 1
    canvas.width = Math.round(size.width * sharp)
    canvas.height = Math.round(size.height * sharp)

    // From its top, where a header that sticks is seen to; `painted` scrolls it back.
    scrolled_to(0)
    const controls = Option.match(page, { onNone: (): ReadonlyMap<string, ReadonlyArray<THeatControl>> => new Map(), onSome: heat_controls })
    const taps = now.kind === 'vain' ? Arr.filter(now.sum.taps, (tap) => tap.vain === 'rage' || tap.vain === 'dead') : now.sum.taps
    const marks = now.kind === 'scroll' ? [] : Arr.map(taps, (tap) => ({ tap, place: heat_snapped(tap, on, controls) }))
    const over = (fixed: boolean, high: number) =>
      heat_grid(Arr.map(Arr.filter(marks, ({ place }) => place.fixed === fixed), ({ place }) => place), { width, height: high }, BLOT_PX / now.scale)
    const [paged, stays] = [over(false, on.page), over(true, height)]
    const most = Math.max(paged.most, stays.most)
    const drawn = (grid: THeatGrid) => (now.kind === 'taps' && grid.most > 0 ? coloured(doc, grid, most, look.taps) : Option.none())
    now.ready = Option.some({ on, marks, depths: heat_depths(now.sum, on), page: drawn(paged), window: drawn(stays) })
    painted()
  }

  /** What is under the pointer, said beside it. */
  const pointed = (event: PointerEvent) => {
    tip.style.visibility = 'hidden'
    const words = Option.fromUndefinedOr(options.words)
    if (Option.isNone(now.ready) || Option.isNone(words)) return
    const { on, marks, depths } = now.ready.value
    const at = pane.getBoundingClientRect()
    const [x, y] = [(event.clientX - at.left) / now.scale, (event.clientY - at.top) / now.scale]
    const top = top_of(on)
    const near = Arr.filter(marks, ({ place }) => Math.hypot(place.x - x, (place.fixed ? place.y : place.y - top) - y) * now.scale <= NEAR_PX)
    if (now.kind !== 'scroll' && near.length === 0) return
    tip.textContent = words.value({
      kind: now.kind,
      taps: near.length,
      rage: Arr.countBy(near, ({ tap }) => tap.vain === 'rage'),
      dead: Arr.countBy(near, ({ tap }) => tap.vain === 'dead'),
      name: named_most(near),
      seen: heat_seen(depths, top + y),
      y: Math.round(top + y),
    })
    const inside = (place: number, own: number, all: number) => Num.clamp(place, { minimum: 4, maximum: Math.max(4, all - own - 4) })
    const left = inside(x * now.scale + 14, tip.offsetWidth, pane.clientWidth)
    tip.style.transform = `translate(${left}px, ${inside(y * now.scale + 14, tip.offsetHeight, pane.clientHeight)}px)`
    tip.style.visibility = 'visible'
  }

  /** A listener for as long as the Scope is open. */
  const listening = <K extends keyof HTMLElementEventMap>(target: HTMLElement, type: K, heard: (event: HTMLElementEventMap[K]) => void) =>
    Effect.acquireRelease(
      // effect-allow(no-listener): added in an acquireRelease, so the Scope takes it off; Stream.fromEventListener would cost the viewer 3 kB gzipped (scripts/cost.mjs)
      Effect.sync(() => target.addEventListener(type, heard)),
      () => Effect.sync(() => target.removeEventListener(type, heard)),
    )
  yield* listening(sheet, 'scroll', painted)
  yield* listening(pane, 'pointermove', pointed)
  yield* listening(pane, 'pointerdown', pointed)
  yield* listening(pane, 'pointerleave', () => void (tip.style.visibility = 'hidden'))
  /** The map's own size, and the page's: a picture in it that loads late moves all below. */
  const sizes = yield* Effect.acquireRelease(
    Effect.sync(() => new ResizeObserver(placed)),
    (observer) => Effect.sync(() => observer.disconnect()),
  )
  sizes.observe(sheet)

  /** The page under the map drawn for this window: what was there goes. */
  const laid = (window: THeatWindow) => {
    now.window = Option.some(window)
    box.replaceChildren()
    now.frame = Option.fromUndefinedOr(options.beneath?.(box, window))
    Option.map(now.frame, (frame) => {
      // Its window is the visitors' own, whatever the console's own rules say of a frame (`iframe { max-width: 100% }`).
      Object.assign(frame.style, { maxWidth: 'none', maxHeight: 'none' })
      sheet.setAttribute('aria-busy', String(frame.hasAttribute('src')))
      // On the frame itself: it goes with it.
      frame.onload = () => {
        sheet.setAttribute('aria-busy', 'false')
        Option.map(page_in(), (page) => sizes.observe(page.documentElement))
        placed()
      }
    })
  }

  return {
    draw: (sum, kind) => {
      now.sum = sum
      now.kind = kind
      const window = heat_window(sum)
      const same = Option.exists(now.window, (was) => Option.exists(window, (one) => Math.abs(one.width - was.width) <= SAME_PX))
      if (Option.isSome(window) && !same) laid(window.value)
      placed()
    },
  } satisfies THeatLayer
})

/** {@link start_heat_layer}, for a console without Effect: `destroy` ends it. */
export const heat_layer = (host: HTMLElement, options: THeatLayerOptions = {}): THeatLayer & { readonly destroy: () => void } => {
  const scope = Scope.makeUnsafe()
  return {
    // effect-allow(no-run): the edge: a console without Effect draws a map from its own code, in a Scope its `destroy` closes
    ...start_heat_layer(host, options).pipe(Scope.provide(scope), Effect.runSync),
    // effect-allow(no-run): the same edge
    destroy: () => Effect.runSync(Scope.close(scope, Exit.void)),
  }
}
