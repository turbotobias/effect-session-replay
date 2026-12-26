/**
 * What a console says of where visits come from: every word by its key, so a language that misses one is a type error,
 * and a share as a person reads it, always with the count beside it. The core's English is here; a product gives its
 * own.
 *
 * Plain functions (R1), and no Schema: a console's page loads it.
 */
import * as Option from 'effect/Option'

import type { TChannel, TSignal, TSource } from './shape'

// effect-allow(prefer-schema): words a console's page loads, which carries no Schema (this file's header)
export type TSourceWords = {
  readonly title: string
  /** What is counted, said in the view itself. */
  readonly counted: string
  readonly channels: { readonly [C in TChannel]: string }
  /** Each sign's name, as a column has it. */
  readonly signals: { readonly [S in TSignal]: string }
  /** What each sign means, in one line. */
  readonly meaning: { readonly [S in TSignal]: string }
  readonly source: string
  readonly visits: string
  readonly all: string
  /** `{n}` other sources, past those named. */
  readonly rest: string
  /** What the table covers: all of the time asked for, or only its newest visits. `{n}` visits read, of every device. */
  readonly whole: string
  readonly newest: string
  /** Visits left out: `{n}` from a known robot's network. */
  readonly robots: string
  /** Our own visits, left out (v0.15.0). */
  readonly ours: string
  readonly none: string
}

/** The core's English. */
export const SOURCE_WORDS_EN: TSourceWords = {
  title: 'Where visits come from',
  counted: 'Recorded visits, not all visitors: a browser that asks not to be tracked is never recorded.',
  channels: {
    ads: 'Ads',
    search: 'Search',
    social: 'Social',
    ai: 'AI assistants',
    messaging: 'Messaging',
    email: 'Email',
    site: 'Another site',
    direct: 'Direct',
  },
  signals: {
    stayed: 'Stayed',
    left: 'Left at once',
    deep: 'Went deep',
    problem: 'Met a problem',
    vain: 'Tapped in vain',
    step: 'Reached a step',
    goal: 'Reached the goal',
  },
  meaning: {
    stayed: 'Ten seconds or more, a second page, or a step reached.',
    left: 'One page, under ten seconds, no step reached.',
    deep: 'Three pages or more, or one read nearly to its end.',
    problem: 'An error, a request that failed or was slow, or a tap in vain.',
    vain: 'Tapped one spot over and over, or something that did nothing.',
    step: 'Reached any of the steps this site names.',
    goal: 'Reached the step chosen as the goal.',
  },
  source: 'Source',
  visits: 'Visits',
  all: 'All visits',
  rest: '{n} other sources',
  whole: 'Counted from all {n} visits recorded in this time, on every device.',
  newest: 'Counted from the newest {n} visits recorded in this time, on every device: there are more.',
  robots: '{n} from robots left out.',
  ours: '{n} of our own left out.',
  none: 'No recorded visits in this time.',
}

/** A source, as a row names it: its own name, or its channel's where it has none. */
export const source_said = (source: TSource, words: Pick<TSourceWords, 'channels'> = SOURCE_WORDS_EN): string =>
  source.channel === 'direct' ? words.channels.direct : source.name

/**
 * A share as a whole percent. Some is never said as none, nor nearly all as all: `<1%`, `>99%`. A dash where no visit
 * could say (`share_of`).
 */
export const share_said = (share: Option.Option<number>): string =>
  Option.match(share, {
    onNone: () => '–',
    onSome: (part) => {
      const percent = Math.round(part * 100)
      return part > 0 && percent === 0 ? '<1%' : part < 1 && percent === 100 ? '>99%' : `${percent}%`
    },
  })

/** Words with a count in them. */
export const with_count = (words: string, n: number): string => words.replace('{n}', String(n))
