/**
 * A ready console in one line: the visits your `handler` keeps, listed and played, with
 * each visit's story on its line.
 *
 * ```ts
 * import { viewer } from 'effect-session-replay/viewer'
 * viewer(document.body, { endpoint: '/api', headers: { authorization: `Bearer ${key}` } })
 * ```
 *
 * The core's models drawn by one small page of plain DOM, in a shadow root so your styles and its
 * own never meet: the DOM player (`dom_player`), every event through the `censorer`, the story
 * (`story_of_dom`), and the check that the replay drew (`drawn_problem`), told to the routes'
 * `drawn` when it did not. A product with its own console uses the same models in its own
 * components instead; this is for everyone else, and for the Vite plugin's `/__session-replay/`.
 *
 * It is one Effect, `viewing`, in a Scope: its listeners, the open visit's player, its clock, the
 * check that it drew and a followed visit's asking all end as the Scope closes,
 * and each request with them. `viewer` runs it for a page without Effect; `destroy` closes it.
 *
 * What it carries is what a page without Effect pays for (`scripts/cost.mjs`, `viewer.all`): no
 * `HttpClient` and no Schema (`./ask.ts`).
 *
 * @see ./ask.ts — what it asks the routes
 * @see ./stage.ts — the visit open: its player, its controls, its following
 * @see ./parts.ts — what it draws
 */
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Ref from 'effect/Ref'
import * as Result from 'effect/Result'
import * as Scope from 'effect/Scope'
import * as Str from 'effect/String'

import { FUNNEL_STYLE, funnel_board, type TDrop } from '../funnel/draw'
import type { TReplay } from '../domain/shape'
import { asking, type ErrorReplayViewer, type TAskOptions } from './ask'
import { edge, heard_on, place } from './edge'
import { blank, el, row_of } from './parts'
import { FOLLOW_MS, staging } from './stage'
import { STYLE } from './style'

export { ErrorReplayViewer, type TAskProblem } from './ask'
export { clock } from './parts'
export { FOLLOW_LAG_MS } from './stage'

/** What `viewer` can be told; every part has a default. */
export type TViewerOptions = TAskOptions & {
  /**
   * Keep the open visit in the address (`#replay=<name>`), so a link opens it: what a bug report
   * carries. On by default; off for a page whose router owns the hash.
   */
  readonly link?: boolean
  /** The list of visits beside the player: on by default; off for a small embed that shows one visit (`follow`). */
  readonly list?: boolean
  /**
   * The steps the funnel starts with, in order (v0.14.0): one your pages say (`say_step`), or a page by its path,
   * `['/pricing', 'signed-up', 'paid']`. Those the visits have said, when none are named.
   */
  readonly funnel?: ReadonlyArray<string>
}

