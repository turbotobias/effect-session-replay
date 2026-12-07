/**
 * The tab's half of the marks format (`tt1`, `effect-session-replay/marks`): records a
 * visit for the product's owner to replay — not the page itself, but where
 * the pointer went, what was clicked and scrolled, which pages, and the marks
 * that tell what the reader did (a link to another site, the product's chat,
 * copying, leaving the tab, how far down each page). turbotobias.com made it
 * for pages that are its own HTML (2026-12-03); the core took it whole
 * (v0.3.0), its parts that are the product's turned into seams.
 *
 * - **Nothing typed is in it**: a key press is only that, and a click names
 *   what was clicked, never a field's value. What the product marks
 *   (`ReplayMarksBlocks.unnamed`) names nothing either, and a click in its chat
 *   (`ReplayMarksBlocks.chat`) is the chat opened, not a click.
 * - **A visit goes from page to page as page loads**, so where the recording
 *   is (its id, the next chunk, the tally so far) is kept in the tab's
 *   `sessionStorage`, which goes when the tab does. No cookie, nothing kept
 *   longer. Half an hour away starts a new visit.
 * - **Who is never recorded** is the gate's (`effect-session-replay/gate`), decided by
 *   the product's first load before it loads this chunk; a private page
 *   (`ReplayPages.private`) records nothing here either.
 * - **It costs little**: it starts once the page is idle, throttles what
 *   moves, sends a chunk every five seconds (sooner if it grows), gzipped, and
 *   a closing page's last small chunk as it is, by beacon. It records at most
 *   30 minutes and `MARKS_MAX_CHUNKS` chunks.
 *
 * The seams it reads: `ReplayTransport` (where it sends), `ReplayPages` (where
 * the tab is, the pages it keeps nothing on), `ReplayMarksBlocks` and `ReplayMarksTags`
 * (what the product says of its pages and its reader), and the product's
 * `HttpClient`.
 *
 * @see ../marks — what it writes
 * @see ../server-marks — where it goes
 */
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http'

import { MARKS_FORMAT, MARKS_MAX_CHUNKS, MAX_RECORDING_MS, type TMarkEvent } from '../marks/format'
import { MarksTallyState, new_tally, type TMarksTally } from '../marks/tally'
import { marks_path, type MarksClient } from '../marks/visit'
import { StorySummary } from '../domain/story'
import { ReplayMarksBlocks, ReplayPages, ReplayMarksTags, ReplayStory, ReplayTransport } from '../seams'
import { collect_story, spaced_text, type TStoryCollector } from '../story/collect'
import { STORY_NONE, story_counted, type TStoryMark } from '../story/mark'

/** A chunk goes up every 5 seconds, or sooner if it grows. */
export const MARKS_FLUSH_MS = 5000
const FLUSH_EVENTS = 500
/** About what `sendBeacon()` and `fetch(…, { keepalive })` can carry, in characters (some are 2 bytes). */
const BEACON_CHARS = 30_000
/** A tab quiet this long starts a new visit when it comes back. */
export const NEW_VISIT_MS = 30 * 60 * 1000
const MOVE_MS = 100
const SCROLL_MS = 150
const KEY_MS = 1000
const RESIZE_MS = 250
const UTM = ['source', 'medium', 'campaign', 'term', 'content'] as const
/** The click ids ad networks add to their links: the name is kept, never the id. */
const AD_IDS = ['gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid', 'li_fat_id', 'ttclid', 'twclid', 'rdt_cid', 'yclid']
/** A field: what is clicked in it names nothing, whatever the product says. */
const FIELDS = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]'

/** Where the tab keeps its visit, when the product names nowhere else (turbotobias: `tt-replay`). */
export const MARKS_VISIT_KEY = 'effect-session-replay-marks'

