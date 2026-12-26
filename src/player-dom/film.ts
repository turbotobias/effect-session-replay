/**
 * A canvas of a visit's page, drawn in the player's frame. That frame runs no script, and in such a page a
 * browser draws no `<canvas>`: it shows the words inside it, at their size. So each is given a picture as its
 * CSS `content`, which a browser draws in its place, with the size, the edges and the styles the canvas had:
 * an empty one as large as the canvas was, then what was drawn on it (`../canvas/screen.ts`).
 */
// effect-allow-file(no-let, no-nullish-compare, no-promise): the player's work per frame of a film (docs/effect-rules.md, "Hot paths")
import { screen, type TCause, type TFilm, type TScreenOptions } from '../canvas/screen'
import type { TCanvasKey } from '../domain/canvas'
import { start } from '../host'
import { Showing, type Event } from './film.written'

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
  /** Where the picture shown now is; and why the last that could not be shown was not. */
  let address: string | null = null
  let why: TCause
  const broke = (cause: TCause): Event => {
    why = cause
    return { _tag: 'Broke' }
  }
  /** A picture at an address of its own, once the page has it ready. */
  const ready = (picture: OffscreenCanvas, { width, alpha }: TCanvasKey): Promise<Event> => {
    const scale = picture.width / width
    return picture
      .convertToBlob(alpha === true ? { type: 'image/webp', quality: 0.9 } : { type: 'image/jpeg', quality: 0.92 })
      .then((blob) => {
        const image = page.createElement('img')
        const made = URL.createObjectURL(blob)
        image.src = made
        return image.decode().then(
          (): Event => ({ _tag: 'Ready', address: made, scale }),
          (cause) => {
            URL.revokeObjectURL(made)
            return broke(cause)
          },
        )
      })
      .catch(broke)
  }
  /** Makes what was drawn last. */
  let make = () => {}

  const making = start(Showing, {
    start: { _tag: 'Idle' },
    tell: (command) => {
      switch (command._tag) {
        case 'Make':
          return make()
        case 'Show':
          // Drawn at the canvas's own size, not the film's.
          shown(`image-set(url("${command.address}") ${command.scale}x)`)
          if (address !== null) URL.revokeObjectURL(address)
          address = command.address
          return
        case 'Drop':
          return URL.revokeObjectURL(command.address)
        case 'Say':
          return failed(why)
        case 'End':
          one.close()
          if (address !== null) URL.revokeObjectURL(address)
      }
    },
  })
  const one = screen({
    failed,
    draw: (picture, key) => {
      make = () => void ready(picture, key).then(making.send)
      making.send({ _tag: 'Drew' })
    },
  })
  return { show: one.show, close: () => void making.send({ _tag: 'Close' }) }
}
