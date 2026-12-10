// Built from src/ by scripts/build.mjs: edit the TypeScript, never this.

// src/handler/index.ts
import * as Effect8 from "effect/Effect";
import * as Layer7 from "effect/Layer";
import * as Option10 from "effect/Option";
import * as Predicate9 from "effect/Predicate";
import * as Schema9 from "effect/Schema";
import { HttpRouter, HttpServerRequest as HttpServerRequest2 } from "effect/http";

// src/api/index.ts
import * as Schema3 from "effect/Schema";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware, HttpApiSchema } from "effect/http-api";

// src/domain/shape.ts
import * as Arr2 from "effect/Array";
import * as Option3 from "effect/Option";
import * as Predicate4 from "effect/Predicate";
import * as Record2 from "effect/Record";
import * as Schema2 from "effect/Schema";

// src/domain/drawn.ts
import * as Predicate from "effect/Predicate";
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

// src/domain/story.ts
import * as Schema from "effect/Schema";

// src/story/mark.ts
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Predicate2 from "effect/Predicate";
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
import * as Option2 from "effect/Option";
import * as Predicate3 from "effect/Predicate";
import * as Record from "effect/Record";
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
var host_of = Option2.liftThrowable((address) => new URL(address).host);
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
  return Option2.fromUndefinedOr(utm).pipe(
    Option2.flatMap((had) => Option2.fromUndefinedOr(utm_with(had, UTM_KEYS.slice(0, keep)))),
    Option2.match({ onNone: () => bare, onSome: (kept) => ({ ...bare, utm: kept }) })
  );
};
var tags_kept = (head, keep) => {
  const { tags, ...bare } = head;
  return Option2.fromUndefinedOr(tags).pipe(
    Option2.map((had) => Object.entries(had).slice(0, keep)),
    Option2.filter((entries) => entries.length > 0),
    Option2.match({ onNone: () => bare, onSome: (kept) => ({ ...bare, tags: Object.fromEntries(kept) }) })
  );
};
var LET_GO = [
  ...DETAILS.map((detail) => (head) => without(head, detail)),
  ...UTM_KEYS.map((_, at) => (head) => utm_kept(head, UTM_KEYS.length - 1 - at)),
  ...Array.from({ length: TAGS_MOST }, (_, at) => (head) => tags_kept(head, TAGS_MOST - 1 - at))
];
var utm_with = (utm, keys) => {
  const none4 = {};
  const kept = keys.reduce(
    (said, key) => Option2.match(Option2.fromUndefinedOr(utm[key]), {
      onNone: () => said,
      onSome: (value) => ({ ...said, ...Record.singleton(key, value) })
    }),
    none4
  );
  return Object.keys(kept).length === 0 ? void 0 : kept;
};

