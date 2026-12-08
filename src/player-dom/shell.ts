/**
 * The phone a visit on a phone is drawn in (v0.8.3; owner, Keawloon, 2026-12-09: "include the
 * shell of an iPhone … it's okay that you crop the top and bottom … We don't want to take any
 * vertical space, but we do want to utilize a bit more of the width … iPhone 18 Pro … in the
 * core"). Its sides stand beside the visitor's page, in the width a player leaves either side of
 * a tall page; above and below, it runs on past the page, and is cut where the player's box ends.
 *
 * Drawn at the page's own scale, in the player's wrapper: a product's transform moves and scales
 * it with the page. Its sizes are an iPhone's in points over a screen 402 wide, scaled to the
 * visitor's window: the screen 874 tall, its corners 62, a black edge of 6 inside a metal band of
 * 8, the buttons on its sides where they are.
 *
 * Plain DOM, no Effect and no Schema: a console that only draws carries none.
 */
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

/** A window drawn without a phone: no phone's. */
export const NO_SHELL: TPlayerSize = { width: 0, height: 0 }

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

/** The phone, built once; drawn to a window's size by {@link shell_draw}. */
export const shell_of = (host: Document): TShell => {
  const root = host.createElement('div')
  root.className = 'replayer-shell'
  root.setAttribute('aria-hidden', 'true')
  Object.assign(root.style, { position: 'absolute', pointerEvents: 'none', display: 'none', boxSizing: 'border-box' })
  const screen = host.createElement('div')
  screen.className = 'replayer-shell-screen'
  Object.assign(screen.style, { position: 'absolute', background: '#050505' })
  root.appendChild(screen)
  const buttons = BUTTONS.map((button) => {
    const knob = host.createElement('div')
    knob.className = `replayer-shell-button replayer-shell-${button.side}`
    Object.assign(knob.style, { position: 'absolute', background: 'linear-gradient(90deg, #9a958d, #cfcac2)' })
    root.appendChild(knob)
    return { ...button, knob }
  })
  return { root, screen, buttons }
}

/** The phone round a window of this size, or none where the window is not a phone's. */
export const shell_draw = ({ root: shell, screen, buttons }: TShell, size: TPlayerSize): void => {
  if (!is_phone(size)) {
    shell.style.display = 'none'
    return
  }
  const unit = size.width / SCREEN.width
  const edge = EDGE * unit
  const band = BAND * unit
  const side = edge + band
  // A browser's window is the screen less its bars: the screen runs on above and below it.
  const tall = Math.max(size.height, SCREEN.height * unit)
  const top = (size.height - tall) / 2 - side
  const corner = SCREEN.corner * unit
  Object.assign(shell.style, {
    display: 'block',
    left: `${-side}px`,
    top: `${top}px`,
    width: `${size.width + side * 2}px`,
    height: `${tall + side * 2}px`,
    borderRadius: `${corner + side}px`,
    background: 'linear-gradient(90deg, #8f8a83 0%, #d8d4cd 2.5%, #b4afa7 6%, #c9c4bc 50%, #b4afa7 94%, #d8d4cd 97.5%, #8f8a83 100%)',
    boxShadow: `0 ${4 * unit}px ${24 * unit}px rgba(0,0,0,.18)`,
  })
  Object.assign(screen.style, {
    left: `${band}px`,
    top: `${band}px`,
    right: `${band}px`,
    bottom: `${band}px`,
    borderRadius: `${corner + edge}px`,
  })
  buttons.forEach(({ knob, side: on, top: from, long }) =>
    Object.assign(knob.style, {
      top: `${from * unit}px`,
      height: `${long * unit}px`,
      width: `${2.5 * unit}px`,
      borderRadius: `${1.5 * unit}px`,
      ...(on === 'left' ? { left: `${-2 * unit}px`, right: '' } : { right: `${-2 * unit}px`, left: '' }),
    }),
  )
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
