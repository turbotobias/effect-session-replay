/**
 * A visit kept in the DOM format (`../domain/dom.ts`), as a heatmap reads it: the core's own recording, and rrweb's
 * from before v0.6.0.
 *
 * A tap says only which node it was on, so its words are read off the picture as it was then, once there is a tap to
 * name: as the marks recorder reads them off a page (`spaced_text`), what the tab masked still masked, and none for a
 * field, a part left out, or words that are stars.
 *
 * A visit recorded since v0.14.0 says the page's height, and names its pages as the product does (`PAGE_TAG`), the
 * ones a script turned to as well. One from before has its pictures' addresses, and no height.
 */
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'

import {
  DOM_CLICK,
  DOM_EVENT,
  DOM_NODE,
  DOM_SOURCE,
  PAGE_TAG,
  STORY_TAG,
  data_field,
  is_left_out,
  type TDomEvent,
} from '../domain/dom'
import { field, list, number, text_of, type TFields, type TWire } from '../player-dom/wire'
import { words_kept } from '../story/mark'
import { mark_of } from '../story/read'
import { heat_parts, heat_path } from './follow'
import type { THeatDoing, THeatPart } from './shape'

/** What a tap names: the control it was on, as the marks recorder's `closest` finds it. */
const CONTROLS = new Set(['a', 'button', 'label', 'summary'])
/** What names nothing: a field, which is theirs. */
const FIELDS = new Set(['input', 'textarea', 'select', 'option', 'script', 'style', 'noscript'])

/** A node of the picture, as far as a name asks. */
// effect-allow(prefer-schema): kept while one visit is followed, and gone with it: never handed on nor decoded
type TNamed = { readonly tag: string; readonly label: string; readonly control: boolean; readonly silent: boolean; text: string; up: TWire; kids: Array<TWire> }

/** How many characters of a control's words are read, at most. */
const WORDS_WALKED = 200

/**
 * The picture's nodes by their ids, as far as naming a tap needs them. Native and written in place, and only up to the
 * last tap: a visit without one builds nothing.
 */
const naming = () => {
  const nodes = new Map<TWire, TNamed>()
  const waiting: Array<TDomEvent> = []

  const learn = (node: TWire, up: TWire): void => {
    const kids = list(node, 'childNodes')
    const type = field(node, 'type')
    const attributes = field(node, 'attributes')
    const tag = text_of(field(node, 'tagName'))
    nodes.set(field(node, 'id'), {
      tag,
      label: text_of(field(attributes, 'aria-label')),
      control: CONTROLS.has(tag) || field(attributes, 'role') === 'button',
      silent: FIELDS.has(tag) || is_left_out(node) || Predicate.isNotUndefined(field(attributes, 'contenteditable')),
      text: type === DOM_NODE.Text ? text_of(field(node, 'textContent')) : '',
      up,
      kids: Arr.map(kids, (kid) => field(kid, 'id')),
    })
    Arr.forEach(kids, (kid) => learn(kid, field(node, 'id')))
  }
  const placed = (add: TFields): void => {
    const id = field(add['node'], 'id')
    const parent = nodes.get(add['parentId'])
    learn(add['node'], add['parentId'])
    if (Predicate.isUndefined(parent)) return
    const before = parent.kids.indexOf(add['nextId'])
    parent.kids = Arr.filter(parent.kids, (kid) => kid !== id)
    parent.kids.splice(before < 0 ? parent.kids.length : before, 0, id)
  }
  const drawn = (event: TDomEvent): void => {
    if (event.type === DOM_EVENT.FullSnapshot) {
      nodes.clear()
      return learn(data_field(event, 'node'), undefined)
    }
    Arr.forEach(list(event.data, 'removes'), (gone) => {
      const parent = nodes.get(gone['parentId'])
      if (Predicate.isNotUndefined(parent)) parent.kids = Arr.filter(parent.kids, (kid) => kid !== gone['id'])
    })
    Arr.forEach(list(event.data, 'adds'), placed)
    Arr.forEach(list(event.data, 'texts'), (said) => {
      const node = nodes.get(said['id'])
      if (Predicate.isNotUndefined(node)) node.text = text_of(said['value'])
    })
  }

  /** The words in a node, each element's apart. */
  const spaced = (id: TWire, room: number): string => {
    const node = nodes.get(id)
    if (Predicate.isUndefined(node) || node.silent || room <= 0) return ''
    return Arr.reduce(node.kids, node.text, (said, kid) =>
      said.length >= room ? said : `${said}${nodes.get(kid)?.tag === '' ? spaced(kid, room - said.length) : ` ${spaced(kid, room - said.length)} `}`,
    )
  }
  /** A node, and all that holds it. */
  const held = (id: TWire): ReadonlyArray<TNamed & { readonly id: TWire }> => {
    const node = nodes.get(id)
    return Predicate.isUndefined(node) ? [] : [{ ...node, id }, ...held(node.up)]
  }

  return {
    /** The picture, or a change to it: kept until a tap asks. */
    changed: (event: TDomEvent): void => {
      if (event.type === DOM_EVENT.FullSnapshot) waiting.length = 0
      waiting.push(event)
    },
    /** What a tap on a node was on, in a few words; and whether that draws its own answer. */
    of: (id: TWire): { readonly name: Option.Option<string>; readonly drawn: boolean } => {
      Arr.forEach(waiting, drawn)
      waiting.length = 0
      const holders = held(id)
      const on = Option.orElse(
        Arr.findFirst(holders, (node) => node.control),
        () => Arr.head(holders),
      )
      const name = Option.map(on, (node) => words_kept(node.label === '' ? spaced(node.id, WORDS_WALKED) : node.label, 60))
      return {
        name: Arr.some(holders, (node) => node.silent) ? Option.none() : Option.filter(name, (words) => words !== '' && !words.includes('**')),
        drawn: Arr.some(holders, (node) => node.tag === 'canvas'),
      }
    },
  }
}

