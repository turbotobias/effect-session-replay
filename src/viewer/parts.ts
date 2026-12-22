/** What the viewer draws, in plain DOM: a visit's row in the list, a moment of its story, and the words and times on them. */
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Record from 'effect/Record'
import * as Str from 'effect/String'

import type { TReplay } from '../domain/shape'
import { story_said, type TStoryMoment } from '../story'

/** An element with its attributes and its children. */
export const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Readonly<Record<string, string>> = {},
  ...children: ReadonlyArray<Node | string>
): HTMLElementTagNameMap[K] => {
  const made = document.createElement(tag)
  Arr.forEach(Record.toEntries(props), ([name, value]) => made.setAttribute(name, value))
  // Not `append`: beside Cloudflare's types, whose `Element` is another, it takes no node (tsconfig.product.json).
  Arr.forEach(children, (child) => made.appendChild(Predicate.isString(child) ? document.createTextNode(child) : child))
  return made
}

/** A few words where a visit or the list would be. */
export const blank = (place: Element, said: string) => place.replaceChildren(el('div', { class: 'empty' }, said))

/** A length of time as a clock says it: `1:05`, `1:02:05`. */
export const clock = (ms: number): string => {
  const seconds = Math.max(0, Math.round(ms / 1000))
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60]
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

/** When a visit began, as a person says it, `now` being the Clock's: `5 min ago`, `yesterday`. */
const ago = (at: number, now: number): string => {
  const said = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' })
  const minutes = Math.round((at - now) / 60_000)
  if (Math.abs(minutes) < 60) return said.format(minutes, 'minute')
  const hours = Math.round(minutes / 60)
  return Math.abs(hours) < 24 ? said.format(hours, 'hour') : said.format(Math.round(hours / 24), 'day')
}

/** What went wrong in a visit, counted on its row: `2 errors`, `1 failed`. */
const troubles = ({ story }: TReplay): ReadonlyArray<string> =>
  Option.match(Option.fromUndefinedOr(story), {
    onNone: () => [],
    onSome: ({ errors, failed, rage, dead }) => {
      const some = (count: number, one: string, more: string) => (count > 0 ? [`${count} ${count > 1 ? more : one}`] : [])
      return [
        ...some(errors, 'error', 'errors'),
        ...some(failed, 'failed', 'failed'),
        ...some(rage, 'rage tap', 'rage taps'),
        ...some(dead, 'dead tap', 'dead taps'),
      ]
    },
  })

/** A visit's row in the list: `data-name` its name, `data-find` the words it is found by. */
export const row_of = (replay: TReplay, now: number): HTMLElement => {
  const first = replay.pages[0] ?? '/'
  const pages = replay.pages.length > 1 ? `${first} +${replay.opened - 1}` : first
  const tags = Arr.map(Record.toEntries(replay.tags ?? {}), ([name, value]) => `${name}: ${value}`)
  const found_by = Str.toLowerCase(Arr.join([...tags, ...replay.pages, replay.device, replay.browser], ' '))
  return el(
    'button',
    { class: 'row', type: 'button', role: 'listitem', 'data-name': replay.name, 'data-find': found_by },
    el('div', { class: 'when' }, `${ago(replay.started, now)} · ${clock(replay.last - replay.started)}`),
    el('div', { class: 'meta' }, `${pages} · ${replay.device} · ${replay.browser}`),
    ...(tags.length > 0 ? [el('div', { class: 'meta' }, Arr.join(tags, ' · '))] : []),
    ...Arr.map(troubles(replay), (said) => el('div', { class: 'bad' }, said)),
  )
}

/** A moment of the visit's story, on its line `total` ms long, and in words under it: `data-at` when it was. */
export const dot_of = ({ at, problem }: TStoryMoment, total: number): HTMLElement =>
  el('span', { class: problem ? 'dot problem' : 'dot', style: `left:${total === 0 ? 0 : (at / total) * 100}%` })
export const moment_of = ({ at, mark, problem }: TStoryMoment): HTMLElement =>
  el(
    'button',
    { class: problem ? 'moment problem' : 'moment', type: 'button', 'data-at': String(at) },
    el('span', { class: 'at' }, clock(at)),
    el('span', { class: 'what' }, story_said(mark)),
  )
