/**
 * A visit's source, from what its head already holds (`TCame`): one channel of a closed set, and who sent it.
 *
 * What says most is read first:
 *
 * 1. an ad click's id, or a tag that says the link was paid for — an ad;
 * 2. a tag that says it was an email;
 * 3. the source the link's tags name, when it is a known one (`utm_source=chatgpt.com`);
 * 4. the site it came from, when known; with no site at all, the app it was opened in, when known;
 * 5. `fbclid`: Meta adds it to every link out of its apps, ad or not, so it says which apps and no more;
 * 6. a tag's medium (`social`, `sms`, `organic`), its source by its own word;
 * 7. the tags' own word for the source, else the site's host, else the app: another site;
 * 8. nothing: direct.
 *
 * Total and synchronous, so plain functions (R1). Read on the server and in a product's console, never in a visitor's
 * page.
 */
import * as Arr from 'effect/Array'
import * as Option from 'effect/Option'
import * as Record from 'effect/Record'
import * as Schema from 'effect/Schema'
import * as Str from 'effect/String'

import type { AD_CLICKS } from '../domain/shape'
import { contacts_masked } from '../domain/mask'
import { clip } from '../domain/plain'
import { known_host, known_word, type TKnown } from './known'
import { CHANNELS, NAME_MOST, type TCame, type TNamedChannel, type TSource } from './shape'
import type { TSourceFilter } from './table'

/** Meta's click id: on every link out of Facebook and Instagram, so it is no ad's. */
const META_CLICK = 'fbclid'

/** Whose ad each click id is: every one a head can name (`AD_CLICKS`), and the two more the marks format can. */
const AD_NETWORKS: Readonly<Record<string, string>> = {
  gclid: 'Google',
  gbraid: 'Google',
  wbraid: 'Google',
  dclid: 'Google',
  msclkid: 'Microsoft',
  ttclid: 'TikTok',
  li_fat_id: 'LinkedIn',
  twclid: 'X',
  rdt_cid: 'Reddit',
  yclid: 'Yandex',
} satisfies { readonly [A in Exclude<(typeof AD_CLICKS)[number], typeof META_CLICK>]: string } & Readonly<Record<string, string>>

/** The words a `utm_medium` says each channel by. Campaigns are tagged by hand, so each has several. */
const PAID = /^(?:cp[acmv]|ppc|sem|display|banner|re(?:targeting|marketing)|ads?|advert(?:s|ising)?|sponsored)$|(?:^|[-_ ])paid(?:$|[-_ ])/
const MEDIUMS: ReadonlyArray<readonly [RegExp, Exclude<TNamedChannel, 'ads' | 'site'>]> = [
  [/^(?:e-?mail|newsletter|edm)$/, 'email'],
  [/(?:^|[-_ ])social(?:$|[-_ ])/, 'social'],
  [/^(?:sms|messag(?:e|es|ing)|chat|im)$/, 'messaging'],
  [/^(?:organic|search)$/, 'search'],
  [/^(?:ai|llm)$/, 'ai'],
]

/** A tag's words, as they are compared and said: trimmed, in small letters, an address or a phone number in them masked. */
const word_of = (said: string | undefined): Option.Option<string> =>
  Option.fromUndefinedOr(said).pipe(
    Option.map((tag) => clip(contacts_masked(Str.toLowerCase(Str.trim(tag))), NAME_MOST)),
    Option.filter(Str.isNonEmpty),
  )

const url_of = Option.liftThrowable((address: string) => new URL(address))

/** The host a referrer names, whether it is a whole address, an Android app's or only a host: without `www.` or a port. */
const host_of = (referrer: string | undefined): Option.Option<string> =>
  Option.fromUndefinedOr(referrer).pipe(
    Option.map(Str.trim),
    Option.filter(Str.isNonEmpty),
    Option.flatMap((said) => url_of(said.includes('://') ? said : `https://${said}`)),
    Option.map(({ hostname }) => clip(Str.toLowerCase(hostname).replace(/^www\./, ''), NAME_MOST)),
    Option.filter(Str.isNonEmpty),
  )

