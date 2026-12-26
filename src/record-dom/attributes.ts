/** What an attribute holds, by its name alone: what is done with it before it is sent (`./watch`), and whether it tells something (`./apart`). */

// effect-allow-file(no-nullish-compare): asked per attribute of a visitor's page, with no Effect (docs/effect-rules.md, hot paths)

/** Attributes whose value is an address, made whole so the visit's page needs none of the page's own. */
const ADDRESS = new Set(['src', 'href', 'action', 'poster', 'background', 'formaction', 'cite', 'data', 'xlink:href'])
/** Attributes that hold words a person may read: masked as the page's words are. */
const WORDY = new Set([
  'alt',
  'title',
  'placeholder',
  'label',
  'summary',
  'abbr',
  'content',
  'aria-label',
  'aria-description',
  'aria-valuetext',
  'aria-placeholder',
  'aria-roledescription',
])

export type TAttributeKind = 'plain' | 'words' | 'address' | 'style' | 'srcset' | 'value' | 'selected' | 'dropped'
const kind_said = (name: string): TAttributeKind => {
  if (name.startsWith('on')) return 'dropped'
  if (name === 'srcset' || name === 'style' || name === 'value' || name === 'selected') return name
  if (ADDRESS.has(name)) return 'address'
  return WORDY.has(name) || name.startsWith('data-') || name.startsWith('aria-') ? 'words' : 'plain'
}
const kinds = new Map<string, TAttributeKind>()
/** Asked once a name. */
export const attribute_kind = (name: string): TAttributeKind => {
  const had = kinds.get(name)
  if (had !== undefined) return had
  const kind = kind_said(name)
  // A page that makes names up: the list starts again.
  if (kinds.size > 1_000) kinds.clear()
  kinds.set(name, kind)
  return kind
}
