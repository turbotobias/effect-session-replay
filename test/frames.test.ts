/**
 * The log said in part (`src/record/frames.ts`) and read whole again (`filled`), and a moment of it found
 * (`src/player`): each held to the plain way of doing the same, over any sequence of entries.
 */
import { MessageLog, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { assert, describe, it } from '@effect/vitest'
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Predicate from 'effect/Predicate'
import * as Record from 'effect/Record'
import * as Redacted from 'effect/Redacted'
import * as Schema from 'effect/Schema'

import { Side, filled, stand_ins, STAND_IN, type TLogChunk } from '../src/domain/log'
import { MAX_VALUE_BYTES, held_none, marked, trimmed } from '../src/domain/trim'
import { PRESS_MS, stage_at, state_at, type TPartState, type TVisitLog } from '../src/player'
import { framing } from '../src/record/frames'
import { json, wired as parsed } from './recorders'

/** A value as a player reads it off the wire. */
const wired = (value: unknown) => parsed(json(value))

const Message = UiSchema.TaggedEnum({ Moved: {} })
const Props = Schema.Struct({ title: Schema.String, list: Schema.Array(Schema.Int) })
const Model = Schema.Struct({
  words: Schema.Redacted(Schema.String),
  // @effect-diagnostics-next-line schemaNumber:off a NaN is a number the log has a word of its own for
  count: Schema.Number,
  chosen: Schema.optionalKey(Schema.String),
  open: Schema.optional(Schema.Boolean),
  races: Schema.Array(Schema.Struct({ id: Schema.Int, note: Schema.NullOr(Schema.String) })),
})
/** What the page's queries gave it, as `logSchema` has them. */
const Results = Schema.Struct({ near: Schema.Array(Schema.String), mine: Schema.NullOr(Schema.Int) })

const Part = Html.component({ name: 'Part', props: Props, model: Model, message: Message }).make({
  init: () => ({ words: Redacted.make(''), count: 0, races: [] }),
  update: ($) => $.evolve({}),
  view: (h) => h.div.children(h.span.children('')),
})
/** The part with another Schema of its Model, or with results: what the encoder reads of a component. */
const part_with = (own: PropertyDescriptorMap): MessageLog.Update['component'] => Object.create(Part, own)
/** What an entry may be of: a plain Model; one with a check of its own, never taken apart; one annotated; one with results. */
const PARTS = [
  Part,
  part_with({ model: { value: Model.check(Schema.makeFilter(() => true)) } }),
  part_with({ model: { value: Model.annotate({ title: 'Part' }) } }),
  part_with({ '~queries': { value: { logSchema: Results } } }),
]

/** One thing that happens to an instance: which, what moves, and to what. A `bad` Model is one its Schema cannot encode. */
const Step = Schema.Struct({
  instance: Schema.Literals([1, 2, 3, 4]),
  does: Schema.Literals(['words', 'count', 'chosen', 'unchosen', 'open', 'closed', 'races', 'two', 'copy', 'none', 'bad', 'props', 'results', 'recopied', 'mount', 'unmount', 'chunk']),
  n: Schema.Literals([0, 1, 2, 3]),
})
type TStep = typeof Step.Type

type THas = { readonly model: object; readonly props: object; readonly queries: Readonly<Record<string, unknown>> }
const first = (): THas => ({
  model: { words: Redacted.make('a'), count: 0, races: [{ id: 1, note: 'first' }] },
  props: { title: 'one', list: [1, 2] },
  queries: { near: ['a'], mine: null },
})

const next = (has: THas, { does, n }: TStep): THas => {
  const model = (fields: object): THas => ({ ...has, model: { ...has.model, ...fields } })
  switch (does) {
    case 'words': return model({ words: Redacted.make(`typed ${n}`) })
    case 'count': return model({ count: n === 3 ? NaN : n })
    case 'chosen': return model({ chosen: `c${n}` })
    case 'unchosen': return { ...has, model: Record.filter(Object(has.model), (_, name) => name !== 'chosen') }
    case 'open': return model({ open: n === 1 })
    case 'closed': return model({ open: undefined })
    case 'races': return model({ races: [{ id: 7, note: n === 1 ? null : 'x' }] })
    case 'two': return model({ count: n, races: [] })
    case 'copy': return model({})
    case 'bad': return model({ count: 'not a number' })
    case 'props': return { ...has, props: { ...has.props, title: `t${n}` } }
    case 'results': return { ...has, queries: { ...has.queries, mine: n === 1 ? 1 : null } }
    case 'recopied': return { ...has, queries: { ...has.queries } }
    case 'none':
    case 'mount':
    case 'unmount':
    case 'chunk': return has
  }
}

/** The entries Effect UI would give for the steps, a chunk's end between them. */
const played = (steps: ReadonlyArray<TStep>): ReadonlyArray<MessageLog.Entry | 'chunk'> => {
  const live = new Map<number, THas>()
  return Arr.flatMap(steps, (step, at): ReadonlyArray<MessageLog.Entry | 'chunk'> => {
    if (step.does === 'chunk') return ['chunk']
    const component = PARTS[step.instance - 1] ?? assert.fail('no such part')
    const base = { seq: at, at, session: 's', path: `/P${step.instance}`, instance: step.instance, component }
    const has = live.get(step.instance)
    const queries = (from: THas) => (step.instance === 4 ? { queries: from.queries } : {})
    if (step.does === 'unmount') {
      live.delete(step.instance)
      return has === undefined ? [] : [{ _tag: 'Unmounted', ...base }]
    }
    if (has === undefined || step.does === 'mount') {
      const made = first()
      live.set(step.instance, made)
      return [{ _tag: 'Mounted', ...base, props: made.props, model: made.model, ...queries(made), commands: [], events: [], adopted: false }]
    }
    const after = next(has, step)
    live.set(step.instance, after)
    if (step.does === 'props') return [{ _tag: 'PropsChanged', ...base, props: after.props }]
    return [
      {
        _tag: 'Update',
        ...base,
        source: { _tag: 'Dispatch' },
        message: Message.Moved(),
        props: after.props,
        model: after.model,
        ...queries(after),
        commands: [],
        events: [],
        lists: [],
        sends: [],
      },
    ]
  })
}

/** The frames as v0.11 sent them: every value whole, but props and results that are the very same. */
const said_whole = (entries: ReadonlyArray<MessageLog.Entry>) => {
  const held = held_none()
  const encoder = MessageLog.makeEncoder({ maxEntryBytes: MAX_VALUE_BYTES })
  return Arr.map(entries, (entry) => {
    const [kept, marks] = trimmed(held, entry)
    return marked(encoder.encode(kept), marks)
  })
}
/** Results left out are the last ones: put back, so that two logs that say the same are the same. */
const with_results = (frames: TLogChunk['frames']) => {
  const last = new Map<unknown, unknown>()
  return Arr.map(frames, (frame) => {
    if (!Predicate.isObject(frame) || (frame['_tag'] !== 'Mounted' && frame['_tag'] !== 'Update')) return frame
    if ('queries' in frame) last.set(frame['instance'], frame['queries'])
    return { ...frame, queries: last.get(frame['instance']) ?? null }
  })
}

const Steps = Schema.Array(Step)

describe('the log, said in part', () => {
  it.prop('is the same log, once read whole', [Steps], ([steps]) => {
    const { frame, next_chunk } = framing(() => {})
    const all = played(steps)
    const said = Arr.flatMap(all, (entry) => {
      if (entry !== 'chunk') return [wired(frame(entry))]
      next_chunk()
      return []
    })
    const whole = Arr.map(said_whole(Arr.filter(all, (entry) => entry !== 'chunk')), wired)
    assert.deepStrictEqual(with_results(filled(said)), with_results(filled(whole)))
  })

  it.prop('and each chunk reads alone: no field in it was moved from one in a chunk before', [Steps], ([steps]) => {
    const { frame, next_chunk } = framing(() => {})
    const chunks: Array<Array<unknown>> = [[]]
    for (const entry of played(steps)) {
      if (entry !== 'chunk') chunks.at(-1)?.push(wired(frame(entry)))
      else {
        next_chunk()
        chunks.push([])
      }
    }
    for (const chunk of chunks) assert.notInclude(json(filled(chunk)), '~moved')
  })

  const steps = (...does: ReadonlyArray<TStep['does']>) => Arr.map(does, (one, at): TStep => ({ instance: 4, does: one, n: at % 2 === 0 ? 1 : 2 }))
  const frames_of = (...does: ReadonlyArray<TStep['does']>) => {
    const warnings: Array<string> = []
    const { frame, next_chunk } = framing((warning) => void warnings.push(warning))
    const frames = Arr.flatMap(played(steps(...does)), (entry) => (entry === 'chunk' ? (next_chunk(), []) : [frame(entry)]))
    return { frames, warnings }
  }
  const said = (frame: MessageLog.WireEntry | undefined, key: string): unknown => Reflect.get(Object(frame), key)

  it('says the fields that moved, that the rest are the same, and nothing it was not asked', () => {
    const { frames, warnings } = frames_of('mount', 'words', 'none', 'count', 'results', 'props')
    assert.deepStrictEqual(said(frames[1], 'model'), { '~moved': { words: { '~redacted': true } } })
    assert.deepStrictEqual(said(frames[1], 'props'), { '~same': true })
    assert.isFalse('queries' in (frames[1] ?? {}))
    assert.deepStrictEqual(said(frames[2], 'model'), { '~same': true })
    assert.deepStrictEqual(said(frames[3], 'model'), { '~moved': { count: 2 } })
    assert.deepStrictEqual(said(frames[4], 'queries'), { '~moved': { mine: 1 } })
    assert.deepStrictEqual(said(frames[5], 'props'), { '~moved': { title: 't2' } })
    assert.deepStrictEqual(warnings, [], 'what is left out is not a value that failed')
  })
  it('says a value whole again in a new chunk, and after one that did not encode', () => {
    const { frames, warnings } = frames_of('mount', 'chunk', 'count', 'count', 'bad', 'count')
    assert.hasAllKeys(said(frames[1], 'model'), ['words', 'count', 'races'])
    assert.deepStrictEqual(said(frames[2], 'model'), { '~moved': { count: 2 } })
    assert.deepStrictEqual(said(frames[3], 'model'), { '~unserialisable': 'encode' })
    assert.hasAllKeys(said(frames[4], 'model'), ['words', 'count', 'races'])
    assert.isAbove(warnings.length, 0)
  })
  it('says a Model past the most as its size, though each of its fields is within it', () => {
    const { frame } = framing(() => {})
    const lines = Arr.makeBy(3, (at) => ({ id: at, note: 'x'.repeat(MAX_VALUE_BYTES / 2) }))
    const [mount, update] = played(steps('mount', 'count'))
    if (mount === undefined || mount === 'chunk' || update === undefined || update === 'chunk' || update._tag !== 'Update') return assert.fail()
    frame(mount)
    const large = frame({ ...update, model: { ...Object(update.model), races: lines } })
    assert.property(said(large, 'model'), '~truncated')
    assert.hasAllKeys(said(frame(update), 'model'), ['words', 'count', 'races'])
  })
})

describe('the log, read whole', () => {
  it('leaves a mark whose instance never said the value, and shares what did not move', () => {
    const races = [{ id: 1 }]
    const frames = filled([
      { _tag: 'Update', instance: 1, model: { '~moved': { count: 1 } } },
      { _tag: 'Mounted', instance: 1, model: { count: 0, races } },
      { _tag: 'Update', instance: 1, model: { '~moved': { count: 1 } } },
    ])
    assert.deepStrictEqual(frames[0], { _tag: 'Update', instance: 1, model: { '~moved': { count: 1 } } })
    const model = Reflect.get(Object(frames[2]), 'model')
    assert.deepStrictEqual(model, { count: 1, races })
    assert.strictEqual(Reflect.get(Object(model), 'races'), races)
  })
  it('stands in for what is redacted, and hands back the very value where nothing is', () => {
    const plain = { a: [1, { b: null }] }
    assert.strictEqual(stand_ins(plain), plain)
    const some = { a: plain, b: [{ '~redacted': true }] }
    assert.deepStrictEqual(stand_ins(some), { a: plain, b: [STAND_IN] })
    assert.deepStrictEqual(some.b, [{ '~redacted': true }], 'the frame itself is not changed')
  })
})

/* ── A moment, found ─────────────────────────────────────────────────────── */

/** A clock may step back in a visit, and a frame may not say when: neither is out of the log. */
const When = Schema.Literals([0, 1, 2, 3, 4, 5, 700, 701, 1400])
const Frame = Schema.Struct({
  _tag: Schema.Literals(['Mounted', 'Update', 'PropsChanged', 'Unmounted', 'Drawn']),
  at: Schema.optionalKey(When),
  path: Schema.Literals(['/a', '/b', '']),
  model: Schema.Int,
  props: Schema.Int,
  queries: Schema.optionalKey(Schema.Int),
})
const Samples = Schema.Array(
  Schema.Union([
    Schema.TaggedStruct('Scroll', { at: When, x: Schema.Int, y: Schema.Int }),
    Schema.TaggedStruct('Pointer', { at: When, x: Schema.Int, y: Schema.Int }),
    Schema.TaggedStruct('Press', { at: When, x: Schema.Int, y: Schema.Int }),
    Schema.TaggedStruct('Viewport', { at: When, width: Schema.Int, height: Schema.Int }),
    Schema.TaggedStruct('Visibility', { at: When, visible: Schema.Boolean }),
    Schema.TaggedStruct('Page', { at: When, path: Schema.String }),
  ]),
)

describe('a moment of the log, found', () => {
  it.prop('a part’s state is its frames’ up to the first after the moment, one by one', [Schema.Array(Frame), When], ([frames, at]) => {
    const log: TVisitLog = { frames, side: [], build: '' }
    const until = Arr.takeWhile(frames, (frame) => !(frame.at !== undefined && frame.at > at))
    const plain = Arr.reduce(until, null, (had: TPartState | null, frame): TPartState | null => {
      if (frame.path !== '/a') return had
      const queries = frame.queries ?? had?.queries ?? null
      if (frame._tag === 'Mounted') return { model: frame.model, props: frame.props, queries, updates: 0, mounted: true }
      if (had === null) return null
      if (frame._tag === 'Update') return { ...had, model: frame.model, props: frame.props, queries, updates: had.updates + 1 }
      if (frame._tag === 'PropsChanged') return { ...had, props: frame.props }
      return frame._tag === 'Unmounted' ? { ...had, mounted: false } : had
    })
    assert.deepStrictEqual(state_at(log, '/a', at), plain)
    assert.strictEqual(state_at(log, '/a', at), state_at(log, '/a', at), 'the same moment is the same value')
    assert.isNull(state_at(log, '/nowhere', at))
  })
  it.prop('the stage is the last of each kind up to the first after the moment', [Samples, When], ([side, at]) => {
    const stage = stage_at({ frames: [], side, build: '' }, at)
    const until = Arr.takeWhile(side, (item) => item.at <= at)
    const last = <T extends (typeof Side.Type)['_tag']>(tag: T) => Option.getOrNull(Arr.findLast(until, (item) => item._tag === tag))
    const pointer = last('Pointer')
    assert.deepStrictEqual(stage.pointer, pointer?._tag === 'Pointer' ? { x: pointer.x, y: pointer.y } : null)
    const page = last('Page')
    assert.strictEqual(stage.path, page?._tag === 'Page' ? page.path : '')
    const seen = last('Visibility')
    assert.strictEqual(stage.visible, seen?._tag === 'Visibility' ? seen.visible : true)
    const pressed = Arr.filter(side, (item) => item._tag === 'Press' && item.at <= at && at - item.at < PRESS_MS)
    assert.lengthOf(stage.presses, pressed.length)
  })
})
