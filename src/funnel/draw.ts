/**
 * The funnel in the core's own viewer (`../viewer`): the steps asked for, a bar for how many visits
 * got to each, and between them the drop, which opens the visits that left there in the list. Every
 * share stands beside its counts, since a product's own visits are few; and it says that it counts
 * recorded visits, not everybody who came.
 *
 * Plain DOM, as the rest of the viewer. A product with a console of its own draws `funnel_of`'s
 * numbers in its own parts.
 */
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Ref from 'effect/Ref'
import * as Result from 'effect/Result'
import * as Str from 'effect/String'

import type { TReplay } from '../domain/shape'
import type { TAsk } from '../viewer/ask'
import { heard_on, place, type TEdge } from '../viewer/edge'
import { blank, el } from '../viewer/parts'
import { FUNNEL_DEVICES, share_said, steps_seen, type TFunnel, type TFunnelAnswer, type TFunnelDevice } from './count'
import { FUNNEL_STEPS_MOST, are_funnel_steps, funnel_steps_in } from './steps'

/** How it looks, in the viewer's own colours. */
export const FUNNEL_STYLE = `
.board { display: none; min-width: 0; min-height: 0; overflow: auto; padding: 16px 20px 32px; }
.app.funnel .board { display: block; }
.app.funnel .stage { display: none; }
.board .ask { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; margin-bottom: 16px; }
.board .ask label { flex: 1 1 280px; display: flex; gap: 8px; align-items: center; }
.board .ask input { flex: 1; min-width: 0; padding: 6px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: var(--fg); font: inherit; }
.set { display: flex; gap: 4px; }
.set button { padding: 5px 9px; border: 0; border-radius: 6px; background: var(--soft); cursor: pointer; font-size: 12px; font-variant-numeric: tabular-nums; }
.set button[aria-pressed=true] { background: var(--fg); color: var(--bg); }
.counted { position: relative; max-width: 760px; }
.counted[aria-busy=true] { opacity: .5; }
.steps { list-style: none; margin: 0; padding: 0; }
.steps .step { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; align-items: baseline; }
.steps .name { font-weight: 600; overflow-wrap: anywhere; }
.steps .got { font-variant-numeric: tabular-nums; }
.steps .got b { font-size: 16px; }
.meter { grid-column: 1 / -1; height: 12px; background: color-mix(in srgb, var(--accent) 14%, var(--bg)); border-radius: 0 4px 4px 0; }
.meter i { display: block; height: 100%; background: var(--accent); border-radius: 0 4px 4px 0; }
.drop { display: block; margin: 4px 0 16px; padding: 4px 0; border: 0; background: none; color: var(--muted); font-size: 12px; text-align: left; }
button.drop { cursor: pointer; color: var(--fg); text-decoration: underline; text-decoration-color: var(--line); text-underline-offset: 3px; }
button.drop:hover, button.drop[aria-pressed=true] { text-decoration-color: currentColor; }
button.drop[aria-busy=true] { opacity: .5; cursor: progress; }
.board .unsaid { margin: 8px 0 0; max-width: 640px; }
.board .empty { position: static; min-height: 160px; }
.seek { display: flex; gap: 8px; align-items: center; margin: 8px 12px; }
.seek .find { flex: 1; min-width: 0; margin: 0; }
.seek [aria-pressed=true] { background: var(--fg); color: var(--bg); }
.which { display: flex; gap: 8px; align-items: center; padding: 8px 12px; border-bottom: 1px solid var(--line); font-weight: 600; }
.which span { flex: 1; overflow-wrap: anywhere; }
.which[hidden] { display: none; }
.more { width: 100%; padding: 10px 12px; border: 0; background: none; cursor: pointer; }
`

/** The periods it offers, in days. */
const DAYS = [1, 7, 30] as const
const DAY_MS = 86_400_000
const PERIOD_SAID = { 1: '24 hours', 7: '7 days', 30: '30 days' } as const satisfies Record<(typeof DAYS)[number], string>
const DEVICE_SAID = { phone: 'Phone', tablet: 'Tablet', desktop: 'Desktop' } as const satisfies Record<TFunnelDevice, string>

const HINT = 'Name the steps, in order: one your pages say (say_step), or a page by its path. price-tried, /pricing, booked'

/** The visits a drop is about: those that got just `far` along `steps`, and how a person says it. */
// effect-allow(prefer-schema): what a press on the board carries to the list, never data to decode; the viewer reaches no Schema
export type TDrop = {
  readonly answer: TFunnelAnswer
  readonly steps: ReadonlyArray<string>
  readonly far: number
  readonly device: Option.Option<TFunnelDevice>
  readonly said: string
}

