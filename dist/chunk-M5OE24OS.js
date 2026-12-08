// Built from src/ by scripts/build.mjs: edit the TypeScript, never this.

// src/handler/index.ts
import * as Effect6 from "effect/Effect";
import * as Layer4 from "effect/Layer";
import { HttpRouter, HttpServerRequest as HttpServerRequest2 } from "effect/http";

// src/api/index.ts
import * as Schema3 from "effect/Schema";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware, HttpApiSchema } from "effect/http-api";

// src/domain/shape.ts
import * as Schema2 from "effect/Schema";

// src/domain/story.ts
import * as Schema from "effect/Schema";

// src/story/mark.ts
var STEPS_KEPT = 12;
var COUNT_MOST = 1e5;
var LOAD_MOST = 6e5;

// src/domain/story.ts
var At = Schema.Finite;
var Px = Schema.Int;
var Ms = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1e9 }));
var Text = (most) => Schema.String.check(Schema.isMaxLength(most));
var StepName = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]{0,39}$/));
var StoryMark = Schema.Union([
  Schema.Struct({ k: Schema.Literal("error"), at: At, what: Text(300), where: Text(200) }),
  Schema.Struct({
    k: Schema.Literal("request"),
    at: At,
    method: Text(10),
    path: Text(200),
    status: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 999 })),
    ms: Ms
  }),
  Schema.Struct({ k: Schema.Literal("rage"), at: At, x: Px, y: Px }),
  Schema.Struct({ k: Schema.Literal("dead"), at: At, x: Px, y: Px, tag: Text(20), text: Text(60) }),
  Schema.Struct({ k: Schema.Literal("load"), at: At, path: Text(200), ms: Ms }),
  Schema.Struct({ k: Schema.Literal("step"), at: At, name: StepName })
]);
var Count = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: COUNT_MOST }));
var StorySummary = Schema.Struct({
  errors: Count,
  failed: Count,
  slow: Count,
  rage: Count,
  dead: Count,
  steps: Schema.Array(StepName).check(Schema.isMaxLength(STEPS_KEPT)),
  load: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: LOAD_MOST }))
});

// src/domain/plain.ts
import * as Option from "effect/Option";
var REPLAY_ID = /^[0-9a-f]{32}$/;
var VISIT_GAP_MS = 30 * 60 * 1e3;
var PAGES_NAMED = 12;
var PATH_KEPT = 80;
var MAX_SEQ = 4999;
var MAX_CHUNK_BYTES = 2 * 1024 * 1024;
var MAX_HEAD_CHARS = 2048;
var LOG_FORMAT = "eui-log";
var RRWEB_FORMAT = "rrweb";
var FORMATS = [LOG_FORMAT, RRWEB_FORMAT];
var BUILD_KEPT = 40;
var HEAD_HEADER = "x-replay-head";
var UTM_KEPT = 100;
var UTM_KEYS = ["source", "medium", "campaign", "term", "content"];
var TAG_NAME = /^[a-z][a-z0-9_]{0,23}$/;
var TAG_KEPT = 120;
var TAGS_MOST = 8;
var host_of = Option.liftThrowable((address) => new URL(address).host);
var clip = (value, most) => {
  const cut = value.slice(0, most);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
};
var DETAILS = [
  "save_data",
  "connection",
  "memory",
  "cores",
  "touch_points",
  "pixel_ratio",
  "standalone",
  "reduced_motion",
  "dark",
  "display",
  "languages"
];
var without = (head, detail) => {
  const less = { ...head };
  delete less[detail];
  return less;
};
var utm_kept = (head, keep) => {
  const { utm, ...bare } = head;
  const kept = utm === void 0 ? void 0 : utm_with(utm, UTM_KEYS.slice(0, keep));
  return kept === void 0 ? bare : { ...bare, utm: kept };
};
var tags_kept = (head, keep) => {
  const { tags, ...bare } = head;
  if (tags === void 0) return bare;
  const kept = Object.fromEntries(Object.entries(tags).slice(0, keep));
  return Object.keys(kept).length === 0 ? bare : { ...bare, tags: kept };
};
var LET_GO = [
  ...DETAILS.map((detail) => (head) => without(head, detail)),
  ...UTM_KEYS.map((_, at) => (head) => utm_kept(head, UTM_KEYS.length - 1 - at)),
  ...Array.from({ length: TAGS_MOST }, (_, at) => (head) => tags_kept(head, TAGS_MOST - 1 - at))
];
var utm_with = (utm, keys) => {
  const kept = {};
  for (const key of keys) {
    const value = utm[key];
    if (value !== void 0) kept[key] = value;
  }
  return Object.keys(kept).length === 0 ? void 0 : kept;
};

