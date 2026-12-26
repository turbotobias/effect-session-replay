/**
 * The seams: everything a product decides, as services the core reads. A
 * product implements the core by providing them; the compiler names whatever
 * is missing. Nothing of a product lives in the core: if something is needed,
 * a seam is added here, for every product (DESIGN.md).
 *
 * Browser-safe: Context alone, so the recorder's chunk carries nothing of the
 * server. Who may watch is `ReplayWatcher`, the wire's (`../api`).
 */
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import type { HttpServerRequest } from 'effect/http/HttpServerRequest'

import type { TReplayTags } from '../domain/shape'
import { cut_path } from '../story/mark'
import { who_of, type TEvidence, type TSaid } from '../who'
import { DOM_MASK, OWN_VISIT, type TDomMask, type TShareSeam, type TStorySeam } from './defaults'
import type { ChunkComing, ChunkSaid, PlayerWords, VisitBegun } from './shapes'

/** The page's address, as `ReplayPages`' default reads it: said here, so a Worker's types (no DOM) read the seams too. */
declare const location: { readonly pathname: string }

/* ── Gate: who may record ────────────────────────────────────────────────── */

/**
 * Who may record: the cookie a browser's choice is kept in (`off`, never
 * recorded — the owner's; `on`, recorded all the same) and how much one
 * address may send (`admits`, the ingest's rate). A limiter that cannot
 * answer should admit: losing a reader's visit to the product's own fault is
 * worse than a minute's chunks past the line.
 *
 * The first load's half is the plain `TGateRules` (`../gate`): no Effect there.
 */
export class ReplayGate extends Context.Service<
  ReplayGate,
  {
    readonly cookie: string
    readonly admits: (address: string) => Effect.Effect<boolean>
  }
>()('effect-session-replay/ReplayGate') {
  /** A gate by its cookie; every address admitted unless `admits` says otherwise (the browser never asks). */
  static readonly make = (gate: {
    readonly cookie: string
    readonly admits?: (address: string) => Effect.Effect<boolean>
  }): ReplayGate['Service'] =>
    ReplayGate.of({ cookie: gate.cookie, admits: gate.admits ?? (() => Effect.succeed(true)) })

  static readonly layer = (gate: Parameters<typeof ReplayGate.make>[0]): Layer.Layer<ReplayGate> =>
    Layer.succeed(ReplayGate, ReplayGate.make(gate))
}

/* ── Identity: who the page found signed in ──────────────────────────────── */

/**
 * Who the page found signed in, told to the recorder: the one thing about the
 * reader it cannot read for itself. The product's session read tells it each
 * session it reads; a tab that is not recorded keeps the default, which hears
 * nothing. `told(true)` is the owner: the tab marks the browser, stops, and
 * deletes what it sent.
 */
export const ReplayIdentity = Context.Reference<{ readonly told: (owner: boolean) => void }>(
  'effect-session-replay/ReplayIdentity',
  { defaultValue: () => ({ told: () => {} }) },
)

/* ── Storage: where replays are kept ─────────────────────────────────────── */

/**
 * As much of an object store as replays use: R2's binding satisfies it as it
 * is, and a test's is a record in memory (`../testing`). Structural, so the
 * core names no Worker type.
 */
export type TReplayBucket = {
  readonly put: (
    key: string,
    body: ArrayBuffer | null,
    options?: { readonly customMetadata?: Record<string, string> },
    // effect-allow(no-unknown): R2's put answers with its own object, which the core never reads; any answer is taken
  ) => Promise<unknown>
  readonly get: (
    key: string,
  ) => Promise<{ readonly arrayBuffer: () => Promise<ArrayBuffer> } | null>
  readonly list: (options: {
    readonly prefix: string
    readonly limit?: number
    readonly cursor?: string
    readonly include?: Array<'customMetadata'>
  }) => Promise<{
    readonly objects: ReadonlyArray<{
      readonly key: string
      readonly customMetadata?: Record<string, string> | undefined
    }>
    readonly truncated: boolean
    readonly cursor?: string
  }>
  readonly delete: (keys: string | Array<string>) => Promise<void>
}

/**
 * Where replays are kept: the product's own bucket — never a prefix of a
 * public one, for a replay is somebody's visit — with a lifecycle rule of its
 * own (`RETENTION_RULE`, `../server`). The store (`Replays`) is built over it.
 */
export class ReplayStorage extends Context.Service<ReplayStorage, TReplayBucket>()(
  'effect-session-replay/ReplayStorage',
) {
  static readonly layer = (bucket: TReplayBucket): Layer.Layer<ReplayStorage> =>
    Layer.succeed(ReplayStorage, bucket)
}

