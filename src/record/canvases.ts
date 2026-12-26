/**
 * The canvases a product records beside its log (`RecorderOptions.canvas`): which are on the page, by a number
 * each, and where. What is drawn on them is taken by `../canvas/take.ts`, its own chunk, fetched only once
 * one of them is there.
 *
 * The page's own code runs this between its updates, so plain functions; what it holds of the browser's is let
 * go by `stop`.
 */
import * as Arr from 'effect/Array'
import * as Predicate from 'effect/Predicate'

import { late } from '../browser/late'
import type { TTaking, take_canvases } from '../canvas/take'
import type { TSide } from '../domain/log'
import type { TLater, TTab } from '../record-dom/tab'

/** What the canvases are taken with. */
// effect-allow(prefer-schema): the recorder's own functions, handed to its own module
type TCanvases = {
  readonly select: string
  readonly tab: TTab
  /** Is nothing kept now: a private page, or the recording is over. */
  readonly private: () => boolean
  /** The parts whose canvases are never recorded, as one selector; none for an empty one. */
  readonly unnamed: string
  readonly later: TLater
  readonly load: (then: (chunk: { readonly take_canvases: typeof take_canvases }) => void) => void
  // effect-allow(no-unknown): whatever the browser threw, carried to the log and never read
  readonly missed: (cause: unknown) => void
  readonly say: (item: TSide) => void
}

export const canvases = (options: TCanvases): { readonly look: () => void; readonly stop: () => void } => {
  const { select, tab, unnamed, say } = options
  const { document: doc, window: win } = tab
  const numbers = new Map<HTMLCanvasElement, number>()
  /** Told of each canvas found, once what takes them has come: it looks for those already there itself. */
  const none: TTaking['found'] = () => {}
  const state = { count: 0, found: none }

  const may = (canvas: HTMLCanvasElement) =>
    canvas.isConnected && canvas.matches(select) && !options.private() && (unnamed === '' || Predicate.isNull(canvas.closest(unnamed)))
  const number_of = (canvas: HTMLCanvasElement): number | undefined => {
    if (!may(canvas)) return undefined
    const known = numbers.get(canvas)
    if (Predicate.isNotUndefined(known)) return known
    state.count += 1
    numbers.set(canvas, state.count)
    return state.count
  }
  const on_page = (): ReadonlyArray<HTMLCanvasElement> =>
    Arr.filter(Arr.fromIterable(doc.querySelectorAll('canvas')), (canvas) => canvas.matches(select))

  const film = late<{ readonly take_canvases: typeof take_canvases }>(options.load, ({ take_canvases: take }) => {
    const { found, stop } = take({
      select,
      name: number_of,
      say: (id, frame, canvas) => {
        const { left, top, width, height } = canvas.getBoundingClientRect()
        const [x, y] = [Math.round(left + win.scrollX), Math.round(top + win.scrollY)]
        say({ _tag: 'Canvas', at: tab.now(), id, x, y, width: Math.round(width), height: Math.round(height), ...frame })
      },
      seen: () => true,
      later: options.later,
      missed: options.missed,
    })
    state.found = found
    return stop
  })

  return {
    /** The page may have changed: a canvas that left is said, one that came is taken. */
    look: () => {
      if (select === '' || film.stopped() || options.private()) return
      Arr.forEach(Arr.fromIterable(numbers), ([canvas, id]) => {
        if (canvas.isConnected) return
        numbers.delete(canvas)
        say({ _tag: 'CanvasGone', at: tab.now(), id })
      })
      const here = on_page()
      if (here.length === 0) return
      film.ask()
      Arr.forEach(here, (canvas) => {
        if (!numbers.has(canvas)) state.found(canvas)
      })
    },
    stop: film.stop,
  }
}