// src/domain/shape.ts
var ReplayId = Schema2.String.check(Schema2.isPattern(REPLAY_ID)).pipe(
  Schema2.brand("ReplayId")
);
var REPLAY_NAME = /^(\d{13})-([0-9a-f]{32})$/;
var Count2 = Schema2.Int.check(Schema2.isGreaterThanOrEqualTo(0));
var Moment = Schema2.Int.check(Schema2.isGreaterThanOrEqualTo(0));
var LANGUAGE = /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8}){0,6}$/;
var LANGUAGE_MOST = 35;
var TIME_ZONE = /^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/;
var UtmValue = Schema2.String.check(Schema2.isMinLength(1), Schema2.isMaxLength(UTM_KEPT));
var Utm = Schema2.Struct({
  source: Schema2.optionalKey(UtmValue),
  medium: Schema2.optionalKey(UtmValue),
  campaign: Schema2.optionalKey(UtmValue),
  term: Schema2.optionalKey(UtmValue),
  content: Schema2.optionalKey(UtmValue)
});
var Language = Schema2.String.check(Schema2.isMaxLength(LANGUAGE_MOST), Schema2.isPattern(LANGUAGE));
var LANGUAGES_KEPT = 5;
var AD_CLICKS = [
  "gclid",
  "gbraid",
  "wbraid",
  "dclid",
  "fbclid",
  "msclkid",
  "ttclid",
  "li_fat_id",
  "twclid"
];
var ReplayFormat = Schema2.Literals(FORMATS);
var Tags = Schema2.Record(
  Schema2.String.check(Schema2.isPattern(TAG_NAME)),
  Schema2.String.check(Schema2.isMinLength(1), Schema2.isMaxLength(TAG_KEPT))
).check(Schema2.isMaxProperties(TAGS_MOST));
var Pixels = Schema2.Int.check(Schema2.isBetween({ minimum: 1, maximum: 19999 }));
var Display = Schema2.Struct({ width: Pixels, height: Pixels });
var PixelRatio = Schema2.Finite.check(Schema2.isBetween({ minimum: 0.25, maximum: 10 }));
var TouchPoints = Schema2.Int.check(Schema2.isBetween({ minimum: 0, maximum: 50 }));
var Cores = Schema2.Int.check(Schema2.isBetween({ minimum: 1, maximum: 1024 }));
var Memory = Schema2.Finite.check(Schema2.isBetween({ minimum: 0.1, maximum: 1024 }));
var Connection = Schema2.String.check(Schema2.isPattern(/^[a-z0-9-]{1,10}$/));
var ReplayHead = Schema2.Struct({
  started: Moment,
  last: Moment,
  pages: Schema2.Array(Schema2.String.check(Schema2.isMaxLength(PATH_KEPT))).check(
    Schema2.isMaxLength(PAGES_NAMED)
  ),
  /** Every page the visit opened, counted, named in `pages` or not. */
  opened: Count2,
  events: Count2,
  bytes: Count2,
  width: Count2,
  height: Count2,
  signed_in: Schema2.Boolean,
  referrer: Schema2.String.check(Schema2.isMaxLength(PATH_KEPT)),
  language: Schema2.optionalKey(Language),
  time_zone: Schema2.optionalKey(Schema2.String.check(Schema2.isPattern(TIME_ZONE))),
  utm: Schema2.optionalKey(Utm),
  languages: Schema2.optionalKey(
    Schema2.Array(Language).check(Schema2.isMinLength(1), Schema2.isMaxLength(LANGUAGES_KEPT))
  ),
  display: Schema2.optionalKey(Display),
  pixel_ratio: Schema2.optionalKey(PixelRatio),
  touch_points: Schema2.optionalKey(TouchPoints),
  dark: Schema2.optionalKey(Schema2.Boolean),
  reduced_motion: Schema2.optionalKey(Schema2.Boolean),
  standalone: Schema2.optionalKey(Schema2.Boolean),
  cores: Schema2.optionalKey(Cores),
  memory: Schema2.optionalKey(Memory),
  connection: Schema2.optionalKey(Connection),
  save_data: Schema2.optionalKey(Schema2.Boolean),
  ad: Schema2.optionalKey(Schema2.Literals(AD_CLICKS)),
  /**
   * The format the chunks are in — Effect UI's message log, or rrweb's events
   * (from effect-session-replay v0.2.0) — and the build that recorded them, which the
   * player compares with its own. A head without them is a product's older
   * recorder's (Pace's rrweb, before 2026-12-05): rrweb too.
   */
  format: Schema2.optionalKey(ReplayFormat),
  build: Schema2.optionalKey(Schema2.String.check(Schema2.isMaxLength(BUILD_KEPT))),
  /**
   * The product's own words for whose visit it is (`ReplayTags`, v0.2.0): at
   * most eight, each a short name and a value. The Worker tells them to the
   * product's `ReplayVisits`, and keeps on the head only those it says to.
   */
  tags: Schema2.optionalKey(Tags),
  /**
   * What the visit's story says so far (v0.4.0, `effect-session-replay/story`): its errors, requests failed
   * and slow, rage and dead taps, its slowest load and the product's steps reached. What a list
   * filters by. A head from before has none.
   */
  story: Schema2.optionalKey(StorySummary)
});
var is_display = Schema2.is(Display);
var is_pixel_ratio = Schema2.is(PixelRatio);
var is_touch_points = Schema2.is(TouchPoints);
var is_cores = Schema2.is(Cores);
var is_memory = Schema2.is(Memory);
var is_connection = Schema2.is(Connection);
var ROBOT_NETWORKS = [15169, 396982, 19527, 36040];
var robot_network = (asn) => typeof asn === "number" && ROBOT_NETWORKS.includes(asn);
var ReplayWhere = Schema2.Struct({
  chunks: Count2,
  /** Two letters, as Cloudflare reads the address; empty when it could not. */
  country: Schema2.String,
  device: Schema2.Literals(["phone", "tablet", "desktop"]),
  browser: Schema2.String,
  /**
   * The system under the browser (`os_of`), the town Cloudflare reads the
   * address to be in, and whether the visit came from a known robot's
   * network (`robot_network`). Pace kept them from 2026-10-29; a head from
   * before has none of the three.
   */
  os: Schema2.optionalKey(Schema2.String),
  city: Schema2.optionalKey(Schema2.String),
  bot: Schema2.optionalKey(Schema2.Boolean),
  /**
   * More of what Cloudflare reads off the address, from 2026-10-30 (D440),
   * each only when it said it: the region (*California*, *Bangkok*), the
   * continent (`EU`), who runs the network (`asOrganization`) and its number,
   * the data centre that answered (`OSL`) and the round trip to it in ms
   * (`clientTcpRtt`). Never the postal code or the coordinates.
   */
  region: Schema2.optionalKey(Schema2.String),
  continent: Schema2.optionalKey(Schema2.String),
  network: Schema2.optionalKey(Schema2.String),
  asn: Schema2.optionalKey(Schema2.Int),
  colo: Schema2.optionalKey(Schema2.String),
  rtt_ms: Schema2.optionalKey(Schema2.Int)
});
var Replay = Schema2.Struct({
  name: Schema2.String.check(Schema2.isPattern(REPLAY_NAME)),
  ...ReplayHead.fields,
  ...ReplayWhere.fields
});
var ReplayList = Schema2.Struct({
  replays: Schema2.Array(Replay),
  cursor: Schema2.NullOr(Schema2.String)
});
var ReplayOpened = Schema2.Struct({
  replay: Replay,
  chunks: Schema2.Array(Count2)
});
var HeadStored = Schema2.fromJsonString(
  Schema2.Struct({ ...ReplayHead.fields, ...ReplayWhere.fields })
);
var END = 9999999999999;
var replay_name = (started, id) => `${String(END - Math.min(Math.max(0, Math.trunc(started)), END)).padStart(13, "0")}-${id}`;
var id_of_name = (name) => REPLAY_NAME.exec(name)?.[2] ?? null;
var head_key = (name) => `heads/${name}`;
var HEADS = "heads/";
var chunks_prefix = (id) => `chunks/${id}/`;
var chunk_key = (id, seq) => `${chunks_prefix(id)}${String(seq).padStart(5, "0")}`;
var seq_of_key = (key) => {
  const match2 = /\/(\d{5})$/.exec(key);
  return match2?.[1] === void 0 ? null : Number(match2[1]);
};
var browser_of = (agent) => /Edg\//.test(agent) ? "Edge" : /OPR\//.test(agent) ? "Opera" : /SamsungBrowser\//.test(agent) ? "Samsung" : /Firefox\/|FxiOS\//.test(agent) ? "Firefox" : /Chrome\/|CriOS\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : "Other";
var os_of = (agent) => /iPhone|iPad|iPod/.test(agent) ? "iOS" : /Android/.test(agent) ? "Android" : /CrOS/.test(agent) ? "ChromeOS" : /Mac OS X|Macintosh/.test(agent) ? "macOS" : /Windows/.test(agent) ? "Windows" : /Linux/.test(agent) ? "Linux" : "Other";
var device_of = (agent) => /iPad|Tablet|Android(?!.*Mobile)/.test(agent) ? "tablet" : /Mobi|iPhone|Android/.test(agent) ? "phone" : "desktop";