/** Where the recording is, kept in the tab between its pages. */
export const MarksVisit = Schema.Struct({
  id: Schema.String.check(Schema.isUUID()),
  /** The next chunk's number. */
  seq: Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 0, maximum: MARKS_MAX_CHUNKS })),
  startedAt: Schema.Number,
  /** When the tab last wrote it. */
  at: Schema.Number,
  paths: Schema.Array(Schema.String.check(Schema.isMaxLength(300))).check(Schema.isMaxLength(50)),
  tally: MarksTallyState,
  chattedBefore: Schema.Boolean,
  openedChat: Schema.Boolean,
  wrote: Schema.Boolean,
  stopped: Schema.Boolean,
  /** What the visit's story says so far (v0.4.0): a visit kept by an older recorder has none yet. */
  story: Schema.optionalKey(StorySummary),
})
export type TMarksVisit = typeof MarksVisit.Type

const decode_visit = Schema.decodeUnknownOption(Schema.fromJsonString(MarksVisit))

/** What the recorder needs of the tab: the browser's, or a test's. */
export type TMarksTab = {
  readonly window: Window
  readonly document: Document
  readonly now: () => number
  /** Where the tab is: the product's `ReplayPages.here`. */
  readonly path: () => string
  /** Send a small body as the page goes (`navigator.sendBeacon`): whether the browser took it. */
  readonly beacon: (url: string, body: Blob) => boolean
}

/** The browser's own tab, where the product's pages say it is. */
export const marks_tab = (here: () => string): TMarksTab => ({
  window,
  document,
  now: () => Date.now(),
  path: here,
  beacon: (url, body) => typeof navigator.sendBeacon === 'function' && navigator.sendBeacon(url, body),
})

/** What a product says to the marks recorder beside its seams. */
export type TMarksOptions = {
  /** The tab to record: the browser's by default; a test gives its own window. */
  readonly tab?: TMarksTab
  /** Where the tab keeps its visit between pages: {@link MARKS_VISIT_KEY} by default. */
  readonly visit_key?: string
}

/** A recording, as the page that started it holds it. */
export type TMarksRecording = {
  /** The visit's id, or nothing when this page records nothing. */
  readonly id: () => string | null
  /** Events gathered and not yet sent (a test's window on it). */
  readonly pending: () => number
  /** Send what is gathered now: what the timer and a hidden tab do. */
  readonly flush: (leaving: boolean) => void
  /** Stop for good: what is gathered goes, and nothing after. */
  readonly stop: () => void
}

const NOT_RECORDING: TMarksRecording = { id: () => null, pending: () => 0, flush: () => {}, stop: () => {} }

/** The tab's storage, and what it keeps under `key`: never a throw, for a private window can refuse. */
const read_storage = Option.liftThrowable((storage: Storage, key: string): string | null => storage.getItem(key))
const write_storage = Option.liftThrowable((storage: Storage, key: string, value: string): void =>
  storage.setItem(key, value),
)

