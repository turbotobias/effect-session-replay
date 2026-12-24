/** Made-up visits whose heatmap is known, said in each of the three formats: what the heatmap's tests and its measuring share. */
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'

import { DOM_EVENT, DOM_INTERACTION, DOM_POINTER, DOM_SOURCE, PAGE_TAG, STORY_TAG, type TDomEvent } from '../src/domain/dom'
import type { TSide } from '../src/domain/log'
import type { TMarkEvent } from '../src/marks/format'

/** What a made-up visitor does, `at` ms in. */
export type TDid =
  | { readonly did: 'open'; readonly at: number; readonly path: string; readonly w: number; readonly h: number; readonly page: number }
  | { readonly did: 'scroll'; readonly at: number; readonly y: number }
  | { readonly did: 'tap'; readonly at: number; readonly x: number; readonly y: number; readonly on?: string }
  | { readonly did: 'rage' | 'dead'; readonly at: number; readonly x: number; readonly y: number; readonly on?: string }

/** The controls a made-up page has, by their words: each a button, its id its place in this list and ten. */
export const CONTROLS = ['Buy', 'Menu', 'Send'] as const
const id_of = (words: string | undefined): number => {
  const at = Arr.findFirstIndex(CONTROLS, (each) => each === words)
  return Option.match(at, { onNone: () => 3, onSome: (place) => 10 + place })
}

/** The visit as the marks recorder keeps it: rage is its clicks' own. */
export const as_marks = (did: ReadonlyArray<TDid>): ReadonlyArray<TMarkEvent> => [
  { k: 'start', t: 0, format: 'tt1' },
  ...Arr.flatMap(did, (one): ReadonlyArray<TMarkEvent> => {
    const t = one.at
    switch (one.did) {
      case 'open':
        return [{ k: 'page', t, path: one.path, title: '', w: one.w, h: one.h, dh: one.page }]
      case 'scroll':
        return [{ k: 'scroll', t, x: 0, y: one.y }]
      case 'tap':
        return [{ k: 'click', t, x: one.x, y: one.y, tag: 'button', text: one.on ?? '' }]
      case 'dead':
        return [{ k: 'dead', t, x: one.x, y: one.y, tag: 'button', text: one.on ?? '' }]
      case 'rage':
        return []
    }
  }),
]

/** As Effect UI's recorder samples it: no words, as the log's page may show what its Model keeps to itself. */
export const as_side = (did: ReadonlyArray<TDid>): ReadonlyArray<TSide> => {
  const now = { page: 0 }
  return Arr.flatMap(did, (one): ReadonlyArray<TSide> => {
    const at = one.at
    switch (one.did) {
      case 'open':
        now.page = one.page
        return [
          { _tag: 'Page', at, path: one.path },
          { _tag: 'Viewport', at, width: one.w, height: one.h },
          { _tag: 'Scroll', at, x: 0, y: 0, height: one.page },
        ]
      case 'scroll':
        return [{ _tag: 'Scroll', at, x: 0, y: one.y, height: now.page }]
      case 'tap':
        return [
          { _tag: 'Press', at, x: one.x, y: one.y },
          { _tag: 'Tap', at, x: one.x, y: one.y, height: now.page, fixed: false },
        ]
      case 'rage':
        return [{ _tag: 'Story', at, mark: { k: 'rage', at, x: one.x, y: one.y } }]
      case 'dead':
        return [{ _tag: 'Story', at, mark: { k: 'dead', at, x: one.x, y: one.y, tag: 'button', text: '' } }]
    }
  })
}

const picture = (at: number): TDomEvent => ({
  type: DOM_EVENT.FullSnapshot,
  timestamp: at,
  data: {
    node: {
      type: 0,
      id: 1,
      childNodes: [
        {
          type: 2,
          id: 2,
          tagName: 'html',
          attributes: {},
          childNodes: [
            {
              type: 2,
              id: 3,
              tagName: 'body',
              attributes: {},
              childNodes: Arr.map(CONTROLS, (words, index) => ({
                type: 2,
                id: 10 + index,
                tagName: 'button',
                attributes: {},
                childNodes: [{ type: 3, id: 20 + index, textContent: ` ${words}\n ` }],
              })),
            },
          ],
        },
      ],
    },
    initialOffset: { left: 0, top: 0 },
  },
})

/** As the DOM recorder keeps it: a picture a page, the page named as the product does. */
export const as_dom = (did: ReadonlyArray<TDid>): ReadonlyArray<TDomEvent> => {
  const now = { page: 0 }
  const change = (at: number, data: object): TDomEvent => ({ type: DOM_EVENT.IncrementalSnapshot, timestamp: at, data })
  return Arr.flatMap(did, (one): ReadonlyArray<TDomEvent> => {
    const at = one.at
    switch (one.did) {
      case 'open':
        now.page = one.page
        return [
          { type: DOM_EVENT.Custom, timestamp: at, data: { tag: PAGE_TAG, payload: { path: one.path } } },
          { type: DOM_EVENT.Meta, timestamp: at, data: { href: `https://shop.test${one.path}?from=ad`, width: one.w, height: one.h, page: one.page } },
          picture(at),
        ]
      case 'scroll':
        return [change(at, { source: DOM_SOURCE.Scroll, id: 1, x: 0, y: one.y, page: now.page })]
      case 'tap':
        return [
          change(at, {
            source: DOM_SOURCE.MouseInteraction,
            type: DOM_INTERACTION.Click,
            id: id_of(one.on),
            x: one.x,
            y: one.y,
            pointerType: DOM_POINTER.Touch,
          }),
        ]
      case 'rage':
        return [{ type: DOM_EVENT.Custom, timestamp: at, data: { tag: STORY_TAG, payload: { k: 'rage', at, x: one.x, y: one.y } } }]
      case 'dead':
        return [
          { type: DOM_EVENT.Custom, timestamp: at, data: { tag: STORY_TAG, payload: { k: 'dead', at, x: one.x, y: one.y, tag: 'button', text: one.on ?? '' } } },
        ]
    }
  })
}