/** A length of time in the unit a person would say it in: `40 s`, `12 min`, `3 h`, `2 days`. */
export const wait_said = (seconds: number): string => {
  if (seconds < 90) return `${seconds} s`
  if (seconds < 90 * 60) return `${Math.round(seconds / 60)} min`
  return seconds < 36 * 3600 ? `${Math.round(seconds / 3600)} h` : `${Math.round(seconds / 86_400)} days`
}

const visits_said = (count: number): string => `${count} ${count === 1 ? 'visit' : 'visits'}`

/** One step's line: its name, its share with the counts beside it, and its bar. */
const line = (name: string, got: ReadonlyArray<Node | string>, part: number, whole: number): HTMLElement =>
  el(
    'li',
    { class: 'step' },
    el('span', { class: 'name' }, name),
    el('span', { class: 'got' }, ...got),
    el('div', { class: 'meter', 'aria-hidden': 'true' }, el('i', { style: `width:${whole === 0 ? 0 : (part / whole) * 100}%` })),
  )

/** What stands between two steps: the visits that went no further, a button when there are any. */
const drop = (count: number, far: number, words: string): HTMLElement =>
  el(
    'li',
    {},
    count === 0
      ? el('span', { class: 'drop' }, 'Nobody left here')
      : el('button', { class: 'drop', type: 'button', 'data-far': String(far), 'data-said': words }, `${count} ${words}`),
  )

/** The funnel's lines, first to last. */
export const funnel_lines = (funnel: TFunnel): ReadonlyArray<HTMLElement> => [
  line('Every recorded visit', [el('b', {}, String(funnel.visits))], funnel.visits, funnel.visits),
  drop(funnel.before, 0, 'left before the first step'),
  ...Arr.flatMap(funnel.rows, ({ step, reached, skipped, left, wait }, at) => {
    const aside = [
      ...(skipped > 0 ? [`${skipped} skipped it`] : []),
      ...Option.match(Option.fromUndefinedOr(wait), {
        onNone: () => [],
        onSome: ({ seconds, visits }) => [`usually ${wait_said(seconds)} after the step before (${visits_said(visits)})`],
      }),
    ]
    const got = [el('b', {}, share_said(reached, funnel.visits)), ` ${reached} of ${funnel.visits}`]
    const made = line(step, got, reached, funnel.visits)
    if (aside.length > 0) made.appendChild(el('span', { class: 'muted' }, Arr.join(aside, ' · ')))
    const last = at === funnel.rows.length - 1
    return [made, last ? (reached > 0 ? drop(reached, at + 1, 'got all the way') : el('li')) : drop(left, at + 1, `left after ${step}`)]
  }),
]

/** What the numbers are of: recorded visits, since when, and which are not in them. */
export const covers_said = (answer: TFunnelAnswer, funnel: TFunnel): ReadonlyArray<string> => {
  const since = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(answer.since)
  return [
    'These are recorded visits, not all visitors: a browser that asks not to be followed is never recorded, nor is a private page.',
    answer.whole ? `All ${visits_said(funnel.visits)} since ${since}.` : `The newest ${visits_said(answer.all.visits)} only, since ${since}: there were more than are read at once.`,
    ...(answer.robots > 0 ? [`Left out: ${visits_said(answer.robots)} from known robots’ networks.`] : []),
    ...(funnel.unsaid > 0 ? [`Left out: ${visits_said(funnel.unsaid)} recorded before steps were.`] : []),
  ]
}

