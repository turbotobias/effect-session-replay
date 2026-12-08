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
 */
import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'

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
import { is_problem, story_said, type TStoryMoment } from '../story'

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
const linked = (): string | undefined => {
  const said = /^#replay=(.+)$/.exec(location.hash)?.[1]
  return said === undefined ? undefined : decodeURIComponent(said)
}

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
export class ErrorReplayViewer extends Data.TaggedError('ErrorReplayViewer')<{
  readonly status: number
}> {}

/** How the viewer names itself to `drawn` (`PLAYER_NAME`). */
const PLAYER = 'viewer'

/** How long a replay has to draw its first picture before the viewer checks it. */
const CHECK_MS = 2_500

/** How many chunks are asked for at once. */
const AT_ONCE = 4
/** How often a followed visit asks for what it has not got. */
const FOLLOW_MS = 1_500
/** How far behind a followed visit plays: more than a chunk's wait in the tab (2.5 s) and an ask. */
export const FOLLOW_LAG_MS = 4_500

/* ── What it asks ────────────────────────────────────────────────────────── */

const asked = (options: TViewerOptions) => {
  const base = `${options.endpoint ?? DEFAULT_ENDPOINT}/admin/replays`
  const send = options.fetch ?? ((input: string, init: RequestInit) => fetch(input, init))
  const headers = { ...options.headers }
  const answer = (path: string, init: RequestInit = {}) =>
    Effect.tryPromise({
      try: () => send(`${base}${path}`, { ...init, headers: { ...headers, ...Object.fromEntries(new Headers(init.headers)) } }),
      catch: () => new ErrorReplayViewer({ status: 0 }),
    }).pipe(
      Effect.filterOrFail(
        (response) => response.ok,
        (response) => new ErrorReplayViewer({ status: response.status }),
      ),
    )
  const json = <A>(path: string) =>
    answer(path).pipe(
      Effect.flatMap((response) =>
        Effect.tryPromise({ try: () => response.json() as Promise<A>, catch: () => new ErrorReplayViewer({ status: 0 }) }),
      ),
    )
  return {
    list: Effect.fn('replay.viewer.list')(function* (problems: boolean) {
      return yield* json<TReplayList>(problems ? '?story=problem' : '')
    }),
    open: Effect.fn('replay.viewer.open')(function* (name: string, have: ReadonlySet<number> = new Set()) {
      const opened = yield* json<TReplayOpened>(`/${encodeURIComponent(name)}`)
      const fresh = opened.chunks.filter((seq) => !have.has(seq))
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
    forget: (name: string) => answer(`/${encodeURIComponent(name)}/forget`, { method: 'POST' }),
    drawn: (name: string, problem: string) =>
      answer(`/${encodeURIComponent(name)}/drawn`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ player: PLAYER, problem }),
      }).pipe(Effect.ignore),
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

/** When a visit began, as a person says it: `5 min ago`, `yesterday`. */
const ago = (at: number, now = Date.now()): string => {
  const said = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' })
  const minutes = Math.round((at - now) / 60_000)
  if (Math.abs(minutes) < 60) return said.format(minutes, 'minute')
  const hours = Math.round(minutes / 60)
  return Math.abs(hours) < 24 ? said.format(hours, 'hour') : said.format(Math.round(hours / 24), 'day')
}

/** What went wrong in a visit, counted on its row: `2 errors · 1 failed`. */
const troubles = (replay: TReplay): ReadonlyArray<string> => {
  const story = replay.story
  if (story === undefined) return []
  return [
    [story.errors, 'error'],
    [story.failed, 'failed'],
    [story.rage, 'rage tap'],
    [story.dead, 'dead tap'],
  ].flatMap(([count, what]) => (Number(count) > 0 ? [`${count} ${what}${Number(count) > 1 && what !== 'failed' ? 's' : ''}`] : []))
}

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

/** An element with its class and its children. */
const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<Record<string, string>> = {},
  ...children: ReadonlyArray<Node | string>
): HTMLElementTagNameMap[K] => {
  const made = document.createElement(tag)
  for (const [name, value] of Object.entries(props)) if (value !== undefined) made.setAttribute(name, value)
  made.append(...children)
  return made
}

/**
 * Draw the viewer into `root`: the list of visits, newest first, and the one opened. Never throws;
 * what cannot be read is said in place.
 */