// src/domain/drawn.ts
var REPLAY_PROBLEMS = [
  "no-picture",
  "no-page",
  "blank",
  "no-marks",
  "unplaced",
  "no-log",
  "unreadable",
  "throws"
];
var PLAYER_NAME = /^[a-z][a-z0-9-]{0,23}$/;

// src/api/index.ts
var ReplayRefused = class extends Schema3.TaggedError()(
  "ReplayRefused",
  { reason: Schema3.Literals(["head", "ahead", "empty", "unreadable"]) },
  { httpApiStatus: 400 }
) {
};
var ReplayTooLarge = class extends Schema3.TaggedError()(
  "ReplayTooLarge",
  {},
  { httpApiStatus: 413 }
) {
};
var ReplayTooMany = class extends Schema3.TaggedError()(
  "ReplayTooMany",
  {},
  { httpApiStatus: 429 }
) {
};
var ReplayOver = class extends Schema3.TaggedError()(
  "ReplayOver",
  {},
  { httpApiStatus: 410 }
) {
};
var ReplayNotFound = class extends Schema3.TaggedError()(
  "ReplayNotFound",
  {},
  { httpApiStatus: 404 }
) {
};
var ReplayUnavailable = class extends Schema3.TaggedError()(
  "ReplayUnavailable",
  {},
  { httpApiStatus: 502 }
) {
};
var ReplayForbidden = class extends Schema3.TaggedError()(
  "ReplayForbidden",
  {},
  { httpApiStatus: 403 }
) {
};
var ReplayDoor = class extends HttpApiMiddleware.Service()("effect-session-replay/ReplayDoor", {
  error: [ReplayRefused, ReplayTooLarge]
}) {
};
var ReplayWatcher = class extends HttpApiMiddleware.Service()(
  "effect-session-replay/ReplayWatcher",
  { error: ReplayForbidden }
) {
};
var IdParam = Schema3.String.check(Schema3.isPattern(REPLAY_ID));
var SeqParam = Schema3.Int.check(Schema3.isBetween({ minimum: 0, maximum: MAX_SEQ }));
var NameParam = Schema3.String.check(Schema3.isPattern(REPLAY_NAME));
var HeadInHeader = Schema3.fromJsonString(ReplayHead);
var ChunkBytes = Schema3.Uint8Array.pipe(
  HttpApiSchema.asUint8Array({ contentType: "application/octet-stream" })
);
var DrawnReport = Schema3.Struct({
  player: Schema3.String.check(Schema3.isPattern(PLAYER_NAME)),
  problem: Schema3.Literals(REPLAY_PROBLEMS)
});
var ProbeTaken = Schema3.Struct({
  replay: Replay,
  chunks: Schema3.Array(Schema3.String.check(Schema3.isBase64()))
});
var ReplayHealth = Schema3.Struct({ undrawn: Schema3.Int, since: Schema3.Int });
var IngestApi = class extends HttpApiGroup.make("ingest").add(
  HttpApiEndpoint.post("chunk", "/replay/:id/:seq", {
    params: { id: IdParam, seq: SeqParam },
    headers: { [HEAD_HEADER]: HeadInHeader },
    payload: ChunkBytes,
    success: HttpApiSchema.NoContent,
    error: [ReplayRefused, ReplayTooLarge, ReplayTooMany, ReplayOver, ReplayUnavailable]
  }).middleware(ReplayDoor),
  HttpApiEndpoint.post("forget", "/replay/:id/forget", {
    params: { id: IdParam },
    query: { started: Schema3.Int },
    success: HttpApiSchema.NoContent,
    error: [ReplayTooMany, ReplayUnavailable]
  }),
  // The nightly probe reads its own visit back, once (v0.5.0): only ever one a `probe` browser sent.
  HttpApiEndpoint.post("probe", "/replay/:id/probe", {
    params: { id: IdParam },
    query: { started: Schema3.Int },
    success: ProbeTaken,
    error: [ReplayNotFound, ReplayTooMany, ReplayUnavailable]
  }),
  // How many replays the consoles' players found wanting lately: a count, nothing of any visit.
  HttpApiEndpoint.get("health", "/replay/health", {
    success: ReplayHealth,
    error: [ReplayTooMany, ReplayUnavailable]
  })
) {
};
var WatchApi = class extends HttpApiGroup.make("watch").add(
  HttpApiEndpoint.get("list", "/replays", {
    // `story` (v0.4.0): only visits whose story says it — `problem`, `error`, `rage`, `reached:<step>`… (`story_filter_of`).
    query: { cursor: Schema3.optional(Schema3.String), story: Schema3.optional(Schema3.String.check(Schema3.isMaxLength(60))) },
    success: ReplayList,
    error: ReplayUnavailable
  }),
  HttpApiEndpoint.get("open", "/replays/:name", {
    params: { name: NameParam },
    success: ReplayOpened,
    error: [ReplayNotFound, ReplayUnavailable]
  }),
  HttpApiEndpoint.get("chunk", "/replays/:name/:seq", {
    params: { name: NameParam, seq: SeqParam },
    success: ChunkBytes,
    error: [ReplayNotFound, ReplayUnavailable]
  }),
  HttpApiEndpoint.post("forget", "/replays/:name/forget", {
    params: { name: NameParam },
    success: Schema3.Struct({ forgotten: Schema3.Boolean }),
    error: [ReplayNotFound, ReplayUnavailable]
  }),
  HttpApiEndpoint.post("drawn", "/replays/:name/drawn", {
    params: { name: NameParam },
    payload: DrawnReport,
    success: HttpApiSchema.NoContent,
    error: [ReplayNotFound, ReplayUnavailable]
  })
).middleware(ReplayWatcher) {
};
var ReplayApi = class extends HttpApi.make("replay").add(IngestApi).add(WatchApi) {
};

