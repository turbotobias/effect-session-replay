/**
 * A ready console in one line (v0.7.0): the visits your `handler` keeps, listed and played, with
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
 * check that it drew and a followed visit's asking (`Schedule.spaced`) all end as the Scope closes,
 * and each request with them. `viewer` runs it for a page without Effect; `destroy` closes it.
 *
 * What it carries is what a page without Effect pays for (`scripts/cost.mjs`, `viewer.all`): the
 * browser's `fetch`, not `HttpClient` (12.7 kB gzipped more), and no Schema (13 to 18 kB more), so
 * the routes' answers are taken as the handler encodes them, and its error is `Data`'s.
 */
import * as Clock from 'effect/Clock'
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Fiber from 'effect/Fiber'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Ref from 'effect/Ref'
import * as Result from 'effect/Result'
import * as Schedule from 'effect/Schedule'
import * as Scope from 'effect/Scope'

import type { TReplay, TReplayList, TReplayOpened } from '../domain/shape'
import {
  censor_rules,
  censorer,
  dom_player,
  drawn_problem,
  events_in,
  story_of_dom,
  unzipped,
  type TDomEvent,
  type TDomPlayer,
} from '../player-dom'
import { DEFAULT_ENDPOINT } from '../seams'
import { LEAD_MS, is_problem, story_said, type TStoryMoment } from '../story'

