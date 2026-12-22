// Built from src/ by scripts/build.mjs: edit the TypeScript, never this.

// src/handler/index.ts
import * as Effect9 from "effect/Effect";
import * as Layer8 from "effect/Layer";
import * as Option11 from "effect/Option";
import * as Predicate9 from "effect/Predicate";
import * as Schema10 from "effect/Schema";
import { HttpRouter as HttpRouter2, HttpServerRequest as HttpServerRequest3 } from "effect/http";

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
var utm_with = (utm, keys3) => {
  const none4 = {};
  const kept = keys3.reduce(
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
  // The nightly probe reads its own visit back, once: only ever one a `probe` browser sent.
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
    // `story`: only visits whose story says it — `problem`, `error`, `rage`, `reached:<step>`… (`story_filter_of`).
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

// src/server/door.ts
import * as Arr4 from "effect/Array";
import * as Effect3 from "effect/Effect";
import * as Layer2 from "effect/Layer";
import * as Num from "effect/Number";
import * as Option4 from "effect/Option";
import * as Schema4 from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";
import { HttpRouter, HttpServer, HttpServerError, HttpServerRequest, HttpServerResponse } from "effect/http";
import { HttpApiError } from "effect/http-api";

// src/gate/index.ts
var CHOICES = ["off", "on", "probe"];
var is_choice = (value) => CHOICES.some((choice) => choice === value);
var choice_in = (cookie, name) => cookie.split(";").flatMap((part) => {
  const [key, value] = part.trim().split("=");
  return key === name && is_choice(value) ? [value] : [];
})[0] ?? null;

// src/server/door.ts
var BYTES = "application/octet-stream";
var address_of = (request) => request.headers["cf-connecting-ip"] ?? "unknown";
var choice_of = (request, cookie) => Option4.fromNullOr(choice_in(request.headers["cookie"] ?? "", cookie));
var said_weight = (request) => Option4.flatMap(Option4.fromUndefinedOr(request.headers["content-length"]), Num.parse);
var Refusal = Schema4.Literals([
  // the chunk itself
  "head_heavy",
  "started_ahead",
  "said_heavy",
  "came_heavy",
  "empty",
  "not_a_chunk",
  "not_gzipped",
  "cut_short",
  "address",
  "undecoded",
  // who sent it
  "elsewhere",
  "past_rate",
  "visit_over",
  "not_let_in",
  // the store, by `ErrorReplays`' own reasons, and the product's visits
  "not_found",
  "head",
  "store",
  "visits"
]);
var turned_away = Effect3.fnUntraced(function* (answer, why, sizes = {}) {
  const said = { "replay.refused": answer, "replay.why": why, ...sizes };
  yield* Effect3.annotateCurrentSpan(said);
  yield* Effect3.logDebug("replay request refused").pipe(Effect3.annotateLogs(said));
});
var refused = Effect3.fnUntraced(function* (error, why, sizes) {
  yield* turned_away(error._tag, why, sizes);
  return yield* Effect3.fail(error);
});
var issues_of = SchemaIssue.makeFormatterStandardSchemaV1();
var fields_of = (error) => Arr4.join(
  Arr4.dedupe(Arr4.map(issues_of(error.issue).issues, ({ path }) => Arr4.join(Arr4.map(Arr4.take(path ?? [], 2), String), "."))),
  ","
);
var weighed = (bytes2, most) => ({ "replay.bytes": bytes2, "replay.most": most });
var admitted = Effect3.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const gate = yield* ReplayGate;
  const admits = yield* gate.admits(address_of(request));
  if (!admits) return yield* refused(ReplayTooMany.make(), "past_rate");
});
var unavailable = (error) => refused(ReplayUnavailable.make(), error.reason, { "replay.key": error.key });
var missing = (error) => error.reason === "not_found" ? refused(ReplayNotFound.make(), error.reason, { "replay.key": error.key }) : unavailable(error);
var ErrorGzip = class extends Schema4.TaggedError()("ErrorGzip", {
  bytes: Schema4.Int,
  cause: Schema4.Defect()
}) {
};
var is_gzip = (bytes2) => bytes2[0] === 31 && bytes2[1] === 139;
var alone = (bytes2) => bytes2.buffer instanceof ArrayBuffer && bytes2.buffer.byteLength === bytes2.byteLength ? bytes2.buffer : bytes2.slice().buffer;
var gzip = Effect3.fn("replay.chunk.gzip")(function* (payload) {
  const came_gzipped = is_gzip(payload);
  yield* Effect3.annotateCurrentSpan({ "replay.bytes": payload.byteLength, "replay.came_gzipped": came_gzipped });
  const bytes2 = alone(payload);
  if (came_gzipped) return bytes2;
  return yield* Effect3.tryPromise({
    try: () => new Response(new Blob([bytes2]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer(),
    catch: (cause) => ErrorGzip.make({ bytes: payload.byteLength, cause })
  }).pipe(Effect3.tapError((error) => Effect3.logWarning("replay chunk could not be gzipped", error.cause)));
});
var chunk_answer = (bytes2) => HttpServerResponse.uint8Array(new Uint8Array(bytes2), {
  contentType: BYTES,
  headers: { "cache-control": "private, max-age=86400, immutable" }
});
var undecoded = (defect) => {
  if (HttpApiError.HttpApiSchemaError.is(defect))
    return turned_away(defect.name, "undecoded", { "replay.part": defect.kind, "replay.fields": fields_of(defect.cause) });
  if (HttpServerError.isHttpServerError(defect) && defect.reason._tag === "RequestParseError")
    return turned_away(defect.reason._tag, defect.reason.reason === "BodyTooLarge" ? "came_heavy" : "undecoded");
  return Effect3.void;
};
var as_route = (endpoint) => (
  // @effect-diagnostics-next-line strictEffectProvide:off a route mounted by itself is its own edge, 10 µs a request; `mounted` builds it once
  endpoint.pipe(Effect3.flatten, Effect3.tapDefect(undecoded), Effect3.provide(HttpServer.layerServices))
);
var mounted = (method, path, endpoint) => endpoint.pipe(Effect3.map((answer) => HttpRouter.route(method, path, Effect3.tapDefect(answer, undecoded))));
var over_seams = (routes2, seams) => routes2.pipe(HttpRouter.provideRequest(seams), Layer2.provide([seams, HttpServer.layerServices]));

// src/server/ingest.ts
import * as Arr9 from "effect/Array";
import * as ByteSize from "effect/ByteSize";
import * as Clock2 from "effect/Clock";
import * as Effect8 from "effect/Effect";
import * as Layer7 from "effect/Layer";
import * as Option10 from "effect/Option";
import * as Predicate8 from "effect/Predicate";
import * as Record6 from "effect/Record";
import * as Schema9 from "effect/Schema";
import * as Str from "effect/String";
import * as Struct8 from "effect/Struct";
import { HttpIncomingMessage, HttpServerRequest as HttpServerRequest2, HttpServerResponse as HttpServerResponse2 } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

// src/story/model.ts
import * as Option5 from "effect/Option";
var PLAIN = {
  problem: { _tag: "Problem" },
  error: { _tag: "Error" },
  failed: { _tag: "Failed" },
  slow: { _tag: "Slow" },
  rage: { _tag: "Rage" },
  dead: { _tag: "Dead" }
};
var story_filter_of = (said) => Option5.getOrUndefined(
  Option5.flatMap(Option5.fromNullishOr(said), (word) => Option5.orElse(Option5.fromUndefinedOr(PLAIN[word]), () => step_filter(word)))
);
var step_filter = (word) => Option5.map(
  Option5.fromNullishOr(/^(reached|left):([a-z][a-z0-9-]{0,39})$/.exec(word)),
  (step) => step[1] === "reached" ? { _tag: "Reached", step: step[2] ?? "" } : { _tag: "LeftAt", step: step[2] ?? "" }
);
var story_filter_said = (filter11) => filter11._tag === "Reached" ? `reached:${filter11.step}` : filter11._tag === "LeftAt" ? `left:${filter11.step}` : filter11._tag.toLowerCase();
var story_matches = (summary, filter11) => Option5.exists(Option5.fromUndefinedOr(summary), (said) => summary_matches(said, filter11));
var summary_matches = (summary, filter11) => {
  switch (filter11._tag) {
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
      return summary.steps.includes(filter11.step);
    case "LeftAt":
      return summary.steps.at(-1) === filter11.step;
  }
};
var problems_of = (summary) => Option5.match(Option5.fromUndefinedOr(summary), {
  onNone: () => 0,
  onSome: (said) => said.errors + said.failed + said.slow + said.rage + said.dead
});

// src/server/health.ts
import * as Arr6 from "effect/Array";
import * as Clock from "effect/Clock";
import * as Effect5 from "effect/Effect";
import * as Layer4 from "effect/Layer";
import * as Option7 from "effect/Option";
import * as Schema6 from "effect/Schema";
import * as Stream2 from "effect/Stream";
import { Base64 } from "effect/encoding";

// src/server/bucket.ts
import * as Arr5 from "effect/Array";
import * as Context3 from "effect/Context";
import * as Effect4 from "effect/Effect";
import * as Layer3 from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Option6 from "effect/Option";
import * as Order from "effect/Order";
import * as Predicate6 from "effect/Predicate";
import * as Schema5 from "effect/Schema";
import * as Stream from "effect/Stream";
var BucketCall = Schema5.Literals(["put", "get", "read", "list", "delete"]);
var ErrorBucket = class extends Schema5.TaggedError()("ErrorBucket", {
  call: BucketCall,
  key: Schema5.String,
  cause: Schema5.Defect()
}) {
};
var BucketMeta = Schema5.Record(Schema5.String, Schema5.String);
var BucketObject = Schema5.Struct({
  key: Schema5.String,
  customMetadata: Schema5.optional(BucketMeta)
});
var BucketListing = Schema5.Struct({
  prefix: Schema5.String,
  limit: Schema5.optionalKey(Schema5.Int),
  cursor: Schema5.optionalKey(Schema5.String),
  include: Schema5.Literal("customMetadata").pipe(Schema5.Array, Schema5.optionalKey)
});
var BucketPage = Schema5.Struct({
  objects: Schema5.Array(BucketObject),
  truncated: Schema5.Boolean,
  cursor: Schema5.optionalKey(Schema5.String)
});
var ReplayObjects = class _ReplayObjects extends Context3.Service()(
  "effect-session-replay/ReplayObjects"
) {
  /** Over the product's bucket (`ReplayStorage`). */
  static layer = Layer3.effect(
    _ReplayObjects,
    ReplayStorage.useSync(objects_of)
  );
  /** Over a bucket in hand. */
  static layerFrom = (bucket) => Layer3.succeed(_ReplayObjects, objects_of(bucket));
};
var called = (call, key, attempt, attributes = {}) => Effect4.tryPromise({ try: attempt, catch: (cause) => ErrorBucket.make({ call, key, cause }) }).pipe(
  Effect4.withSpan(`replay.bucket.${call}`, { kind: "client", attributes: { "replay.key": key, ...attributes } })
);
var r2_listing = (listing) => ({
  prefix: listing.prefix,
  ...Option6.match(Option6.fromUndefinedOr(listing.limit), { onNone: () => ({}), onSome: (limit) => ({ limit }) }),
  ...Option6.match(Option6.fromUndefinedOr(listing.cursor), { onNone: () => ({}), onSome: (cursor) => ({ cursor }) }),
  ...Option6.match(Option6.fromUndefinedOr(listing.include), {
    onNone: () => ({}),
    onSome: (include) => ({ include: [...include] })
  })
});
function objects_of(bucket) {
  return {
    put: (key, body, meta) => Effect4.asVoid(
      called(
        "put",
        key,
        () => bucket.put(key, body, Predicate6.isUndefined(meta) ? void 0 : { customMetadata: { ...meta } })
      )
    ),
    get: (key) => called("get", key, () => bucket.get(key)).pipe(
      Effect4.flatMap(
        (found2) => Option6.match(Option6.fromNullishOr(found2), {
          onNone: () => Effect4.succeedNone,
          onSome: (object) => Effect4.asSome(called("read", key, () => object.arrayBuffer()))
        })
      )
    ),
    list: (listing) => called("list", listing.prefix, () => bucket.list(r2_listing(listing))),
    // No key asks nothing of the bucket.
    delete: (keys3) => Arr5.isReadonlyArrayNonEmpty(keys3) ? called("delete", keys3[0], () => bucket.delete([...keys3]), { "replay.keys": keys3.length }) : Effect4.void
  };
}
var objects_under = (objects, prefix) => ({
  put: (key, body, meta) => objects.put(prefix + key, body, meta),
  get: (key) => objects.get(prefix + key),
  delete: (keys3) => objects.delete(Arr5.map(keys3, (key) => prefix + key)),
  list: (listing) => Effect4.map(objects.list({ ...listing, prefix: prefix + listing.prefix }), (page) => ({
    ...page,
    objects: Arr5.map(page.objects, (object) => ({ ...object, key: object.key.slice(prefix.length) }))
  }))
});
var next_of = (page) => page.truncated ? Option6.fromUndefinedOr(page.cursor) : Option6.none();
var listed = (objects, listing) => Stream.paginate(
  Option6.none(),
  (at) => objects.list({ ...listing, ...Option6.match(at, { onNone: () => ({}), onSome: (cursor) => ({ cursor }) }) }).pipe(Effect4.map((page) => [page.objects, Option6.map(next_of(page), Option6.some)]))
);
var keys_under = (objects, prefix) => listed(objects, { prefix }).pipe(
  Stream.map((object) => object.key),
  Stream.runCollect
);
var DELETE_MOST = 1e3;
var LIST_MOST = 1e3;
var AT_ONCE = 6;
var delete_all = Effect4.fn("replay.bucket.delete_all")(function* (objects, keys3) {
  yield* Effect4.annotateCurrentSpan({ "replay.keys": keys3.length });
  yield* Effect4.forEach(Arr5.chunksOf(keys3, DELETE_MOST), (some3) => objects.delete(some3), {
    concurrency: AT_ONCE,
    discard: true
  });
});
var decode_offset = Schema5.decodeEffect(
  Schema5.FiniteFromString.check(Schema5.isInt(), Schema5.isGreaterThanOrEqualTo(0))
);
var page_of = Effect4.fnUntraced(function* (keys3, listing, most) {
  const from = yield* Option6.match(Option6.fromUndefinedOr(listing.cursor), {
    onNone: () => Effect4.succeed(0),
    onSome: (cursor) => Effect4.mapError(decode_offset(cursor), (cause) => ErrorBucket.make({ call: "list", key: listing.prefix, cause }))
  });
  const under = Arr5.sort(
    Arr5.filter(keys3, (key) => key.startsWith(listing.prefix)),
    Order.String
  );
  const taken = under.slice(from, from + most);
  const next = from + taken.length;
  return { taken, rest: next < under.length ? { truncated: true, cursor: String(next) } : { truncated: false } };
});
var bucket_over = (run) => ({
  put: (key, body, options) => run((objects) => objects.put(key, body, options?.customMetadata)),
  get: (key) => run(
    (objects) => objects.get(key).pipe(
      Effect4.map(
        Option6.match({
          onNone: () => null,
          onSome: (bytes2) => ({ arrayBuffer: () => run(() => Effect4.succeed(bytes2)) })
        })
      )
    )
  ),
  list: (options) => run((objects) => objects.list(options)),
  delete: (keys3) => run((objects) => objects.delete(Predicate6.isString(keys3) ? [keys3] : keys3))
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
var DrawnMeta = Schema6.Struct({ at: Schema6.FiniteFromString });
var decode_meta = Schema6.decodeUnknownOption(DrawnMeta);
var heard_at = (object) => Option7.map(decode_meta(object.customMetadata), (meta) => meta.at);
var keep_drawn = Effect5.fn("replay.drawn.keep")(function* (objects, visit, report) {
  const at = yield* Clock.currentTimeMillis;
  yield* Effect5.annotateCurrentSpan({ "replay.player": report.player, "replay.problem": report.problem });
  yield* objects.put(drawn_key(visit, report), null, { at: String(at) });
});
var drawn_kept = (objects) => listed(objects, { prefix: DRAWN, include: ["customMetadata"] });
var count_drawn = Effect5.fn("replay.drawn.count")(function* (objects, since) {
  const reports = yield* Stream2.runCollect(drawn_kept(objects));
  const times = Arr6.getSomes(Arr6.map(reports, heard_at));
  const heard = Arr6.filter(times, (at) => at >= since).length;
  yield* Effect5.annotateCurrentSpan({ "replay.undrawn": heard, "replay.unread": reports.length - times.length });
  return heard;
});
var sweep_drawn = Effect5.fn("replay.drawn.sweep")(function* (objects, before) {
  const old = yield* drawn_kept(objects).pipe(
    Stream2.filter((object) => !Option7.exists(heard_at(object), (at) => at >= before)),
    Stream2.map((object) => object.key),
    Stream2.runCollect
  );
  yield* delete_all(objects, old);
  yield* Effect5.annotateCurrentSpan({ "replay.swept": old.length });
  return old.length;
});
var base64_of = (bytes2) => Base64.encode(bytes2);

// src/server/store.ts
import * as Arr8 from "effect/Array";
import * as Context4 from "effect/Context";
import * as Effect7 from "effect/Effect";
import * as Layer6 from "effect/Layer";
import * as Option9 from "effect/Option";
import * as Schema8 from "effect/Schema";
import * as Stream3 from "effect/Stream";

// src/testing/bucket.ts
import * as Arr7 from "effect/Array";
import * as Effect6 from "effect/Effect";
import * as Layer5 from "effect/Layer";
import * as Option8 from "effect/Option";
import * as Predicate7 from "effect/Predicate";
import * as Record5 from "effect/Record";
import * as Schema7 from "effect/Schema";
var Kept = Schema7.Struct({
  body: Schema7.NullOr(Schema7.instanceOf(ArrayBuffer)),
  meta: Schema7.optionalKey(BucketMeta)
});
var memory_objects = (objects, page = 2) => ({
  put: (key, body, meta) => Effect6.sync(() => {
    objects[key] = Predicate7.isUndefined(meta) ? { body } : { body, meta };
  }),
  get: (key) => Effect6.sync(() => Option8.fromNullishOr(objects[key]?.body)),
  list: (listing) => Effect6.suspend(() => page_of(Record5.keys(objects), listing, Math.min(listing.limit ?? LIST_MOST, page))).pipe(
    Effect6.map(({ taken, rest }) => ({
      objects: Arr7.map(taken, (key) => ({
        key,
        customMetadata: listing.include?.includes("customMetadata") === true ? objects[key]?.meta : void 0
      })),
      ...rest
    }))
  ),
  delete: (keys3) => Effect6.sync(() => {
    Arr7.forEach(keys3, (key) => {
      delete objects[key];
    });
  })
});
var memory_bucket = (page = 2) => {
  const objects = {};
  return { ...bucket_of_layer(Layer5.succeed(ReplayObjects, memory_objects(objects, page))), objects };
};

// src/server/store.ts
var ErrorReplays = class extends Schema8.TaggedError()("ErrorReplays", {
  reason: Schema8.Literals(["not_found", "head", "store"]),
  key: Schema8.String,
  cause: Schema8.optionalKey(Schema8.Defect())
}) {
};
var LIST_PAGE = 50;
var SCAN_MOST = 1e3;
var decode_head = Schema8.decodeUnknownOption(HeadStored);
var encode_head = Schema8.encodeEffect(HeadStored);
var id_in = (name) => Option9.fromNullOr(id_of_name(name));
var row_of = (key, metadata) => {
  const name = key.slice(HEADS.length);
  return Option9.flatMap(
    id_in(name),
    () => Option9.map(decode_head(metadata?.["head"]), (head) => ({ name, ...head }))
  );
};
var unanswered = Effect7.fnUntraced(function* (error) {
  yield* Effect7.logWarning("replay bucket did not answer", error.cause).pipe(
    Effect7.annotateLogs({ "replay.call": error.call, "replay.key": error.key })
  );
  return yield* ErrorReplays.make({ reason: "store", key: error.key, cause: error });
});
var stored = (effect4) => Effect7.catchTag(effect4, "ErrorBucket", unanswered);
var Replays = class _Replays extends Context4.Service()("effect-session-replay/Replays") {
  /** Over the product's bucket (`ReplayStorage`). */
  static layer = Layer6.effect(
    _Replays,
    ReplayObjects.useSync((objects) => _Replays.of(make3(objects)))
  ).pipe(Layer6.provide(ReplayObjects.layer));
  /** Over a bucket in hand. */
  static layerFrom = (bucket) => Layer6.succeed(_Replays, _Replays.of(make3(objects_of(bucket))));
  /** Over a bucket in memory — what the tests write and read. */
  static layerTest = (objects = memory_bucket()) => _Replays.layerFrom(objects);
};
var found = (kept, key) => Effect7.fromOption(kept, () => ErrorReplays.make({ reason: "not_found", key }));
var named2 = (name) => found(id_in(name), name);
var rows_of = (heads) => Arr8.getSomes(Arr8.map(heads, (head) => row_of(head.key, head.customMetadata)));
var from_cursor = (at) => Option9.match(at, { onNone: () => ({}), onSome: (cursor) => ({ cursor }) });
var heads_from = Effect7.fnUntraced(function* (objects, at, kept, read, size, keeps) {
  const page = yield* objects.list({
    prefix: HEADS,
    limit: size - kept.length,
    include: ["customMetadata"],
    ...from_cursor(at)
  });
  const rows = [...kept, ...Arr8.filter(rows_of(page.objects), keeps)];
  const next = page.truncated ? Option9.fromUndefinedOr(page.cursor) : Option9.none();
  const now_read = read + page.objects.length;
  return Option9.isSome(next) && rows.length < size && now_read < SCAN_MOST ? yield* heads_from(objects, next, rows, now_read, size, keeps) : { replays: rows, cursor: Option9.getOrNull(next) };
});
var plain = (objects) => ({
  put: Effect7.fn("replay.store.put")(function* ({ name, seq, body, head }) {
    const id = yield* named2(name);
    yield* Effect7.annotateCurrentSpan({ "replay.id": id, "replay.seq": seq, "replay.bytes": body.byteLength });
    const said = yield* encode_head(head).pipe(
      Effect7.mapError((cause) => ErrorReplays.make({ reason: "head", key: head_key(name), cause }))
    );
    yield* stored(objects.put(chunk_key(id, seq), body));
    yield* stored(objects.put(head_key(name), null, { head: said }));
  }),
  list: Effect7.fn("replay.store.list")(function* (cursor, size = LIST_PAGE, filter11) {
    const asked2 = Option9.fromUndefinedOr(filter11);
    if (Option9.isSome(asked2)) yield* Effect7.annotateCurrentSpan({ "replay.filter": story_filter_said(asked2.value) });
    const keeps = (row) => Option9.match(asked2, { onNone: () => true, onSome: (said) => story_matches(row.story, said) });
    const page = yield* stored(heads_from(objects, Option9.fromNullOr(cursor), [], 0, size, keeps));
    yield* Effect7.annotateCurrentSpan({ "replay.rows": page.replays.length });
    return page;
  }),
  open: Effect7.fn("replay.store.open")(function* (name) {
    const id = yield* named2(name);
    const key = head_key(name);
    const [heads, keys3] = yield* Effect7.all(
      [
        stored(objects.list({ prefix: key, limit: 1, include: ["customMetadata"] })),
        stored(keys_under(objects, chunks_prefix(id)))
      ],
      { concurrency: 2 }
    );
    const head = Arr8.findFirst(heads.objects, (object) => object.key === key);
    const replay = yield* found(
      Option9.flatMap(head, (object) => row_of(object.key, object.customMetadata)),
      key
    );
    const chunks = Arr8.getSomes(Arr8.map(keys3, (at) => Option9.fromNullOr(seq_of_key(at))));
    yield* Effect7.annotateCurrentSpan({ "replay.id": id, "replay.chunks": chunks.length });
    return { replay, chunks };
  }),
  chunk: Effect7.fn("replay.store.chunk")(function* (name, seq) {
    const id = yield* named2(name);
    yield* Effect7.annotateCurrentSpan({ "replay.id": id, "replay.seq": seq });
    const key = chunk_key(id, seq);
    const kept = yield* stored(objects.get(key));
    const bytes2 = yield* found(kept, key);
    yield* Effect7.annotateCurrentSpan({ "replay.bytes": bytes2.byteLength });
    return bytes2;
  }),
  forget: Effect7.fn("replay.store.forget")(function* (name) {
    const id = yield* named2(name);
    const keys3 = yield* stored(keys_under(objects, chunks_prefix(id)));
    yield* Effect7.annotateCurrentSpan({ "replay.id": id, "replay.chunks": keys3.length });
    yield* stored(delete_all(objects, keys3));
    yield* stored(objects.delete([head_key(name)]));
  }),
  sweep: Effect7.fn("replay.store.sweep")(function* (before) {
    const heads = yield* listed(objects, { prefix: HEADS, include: ["customMetadata"] }).pipe(Stream3.runCollect, stored);
    const rows = rows_of(heads);
    const old = Arr8.filter(rows, (row) => row.last < before);
    const went = yield* Stream3.fromIterable(Arr8.getSomes(Arr8.map(old, (row) => id_in(row.name)))).pipe(
      Stream3.mapEffect((id) => keys_under(objects, chunks_prefix(id)), { concurrency: AT_ONCE }),
      Stream3.flattenIterable,
      Stream3.grouped(DELETE_MOST),
      Stream3.mapEffect((keys3) => Effect7.as(objects.delete(keys3), keys3.length), { concurrency: AT_ONCE }),
      Stream3.runSum,
      stored
    );
    yield* stored(
      delete_all(
        objects,
        Arr8.map(old, (row) => head_key(row.name))
      )
    );
    yield* Effect7.annotateCurrentSpan({
      "replay.swept": old.length,
      "replay.chunks": went,
      "replay.unread": heads.length - rows.length
    });
    return old.length;
  })
});
var make3 = (objects) => {
  const readers = plain(objects);
  const probes = plain(objects_under(objects, PROBES));
  return {
    ...readers,
    // Retention covers the probe's leftovers (a probe that died before it read back) and the reports.
    sweep: Effect7.fnUntraced(function* (before) {
      const went = yield* readers.sweep(before);
      const probed = yield* probes.sweep(before);
      const heard = yield* stored(sweep_drawn(objects, before));
      return went + probed + heard;
    }),
    probe: {
      put: probes.put,
      take: Effect7.fn("replay.probe.take")(function* (name) {
        const opened = yield* probes.open(name);
        const chunks = yield* Effect7.forEach(opened.chunks, (seq) => probes.chunk(name, seq), { concurrency: AT_ONCE });
        yield* probes.forget(name);
        yield* Effect7.annotateCurrentSpan({ "replay.chunks": chunks.length });
        return { replay: opened.replay, chunks };
      })
    },
    drawn: (name, report) => Effect7.andThen(named2(name), stored(keep_drawn(objects, name, report))),
    undrawn: (since) => stored(count_drawn(objects, since))
  };
};

// src/server/ingest.ts
var AHEAD_MS = 24 * 60 * 60 * 1e3;
var WHERE_KEPT = 80;
var NETWORK_KEPT = 100;
var SaidText = Schema9.optionalKey(Schema9.String.pipe(Schema9.catchDecoding(() => Effect8.succeedNone)));
var SaidCount = (minimum, maximum) => Schema9.optionalKey(
  Schema9.Int.check(Schema9.isBetween({ minimum, maximum })).pipe(Schema9.catchDecoding(() => Effect8.succeedNone))
);
var CfSaid = Schema9.Struct({
  country: SaidText,
  city: SaidText,
  region: SaidText,
  continent: SaidText,
  asOrganization: SaidText,
  asn: SaidCount(1, 4294967295),
  colo: SaidText,
  clientTcpRtt: SaidCount(0, 6e4)
});
var decode_cf = Schema9.decodeUnknownOption(CfSaid);
var CF_FIELDS = Struct8.keys(CfSaid.fields);
var trimmed = (value, most) => clip(Str.trim(value ?? ""), most);
var when = (value, make4) => Option10.match(value, { onNone: () => ({}), onSome: make4 });
var filled = (text) => Option10.liftPredicate(text, (said) => said !== "");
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
    ...when(filled(city), (found2) => ({ city: found2 })),
    ...robot_network(cloudflare.asn) ? { bot: true } : {},
    ...when(filled(region), (found2) => ({ region: found2 })),
    ...when(Option10.liftPredicate(continent, (text) => /^[A-Z]{2}$/.test(text)), (found2) => ({ continent: found2 })),
    ...when(filled(network), (found2) => ({ network: found2 })),
    ...when(Option10.fromUndefinedOr(cloudflare.asn), (found2) => ({ asn: found2 })),
    ...when(Option10.liftPredicate(colo, (text) => /^[A-Z]{3,4}$/.test(text)), (found2) => ({ colo: found2 })),
    ...when(Option10.filter(Option10.fromUndefinedOr(cloudflare.clientTcpRtt), (ms) => ms > 0), (found2) => ({ rtt_ms: found2 }))
  };
};
var cf_of = (request) => Predicate8.hasProperty(request.source, "cf") ? Option10.getOrElse(decode_cf(request.source.cf), () => ({})) : {};
var cf_unread = (request, read) => {
  const cf = Predicate8.hasProperty(request.source, "cf") ? request.source.cf : void 0;
  return Arr9.filter(
    CF_FIELDS,
    (field) => Predicate8.hasProperty(cf, field) && Predicate8.isNotNullish(cf[field]) && Predicate8.isUndefined(read[field])
  );
};
var door = Effect8.map(
  ReplayGate,
  (gate) => ReplayDoor.of(
    Effect8.fn("replay.door.check")(function* (endpoint) {
      const request = yield* HttpServerRequest2.HttpServerRequest;
      if (Option10.contains(choice_of(request, gate.cookie), "off")) return HttpServerResponse2.empty({ status: 204 });
      const head_chars = Str.length(request.headers[HEAD_HEADER] ?? "");
      if (head_chars > MAX_HEAD_CHARS) {
        const sizes = { "replay.head_chars": head_chars, "replay.most": MAX_HEAD_CHARS };
        return yield* refused(ReplayRefused.make({ reason: "head" }), "head_heavy", sizes);
      }
      const said = said_weight(request);
      if (Option10.isSome(said) && said.value > MAX_CHUNK_BYTES)
        return yield* refused(ReplayTooLarge.make(), "said_heavy", weighed(said.value, MAX_CHUNK_BYTES));
      const as_bytes = request.headers["content-type"] === BYTES ? request : request.modify({ headers: { ...request.headers, "content-type": BYTES } });
      return yield* endpoint.pipe(
        Effect8.provideService(HttpServerRequest2.HttpServerRequest, as_bytes),
        Effect8.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(MAX_CHUNK_BYTES))
      );
    })
  )
);
var ReplayDoorLive = Layer7.effect(ReplayDoor, door);
var gzipped = Effect8.fnUntraced(function* (payload) {
  return yield* Effect8.catchTag(
    gzip(payload),
    "ErrorGzip",
    ({ bytes: bytes2 }) => refused(ReplayRefused.make({ reason: "unreadable" }), "not_gzipped", { "replay.bytes": bytes2 })
  );
});
var stored_head = (head, visits) => {
  const { tags, ...bare } = head;
  return Option10.fromUndefinedOr(tags).pipe(
    Option10.map(visits.stored),
    Option10.filter((kept) => !Record6.isEmptyReadonlyRecord(kept)),
    Option10.match({ onNone: () => bare, onSome: (kept) => ({ ...bare, tags: kept }) })
  );
};
var chunk_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "ingest",
  "chunk",
  Effect8.fn("replay.ingest.chunk", { kind: "server" })(function* ({ params: { id, seq }, headers, payload }) {
    const head = headers[HEAD_HEADER];
    const came = payload.byteLength;
    yield* Effect8.annotateCurrentSpan({ "replay.id": id, "replay.seq": seq, "replay.bytes": came });
    const ahead = head.started - (yield* Clock2.currentTimeMillis);
    if (ahead > AHEAD_MS)
      return yield* refused(ReplayRefused.make({ reason: "ahead" }), "started_ahead", { "replay.ahead_ms": ahead });
    if (came === 0) return yield* refused(ReplayRefused.make({ reason: "empty" }), "empty");
    if (came > MAX_CHUNK_BYTES)
      return yield* refused(ReplayTooLarge.make(), "came_heavy", weighed(came, MAX_CHUNK_BYTES));
    yield* admitted;
    const request = yield* HttpServerRequest2.HttpServerRequest;
    const agent = request.headers["user-agent"] ?? "";
    const cloudflare = cf_of(request);
    const unread = cf_unread(request, cloudflare);
    if (unread.length > 0) yield* Effect8.annotateCurrentSpan({ "replay.cf_unread": Arr9.join(unread, ",") });
    const where = where_said(cloudflare, agent);
    const name = replay_name(head.started, id);
    const body = yield* gzipped(payload);
    const replays = yield* Replays;
    const gate = yield* ReplayGate;
    if (Option10.contains(choice_of(request, gate.cookie), "probe")) {
      yield* Effect8.annotateCurrentSpan({ "replay.probe": true });
      return yield* replays.probe.put({ name, seq, body, head: { ...head, chunks: seq + 1, ...where } }).pipe(Effect8.catchTag("ErrorReplays", unavailable));
    }
    const visits = yield* ReplayVisits;
    const chunk = { id, name, seq, head, where, agent, bytes: body.byteLength };
    const verdict = yield* visits.coming(chunk);
    if (verdict === "over") return yield* refused(ReplayOver.make(), "visit_over");
    yield* replays.put({ name, seq, body, head: { ...stored_head(head, visits), chunks: seq + 1, ...where } }).pipe(Effect8.catchTag("ErrorReplays", unavailable));
    yield* visits.kept(chunk);
    if (seq === 0) {
      yield* Effect8.logDebug("replay visit begun").pipe(Effect8.annotateLogs({ "replay.name": name }));
      const events = yield* ReplayEvents;
      yield* events.begun({ name, head, where });
    }
  })
);
var forget_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "ingest",
  "forget",
  Effect8.fn("replay.ingest.forget", { kind: "server" })(function* ({ params: { id }, query }) {
    yield* Effect8.annotateCurrentSpan({ "replay.id": id });
    yield* admitted;
    const replays = yield* Replays;
    const name = replay_name(query.started, id);
    yield* replays.forget(name).pipe(Effect8.catchTag("ErrorReplays", unavailable));
    const visits = yield* ReplayVisits;
    yield* visits.forgotten({ id, name });
  })
);
var probe_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "ingest",
  "probe",
  Effect8.fn("replay.ingest.probe", { kind: "server" })(function* ({ params: { id }, query }) {
    yield* Effect8.annotateCurrentSpan({ "replay.id": id });
    yield* admitted;
    const replays = yield* Replays;
    const taken = yield* replays.probe.take(replay_name(query.started, id)).pipe(Effect8.catchTag("ErrorReplays", missing));
    yield* Effect8.annotateCurrentSpan({ "replay.chunks": taken.chunks.length });
    return { replay: taken.replay, chunks: Arr9.map(taken.chunks, (chunk) => base64_of(new Uint8Array(chunk))) };
  })
);
var health_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "ingest",
  "health",
  Effect8.fn("replay.ingest.health", { kind: "server" })(function* () {
    yield* admitted;
    const since = (yield* Clock2.currentTimeMillis) - HEALTH_MS;
    const replays = yield* Replays;
    const undrawn = yield* replays.undrawn(since).pipe(Effect8.catchTag("ErrorReplays", unavailable));
    yield* Effect8.annotateCurrentSpan({ "replay.undrawn": undrawn });
    return { undrawn, since };
  })
);
var drawn_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "watch",
  "drawn",
  Effect8.fn("replay.watch.drawn", { kind: "server" })(function* ({ params, payload }) {
    yield* Effect8.annotateCurrentSpan({ "replay.player": payload.player, "replay.problem": payload.problem });
    const replays = yield* Replays;
    yield* replays.drawn(params.name, payload).pipe(Effect8.catchTag("ErrorReplays", missing));
    yield* Effect8.logWarning("replay undrawn").pipe(
      Effect8.annotateLogs({ "replay.player": payload.player, "replay.problem": payload.problem })
    );
  })
);
var list_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "watch",
  "list",
  Effect8.fn("replay.watch.list", { kind: "server" })(function* ({ query }) {
    const replays = yield* Replays;
    return yield* replays.list(query.cursor ?? null, void 0, story_filter_of(query.story)).pipe(Effect8.catchTag("ErrorReplays", unavailable));
  })
);
var open_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "watch",
  "open",
  Effect8.fn("replay.watch.open", { kind: "server" })(function* ({ params }) {
    const replays = yield* Replays;
    return yield* replays.open(params.name).pipe(Effect8.catchTag("ErrorReplays", missing));
  })
);
var watch_chunk_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "watch",
  "chunk",
  Effect8.fn("replay.watch.chunk", { kind: "server" })(function* ({ params }) {
    const replays = yield* Replays;
    const bytes2 = yield* replays.chunk(params.name, params.seq).pipe(Effect8.catchTag("ErrorReplays", missing));
    return chunk_answer(bytes2);
  })
);
var watch_forget_endpoint = HttpApiBuilder.endpoint(
  ReplayApi,
  "watch",
  "forget",
  Effect8.fn("replay.watch.forget", { kind: "server" })(function* ({ params }) {
    const replays = yield* Replays;
    yield* replays.forget(params.name).pipe(Effect8.catchTag("ErrorReplays", missing));
    return { forgotten: true };
  })
);
var probe_route = as_route(probe_endpoint);
var health_route = as_route(health_endpoint);
var drawn_route = as_route(drawn_endpoint);
var chunk_route = as_route(chunk_endpoint).pipe(Effect8.provideServiceEffect(ReplayDoor, door));
var forget_route = as_route(forget_endpoint);
var list_route = as_route(list_endpoint);
var open_route = as_route(open_endpoint);
var watch_chunk_route = as_route(watch_chunk_endpoint);
var watch_forget_route = as_route(watch_forget_endpoint);
var watched_behind = Layer7.succeed(
  ReplayWatcher,
  ReplayWatcher.of((endpoint) => endpoint)
);

