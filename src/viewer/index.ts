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
 * What limits what is said by machines, each written out beside its `*.machine.ts` and run by `../host.ts`: the list, the
 * visit on the stage, one being forgotten, a board of numbers and the heatmap.
 *
 * @see ./stage.ts — the visit open: its player, its controls, its following
 * @see ./heat.ts, ../sources/draw.ts, ../funnel/draw.ts — what fills the stage's place: the heatmaps, the sources, the funnel
 * @see ./parts.ts — what it draws
 */
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import { identity, pipe } from 'effect/Function'
import * as Option from 'effect/Option'
import * as Record from 'effect/Record'
import * as Ref from 'effect/Ref'
import * as Result from 'effect/Result'
import * as Scope from 'effect/Scope'
import * as Str from 'effect/String'

import type { TReplay, TReplayList } from '../domain/shape'
import { FUNNEL_STYLE, funnel_board } from '../funnel/draw'
import { start as run_machine } from '../host'
import { SOURCES_STYLE, sources_board } from '../sources/draw'
import { had_problem } from '../story'
import { asking, denied, UNREAD, type ErrorReplayViewer, type TAskOptions } from './ask'
import { busy_while, edge, heard_on, place } from './edge'
import { Forget, type Event as TForget } from './forget.written'
import { heating } from './heat'
import { List, type Event as TListed } from './list.written'
import { blank, el, row_of } from './parts'
import { staging } from './stage'
import { NARROW, STYLE } from './style'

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
   * The steps your product calls its goal, any of them (`say_step`'s names): what the sources are measured by
   * (v0.14.0). Without them, whoever reads the table picks one your visits have reached.
   */
  readonly goals?: ReadonlyArray<string>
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

const NONE = 'No visits yet. Open a recorded page and click around.'
/** Forgetting a visit got no answer to go by. */
const UNSURE = 'No answer came: the list shows whether this visit is still there.'
/** From this status on it is the server that failed, however far it had come. */
const FAILED = 500

/** What can fill the stage's place, each by its button beside the list. */
const VIEWS = { sources: 'Sources', funnel: 'Funnel', heatmap: 'Heatmap' } as const
type TView = keyof typeof VIEWS

/** The visits from a cursor on. */
type TAsked = (cursor: Option.Option<string>) => Effect.Effect<TReplayList, ErrorReplayViewer>
/** Some of the visits, as a view names them: a source's, or those that left a funnel at a step. */
// effect-allow(prefer-schema): what a press in a view carries to the list, never data to decode; the viewer reaches no Schema
type TSome = { readonly said: string; readonly asked: TAsked }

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
  const { run, start, settled, listening, timing } = yield* edge

  const problems_only = el('input', { type: 'checkbox', 'aria-label': 'Only visits with a problem' })
  const again = el('button', { class: 'small', type: 'button' }, 'Refresh')
  const find = el('input', { class: 'find', type: 'search', placeholder: 'Find a user, a page…', 'aria-label': 'Find a visit' })
  const count = el('span', { class: 'muted' })
  const list = el('div', { class: 'list', role: 'list' })
  const top = el('div', { class: 'top' }, el('b', {}, 'Replays'), count, el('label', { class: 'muted' }, problems_only, ' problems'), again)
  const buttons = Arr.map(Record.toEntries(VIEWS), ([view, said]) => el('button', { class: 'small', type: 'button', 'aria-pressed': 'false', 'data-view': view }, said))
  const views = el('nav', { class: 'views', 'aria-label': 'What the visits say' }, ...buttons)
  /** Which visits the list has, when not all of them. */
  const which = el('div', { class: 'which', role: 'status', hidden: '' })
  const forget = el('button', { class: 'small', type: 'button', title: 'Delete this visit for good' }, 'Forget')
  const stage = yield* staging(ask, { listening, timing }, forget, {
    relist: Effect.suspend(() => refresh),
    opened: (name) => opened(name),
    changed: () => settle_rows(),
  })
  const shadow = root.shadowRoot ?? root.attachShadow({ mode: 'open' })
  /** The visits the list has: the steps they said are those a funnel starts with. */
  const seen = yield* Ref.make<ReadonlyArray<TReplay>>([])
  const sources = yield* sources_board(ask, listening, options.goals ?? [], ({ said, query }) =>
    show_some('sources', { said, asked: (cursor) => every(cursor, query) }),
  )
  const funnel = yield* funnel_board(ask, listening, options.funnel ?? [], Ref.get(seen), (drop) =>
    show_some('funnel', { said: Str.capitalize(drop.said), asked: (cursor) => Effect.map(ask.funnel_visits(drop, cursor), only_problems) }),
  )
  const heat = yield* heating(ask, listening)
  const counted = { sources: sources.recount, funnel: funnel.recount, heatmap: heat.opened } satisfies Record<TView, Effect.Effect<void>>
  const app = el(
    'div',
    { class: options.list === false ? 'app solo' : 'app' },
    el('div', { class: 'side' }, top, views, which, find, list),
    stage.element,
    sources.element,
    funnel.element,
    heat.element,
  )
  shadow.replaceChildren(el('style', {}, STYLE + SOURCES_STYLE + FUNNEL_STYLE), app)
  yield* Effect.addFinalizer(() => Effect.sync(() => shadow.replaceChildren()))

  /** The rows as they stand: the visit open said so, and busy while it is read, and only those holding what was typed shown. */
  const settle_rows = () => {
    const open = stage.open()
    const words = Str.toLowerCase(Str.trim(find.value))
    list.querySelectorAll<HTMLElement>('[data-name]').forEach((row) => {
      row.hidden = !(row.dataset['find'] ?? '').includes(words)
      const own = Option.filter(open, ({ name }) => name === row.dataset['name'])
      if (Option.isSome(own)) row.setAttribute('aria-current', 'true')
      else row.removeAttribute('aria-current')
      row.setAttribute('aria-busy', String(Option.exists(own, ({ loading }) => loading)))
    })
  }

  /** The visits the list has, when a view named them; all of them otherwise. */
  const narrowed = yield* Ref.make(Option.none<TSome>())
  /** The visits, newest first: those with a problem, when only those are wanted, and those `query` names. */
  const every = (cursor: Option.Option<string>, query: Readonly<Record<string, string>> = {}) =>
    ask.list({ ...(problems_only.checked ? { story: 'problem' } : {}), ...query, ...Record.getSomes({ cursor }) })
  /** The same of a list whose route takes no such filter. */
  const only_problems = (listed: TReplayList): TReplayList =>
    problems_only.checked ? { ...listed, replays: Arr.filter(listed.replays, ({ story }) => had_problem(story)) } : listed

  /**
   * The list asked for, from `cursor` on, and drawn after those it has. A view's visits are looked for among all of
   * its time's, so a page that found none asks for the next.
   */
  const more_rows: (some: Option.Option<TSome>, cursor: Option.Option<string>, had: number) => Effect.Effect<TListed, ErrorReplayViewer> = Effect.fnUntraced(
    function* (some, cursor, had) {
      const listed = yield* Option.match(some, { onNone: () => every(cursor), onSome: ({ asked }) => asked(cursor) })
      const has = had + listed.replays.length
      const now = yield* Clock.currentTimeMillis
      if (had === 0) list.replaceChildren()
      if (Option.isNone(some) && Option.isNone(cursor)) {
        yield* Ref.set(seen, listed.replays)
        // A funnel opened before had no steps to start with.
        if (app.dataset['view'] === 'funnel') funnel.named()
      }
      const next = Option.fromNullOr(listed.cursor)
      count.textContent = `${has}${Option.isSome(next) ? '+' : ''}`
      // More stays until there is something to put in its place: the page after this one may not come.
      if (listed.replays.length === 0 && Option.isSome(some) && Option.isSome(next)) return yield* more_rows(some, next, has)
      list.querySelector('.more')?.remove()
      Arr.forEach(listed.replays, (replay) => list.appendChild(row_of(replay, now)))
      settle_rows()
      if (Option.isNone(next)) {
        if (has === 0) blank(list, Option.isSome(some) ? 'No such visits.' : NONE)
        return { _tag: 'All' }
      }
      list.appendChild(el('button', { class: 'more', type: 'button' }, 'More'))
      return { _tag: 'Some', had: has, cursor: next.value }
    },
  )

  /** No list, and why. */
  const unlisted = (why: string): TListed => {
    count.textContent = ''
    blank(list, why)
    return { _tag: 'Broke' }
  }
  /** No more of it, and why: what is listed stays. */
  const no_more = (why: string): TListed => {
    window.alert(why)
    return { _tag: 'Broke' }
  }
  /** The list asked for from its start, and drawn. */
  const listed = Effect.fn('replay.viewer.refresh')(function* () {
    const some = yield* Ref.get(narrowed)
    return yield* more_rows(some, Option.none(), 0).pipe(
      pending(again, 'Loading…', 'Refresh'),
      Effect.catch((error) => Effect.sync(() => pipe(error, denied, unlisted))),
    )
  })
  /** What comes after the rows it has, which stay when that cannot be read. */
  const listed_on = Effect.fnUntraced(function* (had: number, cursor: string) {
    const some = yield* Ref.get(narrowed)
    const button = Option.fromNullishOr(list.querySelector<HTMLElement>('.more'))
    return yield* more_rows(some, Option.some(cursor), had).pipe(
      Option.match(button, { onNone: () => identity, onSome: (more) => pending(more, 'Loading…', 'More') }),
      Effect.catch((error) => Effect.sync(() => pipe(error, denied, no_more))),
    )
  })
  const listing = yield* place
  const visits = run_machine(List, {
    start: { _tag: 'Unasked' },
    work: {
      list: (_, answer) => listing.begin(listed(), answer, () => unlisted(UNREAD)),
      more: ({ had, cursor }, answer) => listing.begin(listed_on(had, cursor), answer, () => no_more(UNREAD)),
    },
  })
  /** The list asked for again, until it is drawn or asked for once more. */
  const refresh = Effect.suspend(() => {
    visits.send({ _tag: 'Ask' })
    return listing.answered
  })

  /** The view in the stage's place, or the stage back. */
  const put = (view: Option.Option<TView>) => {
    Arr.forEach(buttons, (button) => button.setAttribute('aria-pressed', String(Option.contains(view, button.dataset['view']))))
    Option.match(view, { onNone: () => app.removeAttribute('data-view'), onSome: (one) => app.setAttribute('data-view', one) })
  }
  /** A view in the stage's place, counted afresh each time it is shown; or the stage back. */
  const show_view = (view: Option.Option<TView>): Effect.Effect<void> => {
    put(view)
    return Option.match(view, { onNone: () => Effect.void, onSome: (one) => counted[one] })
  }
  /** No line of a view said to be the one listed, but in the view `kept`. */
  const unmarked = (kept: Option.Option<TView>) => {
    if (!Option.contains(kept, 'sources')) sources.element.querySelector('[aria-current]')?.removeAttribute('aria-current')
    if (!Option.contains(kept, 'funnel')) funnel.element.querySelector('[data-far][aria-pressed=true]')?.setAttribute('aria-pressed', 'false')
  }
  /** The visits a view named in the list, or all of them again. */
  const show_some = (view: TView, some: TSome): Effect.Effect<void> =>
    Effect.gen(function* () {
      yield* Ref.set(narrowed, Option.some(some))
      unmarked(Option.some(view))
      which.replaceChildren(el('span', {}, some.said), el('button', { class: 'small', type: 'button' }, 'All visits'))
      which.hidden = false
      // Beside the list where there is room; in its place where there is not.
      if (window.matchMedia(NARROW).matches) put(Option.none())
      yield* refresh
    })
  const show_all = Effect.gen(function* () {
    yield* Ref.set(narrowed, Option.none())
    which.hidden = true
    unmarked(Option.none())
    yield* refresh
  })

  /** A visit on its way to the stage: no view in its place, its row said open, and its name kept in the address. */
  const opened = (name: string) => {
    put(Option.none())
    settle_rows()
    if (links && (location.hash === '' || Option.isSome(linked()))) history.replaceState(history.state, '', `#replay=${encodeURIComponent(name)}`)
  }

  const open = Effect.fn('replay.viewer.open')(function* (name: string) {
    yield* Effect.annotateCurrentSpan({ name })
    yield* stage.show({ _tag: 'Open', name })
  })
  /** The visit named followed, or the newest, once there is one. */
  const follow = Effect.fn('replay.viewer.follow')(function* (name: Option.Option<string>) {
    yield* stage.show(Option.match(name, { onNone: () => ({ _tag: 'FollowNewest' }), onSome: (one) => ({ _tag: 'Follow', name: one }) }))
  })

  /** A visit forgotten for good: done, refused for certain, or not known, when no answer came or a server failed at it. */
  const forgot = Effect.fn('replay.viewer.forget')(function* (name: string): Effect.fn.Return<TForget> {
    const gone = yield* ask.forget(name).pipe(pending(forget, 'Forgetting…', 'Forget'), Effect.result)
    if (Result.isSuccess(gone)) return { _tag: 'Done' }
    const { reason, status } = gone.failure
    return { _tag: reason === 'refused' && status < FAILED ? 'Refused' : 'Unknown' }
  })
  const forgetting = yield* place
  const forgets = run_machine(Forget, {
    start: { _tag: 'Idle' },
    tell: (command) => {
      if (command._tag === 'Refused') return window.alert('This visit could not be forgotten.')
      if (command._tag === 'Gone') stage.gone(command.name)
      else window.alert(UNSURE)
      visits.send({ _tag: 'Ask' })
    },
    work: { forget: ({ name }, answer) => forgetting.begin(forgot(name), answer, (): TForget => ({ _tag: 'Unknown' })) },
  })
  /** The visit open forgotten, once asked; another is not, while one is being forgotten. */
  const forget_open = () => {
    const on_stage = stage.open()
    if (forgets.state._tag === 'Asking' || Option.isNone(on_stage) || !window.confirm('Delete this visit for good?')) return
    forgets.send({ _tag: 'Ask', name: on_stage.value.name })
  }

  yield* listening(list, 'click', (event) =>
    heard_on(event, '[data-name]').pipe(
      Option.flatMap((row) => Option.fromUndefinedOr(row.dataset['name'])),
      Option.match({ onNone: () => Effect.void, onSome: open }),
    ),
  )
  yield* listening(list, 'click', (event) =>
    Effect.sync(() => {
      if (Option.isSome(heard_on(event, '.more'))) visits.send({ _tag: 'More' })
    }),
  )
  yield* listening(views, 'click', (event) =>
    Option.match(heard_on(event, '[data-view]'), {
      onNone: () => Effect.void,
      onSome: (button) => show_view(Arr.findFirst(Record.keys(VIEWS), (view) => view === button.dataset['view'] && view !== app.dataset['view'])),
    }),
  )
  yield* listening(which, 'click', (event) => (Option.isSome(heard_on(event, 'button')) ? show_all : Effect.void))
  yield* listening(problems_only, 'change', () => refresh)
  yield* listening(again, 'click', () => refresh)
  yield* listening(find, 'input', () => Effect.sync(settle_rows))
  yield* listening(forget, 'click', () => Effect.sync(forget_open))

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
