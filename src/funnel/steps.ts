/**
 * A funnel's steps as they are written, in code, in an address and by hand: a step the product says
 * (`say_step('booked')`, `../say`) by its name, or a page opened, by its path. A path always starts
 * with `/` and a name never does, so one is not taken for the other. In a path, `*` stands for one
 * part of it, whatever it is (`/races/*`), and `**` at the end for all that follows, or nothing.
 *
 * Plain functions (R1), and no Schema: a console's page loads them.
 */
import * as Arr from 'effect/Array'
import * as Str from 'effect/String'

/** A step as it is written: a said step's name (`STEP_NAME`), or a path of at most 80 characters, as a head keeps one. */
export const FUNNEL_STEP = /^(?:[a-z][a-z0-9-]{0,39}|\/\S{0,79})$/

/** The most steps a funnel has: as many as a visit's summary names (`STEPS_KEPT`). */
export const FUNNEL_STEPS_MOST = 12

/** Is this step a page's? */
export const is_page = (step: string): boolean => step.startsWith('/')

/** Is this path the page a step names? */
export const page_is = (step: string, path: string): boolean => {
  const named = Str.split(step, '/')
  const parts = Str.split(path, '/')
  const rest = Arr.lastNonEmpty(named) === '**'
  const wanted = rest ? Arr.initNonEmpty(named) : named
  return (
    (rest ? parts.length >= wanted.length : parts.length === wanted.length) &&
    Arr.every(wanted, (part, at) => (part === '*' ? parts[at] !== '' : part === parts[at]))
  )
}

/** Steps as an address says them, a comma between: one in a path is written `%2C`, as a browser reads it. */
export const funnel_steps_said = (steps: ReadonlyArray<string>): string =>
  Arr.join(
    Arr.map(steps, (step) => step.replaceAll(',', '%2C')),
    ',',
  )

/** Steps from what an address or a person said, each once: what is not a step is still there, for whoever asks to refuse. */
export const funnel_steps_in = (said: string): ReadonlyArray<string> =>
  Arr.dedupe(
    Arr.filter(
      Arr.map(Str.split(said, ','), (step) => Str.trim(step).replaceAll('%2C', ',')),
      Str.isNonEmpty,
    ),
  )

/** Are these a funnel's steps: each a step, and as many as a funnel has? */
export const are_funnel_steps = (steps: ReadonlyArray<string>): boolean =>
  steps.length > 0 && steps.length <= FUNNEL_STEPS_MOST && Arr.every(steps, (step) => FUNNEL_STEP.test(step))
