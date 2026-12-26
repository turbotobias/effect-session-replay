/**
 * What a private page leaves on the page (`src/record-dom/apart.ts`), kept back: pages changed at random by a script that
 * turns to a private address and back, each word said to be the private page's own or not. None of its words is ever sent,
 * and every word the page after it shows is.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, assert, beforeAll, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'

import { start_apart } from '../src/record-dom/apart'
import { watch, type TWatch } from '../src/record-dom/watch'
import { json } from './recorders'

beforeAll(() => {
  GlobalRegistrator.register({ url: 'https://sample.test/' })
})
afterAll(() => GlobalRegistrator.unregister())

/** A page watched as the recorder does it: nothing is sent while it is private, and after it the page is pictured anew. */
const site = () => {
  document.head.innerHTML = '<title>shown0</title>'
  for (const name of document.body.getAttributeNames()) document.body.removeAttribute(name)
  document.body.innerHTML = '<header><b>shown1</b></header><main><p title="shown2">shown3</p><ul><li>shown4</li><li>shown5</li></ul></main>'
  const now = { is_private: false, was_private: false, sent: '' }
  const apart = start_apart()
  const begin = (): TWatch => {
    now.sent = ''
    return watch(
      {
        emit: (event) => void (now.sent += json(event)),
        personal: '',
        blocked: '',
        now: () => 0,
        apart,
        heard: (records) => {
          const opened = apart.read(records, now.is_private)
          if (now.is_private) return null
          if (!now.was_private) return opened
          now.was_private = false
          page.current.stop()
          page.current = begin()
          return null
        },
      },
      () => {},
    )
  }
  const page = { current: begin() }
  return {
    apart,
    sent: () => now.sent,
    turn: (is_private: boolean) => {
      now.is_private = is_private
      now.was_private ||= is_private
    },
    stop: () => page.current.stop(),
  }
}
/** What was changed is told. */
const told = Effect.callback<void>((done) => void setImmediate(() => done(Effect.void)))

/** Numbers that come again for the same `seed`. */
const dice = (seed: number) => {
  let at = seed
  return (sides: number) => {
    at = (Math.imul(at, 1_103_515_245) + 12_345) >>> 0
    return (at >>> 8) % sides
  }
}

describe('what a private page leaves', () => {
  it.live('is never sent, however the pages are changed, and all of the page after it is', () =>
    Effect.gen(function* () {
      for (let seed = 1; seed <= 400; seed += 1) {
        const roll = dice(seed)
        const { sent, turn, stop } = site()
        const at = { word: 10, is_private: false, since: 0 }
        const steps: Array<string> = []
        /** A word of the page they are on. */
        const word = () => `${at.is_private ? 'hidden' : 'shown'}${(at.word += 1)}x`
        const off: Array<Node> = []
        const elements = () => [...document.body.querySelectorAll('*')]
        const one = <A>(of: ReadonlyArray<A>): A | undefined => of[roll(of.length)]
        const made = () => {
          const element = document.createElement(one(['div', 'p', 'section', 'svg']) ?? 'div')
          element.append(word())
          if (roll(3) === 0) element.setAttribute('title', word())
          if (roll(3) === 0) element.append(Object.assign(document.createElement('i'), { textContent: word() }))
          return element
        }
        const change = () => {
          const into = one([document.body, ...elements()]) ?? document.body
          const from = one(elements())
          const kind = roll(8)
          steps.push(`${at.is_private ? 'private' : 'public'} ${kind}`)
          if (kind === 0) into.append(made())
          else if (kind === 1) into.prepend(document.createTextNode(word()))
          else if (kind === 2 && from !== undefined) off.push(from.parentNode?.removeChild(from) ?? from)
          else if (kind === 3 && from !== undefined && !from.contains(into)) into.append(from)
          else if (kind === 4) for (const text of into.childNodes) if (text.nodeType === 3) text.nodeValue = word()
          if (kind === 5) into.setAttribute(one(['title', 'alt', 'href', ...(into === document.body ? [] : ['data-of'])]) ?? 'title', word())
          else if (kind === 6) from?.replaceWith(made())
          else if (kind === 7) into.replaceChildren(made(), ...into.childNodes)
        }
        for (let batch = 0; batch < 12; batch += 1) {
          if (roll(3) === 0) {
            at.is_private = !at.is_private
            turn(at.is_private)
            if (!at.is_private) at.since = at.word
          }
          for (let left = roll(4); left >= 0; left -= 1) change()
          yield* told
          assert.notMatch(sent(), /hidden/, `seed ${seed}: ${Arr.join(steps, ', ')}`)
        }
        if (at.is_private) {
          at.is_private = false
          turn(false)
          at.since = at.word
        }
        document.body.append(made())
        yield* told
        assert.notMatch(sent(), /hidden/, `seed ${seed}: ${Arr.join(steps, ', ')}`)
        // Every word said since the last private page, that still stands.
        for (const [, number = ''] of document.body.innerHTML.matchAll(/shown(\d+)x/g))
          if (Number(number) > at.since) assert.include(sent(), `shown${number}x`, `seed ${seed}: ${Arr.join(steps, ', ')}`)
        stop()
      }
    }),
  )

  it.live('is only what it put there: what stood there before, and was moved by it, goes as it did', () =>
    Effect.gen(function* () {
      const { sent, turn, stop } = site()
      turn(true)
      const list = document.querySelector('ul') ?? document.body
      const [first] = list.childNodes
      if (first !== undefined) list.append(first, Object.assign(document.createElement('li'), { textContent: 'hidden1' }))
      yield* told
      turn(false)
      document.body.append('shown6')
      yield* told
      for (const word of ['shown4', 'shown5', 'shown6']) assert.include(sent(), word)
      assert.notInclude(sent(), 'hidden1')
      stop()
    }),
  )

  it.live('costs a page without one nothing: no change is looked through, no node marked', () =>
    Effect.gen(function* () {
      const { apart, stop } = site()
      document.body.append('shown6')
      yield* told
      assert.isFalse(apart.any())
      assert.isFalse(apart.near(document.body))
      stop()
    }),
  )

  it.live('leaves the page’s own dress to every page: its styles, its root’s attributes, how a part looks', () =>
    Effect.gen(function* () {
      const { apart, turn, stop } = site()
      turn(true)
      const style = document.head.appendChild(Object.assign(document.createElement('style'), { textContent: 'p { color: red }' }))
      document.documentElement.setAttribute('data-theme', 'dark')
      const main = document.querySelector('main') ?? document.body
      main.setAttribute('class', 'wide')
      main.setAttribute('style', 'color: red')
      yield* told
      assert.isFalse(apart.holds(style))
      assert.isFalse(apart.keeps(document.documentElement, 'data-theme'))
      assert.isFalse(apart.keeps(main, 'class'))
      assert.isFalse(apart.keeps(main, 'style'))
      main.setAttribute('style', 'background: url(/codes/kari.png)')
      yield* told
      assert.isTrue(apart.keeps(main, 'style'))
      stop()
      document.documentElement.removeAttribute('data-theme')
    }),
  )
})
