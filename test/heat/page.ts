/** What `heat-page.test.ts` opens in Chromium: a shop recorded by `record()`, and a console: the viewer, or a map alone. */
import * as Option from 'effect/Option'

import { record } from '../../src/browser'
import { heat_layer, heat_page, type THeatKind, type THeatSpot, type THeatSum } from '../../src/heat'
import { viewer } from '../../src/viewer'

const map_of = (address: string | null, sum: THeatSum, kind: THeatKind) => {
  const layer = heat_layer(document.body, {
    label: 'Map',
    words: ({ taps, rage, dead, seen, name }: THeatSpot) => `${taps} ${rage} ${dead} ${Math.round(seen * 100)}% ${Option.getOrElse(name, () => '')}`,
    ...(address === null ? {} : { beneath: heat_page(address) }),
  })
  layer.draw(sum, kind)
  Object.assign(globalThis, { heat_map: layer })
}

/** The page's own way in, called by the test. */
export const heat_way = { record: () => record({ endpoint: '/api' }), viewer: () => viewer(document.body, { endpoint: '/api', link: false }), map_of }
Object.assign(globalThis, { heat_way })
