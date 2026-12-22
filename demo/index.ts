/**
 * The demo: the app on the left, its replay on the right as it happens. The recorder, the server
 * (`server.ts`) and the viewer are the library's own; all three run in this page.
 */
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'

import { viewer } from '../src/viewer'
import { demo_server, type TDemoPage } from './server'

const base = new URL('.', location.href).pathname.replace(/\/$/, '')
const endpoint = `${base}/api` as `/${string}`
const $ = <E extends HTMLElement>(selector: string) => document.querySelector<E>(selector)!

const failed = (error: unknown) => {
  const said = $('#failed')
  said.hidden = false
  said.textContent = `The demo stopped: ${error instanceof Error ? error.message : String(error)}`
}
window.addEventListener('error', (event) => failed(event.error ?? event.message))
window.addEventListener('unhandledrejection', (event) => failed(event.reason))
$('#again').addEventListener('click', () => location.reload())

class ErrorForget extends Schema.TaggedError<ErrorForget, { readonly brand: unique symbol }>()('ErrorForget', { cause: Schema.Defect() }) {}
const asked = <A>(ask: () => Promise<A>) => Effect.tryPromise({ try: ask, catch: (cause) => ErrorForget.make({ cause }) })

/** The service worker that was the server before, and what it kept: gone from a browser that had them. */
const forget = Effect.gen(function* () {
  const workers = yield* asked(() => navigator.serviceWorker.getRegistrations())
  yield* Effect.forEach(
    workers,
    (one) => (new URL(one.scope).pathname === `${base}/` ? asked(() => one.unregister()) : Effect.void),
    { concurrency: 'unbounded' },
  )
  yield* asked(() => caches.delete('effect-session-replay-demo'))
})
if ('serviceWorker' in navigator) Effect.runFork(forget.pipe(Effect.tapError(Effect.logWarning), Effect.ignore))

/** Every load is a visit of its own: the tab may not go on with the one before. */
try {
  sessionStorage.clear()
} catch {
  // A browser that refuses storage has no visit to go on with.
}

/** A phone's keyboard covers the page instead of shrinking it, so the page fits what is left itself. */
const seen = window.visualViewport
const fit = () => {
  if (seen === null) return
  document.body.style.height = `${seen.height}px`
  document.body.style.transform = `translateY(${seen.offsetTop}px)`
  document.body.toggleAttribute('data-typing', seen.height < innerHeight * 0.75)
}
seen?.addEventListener('resize', fit)
seen?.addEventListener('scroll', fit)

const ask = demo_server(endpoint)
const page: TDemoPage = window
page.demo_server = ask

/** Nothing is sent before somebody has used the app, so the replay's side says so, and then that it is on its way. */
const soon = $('#soon')
const app = $<HTMLIFrameElement>('#app')
const used = () => {
  soon.toggleAttribute('data-recording', true)
  soon.querySelector('span')!.textContent = 'Recording. The replay starts in a few seconds'
}
app.addEventListener('load', () => {
  for (const does of ['pointerdown', 'keydown']) app.contentWindow?.addEventListener(does, used, { once: true, capture: true })
})
app.src = `${base}/app.html`
const shown = $('#replay')
viewer(shown, { endpoint, fetch: ask, list: false, link: false })
  .follow()
  .catch(failed)
if (shown.shadowRoot !== null)
  new MutationObserver((_, watching) => {
    if (shown.shadowRoot?.querySelector('iframe') === null) return
    soon.hidden = true
    watching.disconnect()
  }).observe(shown.shadowRoot, { childList: true, subtree: true })