const words = (text: string | null | undefined, max: number) =>
  (text ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

const host_of = Option.liftThrowable((address: string) => new URL(address))

/** A UUID for a new visit: the browser's, or one made of its random numbers where it has none (an address not https). */
const uuid = (win: Window): string => {
  if (typeof win.crypto.randomUUID === 'function') return win.crypto.randomUUID()
  const bytes = win.crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** A function that runs at most every `ms`, and once more after the last call. */
const throttle = (now: () => number, ms: number, run: () => void) => {
  let last = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  return () => {
    const wait = last + ms - now()
    if (wait <= 0) {
      last = now()
      run()
    } else
      timer ??= setTimeout(() => {
        timer = undefined
        last = now()
        run()
      }, wait)
  }
}

/** What the device is, and how they came: the first chunk's `e`. */
export const describe_client = (win: Window, chatted_before: boolean): typeof MarksClient.Encoded => {
  const nav: unknown = win.navigator
  const field = (value: unknown, key: string): unknown =>
    typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined
  const connection = field(nav, 'connection')
  const memory = field(nav, 'deviceMemory')
  const effective = field(connection, 'effectiveType')
  const save_data = field(connection, 'saveData')
  const matches = (query: string) => typeof win.matchMedia === 'function' && win.matchMedia(query).matches
  const query = new URLSearchParams(win.location.search)
  const utm: Record<string, string> = {}
  for (const key of UTM) {
    const value = query.get(`utm_${key}`)
    if (value) utm[key] = value.slice(0, 100)
  }
  const ad = AD_IDS.find((id) => query.has(id))
  const referrer = win.document.referrer
  return {
    time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    languages: [...win.navigator.languages].slice(0, 5),
    screen: [win.screen.width, win.screen.height],
    pixel_ratio: Math.round(win.devicePixelRatio * 100) / 100,
    touch_points: win.navigator.maxTouchPoints,
    dark: matches('(prefers-color-scheme: dark)'),
    reduced_motion: matches('(prefers-reduced-motion: reduce)'),
    standalone: matches('(display-mode: standalone)'),
    cores: win.navigator.hardwareConcurrency,
    ...(typeof memory === 'number' ? { memory } : {}),
    ...(typeof effective === 'string' && effective !== '' ? { connection: effective } : {}),
    ...(typeof save_data === 'boolean' ? { save_data } : {}),
    landing: win.location.pathname,
    ...(referrer ? { referrer: referrer.slice(0, 300) } : {}),
    ...(Object.keys(utm).length > 0 ? { utm } : {}),
    ...(ad === undefined ? {} : { ad }),
    chatted_before,
  }
}

const gzip = (text: string) =>
  Effect.tryPromise(() =>
    new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(),
  )

/** One chunk, sent: by beacon as the page goes when it is small, else gzipped. Never a failure: a chunk lost is a gap. */
const send = Effect.fn('replay.marks.send')(function* (tab: TMarksTab, url: string, json: string, leaving: boolean) {
  yield* Effect.annotateCurrentSpan({ 'replay.chars': json.length, 'replay.leaving': leaving })
  // A closing page may not live long enough to compress, so a small last chunk goes as it is.
  if (leaving && json.length < BEACON_CHARS && tab.beacon(url, new Blob([json], { type: 'application/json' }))) return
  const body = yield* gzip(json)
  const client = yield* HttpClient.HttpClient
  yield* client
    .execute(
      HttpClientRequest.post(url).pipe(HttpClientRequest.bodyUint8Array(new Uint8Array(body), 'application/octet-stream')),
    )
    .pipe(Effect.provideService(FetchHttpClient.RequestInit, { keepalive: body.byteLength < BEACON_CHARS }))
}, (effect) => Effect.ignore(effect))

/**
 * Start recording this page, as a new visit or the next page of one — now.
 * A product calls {@link record_marks}, which waits for the page's first
 * idle moment; a test calls this with its own tab.
 */
export const start_marks = Effect.fn('replay.marks.start')(function* (options: TMarksOptions = {}) {
  const context = yield* Effect.context<HttpClient.HttpClient>()
  const run = Effect.runForkWith(context)
  const { base } = yield* ReplayTransport
  const pages = yield* ReplayPages
  const blocks = yield* ReplayMarksBlocks
  const tags = yield* ReplayMarksTags
  const story = yield* ReplayStory
  const tab = options.tab ?? marks_tab(pages.here)
  const key = options.visit_key ?? MARKS_VISIT_KEY
  const { window: win, document: doc } = tab
  const storage = Option.getOrUndefined(Option.liftThrowable(() => win.sessionStorage)())
  if (pages.private.test(tab.path())) return NOT_RECORDING

  const read_visit = (): TMarksVisit | undefined =>
    storage === undefined
      ? undefined
      : Option.getOrUndefined(Option.flatMap(read_storage(storage, key), decode_visit))
  const write_visit = (value: TMarksVisit) => {
    // Full, or not allowed: the next page starts a recording of its own.
    if (storage !== undefined) write_storage(storage, key, JSON.stringify(value))
  }

  const kept = read_visit()
  const fresh = kept !== undefined && tab.now() - kept.at < NEW_VISIT_MS
  if (fresh && (kept.stopped || tab.now() - kept.startedAt > MAX_RECORDING_MS)) return NOT_RECORDING

  let visit: TMarksVisit =
    fresh && kept !== undefined
      ? kept
      : {
          id: uuid(win),
          seq: 0,
          startedAt: tab.now(),
          at: tab.now(),
          paths: [],
          tally: new_tally().state(),
          chattedBefore: tags.wrote(),
          openedChat: false,
          wrote: false,
          stopped: false,
        }
  let tally: TMarksTally = new_tally(visit.tally)
  let paths = [...visit.paths]
  let events: Array<TMarkEvent> = []
  let recording = true
  const now = () => Math.max(0, tab.now() - visit.startedAt)

  const save = () =>
    write_visit({ ...visit, at: tab.now(), paths, tally: tally.state(), stopped: visit.stopped || !recording })

  const push = (event: TMarkEvent) => {
    if (!recording) return
    events.push(event)
    tally.add(event)
    if (event.t > MAX_RECORDING_MS) return stop()
    if (events.length >= FLUSH_EVENTS) flush(false)
  }

  /** How far down the page the bottom of the window is, in %. */
  const seen_pct = (): number => {
    const height = doc.documentElement.scrollHeight
    return height ? Math.min(100, Math.round(((win.scrollY + win.innerHeight) / height) * 100)) : 100
  }

  // How far down this page they got: marked when it grows, before they leave it, and before a chunk goes.
  const depth = { pct: 0, marked: 0 }
  const mark_depth = () => {
    depth.pct = Math.max(depth.pct, seen_pct())
    if (depth.pct <= depth.marked) return
    depth.marked = depth.pct
    push({ k: 'depth', t: now(), path: tab.path().slice(0, 300), pct: depth.pct })
  }

  const mark_chat = () => {
    if (visit.openedChat) return
    visit = { ...visit, openedChat: true }
    push({ k: 'chat', t: now() })
  }
  const check_wrote = () => {
    if (visit.wrote || visit.chattedBefore || !tags.wrote()) return
    visit = { ...visit, wrote: true }
    push({ k: 'wrote', t: now() })
  }

  /** What they did so far, with the story's summary: its rage is the tally's, counted from the clicks. */
  const summary_now = () => {
    const said = tally.summary()
    return { ...said, story: { ...(visit.story ?? STORY_NONE), rage: Math.min(100_000, said.rage) } }
  }

  /** A mark of the visit's story (v0.4.0): counted, and kept as the marks' own kind. */
  const story_mark = (mark: TStoryMark, kept: boolean) => {
    if (!recording) return
    visit = { ...visit, story: story_counted(visit.story ?? STORY_NONE, mark) }
    if (!kept) return
    const t = Math.max(0, mark.at - visit.startedAt)
    switch (mark.k) {
      case 'error':
        return push({ k: 'error', t, what: mark.what, where: mark.where })
      case 'request':
        return push({ k: 'request', t, method: mark.method, path: mark.path, status: mark.status, ms: mark.ms })
      case 'dead':
        return push({ k: 'dead', t, x: mark.x, y: mark.y, tag: mark.tag, text: mark.text })
      case 'load':
        return push({ k: 'load', t, path: mark.path, ms: mark.ms })
      case 'step':
        return push({ k: 'step', t, name: mark.name })
      case 'rage':
        return
    }
  }

  const chunk_url = () => {
    const last = events.at(-1)?.t ?? now()
    const query = new URLSearchParams({
      id: visit.id,
      seq: String(visit.seq),
      d: String(Math.round(last)),
      paths: paths.join(','),
      s: JSON.stringify(summary_now()),
      f: MARKS_FORMAT,
    })
    if (visit.seq === 0) {
      const language = tags.language()
      if (language) query.set('lang', language)
      if (win.innerWidth && win.innerHeight) {
        query.set('w', String(win.innerWidth))
        query.set('h', String(win.innerHeight))
      }
      Option.map(host_of(doc.referrer), (referrer) => {
        if (referrer.origin !== win.location.origin) query.set('ref', referrer.hostname)
      })
      query.set('e', JSON.stringify(describe_client(win, visit.chattedBefore)))
    }
    visit = { ...visit, seq: visit.seq + 1 }
    return `${marks_path(base)}?${query}`
  }

  const flush = (leaving: boolean) => {
    if (events.length === 0) return save()
    if (visit.seq >= MARKS_MAX_CHUNKS) return stop()
    const url = chunk_url()
    const json = JSON.stringify(events)
    events = []
    save()
    run(send(tab, url, json, leaving))
  }

  /** The page they are on, as it opens or comes back from the back-forward cache. */
  const opened = () => {
    const path = tab.path()
    if (paths.at(-1) !== path && paths.length < 50) paths.push(path.slice(0, 300))
    depth.pct = 0
    depth.marked = 0
    if (visit.seq === 0 && events.length === 0 && tally.duration() === 0) push({ k: 'start', t: 0, format: MARKS_FORMAT })
    push({
      k: 'page',
      t: now(),
      path: path.slice(0, 300),
      title: doc.title.slice(0, 200),
      w: win.innerWidth,
      h: win.innerHeight,
      dh: doc.documentElement.scrollHeight,
    })
    if (win.scrollX || win.scrollY) push({ k: 'scroll', t: now(), x: Math.round(win.scrollX), y: Math.round(win.scrollY) })
    depth.pct = seen_pct()
  }

  let pointer = { x: 0, y: 0, touch: false }
  const send_pointer = throttle(tab.now, MOVE_MS, () =>
    push({ k: pointer.touch ? 'touch' : 'move', t: now(), x: pointer.x, y: pointer.y }),
  )
  const on_pointer = (event: PointerEvent) => {
    pointer = { x: Math.round(event.clientX), y: Math.round(event.clientY), touch: event.pointerType === 'touch' }
    send_pointer()
  }
  const on_touch = (event: TouchEvent) => {
    const touch = event.touches[0]
    if (touch === undefined) return
    pointer = { x: Math.round(touch.clientX), y: Math.round(touch.clientY), touch: true }
    send_pointer()
  }
  const on_scroll = throttle(tab.now, SCROLL_MS, () => {
    depth.pct = Math.max(depth.pct, seen_pct())
    push({ k: 'scroll', t: now(), x: Math.round(win.scrollX), y: Math.round(win.scrollY) })
  })
  const on_key = throttle(tab.now, KEY_MS, () => push({ k: 'key', t: now() }))
  const on_resize = throttle(tab.now, RESIZE_MS, () =>
    push({ k: 'resize', t: now(), w: win.innerWidth, h: win.innerHeight, dh: doc.documentElement.scrollHeight }),
  )

  /** A few words of what was clicked, never what a field holds, nor what the product marks. */
  const clicked_text = (target: Element): string => {
    if (target.closest(`${FIELDS}, ${blocks.unnamed}`)) return ''
    const control = target.closest('a, button, [role="button"], label, summary') ?? target
    return words(control.getAttribute('aria-label') || spaced_text(control), 60)
  }

  // The product's chat, whose clicks come from inside its own root; links to other sites.
  const on_click = (event: MouseEvent) => {
    const target = event.target instanceof Element ? event.target : null
    if (blocks.chat !== null && target?.closest(blocks.chat.within)) return mark_chat()
    push({
      k: 'click',
      t: now(),
      x: Math.round(event.clientX),
      y: Math.round(event.clientY),
      tag: (target?.tagName.toLowerCase() ?? '').slice(0, 20),
      text: target ? clicked_text(target) : '',
    })
    const link = target?.closest('a[href]')
    if (!(link instanceof HTMLAnchorElement) || link.origin === win.location.origin) return
    push({
      k: 'link',
      t: now(),
      href: link.href.slice(0, 300),
      text: words(spaced_text(link).trim() || link.getAttribute('aria-label'), 60),
    })
  }
  // What they copied, unless it was out of a field, which is theirs, or out of what names nothing: the product's
  // marked parts and its chat (v0.3.2), where a reader's own words or details are shown outside any field.
  const unnamed = blocks.chat === null ? `${FIELDS}, ${blocks.unnamed}` : `${FIELDS}, ${blocks.unnamed}, ${blocks.chat.within}`
  const element_of = (node: Node | null | undefined): Element | null =>
    node === null || node === undefined ? null : node instanceof Element ? node : node.parentElement
  const on_copy = () => {
    const active = doc.activeElement
    const field = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement
    const selection = win.getSelection()
    const kept_back = [selection?.anchorNode, selection?.focusNode].some((node) => {
      const element = element_of(node)
      return element !== null && element.closest(unnamed) !== null
    })
    const text = field || kept_back ? '' : words(selection?.toString(), 80)
    push(text ? { k: 'copy', t: now(), text } : { k: 'copy', t: now() })
  }
  const on_visibility = () => {
    if (doc.visibilityState === 'hidden') {
      mark_depth()
      push({ k: 'hidden', t: now() })
      flush(true)
    } else push({ k: 'visible', t: now() })
  }
  const on_page_hide = () => {
    mark_depth()
    flush(true)
  }
  // Back from the back-forward cache: another page of the visit may have recorded since, so take up where it is.
  const on_page_show = (event: PageTransitionEvent) => {
    if (!event.persisted) return
    const latest = read_visit()
    if (latest === undefined || latest.id !== visit.id || latest.stopped) return stop()
    visit = latest
    tally = new_tally(latest.tally)
    paths = [...latest.paths]
    events = []
    opened()
  }

  const timer = setInterval(() => {
    mark_depth()
    check_wrote()
    flush(false)
  }, MARKS_FLUSH_MS)

  const passive = { passive: true } as const
  const unlisten: Array<() => void> = []
  const listen = <K extends keyof WindowEventMap>(
    type: K,
    listener: (event: WindowEventMap[K]) => void,
    options: AddEventListenerOptions = {},
  ) => {
    win.addEventListener(type, listener, options)
    unlisten.push(() => win.removeEventListener(type, listener, options))
  }
  listen('pointermove', on_pointer, passive)
  listen('pointerdown', on_pointer, passive)
  listen('touchmove', on_touch, passive)
  listen('scroll', on_scroll, passive)
  listen('keydown', on_key, passive)
  listen('resize', on_resize, passive)
  listen('click', on_click, { capture: true, passive: true })
  listen('copy', on_copy)
  listen('pagehide', on_page_hide)
  listen('pageshow', on_page_show)
  doc.addEventListener('visibilitychange', on_visibility)
  unlisten.push(() => doc.removeEventListener('visibilitychange', on_visibility))
  const chat_opened = blocks.chat?.opened
  if (chat_opened !== undefined) {
    win.addEventListener(chat_opened, mark_chat)
    unlisten.push(() => win.removeEventListener(chat_opened, mark_chat))
  }

  const unnamed_story = blocks.chat === null ? blocks.unnamed : `${blocks.unnamed}, ${blocks.chat.within}`
  let collector: TStoryCollector | null = null

  /** At 30 minutes, or as many chunks as the Worker takes: the rest of the visit is not recorded. */
  const stop = () => {
    if (!recording) return
    mark_depth()
    collector?.stop()
    recording = false
    clearInterval(timer)
    for (const off of unlisten.splice(0)) off()
    visit = { ...visit, stopped: true }
    // What was gathered goes; nothing after.
    flush(true)
    save()
  }

  opened()
  // After the page's first events: what the page said and its load come after `start` and `page`.
  if (story.on)
    collector = collect_story({
      win,
      now: tab.now,
      path: tab.path,
      own: [marks_path(base)],
      unnamed: unnamed_story,
      cut: story.cut,
      rage: false,
      emit: story_mark,
    })
  return {
    id: () => visit.id,
    pending: () => events.length,
    flush,
    stop,
  } satisfies TMarksRecording
})

/** Once the page has loaded and the browser has a moment. */
export const page_idle: Effect.Effect<void> = Effect.callback<void>((resume) => {
  const go = () => resume(Effect.void)
  const when_idle = () =>
    typeof requestIdleCallback === 'function' ? requestIdleCallback(go, { timeout: 3000 }) : setTimeout(go, 200)
  if (document.readyState === 'complete') when_idle()
  else addEventListener('load', when_idle, { once: true })
})

/**
 * Record this page, once it is idle: what a product's client calls after its
 * gate let the tab record (`effect-session-replay/gate`), with its seams and its
 * `HttpClient` provided.
 */
export const record_marks = (options: TMarksOptions = {}) => page_idle.pipe(Effect.andThen(start_marks(options)))