const height = (page: TWire) => Option.match(Option.fromUndefinedOr(number(page)), { onNone: () => ({}), onSome: (said) => ({ page: said }) })
const is_custom = (event: TDomEvent, tag: string): boolean => event.type === DOM_EVENT.Custom && data_field(event, 'tag') === tag

/**
 * The last moment a visit had a page open, in ms from its first event: where a player shows it whole (`pause`), for a
 * map to lie on. None, when the visit never opened it.
 */
export const heat_shown_at = (events: ReadonlyArray<TDomEvent>, path: string): Option.Option<number> => {
  const says_pages = Arr.some(events, (event) => is_custom(event, PAGE_TAG))
  const turns = Arr.flatMap(events, (event) => {
    const turned = says_pages ? is_custom(event, PAGE_TAG) : event.type === DOM_EVENT.Meta
    const said = says_pages ? field(data_field(event, 'payload'), 'path') : data_field(event, 'href')
    return turned ? [{ at: event.timestamp, path: heat_path(text_of(said)) }] : []
  })
  return Option.flatMap(
    Arr.findLastIndex(turns, (turn) => turn.path === path),
    (at) =>
      Option.zipWith(Arr.head(events), Arr.last(events), (first, last) =>
        Option.match(Arr.get(turns, at + 1), { onNone: () => last.timestamp, onSome: (next) => next.at - 1 }) - first.timestamp,
      ),
  )
}

/** A visit's events in time's order (`visit_events`), as its parts of its pages' heatmaps. */
export const heat_of_dom = (events: ReadonlyArray<TDomEvent>): ReadonlyArray<THeatPart> => {
  const names = naming()
  /** The visit names its pages itself: its pictures' addresses are then only where they were drawn. */
  const says_pages = Arr.some(events, (event) => is_custom(event, PAGE_TAG))
  const on: { document: TWire } = { document: undefined }

  const picture = (event: TDomEvent): ReadonlyArray<THeatDoing> => {
    const at = event.timestamp
    const size = { w: number(data_field(event, 'width')) ?? 0, h: number(data_field(event, 'height')) ?? 0, ...height(data_field(event, 'page')) }
    return says_pages ? [{ k: 'view', at, ...size }] : [{ k: 'page', at, path: text_of(data_field(event, 'href')), ...size }]
  }
  const changed = (event: TDomEvent): ReadonlyArray<THeatDoing> => {
    const at = event.timestamp
    const id = data_field(event, 'id')
    const x = number(data_field(event, 'x')) ?? 0
    const y = number(data_field(event, 'y')) ?? 0
    switch (data_field(event, 'source')) {
      case DOM_SOURCE.Mutation:
        names.changed(event)
        return []
      case DOM_SOURCE.ViewportResize:
        return [{ k: 'view', at, w: number(data_field(event, 'width')) ?? 0, h: number(data_field(event, 'height')) ?? 0 }]
      case DOM_SOURCE.Scroll:
        return id === on.document ? [{ k: 'scroll', at, x, y, ...height(data_field(event, 'page')) }] : []
      case DOM_SOURCE.MouseInteraction: {
        if (data_field(event, 'type') !== DOM_CLICK) return []
        const { name, drawn } = names.of(id)
        return [{ k: 'tap', at, x, y, drawn, ...Option.match(name, { onNone: () => ({}), onSome: (said) => ({ name: said }) }) }]
      }
      default:
        return []
    }
  }

  return heat_parts(
    Arr.flatMap(events, (event): ReadonlyArray<THeatDoing> => {
      const at = event.timestamp
      if (event.type === DOM_EVENT.Meta) return picture(event)
      if (event.type === DOM_EVENT.IncrementalSnapshot) return changed(event)
      if (event.type === DOM_EVENT.FullSnapshot) {
        names.changed(event)
        on.document = field(data_field(event, 'node'), 'id')
        const offset = data_field(event, 'initialOffset')
        return [{ k: 'scroll', at, x: number(field(offset, 'left')) ?? 0, y: number(field(offset, 'top')) ?? 0 }]
      }
      if (is_custom(event, PAGE_TAG)) return [{ k: 'page', at, path: text_of(field(data_field(event, 'payload'), 'path')) }]
      if (!is_custom(event, STORY_TAG)) return []
      const mark = mark_of(data_field(event, 'payload'))
      if (Predicate.isUndefined(mark)) return []
      if (mark.k === 'rage') return [{ k: 'rage', at: mark.at, x: mark.x, y: mark.y }]
      return mark.k === 'dead' ? [{ k: 'dead', at: mark.at, x: mark.x, y: mark.y, ...(mark.text === '' ? {} : { name: mark.text }) }] : []
    }),
    'said',
  )
}
