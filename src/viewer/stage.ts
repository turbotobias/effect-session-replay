/**
 * The visit open in the viewer: drawn on its screen by the core's DOM player, every event through the
 * `censorer`; its controls, its line and its story; the check that it drew; and, followed, what it
 * has not got asked for as it comes. What the stage holds is `./stage.machine.ts`'s to say: a visit's
 * player lives for as long as that visit plays, so opening the next, forgetting it or ending the viewer
 * ends all of it.
 */
import * as Arr from 'effect/Array'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Option from 'effect/Option'
import * as Ref from 'effect/Ref'
import * as Result from 'effect/Result'

import { start } from '../host'
import { censor_rules, censorer, dom_player, drawn_problem, story_of_dom, visit_events, type TDomEvent, type TDomPlayer } from '../player-dom'
import { LEAD_MS } from '../story'
import { denied, type TAsk } from './ask'
import { broken, heard_on, place, type TEdge } from './edge'
import { blank, clock, dot_of, el, moment_of } from './parts'
import { Stage, type Command, type Event } from './stage.written'

/** How long a replay has to draw its first picture before the viewer checks it. */
const CHECK_MS = 2_500
/** How often the open visit's place and time are drawn. */
const TICK_MS = 200
/** How often a followed visit asks for what it has not got. */
const FOLLOW_MS = 1_500
/** How far behind a followed visit plays: more than a chunk's wait in the tab (2.5 s) and an ask. */
export const FOLLOW_LAG_MS = 4_500

const UNREAD = 'This visit could not be read.'
const PART_UNREAD = 'Part of this visit could not be read.'
const SAID = { waiting: 'Waiting for a visit…', forgotten: 'Forgotten.' } as const

/** What was read of a visit: its events, censored, and the chunks there is no asking again for. Followed, what came since as well. */
// effect-allow(prefer-schema): events already read, beside the censor that reads on: never decoded nor sent
type TRead = {
  readonly events: ReadonlyArray<TDomEvent>
  readonly have: ReadonlySet<number>
  readonly censor: ReturnType<typeof censorer>
  /** A part of it could not be read. */
  readonly lost: boolean
}

/** What the list is told of the stage. */
// effect-allow(prefer-schema): the viewer's own functions, handed from one part of it to another
type TBeside = {
  /** The visits listed again: what a visit followed waits for, so that its row is there. */
  readonly relist: Effect.Effect<void>
  /** A visit is on its way to the stage. */
  readonly opened: (name: string) => void
  /** Which visit is open, or whether it is still being read, has changed. */
  readonly changed: () => void
}

