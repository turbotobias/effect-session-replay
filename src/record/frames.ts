/**
 * The message log's entries as a recorder sends them: each through Effect UI's own encoder
 * (`MessageLog.makeEncoder`, which redacts), and only what moved.
 *
 * An `update` hands over the whole Model, and most move a field or two of it: a word typed into a form
 * that holds two hundred races is thirty kilobytes to encode, to measure and to send, for ten bytes that
 * are new. So once an instance's Model, props or results have gone out whole, an `update` sends the
 * fields that are not the very values they were, as `{ "~moved": { … } }`, and `filled`
 * (`../domain/log.ts`) puts the rest back.
 *
 * - **What is redacted stays Effect UI's to say.** The moved fields go through the same encoder, each by
 *   its own Schema: the component it is shown is the page's own with a Schema of those fields alone.
 * - **Only a plain `Schema.Struct` is taken apart**, and only a plain object of its fields: a class, a
 *   union, one with a check or an encoding of its own is sent whole, as is a value whose keys moved.
 * - **Every chunk stands on its own.** The first time an instance's value is said in a chunk
 *   (`next_chunk`), it is whole: a chunk that is lost takes no later one with it.
 * - **A value that did not encode is never built upon**: the next is whole.
 *
 * Synchronous, in the browser's moments to spare (`./index.ts`): every `update` of the page comes through
 * here, so what it compares it compares by identity, in plain loops.
 *
 * @see ../domain/trim.ts — what is left out before this, and the marks
 */
// effect-allow-file(no-unknown, prefer-schema): it compares and hands on a component's values as the runtime holds them, whatever they are; their Schemas are the component's, and Effect UI's encoder reads them
import { MessageLog } from '@effect/ui'
import * as Arr from 'effect/Array'
import * as Predicate from 'effect/Predicate'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'
import * as SchemaAST from 'effect/SchemaAST'

import { MAX_VALUE_BYTES, SAME, any_marks, held_none, marked, moved, trimmed, type TMarks, type TSizes } from '../domain/trim'

/** The values of an entry that may be said in part, as `filled` puts them back. */
const PARTS = ['props', 'model', 'queries'] as const

/** The most sets of fields one Schema is taken apart into: a Model that moves in more ways is sent whole. */
const MOST_CUTS = 64

/** What an instance last said in this chunk, whole or in part: values as the runtime holds them. */
type TSaid = { [part in (typeof PARTS)[number]]?: object }

/** What a value says when it is not whole: the fields that moved, and their Schema. None when none did. */
type TCut = { readonly schema: Schema.Top; readonly keys: ReadonlyArray<string> }

/** A value that did not move, or that a mark stands in for: nothing of it is encoded. */
const UNMOVED: TCut = { schema: Schema.Struct({}), keys: [] }

const is_fields = (value: unknown): value is Schema.Struct.Fields =>
  Predicate.isObject(value) && Arr.every(Record.values(value), Schema.isSchema)

/** A Schema's own fields, when it is a struct and nothing more: no check, no encoding, no other keys. */
const fields_in = (schema: unknown): Schema.Struct.Fields | null => {
  if (!Schema.isSchema(schema) || !Predicate.hasProperty(schema, 'fields')) return null
  const { ast, fields } = schema
  if (!SchemaAST.isObjects(ast) || !is_fields(fields)) return null
  const plain =
    Predicate.isUndefined(ast.checks) &&
    Predicate.isUndefined(ast.encodingChecks) &&
    Predicate.isUndefined(ast.encoding) &&
    ast.indexSignatures.length === 0 &&
    ast.propertySignatures.length === Record.size(fields)
  return plain ? fields : null
}

/** A plain object, as an object literal makes one: a class's may keep what is not among its own keys. */
const is_plain = (value: unknown): value is Record.ReadonlyRecord<string, unknown> => {
  if (!Predicate.isObject(value)) return false
  const made_by: unknown = Object.getPrototypeOf(value)
  return made_by === Object.prototype || Predicate.isNull(made_by)
}