/* ── Transport: where the tab sends ──────────────────────────────────────── */

/**
 * Where the tab sends: the base the product mounts the wire's `ingest` group
 * under (Pace's is `/api`, so `/api/replay/:id/:seq`). `''` is the root. The
 * `HttpClient` the recorder sends with is the product's too.
 */
export class ReplayTransport extends Context.Service<
  ReplayTransport,
  { readonly base: `/${string}` | '' }
>()('effect-session-replay/ReplayTransport') {
  static readonly layer = (base: `/${string}` | ''): Layer.Layer<ReplayTransport> =>
    Layer.succeed(ReplayTransport, { base })
}

export { DEFAULT_COOKIE, DEFAULT_ENDPOINT, DOM_MASK, chunk_path, type TDomMask, type TShareNow, type TStorySeam } from './defaults'

/** A tab's replay forgotten by the tab that made it, under the transport's base. */
export const forget_path = (base: string, id: string, started: number): string =>
  `${base}/replay/${id}/forget?started=${started}`

/** The nightly probe's own visit, read back once (v0.5.0), under the transport's base. */
export const probe_path = (base: string, id: string, started: number): string =>
  `${base}/replay/${id}/probe?started=${started}`

/** How many replays the consoles' players found wanting lately (v0.5.0), under the transport's base. */
export const health_path = (base: string): string => `${base}/replay/health`

/* ── Pages: how the product names its screens ────────────────────────────── */

/**
 * How the product names its screens: where the tab is (`here`; the address's
 * path by default), the screens nothing is recorded on (`private`), and what a
 * console calls a screen (`label`; the path by default).
 */
export class ReplayPages extends Context.Service<
  ReplayPages,
  {
    readonly here: () => string
    readonly private: RegExp
    readonly label: (path: string) => string
  }
>()('effect-session-replay/ReplayPages') {
  static readonly make = (pages: {
    readonly private: RegExp
    readonly here?: () => string
    readonly label?: (path: string) => string
  }): ReplayPages['Service'] =>
    ReplayPages.of({
      private: pages.private,
      here: pages.here ?? (() => location.pathname),
      label: pages.label ?? ((path) => path),
    })

  static readonly layer = (pages: Parameters<typeof ReplayPages.make>[0]): Layer.Layer<ReplayPages> =>
    Layer.succeed(ReplayPages, ReplayPages.make(pages))
}

/* ── Words: what a player says ───────────────────────────────────────────── */

/**
 * Every word a player's model says, by key: a product's language is a whole
 * record of them, so a missing key is a type error. `build_moved` names its
 * two builds `{recorded}` and `{here}`.
 */
export type TReplayWords = typeof PlayerWords.Type

/** The core's English, which a product's console may keep. */
export const WORDS_EN: TReplayWords = {
  pressed: 'Pressed',
  left_tab: 'Left the tab',
  back_tab: 'Back to the tab',
  nothing_recorded: 'Nothing to play: the visit sent no part of the page.',
  build_moved:
    'Recorded on build {recorded}; this console is build {here}. The states are the ones the reader’s build sent, read as they were: a part renamed or changed since may read differently.',
  play: 'Play',
  pause: 'Pause',
  play_again: 'Play again',
}

/** The words a console's player says: English unless the product gives its own. */
export const ReplayWords = Context.Reference<TReplayWords>('effect-session-replay/ReplayWords', {
  defaultValue: () => WORDS_EN,
})

/* ── Ours: whose visit it is (v0.15.0) ───────────────────────────────────── */

/**
 * Who made a visit, asked on the Worker as each chunk comes: a person, the owner, an AI agent at work for them, a test or a
 * robot, and what said so (`../who`). It is kept with the visit, which is left out of every count of people and can
 * still be watched. `seen` is what the core knows by itself (a known robot's network).
 *
 * By default by what the browser says of itself. A product that shares a secret with whoever makes its marks gives
 * `ours_layer` (`effect-session-replay/who-mark`), which reads them and what else the product knows: a session, say.
 */
export const ReplayOurs = /* @__PURE__ */ Context.Reference<{
  readonly who: (request: HttpServerRequest, seen: TEvidence) => Effect.Effect<TSaid>
}>('effect-session-replay/ReplayOurs', {
  defaultValue: () => ({
    who: ({ headers }, seen) => Effect.succeed(who_of({ agent: headers['user-agent'], brands: headers['sec-ch-ua'], ...seen })),
  }),
})

/* ── Events: a visit begun ───────────────────────────────────────────────── */

/** A visit whose first chunk was just kept: its name, its head, and where it was. */
export type TVisitBegun = typeof VisitBegun.Type

