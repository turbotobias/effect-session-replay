/**
 * The demo: the app on the left, its replay on the right as it happens. The recorder, the server
 * (`sw.ts`) and the viewer are the library's own; all three run in this browser.
 */
import { viewer } from '../src/viewer'

const CACHE = 'effect-session-replay-demo'
const base = new URL('.', location.href).pathname.replace(/\/$/, '')
const $ = <E extends HTMLElement>(selector: string) => document.querySelector<E>(selector)!

/** The service worker, answering for this page and the app before either asks it anything. */
const served = async () => {
  await navigator.serviceWorker.register(`${base}/sw.js`, { scope: `${base}/` })
  await navigator.serviceWorker.ready
  if (navigator.serviceWorker.controller === null)
    await new Promise((done) => navigator.serviceWorker.addEventListener('controllerchange', done, { once: true }))
}

/**
 * Every load is a visit of its own. The visits stay in this browser's cache between loads, and the
 * replay follows the newest there: an earlier visit's, if one is kept, instead of the one being made.
 */
const fresh = async () => {
  await caches.delete(CACHE)
  for (const key of Object.keys(sessionStorage)) sessionStorage.removeItem(key)
}

if (!('serviceWorker' in navigator)) $('#replay').textContent = 'This browser has no service workers, which stand in for the server here.'
else {
  await Promise.all([served(), fresh()])
  $<HTMLIFrameElement>('#app').src = `${base}/app.html`
  void viewer($('#replay'), { endpoint: `${base}/api`, list: false, link: false }).follow()
}

$('#again').addEventListener('click', () => location.reload())