/** A stage in this Scope, `forget` among its controls. */
export const staging = Effect.fnUntraced(function* (ask: TAsk, { listening, timing }: Pick<TEdge, 'listening' | 'timing'>, forget: HTMLElement, beside: TBeside) {
  const screen = el('div', { class: 'screen' })
  const play = el('button', { class: 'play', type: 'button', 'aria-label': 'Play' }, '▶')
  const live = el('button', { class: 'live', type: 'button', 'aria-pressed': 'false', title: 'Play as it happens' }, '● Live')
  const range = el('input', { type: 'range', min: '0', max: '0', value: '0', step: '100', 'aria-label': 'Where in the visit' })
  const track = el('div', { class: 'track' }, range)
  const time = el('span', { class: 'time' }, '0:00 / 0:00')
  const speed = el('select', { 'aria-label': 'Speed' }, ...Arr.map(['1', '2', '4'], (times) => el('option', { value: times }, `${times}×`)))
  const story = el('div', { class: 'story' })
  const element = el('div', { class: 'stage' }, screen, el('div', { class: 'bar' }, play, live, track, time, speed, forget), story)
  blank(screen, 'Pick a visit')

  /** The viewer's own Scope. */
  const viewer_scope = yield* Effect.scope
  /** The open visit's player, while it plays: put there and taken away by that work. */
  const player = yield* Ref.make(Option.none<TDomPlayer>())
  /** What was read of the visit read last. */
  const read = yield* Ref.make<TRead>({ events: [], have: new Set(), censor: censorer(), lost: false })
  /** Who waits for what was asked for last. */
  const waits = yield* Deferred.make<void>().pipe(Effect.flatMap(Ref.make))
  const at = yield* place

  /** The open visit's player, when there is one, and what to do with it. */
  const with_player = (then: (made: TDomPlayer) => void) => void player.pipe(Ref.getUnsafe, Option.map(then))

  const fit = (box: HTMLElement, width: number, height: number) => {
    const scale = Math.min(screen.clientWidth / width, screen.clientHeight / height, 1)
    box.style.transform = `translate(${(screen.clientWidth - width * scale) / 2}px, 0) scale(${scale})`
  }

  /** The open visit's place, time and play button, as it is now. */
  const tick = () =>
    with_player((made) => {
      const [now, total] = [made.time(), made.total()]
      range.max = String(total)
      range.value = String(now)
      time.textContent = `${clock(now)} / ${clock(total)}`
      play.textContent = made.playing() ? '❚❚' : '▶'
      play.setAttribute('aria-label', made.playing() ? 'Pause' : 'Play')
      live.setAttribute('aria-pressed', String(stage.state._tag === 'Live'))
    })

  const draw_story = (events: ReadonlyArray<TDomEvent>, total: number) => {
    const moments = story_of_dom(events)
    track.replaceChildren(range, ...Arr.map(moments, (moment) => dot_of(moment, total)))
    story.replaceChildren(...Arr.map(moments, moment_of))
  }

  /** Something wrong with the open visit, said over it until it closes; nothing takes it away. */
  const note = (...said: ReadonlyArray<string>) => {
    element.querySelector('.note')?.remove()
    const first = element.firstChild
    Arr.forEach(said, (words) => element.insertBefore(el('div', { class: 'note', role: 'alert' }, words), first))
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

  /** To a followed visit's newest moment, {@link FOLLOW_LAG_MS} behind. One with nothing yet starts at its first. */
  const to_edge = () => {
    const { events } = Ref.getUnsafe(read)
    if (Arr.isReadonlyArrayNonEmpty(events)) with_player((made) => made.live(Math.max(Arr.lastNonEmpty(events).timestamp - FOLLOW_LAG_MS, events[0].timestamp)))
  }

  /** What a followed visit has not got: asked for, and added as it lands. */
  const more = Effect.fnUntraced(function* (name: string, made: TDomPlayer) {
    const { events: before, have, censor, lost } = yield* Ref.get(read)
    const got = yield* ask.open(name, have)
    const fresh = Arr.map(got.events, (event) => censor(event))
    const events = visit_events([before, fresh])
    yield* Ref.set(read, { events, have: new Set([...have, ...got.chunks]), censor, lost })
    if (got.unread > 0) note(PART_UNREAD)
    if (fresh.length === 0) return
    Arr.forEach(fresh, (event) => made.add(event))
    draw_story(events, made.total())
    if (before.length > 0) return
    stage.send({ _tag: 'ToEdge' })
    yield* Effect.forkScoped(check(name, made, events))
  })

  /** The newest visit there is; else the stage says why there is none. */
  const newest = Effect.fnUntraced(function* (): Effect.fn.Return<Event> {
    const listed = yield* Effect.result(ask.list({}))
    const first = listed.pipe(
      Result.getSuccess,
      Option.flatMap(({ replays }) => Arr.head(replays)),
    )
    if (Option.isSome(first)) return { _tag: 'Found', name: first.value.name }
    blank(screen, Result.isFailure(listed) ? denied(listed.failure) : SAID.waiting)
    return { _tag: 'Nobody' }
  })

  /** The stage says that there is nothing to play. */
  const unplayed = (): Event => {
    blank(screen, UNREAD)
    return { _tag: 'Unread' }
  }

  /** A visit's events read, and kept to be played; else the stage says why there is nothing to play. */
  const drawn = Effect.fn('replay.viewer.draw')(function* (name: string, follows: boolean): Effect.fn.Return<Event> {
    yield* Effect.annotateCurrentSpan({ name, follows })
    blank(screen, 'Loading…')
    const got = yield* Effect.result(ask.open(name))
    if (Result.isFailure(got)) return unplayed()
    const { chunks, missed, unread } = got.success
    // What a followed visit missed it asks for again.
    const lost = (follows ? unread : unread + missed) > 0
    const censor = censorer()
    const events = Arr.map(got.success.events, (event) => censor(event))
    if (events.length === 0 && !follows) {
      blank(screen, lost ? UNREAD : 'Nothing of this visit was kept.')
      return { _tag: 'Unread' }
    }
    yield* Ref.set(read, { events, have: new Set(chunks), censor, lost })
    return { _tag: 'Read' }
  })

  /** What was read, playing in this Scope: its player made, and what keeps it going. */
  const playing = Effect.fnUntraced(function* (name: string, follows: boolean) {
    const { events, lost } = yield* Ref.get(read)
    const box = el('div', { class: 'fit' })
    screen.replaceChildren(box)
    const made = dom_player(events, { root: box, rules: [...censor_rules()], skip: true, tail: { color: '#2563eb', width: 3, duration: 600 } })
    yield* Ref.set(player, Option.some(made))
    yield* Effect.addFinalizer(() =>
      Effect.gen(function* () {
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
    if (lost) note(PART_UNREAD)
    if (follows) {
      to_edge()
      live.classList.add('on')
      // An ask that got nothing is said by `ask`, and made again the next time.
      yield* more(name, made).pipe(
        Effect.ignore,
        Effect.delay(FOLLOW_MS),
        Effect.forever,
        Effect.catchDefect(broken(() => note(PART_UNREAD))),
        Effect.forkScoped,
      )
    } else made.play(0)
    if (events.length > 0) yield* Effect.forkScoped(check(name, made, events))
    yield* Effect.sync(tick).pipe(Effect.delay(TICK_MS), Effect.forever, Effect.forkScoped)
  })

  const told = (command: Command): void => {
    switch (command._tag) {
      case 'Say':
        return blank(screen, SAID[command.said])
      case 'Opened':
        return beside.opened(command.name)
      case 'Closed':
        return beside.changed()
      case 'Rested':
        tick()
        Deferred.doneUnsafe(Ref.getUnsafe(waits), Effect.void)
        return beside.changed()
      case 'Edge':
        to_edge()
        return tick()
    }
  }
  const stage = start(Stage, {
    ...timing,
    start: { _tag: 'Empty' },
    tell: told,
    work: {
      seek: (_, answer) => at.begin(newest(), answer, (): Event => ({ _tag: 'Nobody' })),
      relist: (_, answer) => at.begin(Effect.as(beside.relist, { _tag: 'Listed' }), answer, () => ({ _tag: 'Listed' as const })),
      read: ({ name, follows }, answer) => at.begin(drawn(name, follows), answer, unplayed),
      play: ({ name, follows }) => at.begin(playing(name, follows), () => {}, unplayed),
    },
  })

  /** What is asked for next on the stage, and a wait until it is there, or something else was asked for. */
  const show = Effect.fnUntraced(function* (event: Event) {
    const here = yield* Deferred.make<void>()
    yield* waits.pipe(
      Ref.getAndSet(here),
      Effect.flatMap((before) => Deferred.done(before, Exit.void)),
    )
    stage.send(event)
    yield* Deferred.await(here)
  })

  /** By hand: a visit at its newest moment leaves it, and plays on its own time. */
  const steered = (then: (made: TDomPlayer) => void) =>
    Effect.sync(() => {
      if (stage.state._tag === 'Live') stage.send({ _tag: 'Steer' })
      with_player(then)
      tick()
    })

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
  yield* listening(live, 'click', () => Effect.sync(() => stage.send({ _tag: 'ToEdge' })))
  yield* listening(speed, 'change', () => Effect.sync(() => with_player((made) => made.speed(Number(speed.value)))))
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
    element,
    show,
    /** A visit is forgotten: off the stage, when it is the one there. */
    gone: (name: string) => void stage.send({ _tag: 'Gone', name }),
    /** The visit open, while there is one, and whether it is still being read. */
    open: (): Option.Option<{ readonly name: string; readonly loading: boolean }> => {
      const { state } = stage
      switch (state._tag) {
        case 'Loading':
        case 'Playing':
        case 'Live':
        case 'Steered':
        case 'Blank':
          return Option.some({ name: state.name, loading: state._tag === 'Loading' })
        case 'Empty':
        case 'Seeking':
        case 'Waiting':
        case 'Coming':
        case 'Forgotten':
          return Option.none()
      }
    },
  }
})