// src/seams/index.ts
import * as Context2 from "effect/Context";
import * as Effect2 from "effect/Effect";
import * as Layer from "effect/Layer";

// src/domain/dom.ts
var DOM_INTERACTION = {
  MouseUp: 0,
  MouseDown: 1,
  Click: 2,
  ContextMenu: 3,
  DblClick: 4,
  Focus: 5,
  Blur: 6,
  TouchStart: 7,
  TouchEnd: 9,
  TouchCancel: 10
};
var DOM_CLICK = DOM_INTERACTION.Click;

// src/seams/marks.ts
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
var ErrorMarksVisits = class extends Data.TaggedError("ErrorMarksVisits") {
};
var ReplayMarksVisits = class extends Context.Service()("effect-session-replay/ReplayMarksVisits") {
};

// src/seams/index.ts
var ReplayGate = class _ReplayGate extends Context2.Service()("effect-session-replay/ReplayGate") {
  /** A gate by its cookie; every address admitted unless `admits` says otherwise (the browser never asks). */
  static make = (gate) => _ReplayGate.of({ cookie: gate.cookie, admits: gate.admits ?? (() => Effect2.succeed(true)) });
  static layer = (gate) => Layer.succeed(_ReplayGate, _ReplayGate.make(gate));
};
var ReplayIdentity = Context2.Reference(
  "effect-session-replay/ReplayIdentity",
  { defaultValue: () => ({ told: () => {
  } }) }
);
var ReplayStorage = class _ReplayStorage extends Context2.Service()(
  "effect-session-replay/ReplayStorage"
) {
  static layer = (bucket) => Layer.succeed(_ReplayStorage, bucket);
};
var ReplayTransport = class _ReplayTransport extends Context2.Service()("effect-session-replay/ReplayTransport") {
  static layer = (base) => Layer.succeed(_ReplayTransport, { base });
};
var DEFAULT_ENDPOINT = "/api";
var DEFAULT_COOKIE = "replay";
var ReplayPages = class _ReplayPages extends Context2.Service()("effect-session-replay/ReplayPages") {
  static make = (pages) => _ReplayPages.of({
    private: pages.private,
    here: pages.here ?? (() => location.pathname),
    label: pages.label ?? ((path) => path)
  });
  static layer = (pages) => Layer.succeed(_ReplayPages, _ReplayPages.make(pages));
};
var WORDS_EN = {
  pressed: "Pressed",
  left_tab: "Left the tab",
  back_tab: "Back to the tab",
  nothing_recorded: "Nothing to play: the visit sent no part of the page.",
  build_moved: "Recorded on build {recorded}; this console is build {here}. The states are the ones the reader\u2019s build sent, read as they were: a part renamed or changed since may read differently.",
  play: "Play",
  pause: "Pause",
  play_again: "Play again"
};
var ReplayWords = Context2.Reference("effect-session-replay/ReplayWords", {
  defaultValue: () => WORDS_EN
});
var ReplayEvents = Context2.Reference("effect-session-replay/ReplayEvents", { defaultValue: () => ({ begun: () => Effect2.void }) });
var ReplayShare = Context2.Reference("effect-session-replay/ReplayShare", {
  defaultValue: () => ({ now: () => ({ _tag: "Own" }), heard: () => () => {
  } })
});
var DOM_MASK = {
  personal: "[data-replay-mask]",
  blocked: "[data-replay-block]",
  cut: (json) => json
};
var ReplayMask = Context2.Reference("effect-session-replay/ReplayMask", {
  defaultValue: () => DOM_MASK
});
var ReplayTags = Context2.Reference(
  "effect-session-replay/ReplayTags",
  { defaultValue: () => ({ now: () => ({}) }) }
);
var ReplayVisits = Context2.Reference("effect-session-replay/ReplayVisits", {
  defaultValue: () => replay_visits({})
});
var replay_visits = (given) => ({
  coming: given.coming ?? (() => Effect2.succeed("keep")),
  kept: given.kept ?? (() => Effect2.void),
  stored: given.stored ?? ((tags) => tags),
  forgotten: given.forgotten ?? (() => Effect2.void)
});

// src/server/ingest.ts
import * as ByteSize from "effect/ByteSize";
import * as Effect5 from "effect/Effect";
import * as Layer3 from "effect/Layer";
import * as Result from "effect/Result";
import {
  HttpIncomingMessage,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse
} from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

// src/gate/index.ts
var choice_in = (cookie, name) => {
  for (const part of cookie.split(";")) {
    const [key, value] = part.trim().split("=");
    if (key === name && (value === "off" || value === "on" || value === "probe")) return value;
  }
  return null;
};

// src/story/model.ts
var PLAIN = {
  problem: { _tag: "Problem" },
  error: { _tag: "Error" },
  failed: { _tag: "Failed" },
  slow: { _tag: "Slow" },
  rage: { _tag: "Rage" },
  dead: { _tag: "Dead" }
};
var story_filter_of = (said) => {
  if (said === null || said === void 0) return void 0;
  const plain2 = PLAIN[said];
  if (plain2 !== void 0) return plain2;
  const step = /^(reached|left):([a-z][a-z0-9-]{0,39})$/.exec(said);
  if (step === null) return void 0;
  return step[1] === "reached" ? { _tag: "Reached", step: step[2] ?? "" } : { _tag: "LeftAt", step: step[2] ?? "" };
};
var story_filter_said = (filter) => filter._tag === "Reached" ? `reached:${filter.step}` : filter._tag === "LeftAt" ? `left:${filter.step}` : filter._tag.toLowerCase();
var story_matches = (summary, filter) => {
  if (summary === void 0) return false;
  switch (filter._tag) {
    case "Problem":
      return problems_of(summary) > 0;
    case "Error":
      return summary.errors > 0;
    case "Failed":
      return summary.failed > 0;
    case "Slow":
      return summary.slow > 0;
    case "Rage":
      return summary.rage > 0;
    case "Dead":
      return summary.dead > 0;
    case "Reached":
      return summary.steps.includes(filter.step);
    case "LeftAt":
      return summary.steps.at(-1) === filter.step;
  }
};
var problems_of = (summary) => summary === void 0 ? 0 : summary.errors + summary.failed + summary.slow + summary.rage + summary.dead;