// src/domain/shape.ts
var ReplayId = Schema2.String.check(Schema2.isPattern(REPLAY_ID)).pipe(
  Schema2.brand("ReplayId")
);
var ChunkSeq = Schema2.Int.check(Schema2.isGreaterThanOrEqualTo(0)).pipe(Schema2.brand("ChunkSeq"));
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
var BrowserSaid = Schema2.Struct({
  /** `navigator.language`. */
  language: Schema2.String,
  /** The time zone `Intl` resolves. */
  time_zone: Schema2.String,
  /** `location.search`: read for its tags and an ad click's name, never kept. */
  search: Schema2.String,
  /** `navigator.languages`. */
  languages: Schema2.optionalKey(Schema2.Unknown),
  /** `{ width: screen.width, height: screen.height }`. */
  display: Schema2.optionalKey(Schema2.Unknown),
  /** `devicePixelRatio`. */
  pixel_ratio: Schema2.optionalKey(Schema2.Unknown),
  /** `navigator.maxTouchPoints`. */
  touch_points: Schema2.optionalKey(Schema2.Unknown),
  /** `(prefers-color-scheme: dark)` matches. */
  dark: Schema2.optionalKey(Schema2.Unknown),
  /** `(prefers-reduced-motion: reduce)` matches. */
  reduced_motion: Schema2.optionalKey(Schema2.Unknown),
  /** `(display-mode: standalone)` matches, or `navigator.standalone` (iOS). */
  standalone: Schema2.optionalKey(Schema2.Unknown),
  /** `navigator.hardwareConcurrency`. */
  cores: Schema2.optionalKey(Schema2.Unknown),
  /** `navigator.deviceMemory` (Chromium). */
  memory: Schema2.optionalKey(Schema2.Unknown),
  /** `navigator.connection.effectiveType` (Chromium). */
  connection: Schema2.optionalKey(Schema2.Unknown),
  /** `navigator.connection.saveData` (Chromium). */
  save_data: Schema2.optionalKey(Schema2.Unknown)
});
var is_language = Schema2.is(Language);
var decode_languages = Schema2.decodeUnknownOption(Schema2.Array(Schema2.Unknown));
var decode_display = Schema2.decodeUnknownOption(Display);
var decode_touch_points = Schema2.decodeUnknownOption(TouchPoints);
var decode_cores = Schema2.decodeUnknownOption(Cores);
var decode_memory = Schema2.decodeUnknownOption(Memory);
var decode_connection = Schema2.decodeUnknownOption(Connection);
var decode_true = Schema2.decodeUnknownOption(Schema2.Literal(true));
var ROBOT_ASNS = [15169, 396982, 19527, 36040];
var robot_network = Schema2.is(Schema2.Literals(ROBOT_ASNS));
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
var decode_id = Schema2.decodeUnknownOption(ReplayId);
var decode_seq = Schema2.decodeUnknownOption(ChunkSeq);
var id_of_name = (name) => Option3.fromNullishOr(REPLAY_NAME.exec(name)?.[2]).pipe(Option3.flatMap(decode_id), Option3.getOrNull);
var head_key = (name) => `heads/${name}`;
var HEADS = "heads/";
var chunks_prefix = (id) => `chunks/${id}/`;
var chunk_key = (id, seq) => `${chunks_prefix(id)}${String(seq).padStart(5, "0")}`;
var seq_of_key = (key) => Option3.fromNullishOr(/\/(\d{5})$/.exec(key)?.[1]).pipe(Option3.map(Number), Option3.flatMap(decode_seq), Option3.getOrNull);
var named = (signs, agent) => Arr2.findFirst(signs, ([sign]) => sign.test(agent)).pipe(
  Option3.match({ onNone: () => "Other", onSome: ([, name]) => name })
);
var BROWSER_SIGNS = [
  [/Edg\//, "Edge"],
  [/OPR\//, "Opera"],
  [/SamsungBrowser\//, "Samsung"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"]
];
var SYSTEM_SIGNS = [
  [/iPhone|iPad|iPod/, "iOS"],
  [/Android/, "Android"],
  [/CrOS/, "ChromeOS"],
  [/Mac OS X|Macintosh/, "macOS"],
  [/Windows/, "Windows"],
  [/Linux/, "Linux"]
];
var browser_of = (agent) => named(BROWSER_SIGNS, agent);
var os_of = (agent) => named(SYSTEM_SIGNS, agent);
var device_of = (agent) => /iPad|Tablet|Android(?!.*Mobile)/.test(agent) ? "tablet" : /Mobi|iPhone|Android/.test(agent) ? "phone" : "desktop";
var DomEvent = Schema2.Struct({
  type: Schema2.Number,
  timestamp: Schema2.Finite,
  data: Schema2.optionalKey(Schema2.Unknown),
  /** Set by rrweb's own player as it plays, never recorded. */
  delay: Schema2.optionalKey(Schema2.Number)
});
var DomEventsJson = Schema2.fromJsonString(Schema2.Array(DomEvent));
var DomAttribute = Schema2.Union([Schema2.String, Schema2.Number, Schema2.Boolean, Schema2.Null]);
var DomChildren = Schema2.Array(Schema2.suspend(() => DomNode));
var DomNode = Schema2.Union([
  Schema2.Struct({
    type: Schema2.Literal(0),
    id: Schema2.Number,
    childNodes: DomChildren,
    compatMode: Schema2.optionalKey(Schema2.String)
  }),
  Schema2.Struct({
    type: Schema2.Literal(1),
    id: Schema2.Number,
    name: Schema2.String,
    publicId: Schema2.String,
    systemId: Schema2.String
  }),
  Schema2.Struct({
    type: Schema2.Literal(2),
    id: Schema2.Number,
    tagName: Schema2.String,
    attributes: Schema2.Record(Schema2.String, DomAttribute),
    childNodes: DomChildren,
    isSVG: Schema2.optionalKey(Schema2.Literal(true)),
    needBlock: Schema2.optionalKey(Schema2.Boolean)
  }),
  Schema2.Struct({
    type: Schema2.Literal(3),
    id: Schema2.Number,
    textContent: Schema2.String,
    isStyle: Schema2.optionalKey(Schema2.Literal(true))
  }),
  Schema2.Struct({ type: Schema2.Literals([4, 5]), id: Schema2.Number, textContent: Schema2.String })
]);
var DomOffset = Schema2.Struct({ left: Schema2.Number, top: Schema2.Number });
var DomWords = Schema2.Struct({ hidden: Schema2.String });
var DrawnReport = Schema2.Struct({ player: Schema2.String, problem: Schema2.Literals(REPLAY_PROBLEMS) });
var DrawnDocument = Schema2.Struct({
  documentElement: Schema2.Unknown,
  body: Schema2.NullOr(Schema2.Struct({ childElementCount: Schema2.Number }))
});
var TagsSaid = Schema2.Record(Schema2.String, Schema2.Unknown);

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
var DrawnReport2 = Schema3.Struct({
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
    payload: DrawnReport2,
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
import * as Arr3 from "effect/Array";
import * as MutableRef from "effect/MutableRef";
import * as Predicate5 from "effect/Predicate";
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
import * as Clock2 from "effect/Clock";
import * as Effect7 from "effect/Effect";
import * as Layer6 from "effect/Layer";
import * as Option9 from "effect/Option";
import * as Predicate8 from "effect/Predicate";
import * as Schema8 from "effect/Schema";
import {
  HttpIncomingMessage,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse
} from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

// src/gate/index.ts
var CHOICES = ["off", "on", "probe"];
var is_choice = (value) => CHOICES.some((choice) => choice === value);
var choice_in = (cookie, name) => cookie.split(";").flatMap((part) => {
  const [key, value] = part.trim().split("=");
  return key === name && is_choice(value) ? [value] : [];
})[0] ?? null;

// src/story/model.ts
import * as Option4 from "effect/Option";
var PLAIN = {
  problem: { _tag: "Problem" },
  error: { _tag: "Error" },
  failed: { _tag: "Failed" },
  slow: { _tag: "Slow" },
  rage: { _tag: "Rage" },
  dead: { _tag: "Dead" }
};
var story_filter_of = (said) => Option4.getOrUndefined(
  Option4.flatMap(Option4.fromNullishOr(said), (word) => Option4.orElse(Option4.fromUndefinedOr(PLAIN[word]), () => step_filter(word)))
);
var step_filter = (word) => Option4.map(
  Option4.fromNullishOr(/^(reached|left):([a-z][a-z0-9-]{0,39})$/.exec(word)),
  (step) => step[1] === "reached" ? { _tag: "Reached", step: step[2] ?? "" } : { _tag: "LeftAt", step: step[2] ?? "" }
);
var story_filter_said = (filter7) => filter7._tag === "Reached" ? `reached:${filter7.step}` : filter7._tag === "LeftAt" ? `left:${filter7.step}` : filter7._tag.toLowerCase();
var story_matches = (summary, filter7) => Option4.exists(Option4.fromUndefinedOr(summary), (said) => summary_matches(said, filter7));
var summary_matches = (summary, filter7) => {
  switch (filter7._tag) {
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
      return summary.steps.includes(filter7.step);
    case "LeftAt":
      return summary.steps.at(-1) === filter7.step;
  }
};
var problems_of = (summary) => Option4.match(Option4.fromUndefinedOr(summary), {
  onNone: () => 0,
  onSome: (said) => said.errors + said.failed + said.slow + said.rage + said.dead
});

// src/server/health.ts
import * as Clock from "effect/Clock";
import * as Effect4 from "effect/Effect";
import * as Layer3 from "effect/Layer";
import * as Option6 from "effect/Option";
import * as Schema5 from "effect/Schema";
import * as Stream2 from "effect/Stream";
import { Base64 } from "effect/encoding";

// src/server/bucket.ts
import * as Arr4 from "effect/Array";
import * as Context3 from "effect/Context";
import * as Effect3 from "effect/Effect";
import * as Layer2 from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Option5 from "effect/Option";
import * as Predicate6 from "effect/Predicate";
import * as Schema4 from "effect/Schema";
import * as Stream from "effect/Stream";
var BucketCall = Schema4.Literals(["put", "get", "read", "list", "delete"]);
var ErrorBucket = class extends Schema4.TaggedError()("ErrorBucket", {
  call: BucketCall,
  key: Schema4.String,
  cause: Schema4.Defect()
}) {
};
var BucketMeta = Schema4.Record(Schema4.String, Schema4.String);
var BucketObject = Schema4.Struct({
  key: Schema4.String,
  customMetadata: Schema4.optional(BucketMeta)
});
var BucketListing = Schema4.Struct({
  prefix: Schema4.String,
  limit: Schema4.optionalKey(Schema4.Int),
  cursor: Schema4.optionalKey(Schema4.String),
  include: Schema4.optionalKey(Schema4.Array(Schema4.Literal("customMetadata")))
});
var BucketPage = Schema4.Struct({
  objects: Schema4.Array(BucketObject),
  truncated: Schema4.Boolean,
  cursor: Schema4.optionalKey(Schema4.String)
});
var ReplayObjects = class _ReplayObjects extends Context3.Service()(
  "effect-session-replay/ReplayObjects"
) {
  /** Over the product's bucket (`ReplayStorage`). */
  static layer = Layer2.effect(
    _ReplayObjects,
    ReplayStorage.useSync(objects_of)
  );
  /** Over a bucket in hand. */
  static layerFrom = (bucket) => Layer2.succeed(_ReplayObjects, objects_of(bucket));
};
var called = (call, key, attempt, attributes = {}) => Effect3.tryPromise({ try: attempt, catch: (cause) => new ErrorBucket({ call, key, cause }) }).pipe(
  Effect3.withSpan(`replay.bucket.${call}`, { kind: "client", attributes: { "replay.key": key, ...attributes } })
);
var r2_listing = (listing) => ({
  prefix: listing.prefix,
  ...Option5.match(Option5.fromUndefinedOr(listing.limit), { onNone: () => ({}), onSome: (limit) => ({ limit }) }),
  ...Option5.match(Option5.fromUndefinedOr(listing.cursor), { onNone: () => ({}), onSome: (cursor) => ({ cursor }) }),
  ...Option5.match(Option5.fromUndefinedOr(listing.include), {
    onNone: () => ({}),
    onSome: (include) => ({ include: [...include] })
  })
});
function objects_of(bucket) {
  return {
    put: (key, body, meta) => called(
      "put",
      key,
      () => bucket.put(key, body, Predicate6.isUndefined(meta) ? void 0 : { customMetadata: { ...meta } })
    ).pipe(Effect3.asVoid),
    get: (key) => called("get", key, () => bucket.get(key)).pipe(
      Effect3.flatMap(
        (found) => Option5.match(Option5.fromNullishOr(found), {
          onNone: () => Effect3.succeedNone,
          onSome: (object) => called("read", key, () => object.arrayBuffer()).pipe(Effect3.map(Option5.some))
        })
      )
    ),
    list: (listing) => called("list", listing.prefix, () => bucket.list(r2_listing(listing))),
    delete: (keys) => called("delete", keys[0] ?? "", () => bucket.delete([...keys]), { "replay.keys": keys.length })
  };
}
var objects_under = (objects, prefix) => ({
  put: (key, body, meta) => objects.put(prefix + key, body, meta),
  get: (key) => objects.get(prefix + key),
  delete: (keys) => objects.delete(keys.map((key) => prefix + key)),
  list: (listing) => objects.list({ ...listing, prefix: prefix + listing.prefix }).pipe(
    Effect3.map((page) => ({
      ...page,
      objects: page.objects.map((object) => ({ ...object, key: object.key.slice(prefix.length) }))
    }))
  )
});
var next_of = (page) => page.truncated ? Option5.fromUndefinedOr(page.cursor) : Option5.none();
var listed = (objects, listing) => Stream.paginate(
  Option5.none(),
  (at) => objects.list({ ...listing, ...Option5.match(at, { onNone: () => ({}), onSome: (cursor) => ({ cursor }) }) }).pipe(Effect3.map((page) => [page.objects, Option5.map(next_of(page), Option5.some)]))
);
var keys_under = (objects, prefix) => listed(objects, { prefix }).pipe(
  Stream.map((object) => object.key),
  Stream.runCollect
);
var DELETE_MOST = 1e3;
var delete_all = Effect3.fn("replay.bucket.delete_all")(function* (objects, keys) {
  yield* Effect3.annotateCurrentSpan({ "replay.keys": keys.length });
  yield* Effect3.forEach(Arr4.chunksOf(keys, DELETE_MOST), (some3) => objects.delete(some3), { discard: true });
});
var bucket_over = (run) => ({
  put: (key, body, options) => run((objects) => objects.put(key, body, options?.customMetadata)),
  get: (key) => run(
    (objects) => objects.get(key).pipe(
      Effect3.map(
        Option5.match({
          onNone: () => null,
          onSome: (bytes2) => ({ arrayBuffer: () => run(() => Effect3.succeed(bytes2)) })
        })
      )
    )
  ),
  list: (options) => run((objects) => objects.list(options)),
  delete: (keys) => run((objects) => objects.delete(Predicate6.isString(keys) ? [keys] : keys))
});
var bucket_of_layer = (layer) => {
  const runtime = ManagedRuntime.make(layer);
  return bucket_over((use) => runtime.runPromise(ReplayObjects.use(use)));
};

// src/server/health.ts
var PROBES = "probe/";
var DRAWN = "drawn/";
var HEALTH_MS = 26 * 60 * 60 * 1e3;
var drawn_key = (visit, report) => `${DRAWN}${visit}/${report.player}/${report.problem}`;
var DrawnMeta = Schema5.Struct({ at: Schema5.NumberFromString });
var encode_meta = Schema5.encodeSync(DrawnMeta);
var decode_meta = Schema5.decodeUnknownOption(DrawnMeta);
var heard_at = (object) => Option6.match(decode_meta(object.customMetadata), { onNone: () => 0, onSome: (meta) => meta.at });
var keep_drawn = Effect4.fn("replays.drawn.put")(function* (objects, visit, report) {
  const at = yield* Clock.currentTimeMillis;
  yield* Effect4.annotateCurrentSpan({ "replay.player": report.player, "replay.problem": report.problem });
  yield* objects.put(drawn_key(visit, report), null, encode_meta({ at }));
});
var drawn_kept = (objects) => listed(objects, { prefix: DRAWN, include: ["customMetadata"] });
var count_drawn = Effect4.fn("replays.drawn.count")(function* (objects, since) {
  const heard = yield* drawn_kept(objects).pipe(
    Stream2.filter((object) => heard_at(object) >= since),
    Stream2.runCount
  );
  yield* Effect4.annotateCurrentSpan({ "replay.undrawn": heard });
  return heard;
});
var sweep_drawn = Effect4.fn("replays.drawn.sweep")(function* (objects, before) {
  const old = yield* drawn_kept(objects).pipe(
    Stream2.filter((object) => heard_at(object) < before),
    Stream2.map((object) => object.key),
    Stream2.runCollect
  );
  yield* delete_all(objects, old);
  yield* Effect4.annotateCurrentSpan({ "replay.swept": old.length });
  return old.length;
});
var base64_of = (bytes2) => Base64.encode(bytes2);

// src/server/store.ts
import * as Arr5 from "effect/Array";
import * as Context4 from "effect/Context";
import * as Effect6 from "effect/Effect";
import * as Layer5 from "effect/Layer";
import * as Option8 from "effect/Option";
import * as Schema7 from "effect/Schema";
import * as Stream3 from "effect/Stream";

// src/testing/bucket.ts
import * as Effect5 from "effect/Effect";
import * as Layer4 from "effect/Layer";
import * as Option7 from "effect/Option";
import * as Predicate7 from "effect/Predicate";
import * as Schema6 from "effect/Schema";
var Kept = Schema6.Struct({
  body: Schema6.NullOr(Schema6.instanceOf(ArrayBuffer)),
  meta: Schema6.optionalKey(BucketMeta)
});
var LIST_DEFAULT = 1e3;
var memory_objects = (objects, page = 2) => ({
  put: (key, body, meta) => Effect5.sync(() => {
    objects[key] = Predicate7.isUndefined(meta) ? { body } : { body, meta };
  }),
  get: (key) => Effect5.sync(() => Option7.fromNullishOr(objects[key]?.body)),
  list: ({ prefix, limit, cursor, include }) => Effect5.sync(() => {
    const keys = Object.keys(objects).filter((key) => key.startsWith(prefix)).sort();
    const from = Option7.match(Option7.fromUndefinedOr(cursor), { onNone: () => 0, onSome: Number });
    const size = Math.min(limit ?? LIST_DEFAULT, page);
    const truncated = from + size < keys.length;
    return {
      objects: keys.slice(from, from + size).map((key) => ({
        key,
        customMetadata: include?.includes("customMetadata") ? objects[key]?.meta : void 0
      })),
      truncated,
      ...truncated ? { cursor: String(from + size) } : {}
    };
  }),
  delete: (keys) => Effect5.sync(() => {
    keys.forEach((key) => {
      delete objects[key];
    });
  })
});
var memory_bucket = (page = 2) => {
  const objects = {};
  return { ...bucket_of_layer(Layer4.succeed(ReplayObjects, memory_objects(objects, page))), objects };
};

// src/server/store.ts
var ErrorReplays = class extends Schema7.TaggedError()("ErrorReplays", {
  reason: Schema7.Literals(["not_found", "store"])
}) {
};
var LIST_PAGE = 50;
var SCAN_MOST = 1e3;
var decode_head = Schema7.decodeUnknownOption(HeadStored);
var encode_head = Schema7.encodeEffect(HeadStored);
var decode_id2 = Schema7.decodeUnknownOption(ReplayId);
var id_in = (name) => Option8.flatMap(Option8.fromNullOr(id_of_name(name)), decode_id2);
var row_of = (key, metadata) => {
  const name = key.slice(HEADS.length);
  return Option8.flatMap(
    id_in(name),
    () => Option8.map(decode_head(metadata?.["head"]), (head) => ({ name, ...head }))
  );
};
var unanswered = Effect6.fn("replays.unanswered")(function* (error) {
  yield* Effect6.logWarning("replay bucket did not answer").pipe(
    Effect6.annotateLogs({ "replay.call": error.call, "replay.key": error.key })
  );
  return yield* new ErrorReplays({ reason: "store" });
});
var stored = (effect4) => Effect6.catchTag(effect4, "ErrorBucket", unanswered);
var Replays = class _Replays extends Context4.Service()("effect-session-replay/Replays") {
  /** Over the product's bucket (`ReplayStorage`). */
  static layer = Layer5.effect(
    _Replays,
    ReplayObjects.useSync((objects) => _Replays.of(make3(objects)))
  ).pipe(Layer5.provide(ReplayObjects.layer));
  /** Over a bucket in hand. */
  static layerFrom = (bucket) => Layer5.succeed(_Replays, _Replays.of(make3(objects_of(bucket))));
  /** Over a bucket in memory — what the tests write and read. */
  static layerTest = (objects = memory_bucket()) => _Replays.layerFrom(objects);
};
var named2 = (name) => Option8.match(id_in(name), {
  onNone: () => Effect6.fail(new ErrorReplays({ reason: "not_found" })),
  onSome: Effect6.succeed
});
var from_cursor = (at) => Option8.match(at, { onNone: () => ({}), onSome: (cursor) => ({ cursor }) });
var heads_from = Effect6.fnUntraced(function* (objects, at, kept, read, size, keeps) {
  const page = yield* objects.list({
    prefix: HEADS,
    limit: size - kept.length,
    include: ["customMetadata"],
    ...from_cursor(at)
  });
  const rows = [...kept, ...Arr5.getSomes(page.objects.map((object) => row_of(object.key, object.customMetadata))).filter(keeps)];
  const next = page.truncated ? Option8.fromUndefinedOr(page.cursor) : Option8.none();
  const now_read = read + page.objects.length;
  return Option8.isSome(next) && rows.length < size && now_read < SCAN_MOST ? yield* heads_from(objects, next, rows, now_read, size, keeps) : { replays: rows, cursor: Option8.getOrNull(next) };
});
var forget_whole = Effect6.fnUntraced(function* (objects, id, name) {
  const keys = yield* keys_under(objects, chunks_prefix(id));
  yield* delete_all(objects, keys);
  yield* objects.delete([head_key(name)]);
  yield* Effect6.annotateCurrentSpan({ "replay.chunks": keys.length });
});
var plain = (objects) => ({
  put: Effect6.fn("replays.put")(function* ({ name, seq, body, head }) {
    const id = yield* named2(name);
    yield* Effect6.annotateCurrentSpan({ "replay.id": id, "replay.seq": seq, "replay.bytes": body.byteLength });
    const said = yield* encode_head(head).pipe(Effect6.orDie);
    yield* stored(objects.put(chunk_key(id, seq), body));
    yield* stored(objects.put(head_key(name), null, { head: said }));
  }),
  list: Effect6.fn("replays.list")(function* (cursor, size = LIST_PAGE, filter7) {
    yield* Option8.match(Option8.fromUndefinedOr(filter7), {
      onNone: () => Effect6.void,
      onSome: (said) => Effect6.annotateCurrentSpan({ "replay.filter": story_filter_said(said) })
    });
    const keeps = (row) => Option8.match(Option8.fromUndefinedOr(filter7), { onNone: () => true, onSome: (said) => story_matches(row.story, said) });
    const page = yield* stored(heads_from(objects, Option8.fromNullOr(cursor), [], 0, size, keeps));
    yield* Effect6.annotateCurrentSpan({ "replay.rows": page.replays.length });
    return page;
  }),
  open: Effect6.fn("replays.open")(function* (name) {
    const id = yield* named2(name);
    const heads = yield* stored(objects.list({ prefix: head_key(name), limit: 1, include: ["customMetadata"] }));
    const row = Option8.flatMap(
      Arr5.findFirst(heads.objects, (object) => object.key === head_key(name)),
      (object) => row_of(object.key, object.customMetadata)
    );
    if (Option8.isNone(row)) return yield* new ErrorReplays({ reason: "not_found" });
    const keys = yield* stored(keys_under(objects, chunks_prefix(id)));
    const chunks = Arr5.getSomes(keys.map((key) => Option8.fromNullOr(seq_of_key(key))));
    yield* Effect6.annotateCurrentSpan({ "replay.id": id, "replay.chunks": chunks.length });
    return { replay: row.value, chunks };
  }),
  chunk: Effect6.fn("replays.chunk")(function* (name, seq) {
    const id = yield* named2(name);
    yield* Effect6.annotateCurrentSpan({ "replay.id": id, "replay.seq": seq });
    const found = yield* stored(objects.get(chunk_key(id, seq)));
    if (Option8.isNone(found)) return yield* new ErrorReplays({ reason: "not_found" });
    yield* Effect6.annotateCurrentSpan({ "replay.bytes": found.value.byteLength });
    return found.value;
  }),
  forget: Effect6.fn("replays.forget")(function* (name) {
    const id = yield* named2(name);
    yield* Effect6.annotateCurrentSpan({ "replay.id": id });
    yield* stored(forget_whole(objects, id, name));
  }),
  sweep: Effect6.fn("replays.sweep")(function* (before) {
    const heads = yield* stored(
      Stream3.runCollect(listed(objects, { prefix: HEADS, include: ["customMetadata"] }))
    );
    const old = Arr5.getSomes(heads.map((object) => row_of(object.key, object.customMetadata))).filter((row) => row.last < before).map((row) => row.name);
    yield* Effect6.forEach(
      old,
      (name) => Option8.match(id_in(name), { onNone: () => Effect6.void, onSome: (id) => stored(forget_whole(objects, id, name)) }),
      { discard: true }
    );
    yield* Effect6.annotateCurrentSpan({ "replay.swept": old.length });
    return old.length;
  })
});
var make3 = (objects) => {
  const readers = plain(objects);
  const probes = plain(objects_under(objects, PROBES));
  return {
    ...readers,
    // Retention covers the probe's leftovers (a probe that died before it read back) and the reports.
    sweep: Effect6.fn("replays.sweep.all")(function* (before) {
      const went = yield* readers.sweep(before);
      const probed = yield* probes.sweep(before);
      const heard = yield* stored(sweep_drawn(objects, before));
      return went + probed + heard;
    }),
    probe: {
      put: probes.put,
      take: Effect6.fn("replays.probe.take")(function* (name) {
        const opened = yield* probes.open(name);
        const chunks = yield* Effect6.forEach(opened.chunks, (seq) => probes.chunk(name, seq));
        yield* probes.forget(name);
        yield* Effect6.annotateCurrentSpan({ "replay.chunks": chunks.length });
        return { replay: opened.replay, chunks };
      })
    },
    drawn: Effect6.fn("replays.drawn")(function* (name, report) {
      if (Option8.isNone(id_in(name))) return yield* new ErrorReplays({ reason: "not_found" });
      yield* stored(keep_drawn(objects, name, report));
    }),
    undrawn: Effect6.fn("replays.undrawn")(function* (since) {
      return yield* stored(count_drawn(objects, since));
    })
  };
};

// src/server/ingest.ts
var AHEAD_MS = 24 * 60 * 60 * 1e3;
var WHERE_KEPT = 80;
var NETWORK_KEPT = 100;
var SaidText = Schema8.optionalKey(Schema8.String.pipe(Schema8.catchDecoding(() => Effect7.succeedNone)));
var SaidCount = (minimum, maximum) => Schema8.optionalKey(
  Schema8.Int.check(Schema8.isBetween({ minimum, maximum })).pipe(Schema8.catchDecoding(() => Effect7.succeedNone))
);
var CfSaid = Schema8.Struct({
  country: SaidText,
  city: SaidText,
  region: SaidText,
  continent: SaidText,
  asOrganization: SaidText,
  asn: SaidCount(1, 4294967295),
  colo: SaidText,
  clientTcpRtt: SaidCount(1, 6e4)
});
var decode_cf = Schema8.decodeUnknownOption(CfSaid);
var trimmed = (value, most) => clip((value ?? "").trim(), most);
var when = (value, make4) => Option9.match(value, { onNone: () => ({}), onSome: make4 });
var filled = (text) => Option9.liftPredicate(text, (said) => said !== "");
var where_said = (cloudflare, agent) => {
  const city = trimmed(cloudflare.city, WHERE_KEPT);
  const region = trimmed(cloudflare.region, WHERE_KEPT);
  const continent = trimmed(cloudflare.continent, 2);
  const network = trimmed(cloudflare.asOrganization, NETWORK_KEPT);
  const colo = trimmed(cloudflare.colo, 4);
  return {
    country: trimmed(cloudflare.country, 2),
    device: device_of(agent),
    browser: browser_of(agent),
    os: os_of(agent),
    ...when(filled(city), (found) => ({ city: found })),
    ...robot_network(cloudflare.asn) ? { bot: true } : {},
    ...when(filled(region), (found) => ({ region: found })),
    ...when(Option9.liftPredicate(continent, (text) => /^[A-Z]{2}$/.test(text)), (found) => ({ continent: found })),
    ...when(filled(network), (found) => ({ network: found })),
    ...when(Option9.fromUndefinedOr(cloudflare.asn), (found) => ({ asn: found })),
    ...when(Option9.liftPredicate(colo, (text) => /^[A-Z]{3,4}$/.test(text)), (found) => ({ colo: found })),
    ...when(Option9.fromUndefinedOr(cloudflare.clientTcpRtt), (found) => ({ rtt_ms: found }))
  };
};
var cf_of = (request) => {
  const source = request.source;
  return Predicate8.hasProperty(source, "cf") ? Option9.getOrElse(decode_cf(source.cf), () => ({})) : {};
};
var BYTES = "application/octet-stream";
var address_of = (request) => request.headers["cf-connecting-ip"] ?? "unknown";
var choice_of = (request, cookie) => choice_in(request.headers["cookie"] ?? "", cookie);
var ReplayDoorLive = Layer6.effect(
  ReplayDoor,
  Effect7.gen(function* () {
    const gate = yield* ReplayGate;
    return ReplayDoor.of(
      Effect7.fn("replay.door")(function* (endpoint) {
        const request = yield* HttpServerRequest.HttpServerRequest;
        if (choice_of(request, gate.cookie) === "off") return HttpServerResponse.empty({ status: 204 });
        if ((request.headers[HEAD_HEADER] ?? "").length > MAX_HEAD_CHARS) {
          yield* Effect7.logDebug("replay chunk refused: its head is too heavy");
          return yield* new ReplayRefused({ reason: "head" });
        }
        if (Number(request.headers["content-length"] ?? "0") > MAX_CHUNK_BYTES) {
          yield* Effect7.logDebug("replay chunk refused: it says it is too large");
          return yield* new ReplayTooLarge();
        }
        const as_bytes = request.headers["content-type"] === BYTES ? request : request.modify({ headers: { ...request.headers, "content-type": BYTES } });
        return yield* endpoint.pipe(
          Effect7.provideService(HttpServerRequest.HttpServerRequest, as_bytes),
          Effect7.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(MAX_CHUNK_BYTES))
        );
      })
    );
  })
);
var admitted = Effect7.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const gate = yield* ReplayGate;
  const admits = yield* gate.admits(address_of(request));
  if (!admits) yield* Effect7.logDebug("replay request turned away: past the gate\u2019s rate");
  return admits;
});
var unavailable = (error) => error.reason === "not_found" ? new ReplayNotFound() : new ReplayUnavailable();
var is_gzip = (bytes2) => bytes2[0] === 31 && bytes2[1] === 139;
var gzipped = Effect7.fn("replay.gzip")(function* (payload) {
  const copy = payload.slice().buffer;
  if (is_gzip(payload)) return copy;
  yield* Effect7.annotateCurrentSpan({ "replay.bytes": payload.byteLength });
  return yield* Effect7.tryPromise({
    try: () => new Response(new Blob([copy]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer(),
    catch: () => new ReplayRefused({ reason: "unreadable" })
  });
});
var stored_head = (head, visits) => {
  const { tags, ...bare } = head;
  return Option9.match(
    Option9.filter(Option9.map(Option9.fromUndefinedOr(tags), visits.stored), (kept) => Object.keys(kept).length > 0),
    { onNone: () => bare, onSome: (kept) => ({ ...bare, tags: kept }) }
  );
};
var chunk_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "ingest",
  "chunk",
  Effect7.fn("replay.chunk", { kind: "server" })(function* ({ params, headers, payload }) {
    const head = headers[HEAD_HEADER];
    yield* Effect7.annotateCurrentSpan({ "replay.id": params.id, "replay.seq": params.seq, "replay.bytes": payload.byteLength });
    const now = yield* Clock2.currentTimeMillis;
    if (head.started > now + AHEAD_MS) return yield* new ReplayRefused({ reason: "ahead" });
    if (payload.byteLength === 0) return yield* new ReplayRefused({ reason: "empty" });
    if (payload.byteLength > MAX_CHUNK_BYTES) return yield* new ReplayTooLarge();
    if (!(yield* admitted)) return yield* new ReplayTooMany();
    const request = yield* HttpServerRequest.HttpServerRequest;
    const agent = request.headers["user-agent"] ?? "";
    const where = where_said(cf_of(request), agent);
    const name = replay_name(head.started, params.id);
    const body = yield* gzipped(payload);
    const replays = yield* Replays;
    if (choice_of(request, (yield* ReplayGate).cookie) === "probe") {
      yield* Effect7.annotateCurrentSpan({ "replay.probe": true });
      yield* replays.probe.put({ name, seq: params.seq, body, head: { ...head, chunks: params.seq + 1, ...where } }).pipe(Effect7.mapError(() => new ReplayUnavailable()));
      return;
    }
    const visits = yield* ReplayVisits;
    const chunk = { id: params.id, name, seq: params.seq, head, where, agent, bytes: body.byteLength };
    if ((yield* visits.coming(chunk)) === "over") {
      yield* Effect7.logDebug("replay visit over, as the product says");
      return yield* new ReplayOver();
    }
    yield* replays.put({ name, seq: params.seq, body, head: { ...stored_head(head, visits), chunks: params.seq + 1, ...where } }).pipe(Effect7.mapError(() => new ReplayUnavailable()));
    yield* visits.kept(chunk);
    if (params.seq === 0) {
      yield* Effect7.logDebug("replay visit begun").pipe(Effect7.annotateLogs({ "replay.name": name }));
      yield* (yield* ReplayEvents).begun({ name, head, where });
    }
  })
);
var forget_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "ingest",
  "forget",
  Effect7.fn("replay.forget", { kind: "server" })(function* ({ params, query }) {
    yield* Effect7.annotateCurrentSpan({ "replay.id": params.id });
    if (!(yield* admitted)) return yield* new ReplayTooMany();
    const replays = yield* Replays;
    const name = replay_name(query.started, params.id);
    yield* replays.forget(name).pipe(Effect7.mapError(() => new ReplayUnavailable()));
    yield* (yield* ReplayVisits).forgotten({ id: params.id, name });
  })
);
var probe_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "ingest",
  "probe",
  Effect7.fn("replay.probe", { kind: "server" })(function* ({ params, query }) {
    yield* Effect7.annotateCurrentSpan({ "replay.id": params.id });
    if (!(yield* admitted)) return yield* new ReplayTooMany();
    const replays = yield* Replays;
    const taken = yield* replays.probe.take(replay_name(query.started, params.id)).pipe(Effect7.mapError(unavailable));
    yield* Effect7.annotateCurrentSpan({ "replay.chunks": taken.chunks.length });
    return { replay: taken.replay, chunks: taken.chunks.map((chunk) => base64_of(new Uint8Array(chunk))) };
  })
);
var health_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "ingest",
  "health",
  Effect7.fn("replay.health", { kind: "server" })(function* () {
    if (!(yield* admitted)) return yield* new ReplayTooMany();
    const since = (yield* Clock2.currentTimeMillis) - HEALTH_MS;
    const undrawn = yield* (yield* Replays).undrawn(since).pipe(Effect7.mapError(() => new ReplayUnavailable()));
    yield* Effect7.annotateCurrentSpan({ "replay.undrawn": undrawn });
    return { undrawn, since };
  })
);
var drawn_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "watch",
  "drawn",
  Effect7.fn("replay.watch.drawn", { kind: "server" })(function* ({ params, payload }) {
    yield* Effect7.annotateCurrentSpan({ "replay.player": payload.player, "replay.problem": payload.problem });
    const replays = yield* Replays;
    yield* replays.drawn(params.name, payload).pipe(Effect7.mapError(unavailable));
    yield* Effect7.logWarning("replay undrawn").pipe(
      Effect7.annotateLogs({ "replay.player": payload.player, "replay.problem": payload.problem })
    );
  })
);
var list_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "watch",
  "list",
  Effect7.fn("replay.watch.list", { kind: "server" })(function* ({ query }) {
    const replays = yield* Replays;
    return yield* replays.list(query.cursor ?? null, void 0, story_filter_of(query.story)).pipe(Effect7.mapError(() => new ReplayUnavailable()));
  })
);
var open_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "watch",
  "open",
  Effect7.fn("replay.watch.open", { kind: "server" })(function* ({ params }) {
    const replays = yield* Replays;
    return yield* replays.open(params.name).pipe(Effect7.mapError(unavailable));
  })
);
var watch_chunk_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "watch",
  "chunk",
  Effect7.fn("replay.watch.chunk", { kind: "server" })(function* ({ params }) {
    const replays = yield* Replays;
    const bytes2 = yield* replays.chunk(params.name, params.seq).pipe(Effect7.mapError(unavailable));
    return HttpServerResponse.uint8Array(new Uint8Array(bytes2), {
      contentType: BYTES,
      headers: { "cache-control": "private, max-age=86400, immutable" }
    });
  })
);
var watch_forget_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "watch",
  "forget",
  Effect7.fn("replay.watch.forget", { kind: "server" })(function* ({ params }) {
    const replays = yield* Replays;
    yield* replays.forget(params.name).pipe(Effect7.mapError(unavailable));
    return { forgotten: true };
  })
);
var as_route = (endpoint) => Effect7.flatten(endpoint).pipe(Effect7.provide(HttpServer.layerServices));
var probe_route = as_route(probe_endpoint);
var health_route = as_route(health_endpoint);
var drawn_route = as_route(drawn_endpoint);
var chunk_route = as_route(chunk_endpoint).pipe(Effect7.provide(ReplayDoorLive));
var forget_route = as_route(forget_endpoint);
var list_route = as_route(list_endpoint);
var open_route = as_route(open_endpoint);
var watch_chunk_route = as_route(watch_chunk_endpoint);
var watch_forget_route = as_route(watch_forget_endpoint);
var watched_behind = Layer6.succeed(
  ReplayWatcher,
  ReplayWatcher.of((endpoint) => endpoint)
);

