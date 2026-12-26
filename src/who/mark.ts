/**
 * The mark: how a browser, an app or a script of the owner's is known for certain, on a server.
 *
 * `owner.<issued>.<signature>`, signed with the secret the product already shares with whoever makes marks (a console, a
 * hub over several products). It says who, for which site and since when, and nothing of the device it is on. Without the
 * secret nobody can make one, and one made for a site is worth nothing on another. Somebody who took one could hide
 * their own visits from a count and do nothing else: it opens nothing.
 *
 * A browser keeps it in the cookie its recording choice is kept in (`ReplayGate.cookie`), which only the server sets
 * (`HttpOnly`): Safari keeps such a cookie its whole time, where one a page's script sets is gone in a week. The gate reads
 * nothing in it, so the visit is recorded, and labelled. An app and a script send it as `x-ours`.
 *
 * A **ticket** is how a hub gives a browser its mark: a link to the product's own `/ours`, good for five minutes, with
 * where to go back to. The product reads it, sets the mark, and goes there (`ours_route`).
 */
import * as Arr from 'effect/Array'
import * as Clock from 'effect/Clock'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Num from 'effect/Number'
import * as Option from 'effect/Option'
import * as Redacted from 'effect/Redacted'
import * as Result from 'effect/Result'
import * as Schema from 'effect/Schema'
import { Mac, SecureRandom } from 'effect/crypto'
import { Base64Url } from 'effect/encoding'
import { HttpServerRequest, HttpServerResponse } from 'effect/http'

import { CHOICE_SECONDS } from '../gate'
import { ReplayOurs } from '../seams'
import { AUTOMATED_COOKIE } from './agent'
import { channel_in, CHANNEL_HEADER, MARK_HEADER, PERSON, who_of } from './index'
import { Who, Why, type TEvidence, type TSaid, type TWho } from './shape'

export { Channel, Evidence, Said, Who, Why } from './shape'

/** What signs: the site a mark is for, by the name the product and the hub both call it, and the secret they share. */
// effect-allow(prefer-schema): made from the product's own config, whose secret is already Redacted; never decoded
export type TSigning = { readonly site: string; readonly secret: Redacted.Redacted<string> }

/** How long a mark is good for: as long as a browser keeps any cookie. */
export const MARK_LASTS = Duration.seconds(CHOICE_SECONDS)
/** How long a ticket is. */
export const TICKET_LASTS = Duration.minutes(5)
/** How far ahead of ours another server's clock may be. */
const AHEAD = Duration.minutes(5)

const Mark = Schema.TemplateLiteralParser([Who, '.', Schema.FiniteFromString.check(Schema.isInt()), '.', Schema.String])
const decode_mark = Schema.decodeUnknownOption(Mark)
const bytes_of = (text: string): Uint8Array => new TextEncoder().encode(text)

/**
 * A work that signs, with the platform's own HMAC. Provided here: it is the runtime's `crypto.subtle`, the same in every
 * product, and a product that labels a sign-up has no core Layer to stand on.
 */
const signs = Layer.provide(Mac.layerWebCrypto, SecureRandom.layerWebCrypto)
const with_signs = <A, E, R>(work: Effect.Effect<A, E, R>): Effect.Effect<A, E, Exclude<R, Mac.Mac>> =>
  // @effect-diagnostics-next-line strictEffectProvide:off the platform's HMAC, which no product has another of
  Effect.provide(work, signs)

/**
 * What is signed: what it is for first, so a ticket is never a mark, nor either anything else that is signed with the
 * same secret (a webhook's body begins with its time). Each part on a line of its own; none may hold one.
 */
const said_to_sign = (use: 'mark' | 'ticket', site: string, who: TWho, issued: number, back: string): Uint8Array =>
  bytes_of(Arr.join(['effect-session-replay/ours/v1', use, site, who, String(issued), back], '\n'))

const signed = Effect.fn('replay.who.sign')(function* (use: 'mark' | 'ticket', { site, secret }: TSigning, who: TWho, back: string) {
  const issued = yield* Clock.currentTimeMillis
  const mac = yield* Mac.Mac
  const key = yield* Mac.key(Mac.hmacSha256, secret.pipe(Redacted.value, bytes_of))
  const signature = yield* mac.sign(key, said_to_sign(use, site, who, issued, back))
  return `${who}.${issued}.${Base64Url.encode(signature)}`
}, with_signs, Effect.orDie)