/** The keys of `after` that are not the very values they were in `before`: none to say when its keys are not the Schema's, or not those of `before`. */
const keys_moved = (
  fields: Schema.Struct.Fields,
  before: Record.ReadonlyRecord<string, unknown>,
  after: Record.ReadonlyRecord<string, unknown>,
): ReadonlyArray<string> | null => {
  const keys = Record.keys(after)
  if (keys.length !== Record.size(before)) return null
  const known = Arr.every(keys, (key) => Record.has(before, key) && Record.has(fields, key))
  return known ? Arr.filter(keys, (key) => !Object.is(before[key], after[key])) : null
}

/** Some of a value's fields. */
const picked = (value: unknown, keys: ReadonlyArray<string>): Record.ReadonlyRecord<string, unknown> =>
  is_plain(value) && keys.length > 0 ? Record.filter(value, (_, key) => keys.includes(key)) : {}

/** Takes Schemas apart, each set of fields once, so that the encoder makes each codec once. */
const cutting = () => {
  const taken = new WeakMap<object, { readonly fields: Schema.Struct.Fields | null; readonly cuts: Map<string, TCut> }>()
  /** What `after` says where the instance last said `before`; `null` when it is to be said whole. */
  return (schema: unknown, before: object | undefined, after: unknown): TCut | null => {
    if (Predicate.isUndefined(before)) return null
    if (before === after) return UNMOVED
    if (!Predicate.isObjectKeyword(schema) || !is_plain(before) || !is_plain(after)) return null
    const { fields, cuts } = taken.get(schema) ?? { fields: fields_in(schema), cuts: new Map<string, TCut>() }
    taken.set(schema, { fields, cuts })
    const keys = Predicate.isNull(fields) ? null : keys_moved(fields, before, after)
    if (Predicate.isNull(fields) || Predicate.isNull(keys)) return null
    if (keys.length === 0) return UNMOVED
    const name = Arr.join(keys, '\n')
    const known = cuts.get(name)
    if (Predicate.isNotUndefined(known)) return known
    if (cuts.size >= MOST_CUTS || keys.length === Record.size(after)) return null
    const cut = { schema: Schema.Struct(Record.filter(fields, (_, key) => keys.includes(key))), keys }
    cuts.set(name, cut)
    return cut
  }
}

/** A component, as its instances' entries name it. */
type TComponent = MessageLog.Update['component']

/** The Schema of a component's query results in the log, where it has any (`@effect/ui`'s `~queries`). */
const results_schema = (component: TComponent): unknown => {
  const bound = component['~queries']
  return Predicate.hasProperty(bound, 'logSchema') ? bound.logSchema : undefined
}

/** What an entry says of each of its values: `null` for one said whole. */
type TCuts = { readonly props: TCut | null; readonly model: TCut | null; readonly queries: TCut | null }

/** The page's own component as the encoder is to see it: with the Schemas of what is said alone. */
const standing_in = (component: TComponent, { props, model, queries }: TCuts): TComponent => {
  const seen: TComponent = Object.create(component, {
    ...(props && { props: { value: props.schema } }),
    ...(model && { model: { value: model.schema } }),
    ...(queries && { '~queries': { value: { logSchema: queries.schema } } }),
  })
  return seen
}

/** A value's word: whole, its moved fields, or that it is the same. */
const word = (said: Schema.Json, cut: TCut | null): Schema.Json =>
  Predicate.isNull(cut) ? said : cut.keys.length === 0 ? SAME : moved(said)

/** Did a value that was cut encode: every field that moved is there, and no placeholder in its place. */
const is_said = (said: unknown, cut: TCut | null): boolean =>
  Predicate.isNull(cut) || Arr.every(cut.keys, (key) => Predicate.hasProperty(said, key))

/** What puts a recording's entries into frames. */
export type TFraming = {
  /** An entry as it is sent. */
  readonly frame: (entry: MessageLog.Entry) => MessageLog.WireEntry
  /** The frames so far are a chunk: the next stands on its own. */
  readonly next_chunk: () => void
}