/** What `viewer` can be told; every part has a default. */
export type TViewerOptions = {
  /** Where the replay routes are mounted: `/api` by default, as `handler`'s. */
  readonly endpoint?: string
  /** Sent with every request: your sign-in, which `handler`'s `watch` reads. */
  readonly headers?: Readonly<Record<string, string>>
  /** What it asks with: the browser's `fetch`, or a test's own. */
  readonly fetch?: (input: string, init: RequestInit) => Promise<Response>
  /**
   * Keep the open visit in the address (`#replay=<name>`), so a link opens it: what a bug report
   * carries. On by default; off for a page whose router owns the hash.
   */
  readonly link?: boolean
  /** The list of visits beside the player: on by default; off for a small embed that shows one visit (`follow`). */
  readonly list?: boolean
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

/** A request the routes did not answer with what was asked. */
// effect-allow(no-data-error): Schema.TaggedError would bring Schema into the viewer, 13.4 kB gzipped over its 34 (scripts/cost.mjs, viewer.all)
export class ErrorReplayViewer extends Data.TaggedError('ErrorReplayViewer')<{
  readonly status: number
}> {}

/** How the viewer names itself to `drawn` (`PLAYER_NAME`). */
const PLAYER = 'viewer'

/** How long a replay has to draw its first picture before the viewer checks it. */
const CHECK_MS = 2_500

/** How often the open visit's place and time are drawn. */
const TICK_MS = 200

/** How many chunks are asked for at once. */
const AT_ONCE = 4
/** How often a followed visit asks for what it has not got. */
const FOLLOW_MS = 1_500
/** How far behind a followed visit plays: more than a chunk's wait in the tab (2.5 s) and an ask. */
export const FOLLOW_LAG_MS = 4_500

/* ── What it asks ────────────────────────────────────────────────────────── */

/** What the viewer asks the routes, each an Effect with its span. */
const asking = (options: TViewerOptions) => {
  const base = `${options.endpoint ?? DEFAULT_ENDPOINT}/admin/replays`
  // effect-allow(no-fetch): the browser's own; HttpClient would cost the viewer 12.7 kB gzipped over its 34 (scripts/cost.mjs, viewer.all)
  const send = options.fetch ?? ((input: string, init: RequestInit) => fetch(input, init))
  const headers = { ...options.headers }
  /** An answer that is one: interrupted, the request is called off. */
  const answer = (path: string, init: RequestInit = {}) =>
    Effect.tryPromise({
      try: (signal) =>
        send(`${base}${path}`, { ...init, signal, headers: { ...headers, ...Object.fromEntries(new Headers(init.headers)) } }),
      catch: () => new ErrorReplayViewer({ status: 0 }),
    }).pipe(
      Effect.filterOrFail(
        (response) => response.ok,
        (response) => new ErrorReplayViewer({ status: response.status }),
      ),
    )
  /** An answer's JSON, as the routes' handler encodes it. */
  const json = <A>(path: string) =>
    answer(path).pipe(
      Effect.flatMap((response) =>
        Effect.tryPromise({
          // effect-allow(no-cast): what the core's own handler encodes by `ReplayList` and `ReplayOpened`; decoding it by them again would bring Schema, 17.6 kB gzipped (scripts/cost.mjs, viewer.all)
          try: () => response.json() as Promise<A>,
          catch: () => new ErrorReplayViewer({ status: 0 }),
        }),
      ),
    )
  return {
    list: Effect.fn('replay.viewer.list')(function* (problems: boolean) {
      yield* Effect.annotateCurrentSpan({ problems })
      return yield* json<TReplayList>(problems ? '?story=problem' : '')
    }),
    /** A visit, and those of its chunks not yet `have`: each read, its events in time's order. A chunk that does not read is none. */
    open: Effect.fn('replay.viewer.open')(function* (name: string, have: ReadonlySet<number> = new Set()) {
      const opened = yield* json<TReplayOpened>(`/${encodeURIComponent(name)}`)
      const fresh = opened.chunks.filter((seq) => !have.has(seq))
      yield* Effect.annotateCurrentSpan({ name, chunks: opened.chunks.length, fresh: fresh.length })
      const chunks = yield* Effect.forEach(
        fresh,
        (seq) =>
          answer(`/${encodeURIComponent(name)}/${seq}`).pipe(
            Effect.flatMap((response) =>
              Effect.tryPromise({ try: () => response.arrayBuffer(), catch: () => new ErrorReplayViewer({ status: 0 }) }),
            ),
            Effect.flatMap((bytes) => unzipped(bytes)),
            Effect.map(events_in),
            Effect.orElseSucceed((): ReadonlyArray<TDomEvent> => []),
          ),
        { concurrency: AT_ONCE },
      )
      const events = chunks.flat().toSorted((a, b) => a.timestamp - b.timestamp)
      return { replay: opened.replay, events, chunks: fresh }
    }),
    forget: Effect.fn('replay.viewer.forget')(function* (name: string) {
      yield* answer(`/${encodeURIComponent(name)}/forget`, { method: 'POST' })
    }),
    /** Tell the routes a visit drew nothing: once, and whatever they answer. */
    drawn: Effect.fn('replay.viewer.drawn')(function* (name: string, problem: string) {
      yield* answer(`/${encodeURIComponent(name)}/drawn`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // effect-allow(no-json): two words the routes read as JSON; Schema.fromJsonString would bring Schema, 13.8 kB gzipped (scripts/cost.mjs, viewer.all)
        body: JSON.stringify({ player: PLAYER, problem }),
      }).pipe(Effect.ignore)
    }),
  }
}

/* ── How it reads ────────────────────────────────────────────────────────── */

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

/** What went wrong in a visit, counted on its row: `2 errors · 1 failed`. */
const troubles = (replay: TReplay): ReadonlyArray<string> =>
  Option.match(Option.fromUndefinedOr(replay.story), {
    onNone: () => [],
    onSome: (story) => {
      const counted: ReadonlyArray<readonly [number, string]> = [
        [story.errors, 'error'],
        [story.failed, 'failed'],
        [story.rage, 'rage tap'],
        [story.dead, 'dead tap'],
      ]
      return counted.flatMap(([count, what]) => (count > 0 ? [`${count} ${what}${count > 1 && what !== 'failed' ? 's' : ''}`] : []))
    },
  })

/* ── How it looks ────────────────────────────────────────────────────────── */

