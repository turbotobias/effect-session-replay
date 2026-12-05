/**
 * The stage the README's films are shot on (`../film.mjs`): the visit (`./visit.ts`) on the left,
 * its replay on the right a moment behind, drawn by rrweb's `Replayer` through the core's
 * `censorer` as a product's console draws one, and the visit's story below, each mark as the
 * replay reaches it. `?film=white` is the drill instead (`probe.mjs --break`): the player draws
 * white, and the core's `drawn_problem` says so.
 */
import { Replayer } from '@rrweb/replay'
import type { eventWithTime } from '@rrweb/types'
import * as Effect from 'effect/Effect'

import { STORY_TAG } from '../../src/domain/dom'
import { drawn_path, tell_drawn } from '../../src/health'
import { censor_rules, censorer, drawn_problem, events_in, story_of_dom, type TDomEvent } from '../../src/player-dom'
import type { TStoryMark } from '../../src/story'

/** How far behind the visit its replay plays. */
const LAG_MS = 450

const film = new URL(location.href).searchParams.get('film') ?? 'replay'

/** A part of the stage: a tag, its class and what it holds. */
const part = <K extends keyof HTMLElementTagNameMap>(tag: K, name: string, ...held: ReadonlyArray<Node | string>) => {
  const made = document.createElement(tag)
  made.className = name
  made.append(...held)
  return made
}
const visit = part('iframe', 'page')
visit.src = '/visit'
const pointer = part('div', 'replayer-mouse')
const pane = part('div', 'replay')
// rrweb replays a focus by focusing: a replay beside its visit would take the visit's keys.
pane.inert = true
const problem = part('div', 'problem', part('strong', '', 'Nothing drawn'), part('code', 'named'), part('span', 'told'))
const story = part('div', 'story')
document.body.classList.add(`film-${film}`)
const pane_of = (name: string, ...held: ReadonlyArray<Node>) =>
  part('div', `pane ${name}`, part('div', 'label', part('i', ''), name), part('div', 'frame', ...held))
document.body.append(
  part('div', 'panes', pane_of('visit', visit, pointer), pane_of('replay', pane, problem)),
  part('div', 'label told-story', part('i', ''), 'story'),
  story,
  part('div', 'caption', film === 'white' ? 'When a replay draws nothing, it says so.' : 'Every visit replayed. What went wrong, marked.'),
)

/** Every event the visit has sent, as the player was given it. */
const given: Array<TDomEvent> = []
const censor = censorer()
let replayer: Replayer | null = null

/** One mark, in as few words as a glance takes. */
const said = (mark: TStoryMark): string => {
  switch (mark.k) {
    case 'request':
      return `${mark.method} ${mark.path} · ${mark.status}`
    case 'error':
      return `error · ${mark.what.replace(/^.*: /, '').slice(0, 32)}`
    case 'rage':
      return 'rage tap'
    case 'dead':
      return `dead tap · ${mark.text}`
    case 'load':
      return `load · ${mark.ms} ms`
    case 'step':
      return `step · ${mark.name}`
  }
}

/** Put a mark on the story; the same words again count up on the one already there. */
const chip = (mark: TStoryMark, problem: boolean) => {
  const words = said(mark)
  const there = [...story.children].find((child) => child instanceof HTMLElement && child.dataset['words'] === words)
  if (there instanceof HTMLElement) {
    const times = Number(there.dataset['times'] ?? '1') + 1
    there.dataset['times'] = String(times)
    there.querySelector('b')?.replaceChildren(`×${times}`)
    there.animate([{ transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' })
    return
  }
  const made = document.createElement('span')
  made.className = problem ? 'chip bad' : 'chip'
  made.dataset['words'] = words
  made.append(words, document.createElement('b'))
  story.append(made)
  if (mark.k === 'rage') document.body.classList.add('broke')
}

/** The replay reached a story mark: put it on the story. */
const cast = (event: unknown) => {
  if (typeof event !== 'object' || event === null || Reflect.get(event, 'type') !== 5) return
  const data: unknown = Reflect.get(event, 'data')
  if (typeof data !== 'object' || data === null || Reflect.get(data, 'tag') !== STORY_TAG) return
  const timestamp: unknown = Reflect.get(event, 'timestamp')
  if (typeof timestamp !== 'number') return
  for (const moment of story_of_dom([{ type: 5, timestamp, data }])) chip(moment.mark, moment.problem)
}

/** What the visit sent: into the player, which starts on the first picture. */
addEventListener('message', (message: MessageEvent<unknown>) => {
  if (message.origin !== location.origin || typeof message.data !== 'object' || message.data === null) return
  const text: unknown = Reflect.get(message.data, 'film')
  if (typeof text !== 'string') return
  const events = events_in(text).map(censor)
  given.push(...events)
  const rrweb_events: Array<eventWithTime> = JSON.parse(JSON.stringify(events))
  if (replayer === null) {
    const first = rrweb_events[0]
    if (first === undefined) return
    replayer = new Replayer([], { root: pane, liveMode: true, showWarning: false, mouseTail: false, insertStyleRules: [...censor_rules()] })
    replayer.on('event-cast', cast)
    // From now, not from the first event: the recorder holds a visit until a person's input proves it, so
    // its first event can be seconds old when it arrives, and the replay would trail by that much.
    replayer.startLive(Date.now() - LAG_MS)
  }
  for (const event of rrweb_events) replayer.addEvent(event)
})

/** Where the visit last saw the pointer, in its own pixels: how the film's driver finds its way in a zoomed stage. */
let seen = { x: 0, y: 0 }

/** The visit's pointer, drawn over it as the replay draws its own: the film's eye follows both. */
visit.addEventListener('load', () => {
  const win = visit.contentWindow
  if (win === null) return
  win.addEventListener('mousemove', (event) => {
    seen = { x: event.clientX, y: event.clientY }
    pointer.style.left = `${event.clientX}px`
    pointer.style.top = `${event.clientY}px`
  })
  win.addEventListener('mousedown', () => {
    pointer.classList.remove('active')
    void pointer.offsetWidth
    pointer.classList.add('active')
  })
})

/**
 * The drill: the player draws white where the visit had a page, as Keawloon's did for a day, and
 * the core's check, given what it drew and the visit, names the problem.
 */
const white = () => {
  const drawn = replayer?.iframe.contentDocument ?? null
  drawn?.body?.replaceChildren()
  const named = drawn_problem(drawn, given)
  if (named === undefined) return
  problem.querySelector('.named')?.replaceChildren(`drawn_problem → '${named}'`)
  // Told as a product's console tells it: the report to the watch wire, which the film's server takes.
  const told = Effect.runSync(tell_drawn(drawn_path('/admin', 'film'), { player: 'film', problem: named }))
  problem.querySelector('.told')?.replaceChildren(told ? 'The site has been told.' : 'The site could not be told.')
  document.body.classList.add('white')
}

/** What the film's driver calls: the drill, and the caption. */
const say = () => document.body.classList.add('said')

Object.assign(globalThis, { white, say, seen: () => seen })