/**
 * Who it was made for, when it is ours and still good. Anything else is nothing, a secret that cannot sign with it (said in the
 * logs): a request is never lost to what labels it.
 */
const read = Effect.fn('replay.who.read')(function* (
  use: 'mark' | 'ticket',
  { site, secret }: TSigning,
  value: string,
  back: string,
  lasts: Duration.Duration,
) {
  const parts = decode_mark(value)
  if (Option.isNone(parts)) return Option.none<TWho>()
  const [who, , issued, , signature] = parts.value
  const now = yield* Clock.currentTimeMillis
  const good = Num.between(now - issued, { minimum: -Duration.toMillis(AHEAD), maximum: Duration.toMillis(lasts) })
  if (!good) return Option.none<TWho>()
  const tag = Base64Url.decode(signature)
  if (Result.isFailure(tag)) return Option.none<TWho>()
  const mac = yield* Mac.Mac
  const key = yield* Mac.key(Mac.hmacSha256, secret.pipe(Redacted.value, bytes_of))
  const holds = yield* mac.verify(key, tag.success, said_to_sign(use, site, who, issued, back))
  yield* Effect.annotateCurrentSpan({ 'replay.mark_holds': holds })
  return holds ? Option.some(who) : Option.none<TWho>()
}, with_signs, Effect.catch((error) => Effect.as(Effect.logWarning('replay: a mark could not be read', error), Option.none<TWho>())))

/** A mark for a site: what a script or an app sends as `x-ours`, and what a browser keeps. */
export const mark_signed = (signing: TSigning, who: TWho) => signed('mark', signing, who, '')

/** Who a mark was made for: none for one that is not ours, is another site's, or is too old. */
export const mark_read = (signing: TSigning, value: string) => read('mark', signing, value, '', MARK_LASTS)

/** The address that marks a browser, at `at` (the product's `/ours`), and then goes `back`. */
export const ticket_link = Effect.fn('replay.who.ticket')(function* (signing: TSigning, who: TWho, at: string, back: string) {
  const link = new URL(at)
  const ticket = yield* signed('ticket', signing, who, back)
  link.searchParams.set('ticket', ticket)
  link.searchParams.set('back', back)
  return link.href
})

/** A cookie's value in a request's header, by its name. */
const cookie_in = (request: HttpServerRequest.HttpServerRequest, name: string): Option.Option<string> =>
  Option.fromUndefinedOr(request.cookies[name])

/** The mark a request holds, whoever made it: an app's or a script's header, else a browser's cookie. */
export const mark_in = (request: HttpServerRequest.HttpServerRequest, cookie: string): Option.Option<string> =>
  Option.orElse(Option.fromUndefinedOr(request.headers[MARK_HEADER]), () => cookie_in(request, cookie))

/** What any request says of itself, with no mark to read: its browser, whether a script drives it, and its build. */
export const claims_in = (request: HttpServerRequest.HttpServerRequest) =>
  ({
    channel: channel_in(request.headers[CHANNEL_HEADER]),
    agent: request.headers['user-agent'],
    brands: request.headers['sec-ch-ua'],
    automated: Option.isSome(cookie_in(request, AUTOMATED_COOKIE)),
  }) satisfies TEvidence

/** The same with its mark, once that held: what `who_of` reads. The product adds what it knows. */
export const evidence_in = Effect.fn('replay.who.evidence')(function* (
  request: HttpServerRequest.HttpServerRequest,
  signing: TSigning & { readonly cookie: string },
) {
  const mark = yield* Option.match(mark_in(request, signing.cookie), {
    onNone: () => Effect.succeedNone,
    onSome: (value) => mark_read(signing, value),
  })
  return { ...claims_in(request), mark: Option.getOrUndefined(mark) } satisfies TEvidence
})

/** Who is asking, from the request and what the product knows besides (a session, a place made for testing). */
export const who_asks = Effect.fn('replay.who.asks')(function* (
  request: HttpServerRequest.HttpServerRequest,
  signing: TSigning & { readonly cookie: string },
  known: TEvidence = {},
) {
  const said = who_of({ ...(yield* evidence_in(request, signing)), ...known })
  yield* Effect.annotateCurrentSpan({ 'replay.who': `${said.who}/${said.why}` })
  return said
})

