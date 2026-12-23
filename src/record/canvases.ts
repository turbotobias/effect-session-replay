/**
 * The canvases a product records beside its log (`RecorderOptions.canvas`): which are on the page, by a number
 * each, and where. What is drawn on them is taken by `../canvas/take.ts`, its own chunk, fetched only once
 * one of them is there.
 *
 * The page's own code runs this between its updates, so plain functions; what it holds of the browser's is let
 * go by `stop`.
 */
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'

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
  const state = { asked: false, stopped: false, count: 0, taking: Option.none<TTaking>() }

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

  const start = () => {
    state.asked = true
    options.load(({ take_canvases: take }) => {
      if (state.stopped) return
      state.taking = Option.some(
        take({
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
        }),
      )
    })
  }

  return {
    /** The page may have changed: a canvas that left is said, one that came is taken. */
    look: () => {
      if (select === '' || state.stopped || options.private()) return
      Arr.forEach(Arr.fromIterable(numbers), ([canvas, id]) => {
        if (canvas.isConnected) return
        numbers.delete(canvas)
        say({ _tag: 'CanvasGone', at: tab.now(), id })
      })
      const here = on_page()
      if (here.length === 0) return
      if (!state.asked) return start()
      if (Option.isNone(state.taking)) return
      const { found } = state.taking.value
      Arr.forEach(here, (canvas) => {
        if (!numbers.has(canvas)) found(canvas)
      })
    },
    stop: () => {
      state.stopped = true
      Option.map(state.taking, ({ stop }) => stop())
    },
  }
}