/** What a word names: a known source by its name or its host. */
const known = (word: Option.Option<string>): Option.Option<TKnown> =>
  Option.flatMap(word, (said) => Option.orElse(known_word(said), () => known_host(said)))

const named = (channel: TNamedChannel) => (name: string): TSource => ({ channel, name })

/** Where a visit came from. Every visit has a source: one that names none is `direct`. */
export const source_of = (came: TCame): TSource => {
  const tag = word_of(came.utm?.source)
  const medium = word_of(came.utm?.medium)
  const host = host_of(came.referrer)
  const app = Option.fromUndefinedOr(came.app).pipe(Option.map(Str.trim), Option.filter(Str.isNonEmpty))
  const click = Option.fromUndefinedOr(came.ad)

  const by_tag = known(tag)
  const by_host = Option.flatMap(host, known_host)
  // A site that sent it says more than the app the site was read in.
  const by_app = Option.isSome(host) ? Option.none() : known(word_of(came.app))
  /** The best name there is for who sent it: a known one, else its own word, else the medium's. */
  const who = Option.firstSomeOf([
    Option.map(by_tag, ({ name }) => name),
    tag,
    by_host.pipe(
      Option.orElse(() => by_app),
      Option.map(({ name }) => name),
    ),
    host,
    app,
    medium,
  ])
  const by_medium = Option.flatMap(medium, (said) => Arr.findFirst(MEDIUMS, ([words]) => words.test(said)))

  const ad = click.pipe(
    Option.flatMap((name) => Record.get(AD_NETWORKS, name)),
    Option.map(named('ads')),
  )
  const paid = medium.pipe(
    Option.filter((said) => PAID.test(said)),
    Option.flatMap(() => Option.map(who, named('ads'))),
  )
  const in_channel = Option.flatMap(by_medium, ([, channel]) => Option.map(who, named(channel)))
  const mailed = Option.filter(in_channel, ({ channel }) => channel === 'email')
  const meta = click.pipe(
    Option.filter((name) => name === META_CLICK),
    Option.map(() => named('social')('Facebook or Instagram')),
  )
  const elsewhere = Option.map(Option.firstSomeOf([tag, host, app]), named('site'))

  return Option.getOrElse(
    Option.firstSomeOf<TSource>([ad, paid, mailed, by_tag, by_host, by_app, meta, in_channel, elsewhere]),
    (): TSource => ({ channel: 'direct' }),
  )
}

/* ── The list's filter ───────────────────────────────────────────────────── */

const is_channel = Schema.is(Schema.Literals(CHANNELS))

/** A filter from an address's word, as `source_filter_said` says one; none for a word that is not. */
export const source_filter_of = (said: string | null | undefined): Option.Option<TSourceFilter> =>
  Option.flatMap(Option.fromNullishOr(said), (word) => {
    const [channel, ...rest] = Str.split(word, ':')
    // The rest whole: a name may have a colon of its own.
    const name = Option.filter(Option.some(Str.trim(Arr.join(rest, ':'))), Str.isNonEmpty)
    if (!is_channel(channel) || (channel === 'direct' && Option.isSome(name)) || (rest.length > 0 && Option.isNone(name))) return Option.none()
    return Option.some({ channel, name })
  })

/** Did this visit come from there? A known robot's never did: no table counts it (`./sum.ts`). */
export const came_from = (visit: TCame & { readonly bot?: boolean }, filter: TSourceFilter): boolean => {
  const source = source_of(visit)
  return (
    visit.bot !== true &&
    source.channel === filter.channel &&
    Option.match(filter.name, {
      onNone: () => true,
      onSome: (name) => source.channel !== 'direct' && Str.toLowerCase(source.name) === Str.toLowerCase(name),
    })
  )
}