// src/handler/index.ts
var ErrorAsked = class extends Schema9.TaggedError()("ErrorAsked", {
  question: Schema9.Literals(["watch", "admits"]),
  cause: Schema9.Defect()
}) {
};
var asked = Effect8.fn("replay.asked")(
  function* (question, ask) {
    const said = yield* Effect8.try({ try: ask, catch: (cause) => new ErrorAsked({ question, cause }) });
    return Predicate9.isPromiseLike(said) ? yield* Effect8.tryPromise({ try: () => said, catch: (cause) => new ErrorAsked({ question, cause }) }) : said;
  },
  Effect8.catchTag(
    "ErrorAsked",
    (error) => Effect8.logWarning(`replay: the product's ${error.question} failed, so it is a no`, error.cause).pipe(
      Effect8.as(false)
    )
  )
);
var web_request = (request) => request.source instanceof Request ? request.source : new Request(new URL(request.url, "http://localhost"), { headers: request.headers });
var watcher = (watch) => Layer7.succeed(
  ReplayWatcher,
  ReplayWatcher.of(
    Effect8.fn("replay.watcher")(function* (endpoint) {
      const request = yield* HttpServerRequest2.HttpServerRequest;
      const allowed = yield* Option10.match(Option10.fromUndefinedOr(watch), {
        onNone: () => Effect8.succeed(false),
        onSome: (ask) => asked("watch", () => ask(web_request(request)))
      });
      if (!allowed) return yield* new ReplayForbidden();
      return yield* endpoint;
    })
  )
);
var routes = (options) => {
  const base = options.endpoint ?? DEFAULT_ENDPOINT;
  const seams = Layer7.mergeAll(
    Replays.layer.pipe(Layer7.provideMerge(ReplayStorage.layer(options.bucket))),
    ReplayGate.layer({
      cookie: options.cookie ?? DEFAULT_COOKIE,
      ...Option10.match(Option10.fromUndefinedOr(options.admits), {
        onNone: () => ({}),
        onSome: (admits) => ({ admits: (address) => asked("admits", () => admits(address)) })
      })
    }),
    watcher(options.watch)
  );
  const served2 = (route) => route.pipe(Effect8.provide(seams));
  return HttpRouter.addAll([
    HttpRouter.route("POST", `${base}/replay/:id/forget`, served2(forget_route)),
    HttpRouter.route("POST", `${base}/replay/:id/:seq([0-9]+)`, served2(chunk_route)),
    HttpRouter.route("GET", `${base}/admin/replays`, served2(list_route)),
    HttpRouter.route("GET", `${base}/admin/replays/:name`, served2(open_route)),
    HttpRouter.route("GET", `${base}/admin/replays/:name/:seq([0-9]+)`, served2(watch_chunk_route)),
    HttpRouter.route("POST", `${base}/admin/replays/:name/drawn`, served2(drawn_route)),
    HttpRouter.route("POST", `${base}/admin/replays/:name/forget`, served2(watch_forget_route))
  ]);
};
var is_replay_path = (path, base = DEFAULT_ENDPOINT) => path.startsWith(`${base}/replay/`) || path === `${base}/admin/replays` || path.startsWith(`${base}/admin/replays/`);
var served = Effect8.fn("replay.handler", { kind: "server" })(function* (app, request) {
  yield* Effect8.annotateCurrentSpan({ "http.method": request.method });
  const context2 = yield* Effect8.context();
  return yield* Effect8.promise(() => app.handler(request, context2));
});
var handler = (options) => {
  const base = options.endpoint ?? DEFAULT_ENDPOINT;
  const app = HttpRouter.toWebHandler(routes(options), { disableLogger: true });
  return (request) => (
    // effect-allow(no-run): the fetch handler is the edge the platform calls in at, one run a request; the router's layer is built once
    Effect8.runPromise(is_replay_path(new URL(request.url).pathname, base) ? served(app, request) : Effect8.undefined)
  );
};

export {
  ErrorBucket,
  BucketMeta,
  ReplayObjects,
  bucket_of_layer,
  memory_bucket,
  ErrorAsked,
  asked,
  routes,
  is_replay_path,
  handler
};