/** The board in this Scope: `seen` are the visits the list has, `show` draws a drop's in it. */
export const funnel_board = Effect.fnUntraced(function* (
  ask: TAsk,
  listening: TEdge['listening'],
  told: ReadonlyArray<string>,
  seen: Effect.Effect<ReadonlyArray<TReplay>>,
  show: (drop: TDrop) => Effect.Effect<void>,
) {
  const steps = el('input', { type: 'text', value: Arr.join(told, ', '), placeholder: 'price-tried, /pricing, booked', spellcheck: 'false', autocapitalize: 'off' })
  const periods = el('div', { class: 'set', role: 'group', 'aria-label': 'Since when' }, ...Arr.map(DAYS, (days) => el('button', { type: 'button', 'data-days': String(days) }, PERIOD_SAID[days])))
  const devices = el('div', { class: 'set', role: 'group', 'aria-label': 'On what' })
  const counted = el('div', { class: 'counted' })
  const element = el('div', { class: 'board' }, el('div', { class: 'ask' }, el('label', {}, 'Steps', steps), periods, devices), counted)

  const days = yield* Ref.make<(typeof DAYS)[number]>(30)
  const device = yield* Ref.make(Option.none<TFunnelDevice>())
  /** What was counted last, and of which steps. */
  const last = yield* Ref.make(Option.none<{ readonly answer: TFunnelAnswer; readonly steps: ReadonlyArray<string> }>())
  const counting = yield* place

  const pressed = (group: HTMLElement, name: string, value: string) =>
    group.querySelectorAll('button').forEach((button) => button.setAttribute('aria-pressed', String(button.getAttribute(name) === value)))

  /** What was counted, drawn for the device picked. */
  const draw = Effect.gen(function* () {
    const kept = yield* Ref.get(last)
    if (Option.isNone(kept)) return
    const { answer } = kept.value
    const on = yield* Ref.get(device)
    const chip = (name: string, said: string, funnel: TFunnel) => el('button', { type: 'button', 'data-device': name }, `${said} ${funnel.visits}`)
    devices.replaceChildren(chip('', 'All', answer.all), ...Arr.map(FUNNEL_DEVICES, (one) => chip(one, DEVICE_SAID[one], answer.devices[one])))
    pressed(
      devices,
      'data-device',
      Option.getOrElse(on, () => ''),
    )
    const funnel = Option.match(on, { onNone: () => answer.all, onSome: (one) => answer.devices[one] })
    counted.replaceChildren(
      funnel.visits === 0 ? el('p', {}, 'No visits recorded in this time.') : el('ol', { class: 'steps' }, ...funnel_lines(funnel)),
      ...Arr.map(covers_said(answer, funnel), (said) => el('p', { class: 'muted unsaid' }, said)),
    )
  })

  /** Counted again, for the steps written and the period picked. */
  const count = Effect.fn('replay.viewer.funnel')(function* () {
    const picked = yield* Ref.get(days)
    pressed(periods, 'data-days', String(picked))
    // Nobody has named any: those the visits listed have said.
    const listed = yield* seen
    if (Str.trim(steps.value) === '') steps.value = Arr.join(Arr.take(steps_seen(listed), FUNNEL_STEPS_MOST), ', ')
    const wanted = funnel_steps_in(steps.value)
    if (!are_funnel_steps(wanted)) {
      yield* Ref.set(last, Option.none())
      devices.replaceChildren()
      return blank(counted, HINT)
    }
    counted.setAttribute('aria-busy', 'true')
    const since = (yield* Clock.currentTimeMillis) - picked * DAY_MS
    const answer = yield* ask.funnel(wanted, since).pipe(Effect.result, Effect.ensuring(Effect.sync(() => counted.setAttribute('aria-busy', 'false'))))
    if (Result.isFailure(answer)) return blank(counted, 'The funnel could not be counted.')
    yield* Ref.set(last, Option.some({ answer: answer.success, steps: wanted }))
    yield* draw
  })
  const recount = counting(count())

  yield* listening(steps, 'change', () => recount)
  yield* listening(periods, 'click', (event) =>
    heard_on(event, '[data-days]').pipe(
      Option.flatMap((button) => Arr.findFirst(DAYS, (one) => String(one) === button.dataset['days'])),
      Option.match({ onNone: () => Effect.void, onSome: (one) => Ref.set(days, one).pipe(Effect.andThen(recount)) }),
    ),
  )
  yield* listening(devices, 'click', (event) =>
    Option.match(heard_on(event, '[data-device]'), {
      onNone: () => Effect.void,
      onSome: (button) => {
        const picked = Arr.findFirst(FUNNEL_DEVICES, (one) => one === button.dataset['device'])
        return Ref.set(device, picked).pipe(Effect.andThen(draw))
      },
    }),
  )
  yield* listening(
    counted,
    'click',
    Effect.fnUntraced(function* (event) {
      const button = heard_on(event, '[data-far]')
      const kept = yield* Ref.get(last)
      if (Option.isNone(button) || Option.isNone(kept)) return
      const { far = '', said = '' } = button.value.dataset
      const busy = (is: boolean) => Effect.sync(() => button.value.setAttribute('aria-busy', String(is)))
      yield* busy(true)
      pressed(counted, 'data-far', far)
      const on = yield* Ref.get(device)
      yield* show({ ...kept.value, far: Number(far), device: on, said }).pipe(Effect.ensuring(busy(false)))
    }),
  )
  return { element, recount }
})