// src/server/health.ts
import * as Effect3 from "effect/Effect";
var PROBES = "probe/";
var DRAWN = "drawn/";
var HEALTH_MS = 26 * 60 * 60 * 1e3;
var prefixed = (bucket, prefix) => ({
  put: (key, body, options) => bucket.put(prefix + key, body, options),
  get: (key) => bucket.get(prefix + key),
  delete: (keys) => bucket.delete(typeof keys === "string" ? prefix + keys : keys.map((key) => prefix + key)),
  list: async (options) => {
    const page = await bucket.list({ ...options, prefix: prefix + options.prefix });
    return { ...page, objects: page.objects.map((object) => ({ ...object, key: object.key.slice(prefix.length) })) };
  }
});
var tried = (name, attempt, fail3) => Effect3.tryPromise({ try: attempt, catch: fail3 }).pipe(Effect3.withSpan(name, { kind: "client" }));
var drawn_key = (visit, report) => `${DRAWN}${visit}/${report.player}/${report.problem}`;
var keep_drawn = (bucket, visit, report, now, fail3) => tried("replays.drawn.put", () => bucket.put(drawn_key(visit, report), null, { customMetadata: { at: String(now) } }), fail3);
var drawn_kept = (bucket, fail3) => Effect3.gen(function* () {
  const kept = [];
  let cursor;
  do {
    const page = yield* tried(
      "replays.drawn.list",
      () => bucket.list({ prefix: DRAWN, include: ["customMetadata"], ...cursor === void 0 ? {} : { cursor } }),
      fail3
    );
    for (const object of page.objects) kept.push({ key: object.key, at: Number(object.customMetadata?.["at"] ?? "0") });
    cursor = page.truncated ? page.cursor : void 0;
  } while (cursor !== void 0);
  return kept;
});
var count_drawn = (bucket, since, fail3) => drawn_kept(bucket, fail3).pipe(Effect3.map((kept) => kept.filter((report) => report.at >= since).length));
var sweep_drawn = (bucket, before, fail3) => Effect3.gen(function* () {
  const old = (yield* drawn_kept(bucket, fail3)).filter((report) => report.at < before).map((report) => report.key);
  for (let from = 0; from < old.length; from += 1e3) {
    const some = old.slice(from, from + 1e3);
    yield* tried("replays.drawn.delete", () => bucket.delete(some), fail3);
  }
  return old.length;
});
var base64_of = (bytes2) => {
  let binary = "";
  for (let from = 0; from < bytes2.length; from += 32768)
    binary += String.fromCharCode(...bytes2.subarray(from, from + 32768));
  return btoa(binary);
};

// src/server/store.ts
import * as Context3 from "effect/Context";
import * as Effect4 from "effect/Effect";
import * as Layer2 from "effect/Layer";
import * as Option2 from "effect/Option";
import * as Schema4 from "effect/Schema";

// src/testing/bucket.ts
var memory_bucket = (page = 2) => {
  const objects = {};
  return {
    objects,
    put: async (key, body, options) => {
      objects[key] = {
        body,
        ...options?.customMetadata === void 0 ? {} : { meta: options.customMetadata }
      };
    },
    get: async (key) => {
      const body = objects[key]?.body;
      return body === void 0 || body === null ? null : { arrayBuffer: async () => body };
    },
    list: async ({ prefix, limit, cursor, include }) => {
      const keys = Object.keys(objects).filter((key) => key.startsWith(prefix)).sort();
      const from = cursor === void 0 ? 0 : Number(cursor);
      const size = Math.min(limit ?? 1e3, page);
      const taken = keys.slice(from, from + size);
      const truncated = from + size < keys.length;
      return {
        objects: taken.map((key) => ({
          key,
          customMetadata: include?.includes("customMetadata") ? objects[key]?.meta : void 0
        })),
        truncated,
        ...truncated ? { cursor: String(from + size) } : {}
      };
    },
    delete: async (keys) => {
      for (const key of typeof keys === "string" ? [keys] : keys) delete objects[key];
    }
  };
};

