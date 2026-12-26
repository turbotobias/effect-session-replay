/**
 * Where visits come from, drawn in the viewer: a line for each channel and its sources under it, their visits as a bar
 * with its count, each sign as a share with the count it is of, for a time, a device and a goal chosen above. A line
 * tapped lists its visits.
 *
 * Plain DOM, as the rest of the viewer: a table for a wide place, and on a narrow one each line its own block.
 *
 * @see ./table.ts — its lines and shares
 * @see ../viewer/index.ts — where it is shown
 */
import * as Arr from 'effect/Array'
import * as Effect from 'effect/Effect'
import * as Option from 'effect/Option'
import * as Record from 'effect/Record'
import * as Result from 'effect/Result'
import * as Str from 'effect/String'

import { denied, type TAsk } from '../viewer/ask'
import { counting, type TCounting } from '../viewer/board'
import { heard_on, type TEdge } from '../viewer/edge'
import { blank, el } from '../viewer/parts'
import { SOURCE_WORDS_EN as WORDS, share_said, source_said, with_count } from './say'
import type { TSignal, TSourcesAnswer, TTally } from './shape'
import { among, bar_of, rows_of, share_of } from './table'

/** What a line's visits are listed by, as the list's route takes it, and what the list calls them. */
// effect-allow(prefer-schema): said by a line and asked for at once; the viewer carries no Schema
export type TFrom = { readonly said: string; readonly query: Readonly<Record<string, string>> }

/** A table counted: the answer, and what was chosen above as it was asked for. A line lists the visits it was counted of. */
// effect-allow(prefer-schema): kept beside the board that counted it; the viewer carries no Schema
type TCounted = { readonly answer: TSourcesAnswer; readonly by: TFrom['query']; readonly goal: string }

/** The signs with a column, what a source leads to first. Who did not stay left at once, so that one has none. */
const COLUMNS = ['goal', 'step', 'stayed', 'deep', 'problem', 'vain'] as const satisfies ReadonlyArray<TSignal>

const TIMES: ReadonlyArray<readonly [string, string]> = [
  ['30', 'Last 30 days'],
  ['7', 'Last 7 days'],
  ['1', 'Last 24 hours'],
]
const DEVICES: ReadonlyArray<readonly [string, string]> = [
  ['', 'Every device'],
  ['phone', 'Phones'],
  ['tablet', 'Tablets'],
  ['desktop', 'Computers'],
]

const options_of = (choices: ReadonlyArray<readonly [string, string]>, chosen = '') =>
  Arr.map(choices, ([value, said]) => el('option', { value, ...(value === chosen ? { selected: '' } : {}) }, said))
const count_said = (n: number): string => n.toLocaleString()

/** A line's cells: its visits as a bar with the count on it, and each sign's share with what it is of. */
const cells_of = (tally: TTally, part: number, columns: ReadonlyArray<TSignal>) => [
  el('td', { class: 'much' }, el('span', { class: 'fill', style: `--of:${part}` }), el('b', {}, count_said(tally.visits))),
  ...Arr.map(columns, (signal) =>
    el(
      'td',
      { 'data-said': WORDS.signals[signal] },
      el('b', {}, share_said(share_of(tally, signal))),
      el('small', {}, `${count_said(tally.signals[signal])} of ${count_said(among(tally, signal))}`),
    ),
  ),
]
const line_of = (kind: string, from: string, said: string, ...cells: ReadonlyArray<HTMLElement>) =>
  el('tr', { class: kind, 'data-from': from, 'data-name': said }, el('th', { scope: 'row' }, el('button', { type: 'button' }, said)), ...cells)

