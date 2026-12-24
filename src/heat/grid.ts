/**
 * How thick the taps lie: a page as a grid of small cells, each tap a soft round blot over the cells about it. Numbers
 * alone, no canvas: `./layer.ts` colours them.
 */
import * as Arr from 'effect/Array'

/** How many cells a blot reaches from its middle: enough that no step shows once the grid is drawn smooth. */
const REACH = 5

/** A grid over a page, or over a window. */
// effect-allow(prefer-schema): numbers made and drawn in one go, never kept nor decoded
export type THeatGrid = {
  /** A cell's side, in the page's pixels. */
  readonly cell: number
  readonly cols: number
  readonly rows: number
  /** Row by row, how thick the taps lie in each cell: 1 in the middle of one alone. */
  readonly heat: Float32Array
  /** The thickest. */
  readonly most: number
}

/** One blot's cells: how far from its middle, and how thick there. */
const BLOT = /* @__PURE__ */ Arr.flatMap(/* @__PURE__ */ Arr.range(-REACH, REACH), (dy) =>
  Arr.flatMap(Arr.range(-REACH, REACH), (dx) => {
    const left = 1 - (dx * dx + dy * dy) / (REACH * REACH)
    return left > 0 ? [{ dx, dy, thick: left * left }] : []
  }),
)

/** Taps on a page that large, each a blot of `radius` pixels. */
export const heat_grid = (
  places: ReadonlyArray<{ readonly x: number; readonly y: number }>,
  size: { readonly width: number; readonly height: number },
  radius: number,
): THeatGrid => {
  const cell = Math.max(radius, 1) / REACH
  const cols = Math.max(1, Math.ceil(size.width / cell))
  const rows = Math.max(1, Math.ceil(size.height / cell))
  const heat = new Float32Array(cols * rows)
  // Written in place: a page is some hundred thousand cells, and each tap a hundred of them.
  const thickest = { most: 0 }
  Arr.forEach(places, ({ x, y }) => {
    const [col, row] = [Math.min(cols - 1, Math.floor(x / cell)), Math.min(rows - 1, Math.floor(y / cell))]
    Arr.forEach(BLOT, ({ dx, dy, thick }) => {
      if (col + dx < 0 || col + dx >= cols || row + dy < 0 || row + dy >= rows) return
      const at = (row + dy) * cols + col + dx
      const now = (heat[at] ?? 0) + thick
      heat[at] = now
      thickest.most = Math.max(thickest.most, now)
    })
  })
  return { cell, cols, rows, heat, most: thickest.most }
}
