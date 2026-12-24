/** A visit kept as marks (`tt1`, `../marks/format.ts`), as a heatmap reads it. */
import * as Arr from 'effect/Array'

import type { TMarkEvent } from '../marks/format'
import { heat_parts } from './follow'
import type { THeatDoing, THeatPart } from './shape'

/** Words a mark says, when it says any. */
const named = (text: string) => (text === '' ? {} : { name: text })

const doing_of = (event: TMarkEvent): ReadonlyArray<THeatDoing> => {
  const at = event.t
  switch (event.k) {
    case 'page':
      return [{ k: 'page', at, path: event.path, w: event.w, h: event.h, page: event.dh }]
    case 'resize':
      return [{ k: 'view', at, w: event.w, h: event.h, page: event.dh }]
    case 'scroll':
      return [{ k: 'scroll', at, x: event.x, y: event.y }]
    case 'depth':
      return [{ k: 'depth', at, path: event.path, pct: event.pct }]
    case 'click':
      return [{ k: 'tap', at, x: event.x, y: event.y, ...named(event.text), drawn: event.tag === 'canvas' }]
    case 'dead':
      return [{ k: 'dead', at, x: event.x, y: event.y, ...named(event.text) }]
    case 'start':
    case 'move':
    case 'touch':
    case 'key':
    case 'hidden':
    case 'visible':
    case 'link':
    case 'chat':
    case 'wrote':
    case 'copy':
    case 'error':
    case 'request':
    case 'load':
    case 'step':
      return []
  }
}

/**
 * A visit's events in time's order (`marks_visit_of`), as its parts of its pages' heatmaps. Rage is its clicks' own, as
 * its player counts it.
 */
export const heat_of_marks = (events: ReadonlyArray<TMarkEvent>): ReadonlyArray<THeatPart> => heat_parts(Arr.flatMap(events, doing_of), 'bursts')