/**
 * The mark put in a browser: on any answer to somebody signed in as the owner, and on `/ours`. Never on an answer a cache
 * may keep. `Lax`: a link from elsewhere brings it along, a form from elsewhere does not.
 */
export const with_mark = Effect.fn('replay.who.keep')(function* (
  response: HttpServerResponse.HttpServerResponse,
  signing: TSigning & { readonly cookie: string; readonly secure: boolean },
  who: TWho,
) {
  const value = yield* mark_signed(signing, who)
  return HttpServerResponse.setCookieUnsafe(response, signing.cookie, value, {
    path: '/',
    httpOnly: true,
    secure: signing.secure,
    sameSite: 'lax',
    maxAge: MARK_LASTS,
  })
})

/** What `GET /ours` says to the page itself, and to whatever the page hands it on to: whose browser this is, and the mark it holds. */
export const OursAnswer = Schema.Struct({ who: Who, why: Why, mark: Schema.NullOr(Schema.String) })
const answer_of = Schema.encodeEffect(Schema.fromJsonString(OursAnswer))

/**
 * `GET <product>/ours`, with no ticket: who is asking (`OursAnswer`). For a script of another site's in the page, a chat's say, which
 * the cookie never reaches: it asks here, and sends the mark on with what it writes. A mark opens nothing, so to say it is no risk.
 */
const ours_said = Effect.fn('replay.who.said')(function* (
  request: HttpServerRequest.HttpServerRequest,
  signing: TSigning & { readonly cookie: string },
) {
  const said = yield* who_asks(request, signing)
  const held = said.why === 'mark' ? mark_in(request, signing.cookie) : Option.none<string>()
  const text = yield* Effect.orDie(answer_of({ ...said, mark: Option.getOrNull(held) }))
  return HttpServerResponse.text(text, { contentType: 'application/json', headers: { 'cache-control': 'no-store' } })
})

/**
 * `GET <product>/ours?ticket=…&back=…`: a ticket read, the browser marked, and back to where the ticket says. The address to go
 * back to is signed with the rest, so the route leads nowhere the hub did not choose. A ticket that is not ours marks nothing
 * and goes to the product's own front page.
 */
export const ours_route = Effect.fn('replay.who.ours')(function* (
  request: HttpServerRequest.HttpServerRequest,
  signing: TSigning & { readonly cookie: string; readonly secure: boolean },
) {
  const asked = Option.map(HttpServerRequest.toURL(request), (url) => ({
    ticket: Option.fromNullishOr(url.searchParams.get('ticket')),
    back: url.searchParams.get('back') ?? '',
  }))
  const kept_nowhere = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }
  const home = HttpServerResponse.redirect('/', { status: 303, headers: kept_nowhere })
  if (Option.isNone(asked)) return home
  if (Option.isNone(asked.value.ticket)) return yield* ours_said(request, signing)
  const who = yield* read('ticket', signing, asked.value.ticket.value, asked.value.back, TICKET_LASTS)
  if (Option.isNone(who)) return home
  return yield* with_mark(HttpServerResponse.redirect(asked.value.back, { status: 303, headers: kept_nowhere }), signing, who.value)
})

/**
 * Whose visits these are, for the core's own door (`ReplayOurs`): by their mark, their browser and what the product knows of
 * who asks (`known`: a session, say). Without a secret (a developer's machine, a test) no mark holds, and the rest does.
 */
export const ours_layer = (given: {
  readonly signing: Option.Option<TSigning>
  readonly cookie: string
  readonly known?: (request: HttpServerRequest.HttpServerRequest) => Effect.Effect<TEvidence>
}): Layer.Layer<never> => {
  const knows = given.known ?? (() => Effect.succeed({}))
  return Layer.succeed(ReplayOurs, {
    who: Effect.fn('replay.who.visit')(function* (request: HttpServerRequest.HttpServerRequest, seen: TEvidence): Effect.fn.Return<TSaid> {
      const known = { ...seen, ...(yield* knows(request)) }
      return yield* Option.match(given.signing, {
        onNone: () => Effect.succeed(who_of({ ...claims_in(request), ...known })),
        onSome: (signing) => who_asks(request, { ...signing, cookie: given.cookie }, known),
      })
    }),
  })
}

export { PERSON }