// src/server/store.ts
var ErrorReplays = class extends Schema4.TaggedError()("ErrorReplays", {
  reason: Schema4.Literals(["not_found", "store"])
}) {
};
var LIST_PAGE = 50;
var SCAN_MOST = 1e3;
var decode_head = Schema4.decodeUnknownOption(HeadStored);
var encode_head = Schema4.encodeSync(HeadStored);
var row_of = (key, metadata) => {
  const name = key.slice(HEADS.length);
  if (id_of_name(name) === null) return Option2.none();
  return Option2.map(decode_head(metadata?.["head"]), (head) => ({ name, ...head }));
};
var store = (name, attempt) => Effect4.tryPromise({
  try: attempt,
  catch: () => new ErrorReplays({ reason: "store" })
}).pipe(Effect4.withSpan(name, { kind: "client" }));
var Replays = class _Replays extends Context3.Service()("effect-session-replay/Replays") {
  /** Over the product's bucket (`ReplayStorage`). */
  static layer = Layer2.effect(
    _Replays,
    Effect4.gen(function* () {
      return _Replays.of(make(yield* ReplayStorage));
    })
  );
  /** Over a bucket in hand. */
  static layerFrom = (bucket) => Layer2.succeed(_Replays, _Replays.of(make(bucket)));
  /** Over a bucket in memory — what the tests write and read. */
  static layerTest = (objects = memory_bucket()) => _Replays.layerFrom(objects);
};
var keys_under = (bucket, prefix) => Effect4.gen(function* () {
  const keys = [];
  let cursor;
  do {
    const page = yield* store(
      "replays.list",
      () => bucket.list({ prefix, ...cursor === void 0 ? {} : { cursor } })
    );
    for (const object of page.objects) keys.push(object.key);
    cursor = page.truncated ? page.cursor : void 0;
  } while (cursor !== void 0);
  return keys;
});
var plain = (bucket) => {
  const id_or_missing = (name) => {
    const id = id_of_name(name);
    return id === null ? Effect4.fail(new ErrorReplays({ reason: "not_found" })) : Effect4.succeed(id);
  };
  return {
    put: Effect4.fn("replays.put")(function* ({ name, seq, body, head }) {
      const id = yield* id_or_missing(name);
      yield* Effect4.annotateCurrentSpan({ "replay.seq": seq, "replay.bytes": body.byteLength });
      yield* store("replays.put.chunk", () => bucket.put(chunk_key(id, seq), body));
      yield* store(
        "replays.put.head",
        () => bucket.put(head_key(name), null, { customMetadata: { head: encode_head(head) } })
      );
    }),
    list: Effect4.fn("replays.list")(function* (cursor, size = LIST_PAGE, filter) {
      const replays = [];
      let at = cursor ?? void 0;
      let read = 0;
      if (filter !== void 0) yield* Effect4.annotateCurrentSpan({ "replay.filter": story_filter_said(filter) });
      do {
        const page = yield* store(
          "replays.list.heads",
          () => bucket.list({
            prefix: HEADS,
            limit: size - replays.length,
            include: ["customMetadata"],
            ...at === void 0 ? {} : { cursor: at }
          })
        );
        for (const object of page.objects) {
          read += 1;
          const row = row_of(object.key, object.customMetadata);
          if (Option2.isSome(row) && (filter === void 0 || story_matches(row.value.story, filter))) replays.push(row.value);
        }
        at = page.truncated ? page.cursor : void 0;
      } while (at !== void 0 && replays.length < size && read < SCAN_MOST);
      return { replays, cursor: at ?? null };
    }),
    open: Effect4.fn("replays.open")(function* (name) {
      const id = yield* id_or_missing(name);
      const heads = yield* store(
        "replays.open.head",
        () => bucket.list({ prefix: head_key(name), limit: 1, include: ["customMetadata"] })
      );
      const found = heads.objects.find((object) => object.key === head_key(name));
      const row = found === void 0 ? Option2.none() : row_of(found.key, found.customMetadata);
      if (Option2.isNone(row)) return yield* new ErrorReplays({ reason: "not_found" });
      const keys = yield* keys_under(bucket, chunks_prefix(id));
      const chunks = keys.flatMap((key) => {
        const seq = seq_of_key(key);
        return seq === null ? [] : [seq];
      });
      return { replay: row.value, chunks };
    }),
    chunk: Effect4.fn("replays.chunk")(function* (name, seq) {
      const id = yield* id_or_missing(name);
      const object = yield* store("replays.get", () => bucket.get(chunk_key(id, seq)));
      if (object === null) return yield* new ErrorReplays({ reason: "not_found" });
      return yield* store("replays.read", () => object.arrayBuffer());
    }),
    forget: Effect4.fn("replays.forget")(function* (name) {
      const id = yield* id_or_missing(name);
      yield* forget_whole(bucket, id, name);
    }),
    sweep: Effect4.fn("replays.sweep")(function* (before) {
      const old = [];
      let at;
      do {
        const page = yield* store(
          "replays.sweep.heads",
          () => bucket.list({
            prefix: HEADS,
            include: ["customMetadata"],
            ...at === void 0 ? {} : { cursor: at }
          })
        );
        for (const object of page.objects) {
          const row = row_of(object.key, object.customMetadata);
          if (Option2.isSome(row) && row.value.last < before) old.push(row.value.name);
        }
        at = page.truncated ? page.cursor : void 0;
      } while (at !== void 0);
      for (const name of old) {
        const id = id_of_name(name);
        if (id !== null) yield* forget_whole(bucket, id, name);
      }
      yield* Effect4.annotateCurrentSpan({ "replay.swept": old.length });
      return old.length;
    })
  };
};
var failed = () => new ErrorReplays({ reason: "store" });
var make = (bucket) => {
  const readers = plain(bucket);
  const probes = plain(prefixed(bucket, PROBES));
  return {
    ...readers,
    // Retention covers the probe's leftovers (a probe that died before it read back) and the reports.
    sweep: Effect4.fn("replays.sweep.all")(function* (before) {
      const went = yield* readers.sweep(before);
      const probed = yield* probes.sweep(before);
      const heard = yield* sweep_drawn(bucket, before, failed);
      return went + probed + heard;
    }),
    probe: {
      put: probes.put,
      take: Effect4.fn("replays.probe.take")(function* (name) {
        const opened = yield* probes.open(name);
        const chunks = [];
        for (const seq of opened.chunks) chunks.push(yield* probes.chunk(name, seq));
        yield* probes.forget(name);
        yield* Effect4.annotateCurrentSpan({ "replay.chunks": chunks.length });
        return { replay: opened.replay, chunks };
      })
    },
    drawn: Effect4.fn("replays.drawn")(function* (name, report) {
      if (id_of_name(name) === null) return yield* new ErrorReplays({ reason: "not_found" });
      yield* keep_drawn(bucket, name, report, Date.now(), failed);
    }),
    undrawn: (since) => count_drawn(bucket, since, failed).pipe(Effect4.withSpan("replays.undrawn"))
  };
};
var forget_whole = (bucket, id, name) => Effect4.gen(function* () {
  const keys = yield* keys_under(bucket, chunks_prefix(id));
  for (let from = 0; from < keys.length; from += 1e3) {
    const some = keys.slice(from, from + 1e3);
    yield* store("replays.delete.chunks", () => bucket.delete(some));
  }
  yield* store("replays.delete.head", () => bucket.delete(head_key(name)));
  yield* Effect4.annotateCurrentSpan({ "replay.chunks": keys.length });
});