const table_of = (answer: TSourcesAnswer, goal: string) => {
  const columns = Arr.filter(COLUMNS, (signal) => signal !== 'goal' || Str.isNonEmpty(goal))
  const { rest } = answer
  return el(
    'table',
    {},
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        el('th', { scope: 'col' }, WORDS.source),
        el('th', { scope: 'col' }, WORDS.visits),
        ...Arr.map(columns, (signal) => el('th', { scope: 'col', title: WORDS.meaning[signal] }, WORDS.signals[signal])),
      ),
    ),
    el(
      'tbody',
      {},
      line_of('all', '', WORDS.all, ...cells_of(answer.all, 0, columns)),
      ...Arr.map(rows_of(answer), ({ source, channel, tally, from }) =>
        line_of(
          Option.isSome(source) ? 'one' : 'channel',
          from,
          Option.match(source, { onNone: () => WORDS.channels[channel], onSome: (one) => source_said(one) }),
          ...cells_of(tally, bar_of(tally, answer), columns),
        ),
      ),
      ...(rest.sources > 0
        ? [
            el(
              'tr',
              { class: 'one' },
              el('th', { scope: 'row' }, with_count(WORDS.rest, rest.sources)),
              el('td', { class: 'much' }, el('b', {}, count_said(rest.visits))),
            ),
          ]
        : []),
    ),
  )
}

/** What the counts stand on, and what each sign means. */
const under = ({ covers, robots, ours = 0 }: TSourcesAnswer) => [
  el(
    'p',
    {},
    `${with_count(covers.whole ? WORDS.whole : WORDS.newest, covers.read)}${robots > 0 ? ` ${with_count(WORDS.robots, robots)}` : ''}${ours > 0 ? ` ${with_count(WORDS.ours, ours)}` : ''}`,
  ),
  el(
    'dl',
    {},
    ...Arr.flatMap(Record.toEntries(WORDS.meaning), ([signal, said]) => [el('dt', {}, WORDS.signals[signal]), el('dd', {}, said)]),
  ),
]

/**
 * The board in this Scope: `recount` asks for the table afresh; `show` lists a line's visits. `goals` are the steps the
 * product calls its goal, any of them; without them the reader may pick one the visits have reached.
 */
export const sources_board = Effect.fnUntraced(function* (
  ask: Pick<TAsk, 'sources'>,
  listening: TEdge['listening'],
  goals: ReadonlyArray<string>,
  show: (from: TFrom) => Effect.Effect<void>,
) {
  const days = el('select', { 'aria-label': 'Time' }, ...options_of(TIMES))
  const device = el('select', { 'aria-label': 'Device' }, ...options_of(DEVICES))
  const goal = el('select', { 'aria-label': 'Goal' })
  const table = el('div', { class: 'table' })
  const notes = el('div', { class: 'notes' })
  const element = el(
    'section',
    { class: 'sources', 'aria-label': WORDS.title },
    el('header', {}, el('div', {}, el('h2', {}, WORDS.title), el('p', {}, WORDS.counted)), el('div', { class: 'asks' }, days, device, goal)),
    table,
    notes,
  )
  const own = Arr.join(goals, ',')

  /** The goals to choose from: the product's own, and each step the visits have reached. */
  const offer = (steps: ReadonlyArray<string>) => {
    const chosen = goal.value
    const others = Arr.filter(Arr.dedupe([...(Str.isNonEmpty(chosen) ? [chosen] : []), ...steps]), (step) => step !== own)
    goal.replaceChildren(
      ...options_of(
        [
          ...(Str.isNonEmpty(own) ? [[own, `Goal: ${Arr.join(goals, ' or ')}`] as const] : []),
          ['', 'No goal'],
          ...Arr.map(others, (step) => [step, `Goal: ${step}`] as const),
        ],
        chosen,
      ),
    )
  }
  goal.replaceChildren(...options_of([...(Str.isNonEmpty(own) ? [[own, own] as const] : []), ['', 'No goal']], own))
  offer([])

  /** What is chosen above, as the routes take it. */
  const chosen = () => Record.filter({ days: days.value, device: device.value }, Str.isNonEmpty)

  const count = Effect.fn('replay.viewer.sources')(function* (): Effect.fn.Return<TCounting<TCounted>> {
    const [by, wanted] = [chosen(), goal.value]
    const answered = yield* Effect.result(ask.sources({ ...by, ...(Str.isNonEmpty(wanted) ? { goal: wanted } : {}) }))
    if (Result.isSuccess(answered)) return { _tag: 'Came', counted: { answer: answered.success, by, goal: wanted } }
    blank(table, denied(answered.failure))
    return { _tag: 'Broke' }
  })
  const { recount, standing } = yield* counting(count(), ({ _tag }) => {
    element.setAttribute('aria-busy', String(_tag === 'Counting'))
    // They say what the numbers are of, and there are none.
    if (_tag === 'Failed') return notes.replaceChildren()
    const stands = standing()
    if (_tag !== 'Counted' || Option.isNone(stands)) return
    const { answer, goal: wanted } = stands.value
    offer(Arr.map(answer.steps, ({ name }) => name))
    notes.replaceChildren(...under(answer))
    if (answer.all.visits === 0) blank(table, WORDS.none)
    else table.replaceChildren(table_of(answer, wanted))
  })
  blank(table, 'Counting…')

  yield* listening(element, 'change', () => recount)
  yield* listening(table, 'click', (event) =>
    Option.match(Option.all([heard_on(event, '[data-from]'), standing()]), {
      onNone: () => Effect.void,
      onSome: ([line, { by }]) => {
        const { from = '', name: said = '' } = line.dataset
        table.querySelector('[aria-current]')?.removeAttribute('aria-current')
        line.setAttribute('aria-current', 'true')
        return show({ said, query: { ...by, ...(from === '' ? {} : { from }) } })
      },
    }),
  )
  return { element, recount }
})

