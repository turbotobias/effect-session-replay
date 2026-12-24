/**
 * The stage the README's films are shot on (`../film.mjs`): the visit (`./visit.ts`) on the left,
 * its replay on the right a moment behind, drawn by the core's own player through its
 * `censorer` as a product's console draws one, and the visit's story below, each mark as the
 * replay reaches it. `?film=white` is the drill instead (`probe.mjs --break`): the player draws
 * white, and the core's `drawn_problem` says so.
 */
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'

import { STORY_TAG } from '../../src/domain/dom'
import { drawn_path, tell_drawn } from '../../src/health'
import { censor_rules, censorer, dom_player, drawn_problem, events_in, story_of_dom, type TDomEvent, type TDomPlayer } from '../../src/player-dom'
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
// Nothing in the replay may take the visit's keys.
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
let replayer: TDomPlayer | null = null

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
    case 'away':
      return 'away'
  }
}

/** The same words again: the one already there counts up. */
const again = (there: HTMLElement) => {
  const times = Number(there.dataset['times'] ?? '1') + 1
  there.dataset['times'] = String(times)
  there.querySelector('b')?.replaceChildren(`×${times}`)
  there.animate([{ transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' })
}

/** Put a mark on the story, or count it on the one that says the same. */
const chip = (mark: TStoryMark, problem: boolean) => {
  const words = said(mark)
  const there = Arr.findFirst(
    story.children,
    (child): child is HTMLElement => child instanceof HTMLElement && child.dataset['words'] === words,
  )
  if (Option.isSome(there)) return again(there.value)
  const made = document.createElement('span')
  made.className = problem ? 'chip bad' : 'chip'
  made.dataset['words'] = words
  made.append(words, document.createElement('b'))
  story.append(made)
  if (mark.k === 'rage') document.body.classList.add('broke')
}

/** An event of the replay that carries a story mark. */
const is_marked = Schema.is(
  Schema.Struct({ type: Schema.Literal(5), timestamp: Schema.Finite, data: Schema.Struct({ tag: Schema.Literal(STORY_TAG) }) }),
)

/** The replay reached a story mark: put it on the story. */
const cast = (event: unknown) => {
  if (!is_marked(event)) return
  for (const moment of story_of_dom([event])) chip(moment.mark, moment.problem)
}

/** What the visit's page says to this one: a chunk, as text. */
const is_chunk = Schema.is(Schema.Struct({ film: Schema.String }))

/** What the visit sent: into the player, which starts on the first picture. */
addEventListener('message', (message: MessageEvent<unknown>) => {
  if (message.origin !== location.origin || !is_chunk(message.data)) return
  const events = Arr.map(events_in(message.data.film), censor)
  given.push(...events)
  if (replayer === null) {
    if (events[0] === undefined) return
    replayer = dom_player([], { root: pane, rules: [...censor_rules()] })
    replayer.on('cast', cast)
    // From now, not from the first event: the recorder holds a visit until a person's input proves it, so
    // its first event can be seconds old when it arrives, and the replay would trail by that much.
    // @effect-diagnostics-next-line globalDate:off the page's own clock, by which the recorder stamped the events
    replayer.live(Date.now() - LAG_MS)
  }
  for (const event of events) replayer.add(event)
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
    pointer.getBoundingClientRect() // reads layout, so the class's animation starts again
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
  if (Predicate.isUndefined(named)) return
  problem.querySelector('.named')?.replaceChildren(`drawn_problem → '${named}'`)
  // Told as a product's console tells it: the report to the watch wire, which the film's server takes.
  const told = Effect.runSync(tell_drawn(drawn_path('/admin', 'film'), { player: 'film', problem: named }))
  problem.querySelector('.told')?.replaceChildren(told ? 'The site has been told.' : 'The site could not be told.')
  document.body.classList.add('white')
}

/** What the film's driver calls: the drill, and the caption. */
const say = () => document.body.classList.add('said')

Object.assign(globalThis, { white, say, seen: () => seen })