const STYLE = `
:host { all: initial; display: block; height: 100%; min-height: 480px; color-scheme: light dark;
  --bg: #fff; --fg: #111; --muted: #6b7280; --line: #e5e7eb; --soft: #f5f5f4; --accent: #2563eb; --bad: #dc2626;
  font: 14px/1.4 system-ui, -apple-system, sans-serif; color: var(--fg); background: var(--bg); }
@media (prefers-color-scheme: dark) { :host { --bg: #0b0b0c; --fg: #f4f4f5; --muted: #a1a1aa; --line: #27272a; --soft: #18181b; --accent: #60a5fa; --bad: #f87171; } }
* { box-sizing: border-box; }
.app { display: grid; grid-template-columns: 300px 1fr; height: 100%; }
.app.solo { grid-template-columns: 1fr; grid-template-rows: 1fr; }
.app.solo .side { display: none; }
.live { display: none; padding: 4px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); cursor: pointer; font-size: 12px; font-weight: 600; }
.live.on { display: inline-block; }
.live[aria-pressed=true] { color: var(--bad); border-color: var(--bad); }
@media (max-width: 760px) { .app { grid-template-columns: 1fr; grid-template-rows: 40% 60%; } }
.side { display: flex; flex-direction: column; border-right: 1px solid var(--line); min-height: 0; }
.top { display: flex; gap: 8px; align-items: center; padding: 10px 12px; border-bottom: 1px solid var(--line); }
.top b { flex: 1; font-size: 15px; }
.list { overflow: auto; flex: 1; }
.find { margin: 8px 12px; padding: 6px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: var(--fg); font: inherit; }
.row[hidden] { display: none; }
button, select { font: inherit; color: inherit; }
.row { display: block; width: 100%; text-align: left; padding: 10px 12px; border: 0; border-bottom: 1px solid var(--line); background: none; cursor: pointer; }
.row:hover, .row[aria-current] { background: var(--soft); }
.row[aria-busy=true] { opacity: .5; cursor: progress; }
.row .when { font-weight: 600; }
.row .meta, .muted { color: var(--muted); font-size: 12px; }
.bad { color: var(--bad); font-size: 12px; font-weight: 600; }
.stage { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.screen { flex: 1; position: relative; overflow: hidden; background: var(--soft); }
.screen > .fit { position: absolute; top: 0; left: 0; transform-origin: 0 0; }
.empty { position: absolute; inset: 0; display: grid; place-items: center; color: var(--muted); padding: 24px; text-align: center; }
.bar { display: flex; gap: 10px; align-items: center; padding: 8px 12px; border-top: 1px solid var(--line); }
.bar input[type=range] { flex: 1; accent-color: var(--accent); }
.track { position: relative; flex: 1; display: flex; align-items: center; }
.track input { width: 100%; }
.dot { position: absolute; top: -4px; width: 6px; height: 6px; border-radius: 3px; background: var(--muted); transform: translateX(-3px); pointer-events: none; }
.dot.problem { background: var(--bad); }
.play { width: 32px; height: 32px; border-radius: 16px; border: 1px solid var(--line); background: var(--bg); cursor: pointer; }
.time { font-variant-numeric: tabular-nums; color: var(--muted); font-size: 12px; min-width: 84px; }
.story { max-height: 30%; overflow: auto; border-top: 1px solid var(--line); }
.moment { display: flex; gap: 10px; width: 100%; text-align: left; padding: 6px 12px; border: 0; background: none; cursor: pointer; }
.moment:hover { background: var(--soft); }
.moment .at { color: var(--muted); font-variant-numeric: tabular-nums; min-width: 44px; }
.moment.problem .what { color: var(--bad); }
.note { padding: 8px 12px; background: var(--bad); color: #fff; font-weight: 600; }
.small { padding: 4px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); cursor: pointer; font-size: 12px; }
`

/** An element with its attributes and its children. */
const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Readonly<Record<string, string>> = {},
  ...children: ReadonlyArray<Node | string>
): HTMLElementTagNameMap[K] => {
  const made = document.createElement(tag)
  Object.entries(props).forEach(([name, value]) => made.setAttribute(name, value))
  made.append(...children)
  return made
}

/** An element said busy, or done: its `aria-busy`. */
const busy = (element: Option.Option<Element>, is: boolean) =>
  Option.map(element, (one) => one.setAttribute('aria-busy', String(is)))

/**
 * The viewer drawn into `root`, while the Scope is open: the list of visits, newest first, and the
 * one opened. Never fails; what cannot be read is said in place. Its `destroy` ends it before the
 * Scope does. `viewer` is this for a page without Effect.
 */