// src/server/ingest.ts
var AHEAD_MS = 24 * 60 * 60 * 1e3;
var WHERE_KEPT = 80;
var NETWORK_KEPT = 100;
var said_of = (value, most) => typeof value === "string" ? clip(value.trim(), most) : "";
var count_of = (value, least, most) => typeof value === "number" && Number.isInteger(value) && value >= least && value <= most ? value : void 0;
var where_of = (cf, agent) => {
  const city = said_of(cf?.["city"], WHERE_KEPT);
  const region = said_of(cf?.["region"], WHERE_KEPT);
  const continent = said_of(cf?.["continent"], 2);
  const network = said_of(cf?.["asOrganization"], NETWORK_KEPT);
  const asn = count_of(cf?.["asn"], 1, 4294967295);
  const colo = said_of(cf?.["colo"], 4);
  const rtt_ms = count_of(cf?.["clientTcpRtt"], 1, 6e4);
  return {
    country: said_of(cf?.["country"], 2),
    device: device_of(agent),
    browser: browser_of(agent),
    os: os_of(agent),
    ...city === "" ? {} : { city },
    ...robot_network(cf?.["asn"]) ? { bot: true } : {},
    ...region === "" ? {} : { region },
    .../^[A-Z]{2}$/.test(continent) ? { continent } : {},
    ...network === "" ? {} : { network },
    ...asn === void 0 ? {} : { asn },
    .../^[A-Z]{3,4}$/.test(colo) ? { colo } : {},
    ...rtt_ms === void 0 ? {} : { rtt_ms }
  };
};
var cf_of = (request) => {
  const source = request.source;
  if (typeof source !== "object" || source === null || !("cf" in source)) return void 0;
  const cf = source.cf;
  return typeof cf === "object" && cf !== null ? Object.fromEntries(Object.entries(cf)) : void 0;
};
var BYTES = "application/octet-stream";
var ReplayDoorLive = Layer3.effect(
  ReplayDoor,
  Effect5.gen(function* () {
    const gate = yield* ReplayGate;
    return ReplayDoor.of(
      (endpoint) => Effect5.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        if (choice_in(request.headers["cookie"] ?? "", gate.cookie) === "off")
          return HttpServerResponse.empty({ status: 204 });
        if ((request.headers[HEAD_HEADER] ?? "").length > MAX_HEAD_CHARS)
          return yield* new ReplayRefused({ reason: "head" });
        if (Number(request.headers["content-length"] ?? "0") > MAX_CHUNK_BYTES)
          return yield* new ReplayTooLarge();
        const as_bytes = request.headers["content-type"] === BYTES ? request : request.modify({ headers: { ...request.headers, "content-type": BYTES } });
        return yield* endpoint.pipe(
          Effect5.provideService(HttpServerRequest.HttpServerRequest, as_bytes),
          Effect5.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(MAX_CHUNK_BYTES))
        );
      })
    );
  })
);
var admitted = Effect5.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const gate = yield* ReplayGate;
  return yield* gate.admits(request.headers["cf-connecting-ip"] ?? "unknown");
});
var unavailable = (error) => error.reason === "not_found" ? new ReplayNotFound() : new ReplayUnavailable();
var is_gzip = (bytes2) => bytes2[0] === 31 && bytes2[1] === 139;
var gzipped = Effect5.fn("replay.gzip")(function* (payload) {
  const copy = payload.slice().buffer;
  if (is_gzip(payload)) return copy;
  yield* Effect5.annotateCurrentSpan({ "replay.bytes": payload.byteLength });
  return yield* Effect5.tryPromise({
    try: () => new Response(new Blob([copy]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer(),
    catch: () => new ReplayRefused({ reason: "unreadable" })
  });
});
var stored_head = (head, visits) => {
  const { tags, ...bare } = head;
  if (tags === void 0) return bare;
  const kept = visits.stored(tags);
  return Object.keys(kept).length === 0 ? bare : { ...bare, tags: kept };
};
var chunk_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "ingest",
  "chunk",
  ({ params, headers, payload }) => Effect5.gen(function* () {
    const head = headers[HEAD_HEADER];
    if (head.started > Date.now() + AHEAD_MS) return yield* new ReplayRefused({ reason: "ahead" });
    if (payload.byteLength === 0) return yield* new ReplayRefused({ reason: "empty" });
    if (payload.byteLength > MAX_CHUNK_BYTES) return yield* new ReplayTooLarge();
    if (!(yield* admitted)) return yield* new ReplayTooMany();
    const request = yield* HttpServerRequest.HttpServerRequest;
    const agent = request.headers["user-agent"] ?? "";
    const where = where_of(cf_of(request), agent);
    const name = replay_name(head.started, params.id);
    const body = yield* gzipped(payload);
    const replays = yield* Replays;
    if (choice_in(request.headers["cookie"] ?? "", (yield* ReplayGate).cookie) === "probe") {
      yield* Effect5.annotateCurrentSpan({ "replay.probe": true });
      const probed = yield* Effect5.result(
        replays.probe.put({ name, seq: params.seq, body, head: { ...head, chunks: params.seq + 1, ...where } })
      );
      if (Result.isFailure(probed)) return yield* new ReplayUnavailable();
      return;
    }
    const visits = yield* ReplayVisits;
    const chunk = { id: params.id, name, seq: params.seq, head, where, agent, bytes: body.byteLength };
    if ((yield* visits.coming(chunk)) === "over") return yield* new ReplayOver();
    const kept = yield* Effect5.result(
      replays.put({ name, seq: params.seq, body, head: { ...stored_head(head, visits), chunks: params.seq + 1, ...where } })
    );
    if (Result.isFailure(kept)) return yield* new ReplayUnavailable();
    yield* visits.kept(chunk);
    if (params.seq === 0) yield* (yield* ReplayEvents).begun({ name, head, where });
  }).pipe(Effect5.withSpan("replay.chunk", { kind: "server" }))
);
var forget_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "ingest",
  "forget",
  ({ params, query }) => Effect5.gen(function* () {
    if (!(yield* admitted)) return yield* new ReplayTooMany();
    const replays = yield* Replays;
    const name = replay_name(query.started, params.id);
    const forgotten = yield* Effect5.result(replays.forget(name));
    if (Result.isFailure(forgotten)) return yield* new ReplayUnavailable();
    yield* (yield* ReplayVisits).forgotten({ id: params.id, name });
  }).pipe(Effect5.withSpan("replay.forget", { kind: "server" }))
);
var probe_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "ingest",
  "probe",
  ({ params, query }) => Effect5.gen(function* () {
    if (!(yield* admitted)) return yield* new ReplayTooMany();
    const replays = yield* Replays;
    const taken = yield* replays.probe.take(replay_name(query.started, params.id)).pipe(Effect5.mapError(unavailable));
    return { replay: taken.replay, chunks: taken.chunks.map((chunk) => base64_of(new Uint8Array(chunk))) };
  }).pipe(Effect5.withSpan("replay.probe", { kind: "server" }))
);
var health_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "ingest",
  "health",
  () => Effect5.gen(function* () {
    if (!(yield* admitted)) return yield* new ReplayTooMany();
    const since = Date.now() - HEALTH_MS;
    const undrawn = yield* (yield* Replays).undrawn(since).pipe(Effect5.mapError(() => new ReplayUnavailable()));
    yield* Effect5.annotateCurrentSpan({ "replay.undrawn": undrawn });
    return { undrawn, since };
  }).pipe(Effect5.withSpan("replay.health", { kind: "server" }))
);
var drawn_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "watch",
  "drawn",
  ({ params, payload }) => Effect5.gen(function* () {
    const replays = yield* Replays;
    yield* replays.drawn(params.name, payload);
    yield* Effect5.logWarning("replay undrawn").pipe(
      Effect5.annotateLogs({ "replay.player": payload.player, "replay.problem": payload.problem })
    );
  }).pipe(
    Effect5.mapError(unavailable),
    Effect5.withSpan("replay.watch.drawn", {
      kind: "server",
      attributes: { "replay.player": payload.player, "replay.problem": payload.problem }
    })
  )
);
var list_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "watch",
  "list",
  ({ query }) => Effect5.gen(function* () {
    const replays = yield* Replays;
    return yield* replays.list(query.cursor ?? null, void 0, story_filter_of(query.story));
  }).pipe(Effect5.mapError(() => new ReplayUnavailable()), Effect5.withSpan("replay.watch.list", { kind: "server" }))
);
var open_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "watch",
  "open",
  ({ params }) => Effect5.gen(function* () {
    const replays = yield* Replays;
    return yield* replays.open(params.name);
  }).pipe(Effect5.mapError(unavailable), Effect5.withSpan("replay.watch.open", { kind: "server" }))
);
var watch_chunk_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "watch",
  "chunk",
  ({ params }) => Effect5.gen(function* () {
    const replays = yield* Replays;
    const bytes2 = yield* replays.chunk(params.name, params.seq);
    return HttpServerResponse.uint8Array(new Uint8Array(bytes2), {
      contentType: BYTES,
      headers: { "cache-control": "private, max-age=86400, immutable" }
    });
  }).pipe(Effect5.mapError(unavailable), Effect5.withSpan("replay.watch.chunk", { kind: "server" }))
);
var watch_forget_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "watch",
  "forget",
  ({ params }) => Effect5.gen(function* () {
    const replays = yield* Replays;
    yield* replays.forget(params.name);
    return { forgotten: true };
  }).pipe(Effect5.mapError(unavailable), Effect5.withSpan("replay.watch.forget", { kind: "server" }))
);
var as_route = (endpoint) => Effect5.flatten(endpoint).pipe(Effect5.provide(HttpServer.layerServices));
var probe_route = as_route(probe_endpoint);
var health_route = as_route(health_endpoint);
var drawn_route = as_route(drawn_endpoint);
var chunk_route = as_route(chunk_endpoint).pipe(Effect5.provide(ReplayDoorLive));
var forget_route = as_route(forget_endpoint);
var list_route = as_route(list_endpoint);
var open_route = as_route(open_endpoint);
var watch_chunk_route = as_route(watch_chunk_endpoint);
var watch_forget_route = as_route(watch_forget_endpoint);
var watched_behind = Layer3.succeed(
  ReplayWatcher,
  ReplayWatcher.of((endpoint) => endpoint)
);

