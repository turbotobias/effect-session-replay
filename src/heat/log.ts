/**
 * A visit kept as Effect UI's message log (`../domain/log.ts`), as a heatmap reads it: what was sampled beside the
 * log, never the log itself.
 *
 * A visit recorded since v0.14.0 says each tap (`Tap`) and the page's height. One from before says only where a
 * pointer pressed (`Press`), a finger's swipe among them: a press the page scrolled after is taken for a swipe, unless
 * the visit had a mouse, whose press never scrolls.
 */
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Order from 'effect/Order'
import * as Predicate from 'effect/Predicate'

import type { TSide } from '../domain/log'
import { heat_parts } from './follow'
import type { THeatDoing, THeatPart } from './shape'

/** A finger that scrolls has moved the page by this long after it touched. */
const SWIPE_MS = 700

const by_time = /* @__PURE__ */ Order.mapInput(Order.Number, (item: TSide) => item.at)

/** Was this press a swipe: is the next thing the page did a scroll, soon after? */
const swiped = (after: ReadonlyArray<TSide>, at: number): boolean =>
  Option.exists(
    Arr.findFirst(after, (item) => item._tag === 'Scroll' || item._tag === 'Page' || item._tag === 'Press'),
    (item) => item._tag === 'Scroll' && item.at - at <= SWIPE_MS,
  )

const height = (page: number | undefined) => (Predicate.isUndefined(page) ? {} : { page })

/** A visit's samples (`visit_log_of(chunks).side`), as its parts of its pages' heatmaps. */
export const heat_of_log = (side: ReadonlyArray<TSide>): ReadonlyArray<THeatPart> => {
  const samples = Arr.sort(side, by_time)
  const says_taps = Arr.some(samples, (item) => item._tag === 'Tap' || (item._tag === 'Scroll' && Predicate.isNotUndefined(item.height)))
  const has_mouse = Arr.some(samples, (item) => item._tag === 'Pointer')
  return heat_parts(
    Arr.flatMap(samples, (item, index): ReadonlyArray<THeatDoing> => {
      const at = item.at
      switch (item._tag) {
        case 'Page':
          return [{ k: 'page', at, path: item.path }]
        case 'Viewport':
          return [{ k: 'view', at, w: item.width, h: item.height }]
        case 'Scroll':
          return [{ k: 'scroll', at, x: item.x, y: item.y, ...height(item.height) }]
        case 'Tap':
          return [{ k: 'tap', at, x: item.x, y: item.y, ...height(item.height), fixed: item.fixed === true }]
        case 'Press':
          return says_taps || (!has_mouse && swiped(samples.slice(index + 1), at)) ? [] : [{ k: 'tap', at, x: item.x, y: item.y }]
        case 'Story':
          return item.mark.k === 'rage'
            ? [{ k: 'rage', at: item.mark.at, x: item.mark.x, y: item.mark.y }]
            : item.mark.k === 'dead'
              ? [{ k: 'dead', at: item.mark.at, x: item.mark.x, y: item.mark.y, ...(item.mark.text === '' ? {} : { name: item.mark.text }) }]
              : []
        case 'Pointer':
        case 'Visibility':
        case 'Canvas':
        case 'CanvasGone':
          return []
      }
    }),
    'said',
  )
}
