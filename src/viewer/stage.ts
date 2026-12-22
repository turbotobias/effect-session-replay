/**
 * The visit open in the viewer: drawn on its screen by the core's DOM player, every event through the
 * `censorer`; its controls, its line and its story; the check that it drew; and, followed, what it
 * has not got asked for as it comes. Each visit has a Scope of its own, so opening the next, forgetting
 * it or ending the viewer ends all of it.
 */
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Ref from 'effect/Ref'
import * as Result from 'effect/Result'

import { censor_rules, censorer, dom_player, drawn_problem, story_of_dom, visit_events, type TDomEvent, type TDomPlayer } from '../player-dom'
import { LEAD_MS } from '../story'
import type { TAsk } from './ask'
import { heard_on, place, type TEdge } from './edge'
import { blank, clock, dot_of, el, moment_of } from './parts'

/** How long a replay has to draw its first picture before the viewer checks it. */
const CHECK_MS = 2_500
/** How often the open visit's place and time are drawn. */
const TICK_MS = 200
/** How often a followed visit asks for what it has not got. */
export const FOLLOW_MS = 1_500
/** How far behind a followed visit plays: more than a chunk's wait in the tab (2.5 s) and an ask. */
export const FOLLOW_LAG_MS = 4_500

const UNREAD = 'This visit could not be read.'
const PART_UNREAD = 'Part of this visit could not be read.'

