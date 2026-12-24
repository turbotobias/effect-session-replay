/**
 * The phone a visit on a phone is drawn in (v0.8.3). Its sides stand beside the visitor's page, in
 * the width a player leaves either side of a tall page; above and below, it runs on past the page,
 * and is cut where the player's box ends, so it takes none of the height.
 *
 * Drawn at the page's own scale, in the player's wrapper: a product's transform moves and scales
 * it with the page. Its sizes are an iPhone's in points over a screen 402 wide, scaled to the
 * visitor's window: the screen 874 tall, its corners 62, a black edge of 6 inside a metal band of
 * 8, the buttons on its sides where they are.
 */
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'

import type { TPlayerSize } from './play'

/** The phone's screen, in points. */
const SCREEN = { width: 402, height: 874, corner: 62 } as const
/** The black edge round the screen, and the metal band round it, in points. */
const EDGE = 6
const BAND = 8

/** Its buttons: on which side, from the phone's top and how long, in points. */
const BUTTONS: ReadonlyArray<{ readonly side: 'left' | 'right'; readonly top: number; readonly long: number }> = [
  { side: 'left', top: 182, long: 34 }, // the Action button
  { side: 'left', top: 250, long: 62 }, // volume up
  { side: 'left', top: 328, long: 62 }, // volume down
  { side: 'right', top: 268, long: 100 }, // the side button
  { side: 'right', top: 580, long: 56 }, // Camera Control
]

/** The phone's parts, as built: drawn again at every size. */
// effect-allow(prefer-schema): the elements a player built, never data to decode
export type TShell = {
  readonly root: HTMLElement
  readonly screen: HTMLElement
  readonly buttons: ReadonlyArray<{ readonly knob: HTMLElement; readonly side: 'left' | 'right'; readonly top: number; readonly long: number }>
}

/** A visitor's window a phone shows: narrow, and taller than it is wide. */
export const is_phone = (size: TPlayerSize): boolean => size.width > 0 && size.width <= 500 && size.height >= size.width

/** How far the phone stands out beside a page this wide, in the page's own pixels. */
export const shell_side = (size: TPlayerSize): number => (is_phone(size) ? ((EDGE + BAND) * size.width) / SCREEN.width : 0)

/**
 * How round the page's own corners are, in its pixels: a page as tall as the phone's screen, a native app's or an
 * installed one's, fills it to its round corners; a browser's, between its bars, has none.
 */
export const page_corner = (size: TPlayerSize): number => {
  const unit = size.width / SCREEN.width
  return is_phone(size) && size.height >= SCREEN.height * unit * 0.98 ? SCREEN.corner * unit : 0
}

/** The phone, built once; drawn to a window's size by {@link shell_draw}. */
export const shell_of = (host: Document): TShell => {
  const root = host.createElement('div')
  root.className = 'replayer-shell'
  root.setAttribute('aria-hidden', 'true')
  root.style.display = 'none'
  const screen = host.createElement('div')
  screen.className = 'replayer-shell-screen'
  root.appendChild(screen)
  const buttons = Arr.map(BUTTONS, (button) => {
    const knob = host.createElement('div')
    knob.className = `replayer-shell-button replayer-shell-${button.side}`
    root.appendChild(knob)
    return { ...button, knob }
  })
  return { root, screen, buttons }
}

/** The phone round a window of this size; none round a window that is not a phone's, nor round none. */
export const shell_draw = ({ root: shell, screen, buttons }: TShell, window: Option.Option<TPlayerSize>): void => {
  const phone = Option.filter(window, is_phone)
  if (Option.isNone(phone)) {
    shell.style.display = 'none'
    return
  }
  const size = phone.value
  const unit = size.width / SCREEN.width
  const edge = EDGE * unit
  const band = BAND * unit
  const side = edge + band
  // A browser's window is the screen less its bars: the screen runs on above and below it.
  const tall = Math.max(size.height, SCREEN.height * unit)
  const top = (size.height - tall) / 2 - side
  const corner = SCREEN.corner * unit
  shell.style.cssText =
    `position:absolute;box-sizing:border-box;pointer-events:none;left:${-side}px;top:${top}px;width:${size.width + side * 2}px;` +
    `height:${tall + side * 2}px;border-radius:${corner + side}px;box-shadow:0 ${4 * unit}px ${24 * unit}px rgba(0,0,0,.18);` +
    'background:linear-gradient(90deg,#8f8a83 0%,#d8d4cd 2.5%,#b4afa7 6%,#c9c4bc 50%,#b4afa7 94%,#d8d4cd 97.5%,#8f8a83 100%);display:block'
  screen.style.cssText = `position:absolute;inset:${band}px;border-radius:${corner + edge}px;background:#050505`
  Arr.forEach(buttons, ({ knob, side: on, top: from, long }) => {
    knob.style.cssText =
      `position:absolute;${on}:${-2 * unit}px;top:${from * unit}px;width:${2.5 * unit}px;height:${long * unit}px;` +
      `border-radius:${1.5 * unit}px;background:linear-gradient(90deg,#9a958d,#cfcac2)`
  })
}

/**
 * The page as large as fits `box` (the player's own room), in its middle, its phone's sides beside
 * it: what a product's player sets on the wrapper. The phone's top and bottom take no room.
 */
export const fitted = (size: TPlayerSize, box: TPlayerSize, shell: boolean): { readonly scale: number; readonly left: number; readonly top: number } => {
  if (size.width <= 0 || size.height <= 0 || box.width <= 0 || box.height <= 0) return { scale: 1, left: 0, top: 0 }
  const side = shell ? shell_side(size) : 0
  const scale = Math.min(box.width / (size.width + side * 2), box.height / size.height)
  return { scale, left: (box.width - size.width * scale) / 2, top: (box.height - size.height * scale) / 2 }
}
