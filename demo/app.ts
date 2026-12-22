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
      return yield* record_page({})
    }),
  )
}

const why = not_recorded(tab_now(), { cookie: 'replay', private: NO_PAGE })
if (why === null) record({ endpoint, tags })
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