/** How the board looks: the viewer's own colours, and one hue for the bars. */
export const SOURCES_STYLE = `
.sources { display: none; container-type: inline-size; overflow: auto; min-width: 0; min-height: 0; padding: 16px 20px 32px; }
.app[data-view=sources] > .sources { display: block; }
.sources[aria-busy=true] .table { opacity: .5; }
.sources header { display: flex; flex-wrap: wrap; gap: 12px 24px; align-items: end; justify-content: space-between; margin-bottom: 16px; }
.sources h2 { margin: 0; font-size: 17px; }
.sources p, .sources dl { margin: 2px 0 0; color: var(--muted); font-size: 12px; max-width: 64ch; }
.sources .asks { display: flex; flex-wrap: wrap; gap: 8px; }
.sources select { padding: 6px 8px; border: 0; border-radius: 6px; background: var(--soft); max-width: 100%; }
.sources .table { position: relative; min-height: 120px; }
.sources table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.sources thead th { padding: 0 8px 8px; color: var(--muted); font-size: 12px; font-weight: 500; text-align: right; vertical-align: bottom; }
.sources thead th:first-child, .sources tbody th { text-align: left; }
.sources thead th:nth-child(2) { text-align: left; }
.sources tbody th, .sources td { padding: 6px 8px; border-top: 1px solid var(--line); height: 44px; }
.sources tbody th { font-weight: 400; min-width: 120px; overflow-wrap: anywhere; }
.sources .all th, .sources .channel th { font-weight: 600; }
.sources .one th { padding-left: 24px; }
.sources tbody th button { padding: 0; border: 0; background: none; text-align: left; font-weight: inherit; cursor: pointer; }
.sources tr[data-from] { cursor: pointer; }
.sources tr[data-from]:hover, .sources tr[aria-current] { background: var(--soft); }
.sources td { text-align: right; white-space: nowrap; }
.sources td b { font-weight: 500; }
.sources td small { display: block; color: var(--muted); font-size: 11px; }
.sources .much { width: 26%; min-width: 110px; text-align: left; }
.sources .much .fill { display: inline-block; vertical-align: middle; height: 10px; margin-right: 6px; border-radius: 0 4px 4px 0; background: var(--accent); width: calc((100% - 56px) * var(--of)); min-width: 2px; }
.sources .one .fill { opacity: .55; }
.sources .all .fill { display: none; }
.sources .notes { margin-top: 16px; }
.sources dl { display: grid; grid-template-columns: max-content 1fr; gap: 2px 12px; margin-top: 12px; }
.sources dd { margin: 0; }
@container (max-width: 720px) {
  .sources thead { display: none; }
  .sources table, .sources tbody { display: block; }
  .sources tbody tr { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; padding: 12px 0; border-top: 1px solid var(--line); }
  .sources tbody th, .sources td { height: auto; padding: 0; border: 0; text-align: left; }
  .sources tbody th, .sources .much { grid-column: 1 / -1; width: auto; }
  .sources tbody th button { min-height: 28px; }
  .sources .one th, .sources .one .much { padding-left: 0; }
  .sources td[data-said]::before { content: attr(data-said); display: block; color: var(--muted); font-size: 11px; white-space: normal; }
}
`