// src/handler/index.ts
var web_request = (request) => request.source instanceof Request ? request.source : new Request(new URL(request.url, "http://localhost"), { headers: request.headers });
var watcher = (watch) => Layer4.succeed(
  ReplayWatcher,
  ReplayWatcher.of(
    (endpoint) => Effect6.gen(function* () {
      const request = yield* HttpServerRequest2.HttpServerRequest;
      const allowed = watch !== void 0 && (yield* Effect6.tryPromise(async () => await watch(web_request(request))).pipe(
        Effect6.orElseSucceed(() => false)
      ));
      if (!allowed) return yield* Effect6.fail(new ReplayForbidden());
      return yield* endpoint;
    })
  )
);
var routes = (options) => {
  const base = options.endpoint ?? DEFAULT_ENDPOINT;
  const admits = options.admits;
  const seams = Layer4.mergeAll(
    Replays.layer.pipe(Layer4.provideMerge(ReplayStorage.layer(options.bucket))),
    ReplayGate.layer({
      cookie: options.cookie ?? DEFAULT_COOKIE,
      ...admits === void 0 ? {} : {
        admits: (address) => Effect6.tryPromise(async () => await admits(address)).pipe(Effect6.orElseSucceed(() => false))
      }
    }),
    watcher(options.watch)
  );
  const served = (route) => route.pipe(Effect6.provide(seams));
  return HttpRouter.addAll([
    HttpRouter.route("POST", `${base}/replay/:id/forget`, served(forget_route)),
    HttpRouter.route("POST", `${base}/replay/:id/:seq([0-9]+)`, served(chunk_route)),
    HttpRouter.route("GET", `${base}/admin/replays`, served(list_route)),
    HttpRouter.route("GET", `${base}/admin/replays/:name`, served(open_route)),
    HttpRouter.route("GET", `${base}/admin/replays/:name/:seq([0-9]+)`, served(watch_chunk_route)),
    HttpRouter.route("POST", `${base}/admin/replays/:name/drawn`, served(drawn_route)),
    HttpRouter.route("POST", `${base}/admin/replays/:name/forget`, served(watch_forget_route))
  ]);
};
var is_replay_path = (path, base = DEFAULT_ENDPOINT) => path.startsWith(`${base}/replay/`) || path === `${base}/admin/replays` || path.startsWith(`${base}/admin/replays/`);
var handler = (options) => {
  const base = options.endpoint ?? DEFAULT_ENDPOINT;
  const app = HttpRouter.toWebHandler(routes(options), { disableLogger: true });
  return async (request) => is_replay_path(new URL(request.url).pathname, base) ? app.handler(request) : void 0;
};

export {
  memory_bucket,
  routes,
  is_replay_path,
  handler
};