/**
 * Told once a visit's first chunk is kept, after the answer: what the product
 * does with a new visit (Pace tells its owner, unless the visit came from a
 * robot's network). By default nothing. Never fails: what it cannot do it
 * keeps to itself.
 */
export const ReplayEvents = Context.Reference<{
  readonly begun: (visit: TVisitBegun) => Effect.Effect<void>
}>('effect-session-replay/ReplayEvents', { defaultValue: () => ({ begun: () => Effect.void }) })

/* ── v0.2.0: the rrweb format's seams ────────────────────────────────────── */

/**
 * When the DOM recorder records: `now` says which visit, if any, and `heard`
 * runs `then` each time the product may have changed its mind (the reader
 * ticked or unticked sharing), and gives back how to stop hearing. By
 * default the recorder's own visit, always.
 */
export const ReplayShare = Context.Reference<TShareSeam>('effect-session-replay/ReplayShare', {
  defaultValue: () => OWN_VISIT,
})

/** What the DOM recorder masks, leaves out and cuts on the product's pages. */
export const ReplayMask = Context.Reference<TDomMask>('effect-session-replay/ReplayMask', {
  defaultValue: () => DOM_MASK,
})

/**
 * Whose visit it is, in the product's own words: tags read each time a chunk
 * goes and sent on its head (`tags_of` keeps what a head may carry). The
 * Worker tells them to `ReplayVisits` and keeps only those it is told to. By
 * default none.
 */
export const ReplayTags = Context.Reference<{ readonly now: () => Readonly<Record<string, string>> }>(
  'effect-session-replay/ReplayTags',
  { defaultValue: () => ({ now: () => ({}) }) },
)

/** A chunk at the Worker's door, past the core's own checks, before it is kept. */
export type TChunkComing = typeof ChunkComing.Type

/** What a product says of a chunk at its door: keep it, or the visit is over (410: the tab stops). */
export type TChunkSaid = typeof ChunkSaid.Type

/**
 * The product's say over each chunk of a visit, on its Worker:
 *
 * - `coming` — before it is kept: `over` answers 410, keeps nothing, and the
 *   DOM recorder stops (a visit past the product's caps, ended, or a robot's);
 * - `kept` — after it is kept: what the product keeps of the visit itself
 *   (its own row, whose visit it is);
 * - `stored` — which of the head's tags the store keeps on the head: the rest
 *   are told to the two above and never kept (a key that opens something);
 * - `forgotten` — after a tab forgot its replay (`forget`): what the product
 *   kept of the visit itself goes too. Told again for each chunk that comes
 *   late, as `coming` was asked of it first.
 *
 * By default every chunk is kept, nothing more is done, and every tag is kept.
 * None fails: what a product cannot answer, it keeps.
 */
export type TReplayVisits = {
  readonly coming: (chunk: TChunkComing) => Effect.Effect<TChunkSaid>
  readonly kept: (chunk: TChunkComing) => Effect.Effect<void>
  readonly stored: (tags: TReplayTags) => TReplayTags
  readonly forgotten: (visit: { readonly id: string; readonly name: string }) => Effect.Effect<void>
}

export const ReplayVisits = Context.Reference<TReplayVisits>('effect-session-replay/ReplayVisits', {
  defaultValue: () => replay_visits({}),
})

/** A product's `ReplayVisits` from what it gives: the core's default for the rest. */
export const replay_visits = (given: Partial<TReplayVisits>): TReplayVisits => ({
  coming: given.coming ?? (() => Effect.succeed('keep')),
  kept: given.kept ?? (() => Effect.void),
  stored: given.stored ?? ((tags) => tags),
  forgotten: given.forgotten ?? (() => Effect.void),
})

/* ── A visit's story (v0.4.0) ────────────────────────────────────────────── */

/**
 * What the product says of its visits' stories (`effect-session-replay/story`): whether its recorders
 * collect them (`on`, yes by default), and how a request's path is cut before it is kept (`cut`;
 * the core's `cut_path` by default, which cuts every part that looks like a key). A product whose
 * paths carry a key the core would not see gives its own (Keawloon: a booking's token).
 */
export const ReplayStory = /* @__PURE__ */ Context.Reference<TStorySeam>('effect-session-replay/ReplayStory', {
  defaultValue: () => ({ on: true, cut: cut_path }),
})

/** What a DOM player draws in words (`../domain/dom`). */
export { DOM_WORDS_EN, type TDomWords } from '../domain/dom'

/* ── The marks format's own (tt1, v0.3.0) ────────────────────────────────── */

export * from './marks'