/** The visit a link names, from the address's hash. */
const linked = (): Option.Option<string> =>
  Option.flatMap(Option.fromNullishOr(/^#replay=(.+)$/.exec(location.hash)?.[1]), Option.liftThrowable(decodeURIComponent))

/** A viewer, drawn into its element. */
export type TViewer = {
  /** Ask for the list again. */
  readonly refresh: () => Promise<void>
  /** Open one visit by its name. */
  readonly open: (name: string) => Promise<void>
  /**
   * Watch a visit as it happens: the one named, or the newest (waiting for a first one when there is
   * none yet). What the tab sends is added as it lands, and it plays {@link FOLLOW_LAG_MS} behind,
   * so it plays smoothly. Play, the range or a moment leave the live edge; **Live** goes back to it.
   */
  readonly follow: (name?: string) => Promise<void>
  readonly destroy: () => void
}

const WAITING = 'Waiting for a visit…'

/** Why there is no list, as the page says it. */
const denied = ({ status }: ErrorReplayViewer): string =>
  status === 403 ? 'Not signed in: the server’s watch said no.' : 'The replays could not be read.'

/** An element said busy for as long as an effect runs, however it ends. */
const busy_while =
  (element: Element) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> => {
    const say = (is: boolean) => Effect.sync(() => element.setAttribute('aria-busy', String(is)))
    return Effect.andThen(say(true), Effect.ensuring(effect, say(false)))
  }
/** As {@link busy_while}, a button with `meanwhile` on it, and its own words after. */
const pending =
  (button: HTMLElement, meanwhile: string, own: string) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> => {
    const say = (words: string) => Effect.sync(() => (button.textContent = words))
    return Effect.andThen(say(meanwhile), Effect.ensuring(effect, say(own))).pipe(busy_while(button))
  }

/** The viewer in this Scope, which `destroy` closes: its list, and the visit open on its stage. */
const working = Effect.fnUntraced(function* (root: HTMLElement, options: TViewerOptions, scope: Scope.Closeable) {
  const links = options.link !== false
  const ask = asking(options)
  const { run, start, settled, listening } = yield* edge

  const problems_only = el('input', { type: 'checkbox', 'aria-label': 'Only visits with a problem' })
  const again = el('button', { class: 'small', type: 'button' }, 'Refresh')
  const find = el('input', { class: 'find', type: 'search', placeholder: 'Find a user, a page…', 'aria-label': 'Find a visit' })
  const count = el('span', { class: 'muted' })
  const list = el('div', { class: 'list', role: 'list' })
  const funnel = el('button', { class: 'small', type: 'button', 'aria-pressed': 'false' }, 'Funnel')
  const top = el('div', { class: 'top' }, el('b', {}, 'Replays'), count, el('label', { class: 'muted' }, problems_only, ' problems'), again)
  const which = el('div', { class: 'which', hidden: '', role: 'status' })
  const forget = el('button', { class: 'small', type: 'button', title: 'Delete this visit for good' }, 'Forget')
  const stage = yield* staging(ask, listening, forget)
  const shadow = root.shadowRoot ?? root.attachShadow({ mode: 'open' })
  /** The visits the list has. */
  const seen = yield* Ref.make<ReadonlyArray<TReplay>>([])
  const board = yield* funnel_board(ask, listening, options.funnel ?? [], Ref.get(seen), (drop) => show_drop(drop))
  const app = el('div', { class: options.list === false ? 'app solo' : 'app' }, el('div', { class: 'side' }, top, el('div', { class: 'seek' }, find, funnel), which, list), stage.element, board.element)
  shadow.replaceChildren(el('style', {}, STYLE + FUNNEL_STYLE), app)
  yield* Effect.addFinalizer(() => Effect.sync(() => shadow.replaceChildren()))

  /** The visit open, by its name. */
  const opened = yield* Ref.make(Option.none<string>())
  /** Where the list is asked for: again, and the ask before is called off. */
  const listing = yield* place

  /** The rows as they stand: the visit open said so, and only those holding what was typed shown. */
  const settle_rows = Effect.gen(function* () {
    const name = yield* Ref.get(opened)
    const words = Str.toLowerCase(Str.trim(find.value))
    list.querySelectorAll<HTMLElement>('[data-name]').forEach((row) => {
      row.hidden = !(row.dataset['find'] ?? '').includes(words)
      if (Option.contains(name, row.dataset['name'])) row.setAttribute('aria-current', 'true')
      else row.removeAttribute('aria-current')
    })
  })

  /** The list asked for again, and drawn. */
  const relist = Effect.fn('replay.viewer.refresh')(function* () {
    const listed = yield* ask.list(problems_only.checked).pipe(pending(again, 'Loading…', 'Refresh'), Effect.result)
    if (Result.isFailure(listed)) return blank(list, denied(listed.failure))
    const { replays } = listed.success
    yield* Ref.set(seen, replays)
    which.hidden = true
    count.textContent = String(replays.length)
    if (replays.length === 0) return blank(list, 'No visits yet. Open a recorded page and click around.')
    const now = yield* Clock.currentTimeMillis
    list.replaceChildren(...Arr.map(replays, (replay) => row_of(replay, now)))
    yield* settle_rows
  })
  const refresh = listing(relist())

  /** The next of a drop's visits, when there are more than the list has. */
  const further = yield* Ref.make<Effect.Effect<void>>(Effect.void)
  /** The visits of one of the funnel's drops in the list, from `cursor` on. */
  const drop_rows: (drop: TDrop, cursor: Option.Option<string>) => Effect.Effect<void> = Effect.fn('replay.viewer.drop')(function* (drop, cursor) {
    const listed = yield* Effect.result(ask.funnel_visits(drop, cursor))
    if (Result.isFailure(listed)) return blank(list, denied(listed.failure))
    const now = yield* Clock.currentTimeMillis
    if (Option.isNone(cursor)) list.replaceChildren()
    list.querySelector('.more')?.remove()
    Arr.forEach(listed.success.replays, (replay) => list.appendChild(row_of(replay, now)))
    yield* settle_rows
    const next = Option.fromNullOr(listed.success.cursor)
    if (Option.isNone(next)) return
    yield* Ref.set(further, drop_rows(drop, next))
    list.appendChild(el('button', { class: 'more', type: 'button' }, 'More'))
  })
  const show_drop = (drop: TDrop): Effect.Effect<void> => {
    which.replaceChildren(el('span', {}, Str.capitalize(drop.said)), el('button', { class: 'small', type: 'button' }, 'All visits'))
    which.hidden = false
    return listing(drop_rows(drop, Option.none()))
  }

  /** The funnel in the stage's place, counted afresh each time it is shown. */
  const show_funnel = (is: boolean) => {
    app.classList.toggle('funnel', is)
    funnel.setAttribute('aria-pressed', String(is))
    return is ? board.recount : Effect.void
  }

  /** A visit drawn on the stage, in the stage's Scope: its row said open, and its name kept in the address. */
  const drawn = Effect.fnUntraced(function* (name: string, follows: boolean) {
    yield* show_funnel(false)
    yield* Ref.set(opened, Option.some(name))
    yield* settle_rows
    if (links && (location.hash === '' || Option.isSome(linked()))) history.replaceState(history.state, '', `#replay=${encodeURIComponent(name)}`)
    const row = Option.fromNullishOr(list.querySelector('[aria-current]'))
    const draw = stage.draw(name, follows)
    yield* Option.match(row, { onNone: () => draw, onSome: (one) => busy_while(one)(draw) })
  })

  const open = Effect.fn('replay.viewer.open')(function* (name: string) {
    yield* Effect.annotateCurrentSpan({ name })
    yield* stage.show(drawn(name, false))
  })

  /** The newest visit, once there is one: asked for every {@link FOLLOW_MS} until then, the stage saying why there is none (not `Effect.retry`, 0.3 kB gzipped more: scripts/cost.mjs). */
  const newest: Effect.Effect<string> = Effect.gen(function* () {
    const listed = yield* Effect.result(ask.list(false))
    const first = Result.isSuccess(listed) ? listed.success.replays[0] : undefined
    if (Predicate.isNotUndefined(first)) return first.name
    stage.say(Result.isFailure(listed) ? denied(listed.failure) : WAITING)
    yield* Effect.sleep(FOLLOW_MS)
    return yield* newest
  })

  const followed = Effect.fn('replay.viewer.follow')(function* (name: Option.Option<string>) {
    stage.say(WAITING)
    const which = yield* Option.match(name, { onNone: () => newest, onSome: Effect.succeed })
    yield* refresh
    yield* drawn(which, true)
  })
  // On the stage from the start, so opening a visit meanwhile ends the wait for one.
  const follow = (name: Option.Option<string>) => stage.show(followed(name))

  /** The open visit forgotten for good, once asked: the list drawn again without it. */
  const forget_opened = Effect.fn('replay.viewer.forget')(function* () {
    const name = yield* Ref.get(opened)
    if (Option.isNone(name) || !window.confirm('Delete this visit for good?')) return
    const gone = yield* ask.forget(name.value).pipe(pending(forget, 'Forgetting…', 'Forget'), Effect.result)
    if (Result.isFailure(gone)) return window.alert('This visit could not be forgotten.')
    // Another may have been opened meanwhile: it stays.
    const now = yield* Ref.get(opened)
    if (Option.contains(now, name.value)) {
      yield* stage.show(Effect.sync(() => stage.say('Forgotten.')))
      yield* Ref.set(opened, Option.none())
    }
    yield* refresh
  })

  yield* listening(list, 'click', (event) =>
    heard_on(event, '[data-name]').pipe(
      Option.flatMap((row) => Option.fromUndefinedOr(row.dataset['name'])),
      Option.match({ onNone: () => Effect.void, onSome: open }),
    ),
  )
  yield* listening(funnel, 'click', () => show_funnel(!app.classList.contains('funnel')))
  yield* listening(which, 'click', (event) => (Option.isSome(heard_on(event, 'button')) ? refresh : Effect.void))
  yield* listening(list, 'click', (event) =>
    Option.match(heard_on(event, '.more'), {
      onNone: () => Effect.void,
      onSome: (more) => Ref.get(further).pipe(Effect.flatten, pending(more, 'Loading…', 'More')),
    }),
  )
  yield* listening(problems_only, 'change', () => refresh)
  yield* listening(again, 'click', () => refresh)
  yield* listening(find, 'input', () => settle_rows)
  yield* listening(forget, 'click', () => forget_opened())

  start(refresh)
  if (links) Option.map(linked(), (name) => start(open(name)))

  return {
    refresh: () => settled(refresh),
    open: (name: string) => settled(open(name)),
    follow: (name?: string) => settled(follow(Option.fromUndefinedOr(name))),
    destroy: () => {
      shadow.replaceChildren()
      run(Scope.close(scope, Exit.void))
    },
  } satisfies TViewer
})

/** {@link viewer} as one Effect in a Scope: what it started ends as that closes, or by `destroy`. */
export const viewing = Effect.fn('replay.viewer.view')(function* (root: HTMLElement, options: TViewerOptions = {}) {
  const around = yield* Effect.scope
  const scope = yield* Scope.fork(around)
  return yield* working(root, options, scope).pipe(Scope.provide(scope))
})

/**
 * Draw the viewer into `root`: the list of visits, newest first, and the one opened. Never throws;
 * what cannot be read is said in place. {@link viewing}, for a page without Effect: `destroy` ends it.
 */
export const viewer = (root: HTMLElement, options: TViewerOptions = {}): TViewer =>
  // effect-allow(no-run): the edge: viewer() is how a page without Effect draws the console; it runs once, in a Scope its `destroy` closes
  viewing(root, options).pipe(Scope.provide(Scope.makeUnsafe()), Effect.runSync)