/** A stage in this Scope, `forget` among its controls. */
export const staging = Effect.fnUntraced(function* (ask: TAsk, listening: TEdge['listening'], forget: HTMLElement) {
  const screen = el('div', { class: 'screen' })
  const play = el('button', { class: 'play', type: 'button', 'aria-label': 'Play' }, '▶')
  const live = el('button', { class: 'live', type: 'button', 'aria-pressed': 'false', title: 'Play as it happens' }, '● Live')
  const range = el('input', { type: 'range', min: '0', max: '0', value: '0', step: '100', 'aria-label': 'Where in the visit' })
  const track = el('div', { class: 'track' }, range)
  const time = el('span', { class: 'time' }, '0:00 / 0:00')
  const speed = el('select', { 'aria-label': 'Speed' }, ...Arr.map(['1', '2', '4'], (times) => el('option', { value: times }, `${times}×`)))
  const story = el('div', { class: 'story' })
  const stage = el('div', { class: 'stage' }, screen, el('div', { class: 'bar' }, play, live, track, time, speed, forget), story)
  blank(screen, 'Pick a visit')

  /** The viewer's own Scope. */
  const viewer_scope = yield* Effect.scope
  /** The open visit's player, once it is drawn. */
  const player = yield* Ref.make(Option.none<TDomPlayer>())
  /** At the live edge of a followed visit, playing as it happens. */
  const at_edge = yield* Ref.make(false)
  /** How a followed visit goes back to its newest moment. */
  const to_edge = yield* Ref.make<Effect.Effect<void>>(Effect.void)

  /** The open visit's player, when there is one, and what to do with it. */
  const with_player = (then: (made: TDomPlayer) => Effect.Effect<void>) =>
    player.pipe(Ref.get, Effect.flatMap(Option.match({ onNone: () => Effect.void, onSome: then })))

  const fit = (box: HTMLElement, width: number, height: number) => {
    const scale = Math.min(screen.clientWidth / width, screen.clientHeight / height, 1)
    box.style.transform = `translate(${(screen.clientWidth - width * scale) / 2}px, 0) scale(${scale})`
  }

  /** The open visit's place, time and play button, as it is now. */
  const tick = with_player(
    Effect.fnUntraced(function* (made) {
      const [at, total, live_now] = [made.time(), made.total(), yield* Ref.get(at_edge)]
      range.max = String(total)
      range.value = String(at)
      time.textContent = `${clock(at)} / ${clock(total)}`
      play.textContent = made.playing() ? '❚❚' : '▶'
      play.setAttribute('aria-label', made.playing() ? 'Pause' : 'Play')
      live.setAttribute('aria-pressed', String(live_now))
    }),
  )

  const draw_story = (events: ReadonlyArray<TDomEvent>, total: number) => {
    const moments = story_of_dom(events)
    track.replaceChildren(range, ...Arr.map(moments, (moment) => dot_of(moment, total)))
    story.replaceChildren(...Arr.map(moments, moment_of))
  }

  /** Something wrong with the open visit, said over it until it closes; nothing takes it away. */
  const note = (...said: ReadonlyArray<string>) => {
    stage.querySelector('.note')?.remove()
    const first = stage.firstChild
    Arr.forEach(said, (words) => stage.insertBefore(el('div', { class: 'note', role: 'alert' }, words), first))
  }

  /** Did the replay draw? Asked once it has had {@link CHECK_MS}: when not, said, and told to the routes. */
  const check = Effect.fn('replay.viewer.check')(function* (name: string, made: TDomPlayer, events: ReadonlyArray<TDomEvent>) {
    yield* Effect.sleep(CHECK_MS)
    const problem = Option.fromUndefinedOr(drawn_problem(made.iframe.contentDocument, events))
    if (Option.isNone(problem)) return
    note(`This replay drew nothing (${problem.value}). It has been reported.`)
    yield* Effect.logWarning('A replay drew nothing').pipe(Effect.annotateLogs({ name, problem: problem.value }))
    // Told in the viewer's Scope: opening another visit does not call it off.
    yield* Effect.forkIn(ask.drawn(name, problem.value), viewer_scope)
  })

  /**
   * A followed visit: played {@link FOLLOW_LAG_MS} behind its newest moment, and what it has not got
   * asked for every {@link FOLLOW_MS} and added as it lands. One with nothing yet starts at its first.
   */
  const keep_up = Effect.fn('replay.viewer.keep_up')(function* (
    name: string,
    made: TDomPlayer,
    censor: ReturnType<typeof censorer>,
    first: ReadonlyArray<TDomEvent>,
    chunks: ReadonlyArray<number>,
  ) {
    const kept = yield* Ref.make({ events: first, have: new Set(chunks) })
    const edge = Effect.gen(function* () {
      const { events } = yield* Ref.get(kept)
      yield* Ref.set(at_edge, true)
      if (Arr.isReadonlyArrayNonEmpty(events)) made.live(Math.max(Arr.lastNonEmpty(events).timestamp - FOLLOW_LAG_MS, events[0].timestamp))
    })
    yield* Ref.set(to_edge, edge)
    yield* edge
    live.classList.add('on')
    const more = Effect.gen(function* () {
      const { events: before, have } = yield* Ref.get(kept)
      const got = yield* ask.open(name, have)
      const fresh = Arr.map(got.events, (event) => censor(event))
      const events = visit_events([before, fresh])
      yield* Ref.set(kept, { events, have: new Set([...have, ...got.chunks]) })
      if (got.unread > 0) note(PART_UNREAD)
      if (fresh.length === 0) return
      Arr.forEach(fresh, (event) => made.add(event))
      draw_story(events, made.total())
      if (before.length > 0) return
      yield* edge
      yield* Effect.forkScoped(check(name, made, events))
    })
    // An ask that got nothing is said by `ask`, and made again the next time.
    yield* more.pipe(Effect.ignore, Effect.delay(FOLLOW_MS), Effect.forever, Effect.forkScoped)
  })

  /** A visit drawn in this Scope: its events read, its player made, and what keeps it going. */
  const draw = Effect.fn('replay.viewer.draw')(function* (name: string, follows: boolean) {
    blank(screen, 'Loading…')
    const read = yield* Effect.result(ask.open(name))
    if (Result.isFailure(read)) return blank(screen, UNREAD)
    const { chunks, missed, unread } = read.success
    // What a followed visit missed it asks for again.
    const lost = follows ? unread : unread + missed
    const censor = censorer()
    const events = Arr.map(read.success.events, (event) => censor(event))
    if (events.length === 0 && !follows) return blank(screen, lost > 0 ? UNREAD : 'Nothing of this visit was kept.')
    const box = el('div', { class: 'fit' })
    screen.replaceChildren(box)
    const made = dom_player(events, { root: box, rules: [...censor_rules()], skip: true, tail: { color: '#2563eb', width: 3, duration: 600 } })
    yield* Ref.set(player, Option.some(made))
    yield* Effect.addFinalizer(() =>
      Effect.gen(function* () {
        yield* Ref.set(at_edge, false)
        yield* Ref.set(to_edge, Effect.void)
        yield* Ref.set(player, Option.none())
        live.classList.remove('on')
        track.replaceChildren(range)
        story.replaceChildren()
        note()
        made.destroy()
      }),
    )
    made.on('resize', ({ width, height }) => fit(box, width, height))
    made.speed(Number(speed.value))
    draw_story(events, made.total())
    if (lost > 0) note(PART_UNREAD)
    if (follows) yield* keep_up(name, made, censor, events, chunks)
    else made.play(0)
    if (events.length > 0) yield* Effect.forkScoped(check(name, made, events))
    yield* tick
    yield* tick.pipe(Effect.delay(TICK_MS), Effect.forever, Effect.forkScoped)
  })

  /** The live edge left: the visit plays on its own time. */
  const steered = (then: (made: TDomPlayer) => void) =>
    with_player((made) => Ref.set(at_edge, false).pipe(Effect.andThen(Effect.sync(() => then(made))), Effect.andThen(tick)))

  yield* listening(story, 'click', (event) =>
    Option.match(heard_on(event, '[data-at]'), {
      onNone: () => Effect.void,
      onSome: (row) => steered((made) => made.play(Math.max(0, Number(row.dataset['at']) - LEAD_MS))),
    }),
  )
  yield* listening(play, 'click', () =>
    steered((made) => {
      if (made.playing()) made.pause()
      else made.play(made.time() >= made.total() ? 0 : undefined)
    }),
  )
  yield* listening(range, 'input', () =>
    steered((made) => {
      const was = made.playing()
      made.pause(Number(range.value))
      if (was) made.play()
    }),
  )
  yield* listening(live, 'click', () => to_edge.pipe(Ref.get, Effect.flatten, Effect.andThen(tick)))
  yield* listening(speed, 'change', () => with_player((made) => Effect.sync(() => made.speed(Number(speed.value)))))
  yield* Effect.acquireRelease(
    Effect.sync(() => {
      const resized = new ResizeObserver(() => {
        const box = Option.fromNullishOr(screen.querySelector<HTMLElement>('.fit'))
        const frame = Option.flatMap(box, (one) => Option.fromNullishOr(one.querySelector('iframe')))
        if (Option.isSome(box) && Option.isSome(frame)) fit(box.value, frame.value.offsetWidth, frame.value.offsetHeight)
      })
      resized.observe(screen)
      return resized
    }),
    (resized) => Effect.sync(() => resized.disconnect()),
  )

  return {
    element: stage,
    /** What fills the stage: what it held before ends, its requests with it. */
    show: yield* place,
    draw,
    say: (said: string) => blank(screen, said),
  }
})