export const viewer = (root: HTMLElement, options: TViewerOptions = {}): TViewer => {
  const ask = asked(options)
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

  let player: TDomPlayer | undefined
  let opened: string | undefined
  let ticking = 0
  let checking = 0
  let following = 0
  /** At the live edge of a followed visit, playing as it happens. */
  let at_edge = false
  /** The newest moment a followed visit holds, and how it goes back to it. */
  let to_edge: (() => void) | undefined
  const stop_player = () => {
    window.clearInterval(ticking)
    window.clearTimeout(checking)
    window.clearInterval(following)
    following = 0
    at_edge = false
    to_edge = undefined
    live.classList.remove('on')
    player?.destroy()
    player = undefined
  }

  const fit = (box: HTMLElement, width: number, height: number) => {
    const scale = Math.min(screen.clientWidth / width, screen.clientHeight / height, 1)
    box.style.transform = `translate(${(screen.clientWidth - width * scale) / 2}px, 0) scale(${scale})`
  }

  const tick = () => {
    if (player === undefined) return
    const [at, total] = [player.time(), player.total()]
    range.max = String(total)
    range.value = String(at)
    time.textContent = `${clock(at)} / ${clock(total)}`
    play.textContent = player.playing() ? '❚❚' : '▶'
    play.setAttribute('aria-label', player.playing() ? 'Pause' : 'Play')
    live.setAttribute('aria-pressed', String(at_edge))
  }

  const draw_story = (moments: ReadonlyArray<TStoryMoment>, total: number) => {
    track.replaceChildren(
      range,
      ...moments.map((moment) =>
        el('span', { class: `dot${moment.problem ? ' problem' : ''}`, style: `left:${total === 0 ? 0 : (moment.at / total) * 100}%` }),
      ),
    )
    story.replaceChildren(
      ...moments.map((moment) => {
        const row = el(
          'button',
          { class: `moment${is_problem(moment.mark) ? ' problem' : ''}`, type: 'button' },
          el('span', { class: 'at' }, clock(moment.at)),
          el('span', { class: 'what' }, story_said(moment.mark)),
        )
        row.addEventListener('click', () => {
          at_edge = false
          player?.play(Math.max(0, moment.at - 1_500))
          tick()
        })
        return row
      }),
    )
  }

  const open = async (name: string, follows = false) => {
    const row = list.querySelector<HTMLElement>(`[data-name="${CSS.escape(name)}"]`)
    row?.setAttribute('aria-busy', 'true')
    stop_player()
    opened = name
    for (const other of list.querySelectorAll('[aria-current]')) other.removeAttribute('aria-current')
    row?.setAttribute('aria-current', 'true')
    if (options.link !== false && (location.hash === '' || linked() !== undefined)) {
      history.replaceState(history.state, '', `#replay=${encodeURIComponent(name)}`)
    }
    screen.replaceChildren(el('div', { class: 'empty' }, 'Loading…'))
    const exit = await Effect.runPromiseExit(ask.open(name))
    row?.setAttribute('aria-busy', 'false')
    if (opened !== name) return
    if (Exit.isFailure(exit)) {
      screen.replaceChildren(el('div', { class: 'empty' }, 'This visit could not be read.'))
      return
    }
    const censor = censorer()
    const events = exit.value.events.map(censor)
    if (events.length === 0 && !follows) {
      screen.replaceChildren(el('div', { class: 'empty' }, 'Nothing of this visit was kept.'))
      return
    }
    const box = el('div', { class: 'fit' })
    screen.replaceChildren(box)
    const made = dom_player(events, { root: box, rules: [...censor_rules()], skip: true, tail: { color: '#2563eb', width: 3, duration: 600 } })
    player = made
    made.on('resize', ({ width, height }) => fit(box, width, height))
    made.speed(Number(speed.value))
    draw_story(story_of_dom(events), made.total())
    if (follows) {
      const all = [...events]
      const have = new Set(exit.value.chunks)
      const newest = () => all.reduce((latest, event) => Math.max(latest, event.timestamp), 0)
      to_edge = () => {
        at_edge = true
        made.live(Math.max(newest() - FOLLOW_LAG_MS, all[0]?.timestamp ?? 0))
      }
      to_edge()
      live.classList.add('on')
      let asking = false
      following = window.setInterval(() => {
        if (asking || player !== made) return
        asking = true
        void Effect.runPromiseExit(ask.open(name, have)).then((more) => {
          asking = false
          if (player !== made || Exit.isFailure(more) || more.value.events.length === 0) return
          for (const seq of more.value.chunks) have.add(seq)
          const fresh = more.value.events.map(censor)
          for (const event of fresh) made.add(event)
          all.push(...fresh)
          draw_story(story_of_dom(all), made.total())
        })
      }, FOLLOW_MS)
    } else made.play(0)
    ticking = window.setInterval(tick, 200)
    checking = window.setTimeout(() => {
      const problem = drawn_problem(made.iframe.contentDocument, events)
      if (problem === undefined || player !== made) return
      stage.prepend(el('div', { class: 'note', role: 'alert' }, `This replay drew nothing (${problem}). It has been reported.`))
      void Effect.runPromise(ask.drawn(name, problem))
    }, CHECK_MS)
    tick()
  }

  const refresh = async () => {
    again.setAttribute('aria-busy', 'true')
    again.textContent = 'Loading…'
    const exit = await Effect.runPromiseExit(ask.list(problems_only.checked))
    again.setAttribute('aria-busy', 'false')
    again.textContent = 'Refresh'
    if (Exit.isFailure(exit)) {
      const status = Exit.findErrorOption(exit)
      const forbidden = status._tag === 'Some' && status.value.status === 403
      list.replaceChildren(el('div', { class: 'empty' }, forbidden ? 'Not signed in: the server’s watch said no.' : 'The replays could not be read.'))
      return
    }
    const replays = exit.value.replays
    count.textContent = String(replays.length)
    if (replays.length === 0) {
      list.replaceChildren(el('div', { class: 'empty' }, 'No visits yet. Open a recorded page and click around.'))
      return
    }
    list.replaceChildren(
      ...replays.map((replay) => {
        const pages = replay.pages.length > 1 ? `${replay.pages[0]} +${replay.opened - 1}` : (replay.pages[0] ?? '/')
        const tags = Object.entries(replay.tags ?? {}).map(([name, value]) => `${name}: ${value}`)
        const row = el(
          'button',
          { class: 'row', type: 'button', role: 'listitem', 'data-name': replay.name },
          el('div', { class: 'when' }, `${ago(replay.started)} · ${clock(replay.last - replay.started)}`),
          el('div', { class: 'meta' }, `${pages} · ${replay.device} · ${replay.browser}`),
          ...(tags.length > 0 ? [el('div', { class: 'meta' }, tags.join(' · '))] : []),
          ...troubles(replay).map((said) => el('div', { class: 'bad' }, said)),
        )
        row.dataset['find'] = [...tags, ...replay.pages, replay.device, replay.browser].join(' ').toLowerCase()
        if (replay.name === opened) row.setAttribute('aria-current', 'true')
        row.addEventListener('click', () => void open(replay.name))
        return row
      }),
    )
    found()
  }

  /** Only the rows whose tags, pages or browser hold what was typed. */
  const found = () => {
    const words = find.value.trim().toLowerCase()
    for (const row of list.querySelectorAll<HTMLElement>('.row')) row.hidden = words !== '' && !(row.dataset['find'] ?? '').includes(words)
  }

  play.addEventListener('click', () => {
    if (player === undefined) return
    at_edge = false
    if (player.playing()) player.pause()
    else player.play(player.time() >= player.total() ? 0 : undefined)
    tick()
  })
  live.addEventListener('click', () => {
    to_edge?.()
    tick()
  })
  range.addEventListener('input', () => {
    if (player === undefined) return
    at_edge = false
    const was = player.playing()
    player.pause(Number(range.value))
    if (was) player.play()
    tick()
  })
  speed.addEventListener('change', () => player?.speed(Number(speed.value)))
  problems_only.addEventListener('change', () => void refresh())
  again.addEventListener('click', () => void refresh())
  find.addEventListener('input', found)
  const forget_opened = async () => {
    const name = opened
    if (name === undefined || !window.confirm('Delete this visit for good?')) return
    forget.textContent = 'Forgetting…'
    forget.setAttribute('aria-busy', 'true')
    const exit = await Effect.runPromiseExit(ask.forget(name))
    forget.textContent = 'Forget'
    forget.setAttribute('aria-busy', 'false')
    if (Exit.isFailure(exit)) {
      window.alert('This visit could not be forgotten.')
      return
    }
    stop_player()
    opened = undefined
    screen.replaceChildren(el('div', { class: 'empty' }, 'Forgotten.'))
    story.replaceChildren()
    await refresh()
  }
  forget.addEventListener('click', () => void forget_opened())
  const resized = new ResizeObserver(() => {
    const box = screen.querySelector<HTMLElement>('.fit')
    const frame = box?.querySelector('iframe')
    if (box && frame) fit(box, frame.offsetWidth, frame.offsetHeight)
  })
  resized.observe(screen)

  void refresh().then(() => {
    const name = options.link === false ? undefined : linked()
    if (name !== undefined) void open(name)
  })
  /** The newest visit, once there is one. */
  const newest_name = async (): Promise<string> => {
    for (;;) {
      const exit = await Effect.runPromiseExit(ask.list(false))
      const first = Exit.isSuccess(exit) ? exit.value.replays[0]?.name : undefined
      if (first !== undefined) return first
      await new Promise((done) => window.setTimeout(done, FOLLOW_MS))
    }
  }

  const follow = async (name?: string) => {
    if (name === undefined) screen.replaceChildren(el('div', { class: 'empty' }, 'Waiting for a visit…'))
    const which = name ?? (await newest_name())
    await refresh()
    await open(which, true)
  }

  return {
    refresh,
    open: (name: string) => open(name),
    follow,
    destroy: () => {
      stop_player()
      resized.disconnect()
      shadow.replaceChildren()
    },
  }
}