// src/handler/index.ts
var ErrorAsked = class extends Schema10.TaggedError()("ErrorAsked", {
  question: Schema10.Literals(["watch", "admits"]),
  cause: Schema10.Defect()
}) {
};
var asked = Effect9.fn("replay.handler.ask")(
  function* (question, ask) {
    const failed = (cause) => ErrorAsked.make({ question, cause });
    const answer = yield* Effect9.try({
      try: () => {
        const said = ask();
        return Predicate9.isPromiseLike(said) ? Effect9.tryPromise({ try: () => said, catch: failed }) : Effect9.succeed(said);
      },
      catch: failed
    });
    return yield* answer;
  },
  Effect9.catchTag(
    "ErrorAsked",
    (error) => Effect9.logWarning(`replay: the product's ${error.question} failed, so it is a no`, error.cause).pipe(
      Effect9.as(false)
    )
  )
);
var web_request = (request) => request.source instanceof Request ? request.source : new Request(new URL(request.url, "http://localhost"), { headers: request.headers });
var watcher = (watch) => Layer8.succeed(
  ReplayWatcher,
  ReplayWatcher.of(
    Effect9.fn("replay.watcher.check")(function* (endpoint) {
      const request = yield* HttpServerRequest3.HttpServerRequest;
      const allowed = yield* Option11.match(Option11.fromUndefinedOr(watch), {
        onNone: () => Effect9.succeed(false),
        onSome: (ask) => asked("watch", () => ask(web_request(request)))
      });
      if (!allowed) return yield* refused(ReplayForbidden.make(), "not_let_in");
      return yield* endpoint;
    })
  )
);
var routes = (options) => {
  const base = options.endpoint ?? DEFAULT_ENDPOINT;
  const gate = ReplayGate.layer({
    cookie: options.cookie ?? DEFAULT_COOKIE,
    ...Option11.match(Option11.fromUndefinedOr(options.admits), {
      onNone: () => ({}),
      onSome: (admits) => ({ admits: (address) => asked("admits", () => admits(address)) })
    })
  });
  const seams = Layer8.mergeAll(Replays.layer, ReplayDoorLive).pipe(
    Layer8.provideMerge(Layer8.mergeAll(ReplayStorage.layer(options.bucket), gate)),
    Layer8.merge(watcher(options.watch))
  );
  const served2 = HttpRouter2.addAll(
    Effect9.all(
      [
        mounted("POST", `${base}/replay/:id/forget`, forget_endpoint),
        mounted("POST", `${base}/replay/:id/:seq([0-9]+)`, chunk_endpoint),
        mounted("GET", `${base}/admin/replays`, list_endpoint),
        mounted("GET", `${base}/admin/replays/:name`, open_endpoint),
        mounted("GET", `${base}/admin/replays/:name/:seq([0-9]+)`, watch_chunk_endpoint),
        mounted("POST", `${base}/admin/replays/:name/drawn`, drawn_endpoint),
        mounted("POST", `${base}/admin/replays/:name/forget`, watch_forget_endpoint)
      ],
      { concurrency: 1 }
    )
  );
  return over_seams(served2, seams);
};
var is_replay_path = (path, base = DEFAULT_ENDPOINT) => path.startsWith(`${base}/replay/`) || path === `${base}/admin/replays` || path.startsWith(`${base}/admin/replays/`);
var served = Effect9.fn("replay.handler.fetch", { kind: "server" })(function* (app, request) {
  yield* Effect9.annotateCurrentSpan({ "http.method": request.method });
  const context2 = yield* Effect9.context();
  return yield* Effect9.promise(() => app.handler(request, context2));
});
var handler = (options) => {
  const base = options.endpoint ?? DEFAULT_ENDPOINT;
  const app = HttpRouter2.toWebHandler(routes(options), { disableLogger: true });
  return (request) => (
    // effect-allow(no-run): the fetch handler is the edge the platform calls in at, one run a request; the router's layer is built once
    Effect9.runPromise(is_replay_path(new URL(request.url).pathname, base) ? served(app, request) : Effect9.undefined)
  );
};

export {
  ErrorBucket,
  BucketMeta,
  ReplayObjects,
  LIST_MOST,
  AT_ONCE,
  page_of,
  bucket_of_layer,
  memory_bucket,
  ErrorAsked,
  asked,
  routes,
  is_replay_path,
  handler
};
