/**
 * A visit from an iPhone app, as its recorder sent it (`swift/`; the trial app of
 * `scripts/app-trial.mjs`, in the simulator): read, told and played by what reads a page's. The
 * screen it is of is full of a person's name, phone and typing, and the visit has none of it.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { afterAll, assert, beforeAll, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'
import { readFileSync } from 'node:fs'

import { DomEvent } from '../src/domain/shape'
import { CENSORED, censorer, dom_player, drawn_problem, events_in, is_phone, length_of, marks_of, story_of_dom } from '../src/player-dom'

const Visit = DomEvent.pipe(Schema.Array, Schema.fromJsonString)
const TEXT = readFileSync(new URL('./fixtures/app-visit.json', import.meta.url), 'utf8')
const EVENTS = events_in(TEXT)

beforeAll(() => {
  GlobalRegistrator.register({ url: 'https://sample.test/', width: 1_200, height: 900, settings: { enableIframePageLoading: true } })
})
afterAll(() => GlobalRegistrator.unregister())

describe('a visit in an iPhone app', () => {
  it.effect('is the DOM format, every event of it', () =>
    Effect.gen(function* () {
      const read = yield* Schema.decodeEffect(Visit)(TEXT)
      assert.lengthOf(EVENTS, read.length)
      assert.isAbove(read.length, 30)
    }),
  )

  it('is told as a page’s is: its screens, its taps, its story', () => {
    const marks = marks_of(EVENTS)
    assert.deepStrictEqual(
      Arr.map(marks.pages, (page) => page.href),
      ['app:///names'],
    )
    assert.lengthOf(marks.taps, 1)
    assert.deepStrictEqual(
      Arr.map(story_of_dom(EVENTS), (moment) => moment.mark.k),
      ['step', 'request', 'error', 'away'],
    )
    assert.isAbove(length_of(EVENTS), 50_000)
  })

  it('is drawn on a phone: what the app showed, what it kept back, and a sheet that came and went', () => {
    const root = document.body.appendChild(document.createElement('div'))
    const player = dom_player(Arr.map(EVENTS, censorer()), { root })
    // The sheet is up; then it was swiped away.
    player.pause(9_000)
    const doc = player.iframe.contentDocument
    const up = doc?.body.querySelectorAll('*').length ?? 0
    assert.isUndefined(drawn_problem(doc, EVENTS))
    assert.deepStrictEqual(player.size(), { width: 402, height: 874 })
    assert.isTrue(is_phone(player.size()))
    // Four fields and a web page, and the line the app took back.
    assert.isAtLeast(doc?.querySelectorAll(`.${CENSORED}`).length ?? 0, 5)
    player.pause(15_000)
    assert.isBelow(doc?.body.querySelectorAll('*').length ?? 0, up)
    player.destroy()
    root.remove()
  })

  it('has nothing in it that was on the screen and not said to be the app’s own', () => {
    // A picture is what the app marked shown, read by eye in the trial's proof; all else is here.
    const said = Str.toLowerCase(TEXT.replaceAll(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/g, ''))
    for (const word of ['wilhelmina', 'aldous', '081 234', '0812345678', 'thistle', 'typedname', 'hunter2', 'notesfield', 'bramble', 'larkspur']) {
      assert.notInclude(said, word)
    }
  })
})
