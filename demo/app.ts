/**
 * The app on the demo's left: a booking page recorded by `record()`, as any app would be. A browser
 * that asks not to be tracked (GPC, DNT) is not recorded, as everywhere; here it may say yes.
 */
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as ManagedRuntime from 'effect/ManagedRuntime'

import { record } from '../src/browser'
import { not_recorded, tab_now } from '../src/gate'
import { ReplayGate, ReplayPages, ReplayTags, ReplayTransport } from '../src/seams'
import type { TDemoPage } from './server'

const base = new URL('.', location.href).pathname.replace(/\/$/, '')
const endpoint = `${base}/api` as `/${string}`
const tags = { user: 'you' }
const NO_PAGE = /(?!)/
const AGREED = 'demo-agreed'

const $ = <E extends HTMLElement>(selector: string) => document.querySelector<E>(selector)!

/** The recorder sends with the browser's `fetch`; what is for the replay's server goes to the one in the page around. */
const server = (window.parent as TDemoPage).demo_server
if (server !== undefined) {
  const over_the_network = window.fetch.bind(window)
  window.fetch = (input, init) =>
    typeof input === 'string' && input.startsWith(`${endpoint}/`) ? server(input, init) : over_the_network(input, init)
}

/** Recording for a visitor who said yes here, though their browser asks not to be tracked. */
const agreed = () => {
  const recorder = ManagedRuntime.make(
    Layer.mergeAll(
      ReplayGate.layer({ cookie: 'replay' }),
      ReplayPages.layer({ private: NO_PAGE }),
      ReplayTransport.layer(endpoint),
      Layer.succeed(ReplayTags, { now: () => tags }),
    ),
  )
  recorder.runFork(
    Effect.gen(function* () {
      sessionStorage.setItem(AGREED, '1')
      const { record_page } = yield* Effect.promise(() => import('../src/record-dom'))
      return yield* record_page({ canvas: '#room' })
    }),
  )
}

const why = not_recorded(tab_now(), { cookie: 'replay', private: NO_PAGE })
if (why === null) record({ endpoint, tags, canvas: '#room' })
else if (why === 'asked' && sessionStorage.getItem(AGREED) !== null) agreed()
else {
  const said = {
    asked: 'Your browser asks sites not to track it, so nothing is recorded. That is the default.',
    machine: 'An automated browser is never recorded.',
    owner: 'This browser opted out (the replay=off cookie).',
    unable: 'This browser cannot record.',
    private: 'This page is private.',
  }[why]
  const note = $('#not')
  note.hidden = false
  note.querySelector('span')!.textContent = said
  const yes = note.querySelector('button')!
  yes.hidden = why !== 'asked'
  yes.addEventListener('click', () => {
    note.hidden = true
    agreed()
  })
}

/* ── The app ─────────────────────────────────────────────────────────────── */

const menu = new URLSearchParams(location.search).get('page') === 'menu'
$('#booking').hidden = menu
$('#menu').hidden = !menu
const status = $('#said')

let seats = 2
const seated = () => ($('#seats').textContent = String(seats))
$('#less').addEventListener('click', () => {
  seats = Math.max(1, seats - 1)
  seated()
})
$('#more').addEventListener('click', () => {
  seats = Math.min(12, seats + 1)
  seated()
})
for (const time of document.querySelectorAll<HTMLButtonElement>('.time'))
  time.addEventListener('click', () => {
    for (const other of document.querySelectorAll('.time')) other.removeAttribute('aria-pressed')
    time.setAttribute('aria-pressed', 'true')
  })

/** The room, drawn on a canvas: the table tapped lights up. Drawn while its light grows, and still after. */
const room = $<HTMLCanvasElement>('#room')
const TABLES = [
  [0.12, 0.3],
  [0.34, 0.7],
  [0.5, 0.28],
  [0.68, 0.72],
  [0.88, 0.34],
] as const
let table = 2
const drawn = (light: number) => {
  const pen = room.getContext('2d')!
  const { width, height } = room
  const size = height * 0.13
  pen.fillStyle = '#1c1917'
  pen.fillRect(0, 0, width, height)
  for (const [at, [x, y]] of TABLES.entries()) {
    const [left, top, lit] = [x * width, y * height, at === table ? light : 0]
    const glow = pen.createRadialGradient(left, top, 0, left, top, size * (2 + lit * 2))
    glow.addColorStop(0, `rgba(251, 146, 60, ${0.18 + lit * 0.6})`)
    glow.addColorStop(1, 'rgba(251, 146, 60, 0)')
    pen.fillStyle = glow
    pen.fillRect(0, 0, width, height)
    pen.fillStyle = lit > 0 ? '#ea580c' : '#57534e'
    pen.beginPath()
    pen.arc(left, top, size, 0, Math.PI * 2)
    pen.fill()
  }
}
let since = 0
const lit = (now: number) => {
  const light = Math.min(1, (now - since) / 600)
  drawn(light)
  if (light < 1) requestAnimationFrame(lit)
}
const light_up = () => {
  since = performance.now()
  requestAnimationFrame(lit)
}
if (!menu) {
  room.width = room.clientWidth * devicePixelRatio
  room.height = room.clientHeight * devicePixelRatio
  light_up()
}
room.addEventListener('click', ({ offsetX, offsetY }) => {
  const away = ([x, y]: (typeof TABLES)[number]) => Math.hypot(x * room.clientWidth - offsetX, y * room.clientHeight - offsetY)
  for (const [at, place] of TABLES.entries()) if (away(place) < away(TABLES[table] ?? place)) table = at
  light_up()
})

const booked = (ok: boolean) => {
  const button = $<HTMLButtonElement>('#book')
  button.disabled = false
  button.textContent = 'Book'
  status.textContent = ok ? 'Booked.' : 'The booking failed (on purpose: the replay’s story shows it).'
}
$('#book').addEventListener('click', () => {
  const button = $<HTMLButtonElement>('#book')
  button.disabled = true
  button.textContent = 'Booking…'
  // @effect-diagnostics-next-line globalFetch:off the app being recorded is anyone's: its own fetch is what the recorder hears
  void fetch(`${base}/kitchen/book`, { method: 'POST' }).then(
    (answer) => booked(answer.ok),
    () => booked(false),
  )
})
$('#broken').addEventListener('click', () => {
  status.textContent = 'Nothing happened (a script error, on purpose).'
  throw new Error('The broken button, on purpose')
})
