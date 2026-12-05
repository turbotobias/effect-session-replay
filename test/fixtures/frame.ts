/**
 * A visit as recorders before v0.3.3 sent one (rrweb's events, written by hand): a page with a
 * blank frame, left out (`rr-block`, its size alone), and then the frame's own page, which rrweb
 * records once a same-origin frame has loaded (`isAttachIframe`), and changes inside it after.
 * Keawloon's every visit held one (2026-12-06); drawn into the panel a player puts in the frame's
 * place, that page took the whole replayed page with it: white. Invented; nothing in it is a
 * reader's.
 */
import type { TDomEvent } from '../../src/domain/dom'

const T = 1_800_000_000_000

const element = (id: number, tagName: string, attributes: Record<string, string> = {}, childNodes: ReadonlyArray<unknown> = []) => ({
  type: 2,
  id,
  tagName,
  attributes,
  childNodes,
})
const text = (id: number, textContent: string) => ({ type: 3, id, textContent })

/** Node ids: the page's, then the frame's own page (20…). */
export const FRAME = { h1: 6, frame: 8, panel: 9, frame_document: 20, frame_body: 23 } as const

export const FRAME_VISIT: ReadonlyArray<TDomEvent> = [
  { type: 4, timestamp: T, data: { href: 'https://sample.test/', width: 390, height: 844 } },
  {
    type: 2,
    timestamp: T + 1,
    data: {
      initialOffset: { top: 0, left: 0 },
      node: {
        type: 0,
        id: 1,
        childNodes: [
          { type: 1, id: 2, name: 'html', publicId: '', systemId: '' },
          element(3, 'html', {}, [
            element(4, 'head'),
            element(5, 'body', {}, [
              element(FRAME.h1, 'h1', {}, [text(7, 'Hello')]),
              element(FRAME.frame, 'iframe', { class: 'rr-block', rr_width: '0px', rr_height: '0px' }),
              element(FRAME.panel, 'section', { class: 'chat', rr_width: '300px', rr_height: '200px' }),
            ]),
          ]),
        ],
      },
    },
  },
  // The frame's page, attached to the frame 57 ms in.
  {
    type: 3,
    timestamp: T + 57,
    data: {
      source: 0,
      isAttachIframe: true,
      texts: [],
      attributes: [],
      removes: [],
      adds: [
        {
          parentId: FRAME.frame,
          nextId: null,
          node: { type: 0, id: FRAME.frame_document, childNodes: [element(21, 'html', {}, [element(22, 'head'), element(FRAME.frame_body, 'body')])] },
        },
      ],
    },
  },
  // A change inside the frame's page, and one on the page beside it.
  {
    type: 3,
    timestamp: T + 300,
    data: {
      source: 0,
      texts: [],
      attributes: [{ id: FRAME.frame_body, attributes: { class: 'inside' } }],
      removes: [],
      // As rrweb sends an addition: each node on its own, its children after it.
      adds: [
        { parentId: FRAME.frame_body, nextId: null, node: element(24, 'p') },
        { parentId: 24, nextId: null, node: text(25, 'inside the frame') },
        { parentId: 5, nextId: null, node: element(26, 'p') },
        { parentId: 26, nextId: null, node: text(27, 'Beside it') },
      ],
    },
  },
  { type: 3, timestamp: T + 400, data: { source: 2, type: 2, id: 24, x: 4, y: 4 } },
  { type: 3, timestamp: T + 500, data: { source: 0, texts: [], removes: [], adds: [], attributes: [{ id: FRAME.panel, attributes: { class: 'chat open' } }] } },
  { type: 3, timestamp: T + 2_000, data: { source: 2, type: 2, id: FRAME.h1, x: 40, y: 80 } },
]