/** Put a recording's entries into frames, one after another. `on_warning` hears of a value its Schema could not encode, once a field. */
export const framing = (on_warning: (warning: string) => void): TFraming => {
  const encoder = MessageLog.makeEncoder({ maxEntryBytes: MAX_VALUE_BYTES, onWarning: on_warning })
  const held = held_none()
  const sizes: TSizes = new WeakMap()
  const cut_of = cutting()
  /** What each instance said in this chunk, by its number. */
  const instances = new Map<number, TSaid>()

  /** An `update`'s frame, its unmoved values left out; `null` when one of its parts did not encode. */
  const updated_in = (entry: MessageLog.Update, cuts: TCuts): MessageLog.WireEntry | null => {
    const { props, model, queries } = cuts
    const frame = encoder.encode({
      ...entry,
      component: standing_in(entry.component, cuts),
      ...(props && { props: picked(entry.props, props.keys) }),
      ...(model && { model: picked(entry.model, model.keys) }),
      ...(queries && entry.queries && { queries: Record.filter(entry.queries, (_, key) => queries.keys.includes(key)) }),
    })
    if (frame._tag !== 'Update') return frame
    const { queries: results, ...rest } = frame
    if (!is_said(frame.props, props) || !is_said(frame.model, model) || !is_said(results, queries)) return null
    // Results left out are read as unmoved.
    const kept = Predicate.isUndefined(results) || queries === UNMOVED ? {} : { queries: word(results, queries) }
    return { ...rest, props: word(frame.props, props), model: word(frame.model, model), ...kept }
  }

  const updated = (entry: MessageLog.Update, marks: TMarks, said: TSaid): MessageLog.WireEntry => {
    const { component } = entry
    // What a mark stands in for is not encoded.
    const props = Predicate.isNotUndefined(marks.props) ? UNMOVED : null
    const model = Predicate.isNotUndefined(marks.model) ? UNMOVED : null
    const cuts: TCuts = {
      props: props ?? cut_of(component.props, said.props, entry.props),
      model: model ?? cut_of(component.model, said.model, entry.model),
      queries: Predicate.isUndefined(entry.queries) ? null : cut_of(results_schema(component), said.queries, entry.queries),
    }
    return updated_in(entry, cuts) ?? updated_in(entry, { props, model, queries: null }) ?? encoder.encode(entry)
  }

  /** The props a parent gave an instance: the fields that moved. */
  const given = (entry: MessageLog.PropsChanged, marks: TMarks, said: TSaid): MessageLog.WireEntry => {
    const props = Predicate.isNotUndefined(marks.props) ? UNMOVED : cut_of(entry.component.props, said.props, entry.props)
    if (Predicate.isNull(props)) return encoder.encode(entry)
    const component = standing_in(entry.component, { props, model: null, queries: null })
    const frame = encoder.encode({ ...entry, component, props: picked(entry.props, props.keys) })
    if (frame._tag !== 'PropsChanged') return frame
    return is_said(frame.props, props) ? { ...frame, props: word(frame.props, props) } : encoder.encode(entry)
  }

  const framed = (entry: MessageLog.Entry, marks: TMarks, said: TSaid): MessageLog.WireEntry => {
    if (entry._tag === 'Update') return updated(entry, marks, said)
    return entry._tag === 'PropsChanged' ? given(entry, marks, said) : encoder.encode(entry)
  }

  /** Keep what an entry said, for the next to be judged against: nothing of a value that did not encode. */
  const keep = (said: TSaid, entry: MessageLog.Entry, frame: MessageLog.WireEntry, marks: TMarks) =>
    Arr.forEach(PARTS, (part) => {
      const value: unknown = Predicate.hasProperty(entry, part) ? entry[part] : undefined
      const sent: unknown = Predicate.hasProperty(frame, part) ? frame[part] : undefined
      // Left out, or the same: what the instance said before still stands.
      if (Predicate.isUndefined(sent) || marks[part] === SAME) return
      if (Predicate.isObject(value) && Predicate.isObject(sent) && !MessageLog.isPlaceholder(sent)) said[part] = value
      else delete said[part]
    })

  const frame = (entry: MessageLog.Entry): MessageLog.WireEntry => {
    const [kept, marks] = trimmed(held, entry, MAX_VALUE_BYTES, sizes)
    const instance = Predicate.hasProperty(entry, 'instance') ? entry.instance : undefined
    if (entry._tag === 'Unmounted') instances.delete(entry.instance)
    const said = Predicate.isUndefined(instance) ? {} : (instances.get(instance) ?? {})
    const made = framed(kept, marks, said)
    const out = any_marks(marks) ? marked(made, marks) : made
    if (Predicate.isNotUndefined(instance) && entry._tag !== 'Unmounted') {
      keep(said, kept, out, marks)
      instances.set(instance, said)
    }
    return out
  }
  return { frame, next_chunk: () => instances.clear() }
}
