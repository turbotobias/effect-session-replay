/**
 * A canvas of a visit's page, drawn in the player's frame. That frame runs no script, and in such a page a
 * browser draws no `<canvas>`: it shows the words inside it, at their size. So each is given a picture as its
 * CSS `content`, which a browser draws in its place, with the size, the edges and the styles the canvas had:
 * an empty one as large as the canvas was, then what was drawn on it (`../canvas/screen.ts`).
 */
// effect-allow-file(no-let, no-nullish-compare, no-promise): the player's work per frame of a film (docs/effect-rules.md, "Hot paths")
import { screen, type TFilm, type TScreenOptions } from '../canvas/screen'

/** An empty picture as large as a canvas is: its `width` and `height`, or a browser's own 300 by 150. */
export const empty_picture = (width: string | null, height: string | null): string => {
  const side = (said: string | null, other: number) => {
    const pixels = Number.parseInt(said ?? '', 10)
    return pixels >= 0 ? pixels : other
  }
  return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${side(width, 300)}' height='${side(height, 150)}'/%3E")`
}

/** What a drawn canvas shows of its film. */
export type TShowing = { readonly show: (film: TFilm) => void; readonly close: () => void }

/**
 * A film shown in `page`: each picture told to `shown` as CSS once the page has it ready, so one takes the
 * other's place with nothing between. A picture that comes while the last is made ready waits, and only the
 * newest that waits is shown.
 */
export const showing = (page: Document, shown: (content: string) => void, failed: TScreenOptions['failed']): TShowing => {
  let address = ''
  let closed = false
  let busy = false
  let next: (() => Promise<void>) | null = null

  const turn = () => {
    const now = next
    next = null
    busy = now !== null
    if (now !== null) void now().catch((cause) => closed || failed(cause)).then(turn)
  }
  const one = screen({
    failed,
    draw: (picture, { width, alpha }) => {
      next = () => {
        const scale = picture.width / width
        return picture.convertToBlob(alpha === true ? { type: 'image/webp', quality: 0.9 } : { type: 'image/jpeg', quality: 0.92 }).then((blob) => {
          const made = URL.createObjectURL(blob)
          const ready = page.createElement('img')
          ready.src = made
          return ready.decode().then(
            () => {
              if (closed) return URL.revokeObjectURL(made)
              // Drawn at the canvas's own size, not the film's.
              shown(`image-set(url("${made}") ${scale}x)`)
              URL.revokeObjectURL(address)
              address = made
            },
            (cause) => {
              URL.revokeObjectURL(made)
              if (!closed) failed(cause)
            },
          )
        })
      }
      if (!busy) turn()
    },
  })
  return {
    show: one.show,
    close: () => {
      closed = true
      one.close()
      URL.revokeObjectURL(address)
    },
  }
}