export const viewing = Effect.fn('replay.viewer')(function* (root: HTMLElement, options: TViewerOptions = {}) {
  const ask = asking(options)
  /**
   * Run on the viewer's behalf where the page calls in (a listener, a caller outside Effect), in this
   * fiber's services. Each run only forks into the viewer's Scope, which holds what it starts until it
   * closes: so no FiberSet (`FiberSet.makeRuntime`, 1 kB gzipped more for the viewer, scripts/cost.mjs).
   */
  const services = yield* Effect.context()
  // effect-allow(no-run): the edge: the page's listeners and callers outside Effect fork into the viewer's Scope (no FiberSet: 1 kB more)
  const run = Effect.runForkWith(services)
  // effect-allow(no-run): the edge: a caller outside Effect awaits the viewer's answer (refresh, open)
  const run_promise = Effect.runPromiseWith(services)
  /** The viewer's own Scope: `destroy` closes it, and the caller's closing does. */
  const viewer_scope = yield* Scope.fork(yield* Effect.scope)
  /** An effect in the viewer's Scope, so its end ends it: forked, and nobody waits. */
  const on = (effect: Effect.Effect<void>) => {
    run(Effect.forkIn(effect, viewer_scope))
  }
  /** An effect in the viewer's Scope, and a promise that settles as it ends, however it ends. */
  const settled = <A, E>(effect: Effect.Effect<A, E>): Promise<void> =>
    run_promise(Effect.forkIn(effect, viewer_scope).pipe(Effect.flatMap(Fiber.await), Effect.asVoid))

  const shadow = root.shadowRoot ?? root.attachShadow({ mode: 'open' })
  const problems_only = el('input', { type: 'checkbox', 'aria-label': 'Only visits with a problem' })
  const again = el('button', { class: 'small', type: 'button' }, 'Refresh')
  const find = el('input', { class: 'find', type: 'search', placeholder: 'Find a user, a page…', 'aria-label': 'Find a visit' })
  const count = el('span', { class: 'muted' })
  const list = el('div', { class: 'list', role: 'list' })
  const screen = el('div', { class: 'screen' }, el('div', { class: 'empty' }, 'Pick a visit'))
  const play = el('button', { class: 'play', type: 'button', 'aria-label': 'Play' }, '▶')
  const range = el('input', { type: 'range', min: '0', max: '0', value: '0', step: '100', 'aria-label': 'Where in the visit' })
  const track = el('div', { class: 'track' }, range)
  const time = el('span', { class: 'time' }, '0:00 / 0:00')
  const speed = el('select', { 'aria-label': 'Speed' }, el('option', { value: '1' }, '1×'), el('option', { value: '2' }, '2×'), el('option', { value: '4' }, '4×'))
  const forget = el('button', { class: 'small', type: 'button', title: 'Delete this visit for good' }, 'Forget')
  const live = el('button', { class: 'live', type: 'button', 'aria-pressed': 'false', title: 'Play as it happens' }, '● Live')
  const bar = el('div', { class: 'bar' }, play, live, track, time, speed, forget)
  const story = el('div', { class: 'story' })
  const stage = el('div', { class: 'stage' }, screen, bar, story)
  shadow.replaceChildren(
    el('style', {}, STYLE),
    el(
      'div',
      { class: options.list === false ? 'app solo' : 'app' },
      el('div', { class: 'side' }, el('div', { class: 'top' }, el('b', {}, 'Replays'), count, el('label', { class: 'muted' }, problems_only, ' problems'), again), find, list),
      stage,
    ),
  )
  yield* Scope.addFinalizer(viewer_scope, Effect.sync(() => shadow.replaceChildren()))

  /** The visit open, by its name. */
  const opened = yield* Ref.make(Option.none<string>())
  /** The open visit's player, once it is drawn. */
  const player = yield* Ref.make(Option.none<TDomPlayer>())
  /** At the live edge of a followed visit, playing as it happens. */
  const at_edge = yield* Ref.make(false)
  /** How a followed visit goes back to its newest moment. */
  const to_edge = yield* Ref.make(Option.none<Effect.Effect<void>>())
  /** The open visit's own Scope: its player, its clock, its check, its following. */
  const session = yield* Ref.make(Option.none<Scope.Closeable>())

  /** What plays now: `next`, and what played before stopped, its Scope closed and with it all it did. */
  const playing_in = (next: Option.Option<Scope.Closeable>) =>
    Effect.flatMap(
      Ref.getAndSet(session, next),
      Option.match({ onNone: () => Effect.void, onSome: (was) => Scope.close(was, Exit.void) }),
    )

  const fit = (box: HTMLElement, width: number, height: number) => {
    const scale = Math.min(screen.clientWidth / width, screen.clientHeight / height, 1)
    box.style.transform = `translate(${(screen.clientWidth - width * scale) / 2}px, 0) scale(${scale})`
  }

  /** The open visit's place, time and play button, as it is now. */
  const tick = Effect.gen(function* () {
    const playing = yield* Ref.get(player)
    if (Option.isNone(playing)) return
    const made = playing.value
    const [at, total] = [made.time(), made.total()]
    range.max = String(total)
    range.value = String(at)
    time.textContent = `${clock(at)} / ${clock(total)}`
    play.textContent = made.playing() ? '❚❚' : '▶'
    play.setAttribute('aria-label', made.playing() ? 'Pause' : 'Play')
    live.setAttribute('aria-pressed', String(yield* Ref.get(at_edge)))
  })

  const draw_story = (moments: ReadonlyArray<TStoryMoment>, total: number) => {
    track.replaceChildren(
      range,
      ...moments.map((moment) =>
        el('span', { class: `dot${moment.problem ? ' problem' : ''}`, style: `left:${total === 0 ? 0 : (moment.at / total) * 100}%` }),
      ),
    )
    story.replaceChildren(
      ...moments.map((moment) =>
        el(
          'button',
          { class: `moment${is_problem(moment.mark) ? ' problem' : ''}`, type: 'button', 'data-at': String(moment.at) },
          el('span', { class: 'at' }, clock(moment.at)),
          el('span', { class: 'what' }, story_said(moment.mark)),
        ),
      ),
    )
  }

  /**
   * A followed visit: played {@link FOLLOW_LAG_MS} behind its newest moment, and in the open visit's
   * Scope `here`, what it has not got asked for every {@link FOLLOW_MS} and added as it lands.
   */
  const following = Effect.fn('replay.viewer.following')(function* (
    name: string,
    made: TDomPlayer,
    censor: <E extends TDomEvent>(event: E) => E,
    events: ReadonlyArray<TDomEvent>,
    chunks: ReadonlyArray<number>,
    here: Scope.Scope,
  ) {
    const all = yield* Ref.make(events)
    const have = yield* Ref.make<ReadonlySet<number>>(new Set(chunks))
    const newest = (said: ReadonlyArray<TDomEvent>) => said.reduce((latest, event) => Math.max(latest, event.timestamp), 0)
    const edge = Effect.gen(function* () {
      const said = yield* Ref.get(all)
      yield* Ref.set(at_edge, true)
      made.live(Math.max(newest(said) - FOLLOW_LAG_MS, said[0]?.timestamp ?? 0))
    })
    yield* Ref.set(to_edge, Option.some(edge))
    yield* edge
    live.classList.add('on')
    const more = Effect.gen(function* () {
      const asked = yield* Effect.option(ask.open(name, yield* Ref.get(have)))
      if (Option.isNone(asked) || asked.value.events.length === 0) return
      const landed = asked.value
      yield* Ref.update(have, (had) => new Set([...had, ...landed.chunks]))
      const fresh = landed.events.map(censor)
      fresh.forEach((event) => made.add(event))
      draw_story(story_of_dom(yield* Ref.updateAndGet(all, (had) => [...had, ...fresh])), made.total())
    })
    yield* Effect.forkIn(Effect.schedule(more, Schedule.spaced(FOLLOW_MS)), here)
  })

  /** Did the replay draw? Asked once it has had {@link CHECK_MS}: when not, said, and told to the routes. */
  const checking = Effect.fn('replay.viewer.check')(function* (name: string, made: TDomPlayer, events: ReadonlyArray<TDomEvent>) {
    yield* Effect.sleep(CHECK_MS)
    const problem = Option.fromUndefinedOr(drawn_problem(made.iframe.contentDocument, events))
    if (Option.isNone(problem)) return
    stage.prepend(el('div', { class: 'note', role: 'alert' }, `This replay drew nothing (${problem.value}). It has been reported.`))
    yield* Effect.logWarning('A replay drew nothing').pipe(Effect.annotateLogs({ name, problem: problem.value }))
    // Told in the viewer's Scope: opening another visit does not call it off.
    yield* Effect.forkIn(ask.drawn(name, problem.value), viewer_scope)
  })

  /** A visit drawn into the open visit's Scope `here`: its events read, its player made, and what keeps it going. */
  const drawn = Effect.fn('replay.viewer.draw')(function* (name: string, follows: boolean, here: Scope.Scope) {
    const read = yield* Effect.result(ask.open(name))
    if (Result.isFailure(read)) {
      yield* Effect.logWarning('A visit could not be read').pipe(Effect.annotateLogs({ name, status: read.failure.status }))
      screen.replaceChildren(el('div', { class: 'empty' }, 'This visit could not be read.'))
      return
    }
    const censor = censorer()
    const events = read.success.events.map(censor)
    if (events.length === 0 && !follows) {
      screen.replaceChildren(el('div', { class: 'empty' }, 'Nothing of this visit was kept.'))
      return
    }
    const box = el('div', { class: 'fit' })
    screen.replaceChildren(box)
    const made = dom_player(events, { root: box, rules: [...censor_rules()], skip: true, tail: { color: '#2563eb', width: 3, duration: 600 } })
    yield* Ref.set(player, Option.some(made))
    yield* Scope.addFinalizer(
      here,
      Effect.gen(function* () {
        yield* Ref.set(at_edge, false)
        yield* Ref.set(to_edge, Option.none())
        yield* Ref.set(player, Option.none())
        live.classList.remove('on')
        made.destroy()
      }),
    )
    made.on('resize', ({ width, height }) => fit(box, width, height))
    made.speed(Number(speed.value))
    draw_story(story_of_dom(events), made.total())
    if (follows) yield* following(name, made, censor, events, read.success.chunks, here)
    else made.play(0)
    yield* Effect.forkIn(Effect.schedule(tick, Schedule.spaced(TICK_MS)), here)
    yield* Effect.forkIn(checking(name, made, events), here)
    yield* tick
  })

  /** Open one visit: what played before stopped, and this one drawn in a Scope of its own. */
  const open = Effect.fn('replay.viewer.open_visit')(function* (name: string, follows = false) {
    yield* Effect.annotateCurrentSpan({ name, follows })
    const row = Option.fromNullishOr(list.querySelector<HTMLElement>(`[data-name="${CSS.escape(name)}"]`))
    busy(row, true)
    const here = yield* Scope.fork(viewer_scope)
    yield* playing_in(Option.some(here))
    yield* Ref.set(opened, Option.some(name))
    list.querySelectorAll('[aria-current]').forEach((other) => other.removeAttribute('aria-current'))
    Option.map(row, (one) => one.setAttribute('aria-current', 'true'))
    if (options.link !== false && (location.hash === '' || Option.isSome(linked()))) {
      history.replaceState(history.state, '', `#replay=${encodeURIComponent(name)}`)
    }
    screen.replaceChildren(el('div', { class: 'empty' }, 'Loading…'))
    // In its own Scope: opening another visit meanwhile calls this one off, its requests with it.
    yield* Effect.forkIn(drawn(name, follows, here), here).pipe(Effect.flatMap(Fiber.await))
    busy(row, false)
  })

  /** The list asked for again, and drawn. */
  const refresh = Effect.fn('replay.viewer.refresh')(function* () {
    busy(Option.some(again), true)
    again.textContent = 'Loading…'
    const listed = yield* Effect.result(ask.list(problems_only.checked))
    busy(Option.some(again), false)
    again.textContent = 'Refresh'
    if (Result.isFailure(listed)) {
      const forbidden = listed.failure.status === 403
      yield* Effect.logWarning('The replays could not be read').pipe(Effect.annotateLogs({ status: listed.failure.status }))
      list.replaceChildren(el('div', { class: 'empty' }, forbidden ? 'Not signed in: the server’s watch said no.' : 'The replays could not be read.'))
      return
    }
    const replays = listed.success.replays
    count.textContent = String(replays.length)
    if (replays.length === 0) {
      list.replaceChildren(el('div', { class: 'empty' }, 'No visits yet. Open a recorded page and click around.'))
      return
    }
    const now = yield* Clock.currentTimeMillis
    const current = yield* Ref.get(opened)
    list.replaceChildren(
      ...replays.map((replay) => {
        const pages = replay.pages.length > 1 ? `${replay.pages[0]} +${replay.opened - 1}` : (replay.pages[0] ?? '/')
        const tags = Object.entries(replay.tags ?? {}).map(([name, value]) => `${name}: ${value}`)
        const row = el(
          'button',
          { class: 'row', type: 'button', role: 'listitem', 'data-name': replay.name },
          el('div', { class: 'when' }, `${ago(replay.started, now)} · ${clock(replay.last - replay.started)}`),
          el('div', { class: 'meta' }, `${pages} · ${replay.device} · ${replay.browser}`),
          ...(tags.length > 0 ? [el('div', { class: 'meta' }, tags.join(' · '))] : []),
          ...troubles(replay).map((said) => el('div', { class: 'bad' }, said)),
        )
        row.dataset['find'] = [...tags, ...replay.pages, replay.device, replay.browser].join(' ').toLowerCase()
        if (Option.contains(current, replay.name)) row.setAttribute('aria-current', 'true')
        return row
      }),
    )
    found()
  })

  /** Only the rows whose tags, pages or browser hold what was typed. */
  const found = () => {
    const words = find.value.trim().toLowerCase()
    list.querySelectorAll<HTMLElement>('.row').forEach((row) => {
      row.hidden = words !== '' && !(row.dataset['find'] ?? '').includes(words)
    })
  }

  /** The open visit forgotten for good, once asked: the list drawn again without it. */
  const forget_opened = Effect.fn('replay.viewer.forget_opened')(function* () {
    const name = yield* Ref.get(opened)
    if (Option.isNone(name) || !window.confirm('Delete this visit for good?')) return
    forget.textContent = 'Forgetting…'
    busy(Option.some(forget), true)
    const gone = yield* Effect.result(ask.forget(name.value))
    forget.textContent = 'Forget'
    busy(Option.some(forget), false)
    if (Result.isFailure(gone)) {
      window.alert('This visit could not be forgotten.')
      return
    }
    yield* playing_in(Option.none())
    yield* Ref.set(opened, Option.none())
    screen.replaceChildren(el('div', { class: 'empty' }, 'Forgotten.'))
    story.replaceChildren()
    yield* refresh()
  })

  /**
   * The newest visit, once there is one: asked now, and again {@link FOLLOW_MS} after each answer
   * without one. Waited on as it asks, not by `Effect.retry`, 0.3 kB gzipped more for the viewer.
   */
  const newest_name: Effect.Effect<string> = ask.list(false).pipe(
    Effect.map((listed) => Option.fromUndefinedOr(listed.replays[0]?.name)),
    Effect.orElseSucceed(() => Option.none<string>()),
    Effect.flatMap(
      Option.match({
        onSome: Effect.succeed,
        onNone: () => Effect.sleep(FOLLOW_MS).pipe(Effect.andThen(Effect.suspend(() => newest_name))),
      }),
    ),
  )

  const follow = Effect.fn('replay.viewer.follow')(function* (name?: string) {
    if (Predicate.isUndefined(name)) screen.replaceChildren(el('div', { class: 'empty' }, 'Waiting for a visit…'))
    const which = yield* Option.match(Option.fromUndefinedOr(name), { onNone: () => newest_name, onSome: Effect.succeed })
    yield* refresh()
    yield* open(which, true)
  })

  /** The open visit's player, when there is one, and what to do with it. */
  const with_player = (then: (made: TDomPlayer) => Effect.Effect<void>) =>
    Effect.flatMap(Ref.get(player), Option.match({ onNone: () => Effect.void, onSome: then }))

  /** A listener on one of the viewer's elements while its Scope is open: each event heard runs on the viewer's behalf. */
  const listening = <K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    heard: (event: HTMLElementEventMap[K]) => Effect.Effect<void>,
  ) => {
    const listener = (event: HTMLElementEventMap[K]) => on(heard(event))
    return Effect.acquireRelease(
      // effect-allow(no-listener): added in an acquireRelease, so the viewer's Scope takes it off (docs/effect-rules.md); Stream.fromEventListener would cost the viewer 3 kB gzipped (scripts/cost.mjs)
      Effect.sync(() => target.addEventListener(type, listener)),
      () => Effect.sync(() => target.removeEventListener(type, listener)),
    ).pipe(Scope.provide(viewer_scope))
  }
  /** The element an event was heard on, or the nearest around it, that `selector` names. */
  const heard_on = (event: Event, selector: string): Option.Option<HTMLElement> =>
    Option.flatMap(
      Option.liftPredicate(event.target, (target) => target instanceof Element),
      (target) => Option.liftPredicate(target.closest(selector), (one) => one instanceof HTMLElement),
    )

  yield* listening(list, 'click', (event) =>
    Option.match(
      Option.flatMap(heard_on(event, '[data-name]'), (row) => Option.fromUndefinedOr(row.dataset['name'])),
      { onNone: () => Effect.void, onSome: (name) => open(name) },
    ),
  )
  yield* listening(story, 'click', (event) =>
    Option.match(
      Option.map(heard_on(event, '[data-at]'), (row) => Number(row.dataset['at'])),
      {
        onNone: () => Effect.void,
        onSome: (at) =>
          with_player(
            Effect.fnUntraced(function* (made) {
              yield* Ref.set(at_edge, false)
              made.play(Math.max(0, at - LEAD_MS))
              yield* tick
            }),
          ),
      },
    ),
  )
  yield* listening(play, 'click', () =>
    with_player(
      Effect.fnUntraced(function* (made) {
        yield* Ref.set(at_edge, false)
        if (made.playing()) made.pause()
        else made.play(made.time() >= made.total() ? 0 : undefined)
        yield* tick
      }),
    ),
  )
  yield* listening(
    live,
    'click',
    Effect.fnUntraced(function* () {
      const edge = yield* Ref.get(to_edge)
      if (Option.isSome(edge)) yield* edge.value
      yield* tick
    }),
  )
  yield* listening(range, 'input', () =>
    with_player(
      Effect.fnUntraced(function* (made) {
        yield* Ref.set(at_edge, false)
        const was = made.playing()
        made.pause(Number(range.value))
        if (was) made.play()
        yield* tick
      }),
    ),
  )
  yield* listening(speed, 'change', () => with_player((made) => Effect.sync(() => made.speed(Number(speed.value)))))
  yield* listening(problems_only, 'change', () => refresh())
  yield* listening(again, 'click', () => refresh())
  yield* listening(find, 'input', () => Effect.sync(found))
  yield* listening(forget, 'click', () => forget_opened())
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
  ).pipe(Scope.provide(viewer_scope))

  on(
    Effect.gen(function* () {
      yield* refresh()
      const name = options.link === false ? Option.none() : linked()
      if (Option.isSome(name)) yield* open(name.value)
    }),
  )

  return {
    refresh: () => settled(refresh()),
    open: (name: string) => settled(open(name)),
    follow: (name?: string) => settled(follow(name)),
    destroy: () => {
      shadow.replaceChildren()
      run(Scope.close(viewer_scope, Exit.void))
    },
  } satisfies TViewer
})

/**
 * Draw the viewer into `root`: the list of visits, newest first, and the one opened. Never throws;
 * what cannot be read is said in place. {@link viewing}, for a page without Effect: `destroy` ends it.
 */
export const viewer = (root: HTMLElement, options: TViewerOptions = {}): TViewer =>
  // effect-allow(no-run): the edge — viewer() is how a page without Effect draws the console; it runs once, in a Scope its `destroy` closes
  Effect.runSync(Scope.provide(viewing(root, options), Scope.makeUnsafe()))
