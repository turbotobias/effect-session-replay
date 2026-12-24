// Built from src/ by scripts/build.mjs: edit the TypeScript, never this.

// src/handler/index.ts
import * as Effect10 from "effect/Effect";
import * as Layer8 from "effect/Layer";
import * as Option15 from "effect/Option";
import * as Predicate13 from "effect/Predicate";
import * as Schema15 from "effect/Schema";
import { HttpRouter as HttpRouter2, HttpServerRequest as HttpServerRequest3 } from "effect/http";

// src/api/index.ts
import * as Schema4 from "effect/Schema";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware, HttpApiSchema } from "effect/http-api";

// src/domain/shape.ts
import * as Arr from "effect/Array";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as Predicate6 from "effect/Predicate";
import * as Record from "effect/Record";
import * as Schema2 from "effect/Schema";
import * as Str from "effect/String";

// src/domain/canvas.ts
import * as Predicate from "effect/Predicate";
var CANVAS_CODECS = ["vp09.00.40.08", "vp8", "avc1.42E028"];
var COLOUR_MATRIX = ["rgb", "bt709", "bt470bg", "smpte170m"];
var COLOUR_PRIMARIES = ["bt709", "bt470bg", "smpte170m"];
var COLOUR_TRANSFER = ["bt709", "smpte170m", "iec61966-2-1"];

// src/domain/drawn.ts
import * as Predicate2 from "effect/Predicate";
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
import * as Predicate4 from "effect/Predicate";

// src/domain/mask.ts
import * as Predicate3 from "effect/Predicate";
var EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+/g;
var EMAIL_FROM_START = new RegExp(`(^|[\\s@<>()])(${EMAIL.source})`, "g");
var PHONE = /\+?\d[\d\s().-]{7,}\d/g;
var PHONE_DIGITS = 9;
var stars = (text) => text.replace(/\S+/g, (run) => "*".repeat(run.length));
var contacts_masked = (text) => {
  const said2 = text.includes("@") ? text.replace(EMAIL_FROM_START, (_, before, email) => `${before}${stars(email)}`) : text;
  return said2.length < PHONE_DIGITS ? said2 : said2.replace(PHONE, (run) => run.replace(/\D/g, "").length >= PHONE_DIGITS ? stars(run) : run);
};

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
  load: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: LOAD_MOST })),
  when: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).pipe(Schema.Array, Schema.check(Schema.isMaxLength(STEPS_KEPT)), Schema.optionalKey)
});

// src/domain/plain.ts
import * as Predicate5 from "effect/Predicate";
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
var TAG_NAME = /^[a-z][a-z0-9_]{0,23}$/;
var TAG_KEPT = 120;
var TAGS_MOST = 8;
var clip = (value, most) => {
  const cut = value.slice(0, most);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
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
   * The format the chunks are in — Effect UI's message log, or rrweb's events —
   * and the build that recorded them, which the player compares with its own. A
   * head without them is an older recorder's: rrweb too.
   */
  format: Schema2.optionalKey(ReplayFormat),
  build: Schema2.optionalKey(Schema2.String.check(Schema2.isMaxLength(BUILD_KEPT))),
  /**
   * The product's own words for whose visit it is (`ReplayTags`): at
   * most eight, each a short name and a value. The Worker tells them to the
   * product's `ReplayVisits`, and keeps on the head only those it says to.
   */
  tags: Schema2.optionalKey(Tags),
  /**
   * What the visit's story says so far (`effect-session-replay/story`): its errors, requests failed
   * and slow, rage and dead taps, its slowest load and the product's steps reached. What a list
   * filters by.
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
   * network (`robot_network`). An older head has none of these, nor of the
   * keys below.
   */
  os: Schema2.optionalKey(Schema2.String),
  city: Schema2.optionalKey(Schema2.String),
  bot: Schema2.optionalKey(Schema2.Boolean),
  /**
   * More of what Cloudflare reads off the address, each only when it said it:
   * the region (*California*, *Bangkok*), the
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
var replay_name = (started, id) => `${String(END - Num.clamp(Math.trunc(started), { minimum: 0, maximum: END })).padStart(13, "0")}-${id}`;
var decode_id = Schema2.decodeUnknownOption(ReplayId);
var decode_seq = Schema2.decodeUnknownOption(ChunkSeq);
var id_of_name = (name) => Option.fromNullishOr(REPLAY_NAME.exec(name)?.[2]).pipe(Option.flatMap(decode_id), Option.getOrNull);
var head_key = (name) => `heads/${name}`;
var HEADS = "heads/";
var chunks_prefix = (id) => `chunks/${id}/`;
var chunk_key = (id, seq) => `${chunks_prefix(id)}${String(seq).padStart(5, "0")}`;
var seq_of_key = (key) => Option.fromNullishOr(/\/(\d{5})$/.exec(key)?.[1]).pipe(Option.map(Number), Option.flatMap(decode_seq), Option.getOrNull);
var named = (signs, agent) => Arr.findFirst(signs, ([sign]) => sign.test(agent)).pipe(
  Option.match({ onNone: () => "Other", onSome: ([, name]) => name })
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
  type: Schema2.Finite,
  timestamp: Schema2.Finite,
  data: Schema2.optionalKey(Schema2.Unknown),
  /** Set by rrweb's own player as it plays, never recorded. */
  delay: Schema2.optionalKey(Schema2.Finite)
});
var DomEventsJson = DomEvent.pipe(Schema2.Array, Schema2.fromJsonString);
var DomAttribute = Schema2.Union([Schema2.String, Schema2.Finite, Schema2.Boolean, Schema2.Null]);
var DomChildren = Schema2.Array(Schema2.suspend(() => DomNode));
var DomNode = Schema2.Union([
  Schema2.Struct({
    type: Schema2.Literal(0),
    id: Schema2.Finite,
    childNodes: DomChildren,
    compatMode: Schema2.optionalKey(Schema2.String)
  }),
  Schema2.Struct({
    type: Schema2.Literal(1),
    id: Schema2.Finite,
    name: Schema2.String,
    publicId: Schema2.String,
    systemId: Schema2.String
  }),
  Schema2.Struct({
    type: Schema2.Literal(2),
    id: Schema2.Finite,
    tagName: Schema2.String,
    attributes: Schema2.Record(Schema2.String, DomAttribute),
    childNodes: DomChildren,
    isSVG: Schema2.optionalKey(Schema2.Literal(true)),
    needBlock: Schema2.optionalKey(Schema2.Boolean)
  }),
  Schema2.Struct({
    type: Schema2.Literal(3),
    id: Schema2.Finite,
    textContent: Schema2.String,
    isStyle: Schema2.optionalKey(Schema2.Literal(true))
  }),
  Schema2.Struct({ type: Schema2.Literals([4, 5]), id: Schema2.Finite, textContent: Schema2.String })
]);
var DomOffset = Schema2.Struct({ left: Schema2.Finite, top: Schema2.Finite });
var CanvasColours = Schema2.Struct({
  matrix: Schema2.Literals(COLOUR_MATRIX),
  primaries: Schema2.Literals(COLOUR_PRIMARIES),
  transfer: Schema2.Literals(COLOUR_TRANSFER),
  fullRange: Schema2.Boolean
});
var CanvasKey = Schema2.Struct({
  codec: Schema2.Literals(CANVAS_CODECS),
  width: Schema2.Int,
  height: Schema2.Int,
  alpha: Schema2.optionalKey(Schema2.Literal(true)),
  colours: Schema2.optionalKey(CanvasColours)
});
var CanvasFrame = Schema2.Struct({
  n: Schema2.Int,
  bytes: Schema2.String,
  key: Schema2.optionalKey(CanvasKey)
});
var DomWords = Schema2.Struct({ hidden: Schema2.String });
var DrawnReport = Schema2.Struct({ player: Schema2.String, problem: Schema2.Literals(REPLAY_PROBLEMS) });
var DrawnDocument = Schema2.Struct({
  documentElement: Schema2.Unknown,
  body: Schema2.NullOr(Schema2.Struct({ childElementCount: Count2 }))
});
var TagsSaid = Schema2.Record(Schema2.String, Schema2.Unknown);

// src/sources/shape.ts
import * as Schema3 from "effect/Schema";
var CHANNELS = ["ads", "search", "social", "ai", "messaging", "email", "site", "direct"];
var Channel = Schema3.Literals(CHANNELS);
var NamedChannel = Schema3.Literals(["ads", "search", "social", "ai", "messaging", "email", "site"]);
var NAME_MOST = 100;
var Source = Schema3.Union([
  Schema3.Struct({ channel: Schema3.Literal("direct") }),
  Schema3.Struct({ channel: NamedChannel, name: Schema3.String.check(Schema3.isMinLength(1), Schema3.isMaxLength(NAME_MOST)) })
]);
var SIGNALS = ["stayed", "left", "deep", "problem", "vain", "step", "goal"];
var Signal = Schema3.Literals(SIGNALS);
var Came = Schema3.Struct({
  /** The page or only the host it came from; empty for none. */
  referrer: Schema3.optionalKey(Schema3.String),
  /** The landing link's `utm_*` tags. */
  utm: Schema3.optionalKey(Schema3.Struct({ source: Schema3.optionalKey(Schema3.String), medium: Schema3.optionalKey(Schema3.String) })),
  /** The name of the ad click's id the link carried (`gclid`), never its value. */
  ad: Schema3.optionalKey(Schema3.String),
  /** The app whose own browser opened the page (`LinkedIn`), for a product that keeps it: such an app often says no referrer. */
  app: Schema3.optionalKey(Schema3.String)
});
var Went = Schema3.Struct({
  /** How long it ran. */
  ms: Schema3.Finite,
  /** The pages it opened, counted. */
  opened: Schema3.Finite,
  /** How far down a page it got, at most, in %: the marks format's own. */
  depth: Schema3.optionalKey(Schema3.Finite),
  /** Its story's summary: none for a visit recorded without one. */
  story: Schema3.optionalKey(StorySummary)
});
var Visit = Schema3.Struct({
  ...Came.fields,
  ...Went.fields,
  /** From a known robot's network: counted apart, never among people. */
  bot: Schema3.optionalKey(Schema3.Boolean)
});
var Count3 = Schema3.Int.check(Schema3.isGreaterThanOrEqualTo(0));
var Tally = Schema3.Struct({
  visits: Count3,
  /** Those with a story: what `problem`, `vain`, `step` and `goal` are counted among. */
  told: Count3,
  signals: Schema3.Struct({
    stayed: Count3,
    left: Count3,
    deep: Count3,
    problem: Count3,
    vain: Count3,
    step: Count3,
    goal: Count3
  })
});
var ChannelTally = Schema3.Struct({ channel: Channel, ...Tally.fields });
var SourceTally = Schema3.Struct({ source: Source, ...Tally.fields });
var StepTally = Schema3.Struct({ name: Schema3.String, visits: Count3 });
var SourcesTable = Schema3.Struct({
  /** Every visit counted. */
  all: Tally,
  channels: Schema3.Array(ChannelTally),
  /** The sources with the most visits, `SOURCES_KEPT` of them. */
  sources: Schema3.Array(SourceTally),
  /** What the sources past those hold: how many sources, and their visits. */
  rest: Schema3.Struct({ sources: Count3, visits: Count3 }),
  steps: Schema3.Array(StepTally),
  /** The visits left out of every count: a known robot's network. */
  robots: Count3
});
var Device = Schema3.Literals(["phone", "tablet", "desktop"]);
var SourcesAnswer = Schema3.Struct({
  ...SourcesTable.fields,
  covers: Schema3.Struct({
    /** The heads read for it, those on other devices with them. */
    read: Count3,
    /** Whether those were all there are of the time asked for; when not, they are the newest. */
    whole: Schema3.Boolean,
    /** When the oldest read began, ms since 1970: none when there was none. */
    since: Schema3.NullOr(Schema3.Finite)
  })
});

// src/api/index.ts
var ReplayRefused = class extends Schema4.TaggedError()(
  "ReplayRefused",
  { reason: Schema4.Literals(["head", "ahead", "empty", "unreadable"]) },
  { httpApiStatus: 400 }
) {
};
var ReplayTooLarge = class extends Schema4.TaggedError()(
  "ReplayTooLarge",
  {},
  { httpApiStatus: 413 }
) {
};
var ReplayTooMany = class extends Schema4.TaggedError()(
  "ReplayTooMany",
  {},
  { httpApiStatus: 429 }
) {
};
var ReplayOver = class extends Schema4.TaggedError()(
  "ReplayOver",
  {},
  { httpApiStatus: 410 }
) {
};
var ReplayNotFound = class extends Schema4.TaggedError()(
  "ReplayNotFound",
  {},
  { httpApiStatus: 404 }
) {
};
var ReplayUnavailable = class extends Schema4.TaggedError()(
  "ReplayUnavailable",
  {},
  { httpApiStatus: 502 }
) {
};
var ReplayForbidden = class extends Schema4.TaggedError()(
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
var IdParam = Schema4.String.check(Schema4.isPattern(REPLAY_ID));
var SeqParam = Schema4.Int.check(Schema4.isBetween({ minimum: 0, maximum: MAX_SEQ }));
var NameParam = Schema4.String.check(Schema4.isPattern(REPLAY_NAME));
var HeadInHeader = Schema4.fromJsonString(ReplayHead);
var ChunkBytes = Schema4.Uint8Array.pipe(
  HttpApiSchema.asUint8Array({ contentType: "application/octet-stream" })
);
var DrawnReport2 = Schema4.Struct({
  player: Schema4.String.check(Schema4.isPattern(PLAYER_NAME)),
  problem: Schema4.Literals(REPLAY_PROBLEMS)
});
var ProbeTaken = Schema4.Struct({
  replay: Replay,
  chunks: Schema4.Array(Schema4.String.check(Schema4.isBase64()))
});
var FromParam = Schema4.String.check(
  Schema4.isPattern(/^(?:(?:ads|search|social|ai|messaging|email|site)(?::\s*\S.*)?|direct)$/),
  Schema4.isMaxLength(NAME_MOST + 20)
);
var DaysParam = Schema4.Int.check(Schema4.isBetween({ minimum: 1, maximum: 366 }));
var ReplayHealth = Schema4.Struct({ undrawn: Schema4.Int, since: Schema4.Int });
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
    query: { started: Schema4.Int },
    success: HttpApiSchema.NoContent,
    error: [ReplayTooMany, ReplayUnavailable]
  }),
  // The nightly probe reads its own visit back, once: only ever one a `probe` browser sent.
  HttpApiEndpoint.post("probe", "/replay/:id/probe", {
    params: { id: IdParam },
    query: { started: Schema4.Int },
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
    // `from`, `device`, `days`: only those of a source, on a device, of the last days, as a table counted them.
    query: {
      cursor: Schema4.optional(Schema4.String),
      story: Schema4.optional(Schema4.String.check(Schema4.isMaxLength(60))),
      from: Schema4.optional(FromParam),
      device: Schema4.optional(Device),
      days: Schema4.optional(DaysParam)
    },
    success: ReplayList,
    error: ReplayUnavailable
  }),
  // Where visits come from and how they went (`../sources`). `goal`: the steps that are the product's goal, by commas.
  HttpApiEndpoint.get("sources", "/replays/sources", {
    query: {
      days: Schema4.optional(DaysParam),
      device: Schema4.optional(Device),
      goal: Schema4.optional(Schema4.String.check(Schema4.isMaxLength(500)))
    },
    success: SourcesAnswer,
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
    success: Schema4.Struct({ forgotten: Schema4.Boolean }),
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

// src/funnel/serve.ts
import * as Arr16 from "effect/Array";
import * as Clock3 from "effect/Clock";
import * as Effect8 from "effect/Effect";
import * as Option13 from "effect/Option";
import { HttpApiBuilder } from "effect/http-api";

// src/server/bucket.ts
import * as Arr2 from "effect/Array";
import * as Context2 from "effect/Context";
import * as Effect2 from "effect/Effect";
import * as Layer2 from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Option2 from "effect/Option";
import * as Order from "effect/Order";
import * as Predicate7 from "effect/Predicate";
import * as Schema5 from "effect/Schema";
import * as Stream from "effect/Stream";

// src/seams/index.ts
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

// src/seams/defaults.ts
var DEFAULT_ENDPOINT = "/api";
var DEFAULT_COOKIE = "replay";
var DOM_MASK = {
  personal: "[data-replay-mask]",
  blocked: "[data-replay-block]",
  cut: (json) => json
};
var OWN_VISIT = { now: () => ({ _tag: "Own" }), heard: () => () => {
} };

// src/seams/index.ts
var ReplayGate = class _ReplayGate extends Context.Service()("effect-session-replay/ReplayGate") {
  /** A gate by its cookie; every address admitted unless `admits` says otherwise (the browser never asks). */
  static make = (gate) => _ReplayGate.of({ cookie: gate.cookie, admits: gate.admits ?? (() => Effect.succeed(true)) });
  static layer = (gate) => Layer.succeed(_ReplayGate, _ReplayGate.make(gate));
};
var ReplayIdentity = Context.Reference(
  "effect-session-replay/ReplayIdentity",
  { defaultValue: () => ({ told: () => {
  } }) }
);
var ReplayStorage = class _ReplayStorage extends Context.Service()(
  "effect-session-replay/ReplayStorage"
) {
  static layer = (bucket) => Layer.succeed(_ReplayStorage, bucket);
};
var ReplayTransport = class _ReplayTransport extends Context.Service()("effect-session-replay/ReplayTransport") {
  static layer = (base) => Layer.succeed(_ReplayTransport, { base });
};
var ReplayPages = class _ReplayPages extends Context.Service()("effect-session-replay/ReplayPages") {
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
var ReplayWords = Context.Reference("effect-session-replay/ReplayWords", {
  defaultValue: () => WORDS_EN
});
var ReplayEvents = Context.Reference("effect-session-replay/ReplayEvents", { defaultValue: () => ({ begun: () => Effect.void }) });
var ReplayShare = Context.Reference("effect-session-replay/ReplayShare", {
  defaultValue: () => OWN_VISIT
});
var ReplayMask = Context.Reference("effect-session-replay/ReplayMask", {
  defaultValue: () => DOM_MASK
});
var ReplayTags = Context.Reference(
  "effect-session-replay/ReplayTags",
  { defaultValue: () => ({ now: () => ({}) }) }
);
var ReplayVisits = Context.Reference("effect-session-replay/ReplayVisits", {
  defaultValue: () => replay_visits({})
});
var replay_visits = (given) => ({
  coming: given.coming ?? (() => Effect.succeed("keep")),
  kept: given.kept ?? (() => Effect.void),
  stored: given.stored ?? ((tags) => tags),
  forgotten: given.forgotten ?? (() => Effect.void)
});

// src/server/bucket.ts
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
var ReplayObjects = class _ReplayObjects extends Context2.Service()(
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
var called = (call, key, attempt, attributes = {}) => Effect2.tryPromise({ try: attempt, catch: (cause) => ErrorBucket.make({ call, key, cause }) }).pipe(
  Effect2.withSpan(`replay.bucket.${call}`, { kind: "client", attributes: { "replay.key": key, ...attributes } })
);
var r2_listing = (listing) => ({
  prefix: listing.prefix,
  ...Option2.match(Option2.fromUndefinedOr(listing.limit), { onNone: () => ({}), onSome: (limit) => ({ limit }) }),
  ...Option2.match(Option2.fromUndefinedOr(listing.cursor), { onNone: () => ({}), onSome: (cursor) => ({ cursor }) }),
  ...Option2.match(Option2.fromUndefinedOr(listing.include), {
    onNone: () => ({}),
    onSome: (include) => ({ include: [...include] })
  })
});
function objects_of(bucket) {
  return {
    put: (key, body, meta) => Effect2.asVoid(
      called(
        "put",
        key,
        () => bucket.put(key, body, Predicate7.isUndefined(meta) ? void 0 : { customMetadata: { ...meta } })
      )
    ),
    get: (key) => called("get", key, () => bucket.get(key)).pipe(
      Effect2.flatMap(
        (found2) => Option2.match(Option2.fromNullishOr(found2), {
          onNone: () => Effect2.succeedNone,
          onSome: (object) => Effect2.asSome(called("read", key, () => object.arrayBuffer()))
        })
      )
    ),
    list: (listing) => called("list", listing.prefix, () => bucket.list(r2_listing(listing))),
    // No key asks nothing of the bucket.
    delete: (keys3) => Arr2.isReadonlyArrayNonEmpty(keys3) ? called("delete", keys3[0], () => bucket.delete([...keys3]), { "replay.keys": keys3.length }) : Effect2.void
  };
}
var objects_under = (objects, prefix) => ({
  put: (key, body, meta) => objects.put(prefix + key, body, meta),
  get: (key) => objects.get(prefix + key),
  delete: (keys3) => objects.delete(Arr2.map(keys3, (key) => prefix + key)),
  list: (listing) => Effect2.map(objects.list({ ...listing, prefix: prefix + listing.prefix }), (page) => ({
    ...page,
    objects: Arr2.map(page.objects, (object) => ({ ...object, key: object.key.slice(prefix.length) }))
  }))
});
var next_of = (page) => page.truncated ? Option2.fromUndefinedOr(page.cursor) : Option2.none();
var listed = (objects, listing) => Stream.paginate(
  Option2.none(),
  (at) => objects.list({ ...listing, ...Option2.match(at, { onNone: () => ({}), onSome: (cursor) => ({ cursor }) }) }).pipe(Effect2.map((page) => [page.objects, Option2.map(next_of(page), Option2.some)]))
);
var keys_under = (objects, prefix) => listed(objects, { prefix }).pipe(
  Stream.map((object) => object.key),
  Stream.runCollect
);
var DELETE_MOST = 1e3;
var LIST_MOST = 1e3;
var AT_ONCE = 6;
var delete_all = Effect2.fn("replay.bucket.delete_all")(function* (objects, keys3) {
  yield* Effect2.annotateCurrentSpan({ "replay.keys": keys3.length });
  yield* Effect2.forEach(Arr2.chunksOf(keys3, DELETE_MOST), (some9) => objects.delete(some9), {
    concurrency: AT_ONCE,
    discard: true
  });
});
var decode_offset = Schema5.decodeEffect(
  Schema5.FiniteFromString.check(Schema5.isInt(), Schema5.isGreaterThanOrEqualTo(0))
);
var page_of = Effect2.fnUntraced(function* (keys3, listing, most) {
  const from = yield* Option2.match(Option2.fromUndefinedOr(listing.cursor), {
    onNone: () => Effect2.succeed(0),
    onSome: (cursor) => Effect2.mapError(decode_offset(cursor), (cause) => ErrorBucket.make({ call: "list", key: listing.prefix, cause }))
  });
  const under = Arr2.sort(
    Arr2.filter(keys3, (key) => key.startsWith(listing.prefix)),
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
      Effect2.map(
        Option2.match({
          onNone: () => null,
          onSome: (bytes2) => ({ arrayBuffer: () => run(() => Effect2.succeed(bytes2)) })
        })
      )
    )
  ),
  list: (options) => run((objects) => objects.list(options)),
  delete: (keys3) => run((objects) => objects.delete(Predicate7.isString(keys3) ? [keys3] : keys3))
});
var bucket_of_layer = (layer) => {
  const runtime = ManagedRuntime.make(layer);
  return bucket_over((use) => runtime.runPromise(ReplayObjects.use(use)));
};

// src/server/door.ts
import * as Arr3 from "effect/Array";
import * as Effect3 from "effect/Effect";
import * as Layer3 from "effect/Layer";
import * as Option3 from "effect/Option";
import * as Predicate8 from "effect/Predicate";
import * as Schema6 from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";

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
var choice_of = (request, cookie) => Option3.fromNullOr(choice_in(request.headers["cookie"] ?? "", cookie));
var said_weight = (request) => Option3.fromUndefinedOr(request.headers["content-length"]).pipe(Option3.map(Number), Option3.filter(Number.isFinite));
var turned_away = Effect3.fnUntraced(function* (answer, why, sizes = {}) {
  const said2 = { "replay.refused": answer, "replay.why": why, ...sizes };
  yield* Effect3.annotateCurrentSpan(said2);
  yield* Effect3.logDebug("replay request refused").pipe(Effect3.annotateLogs(said2));
});
var refused = Effect3.fnUntraced(function* (error, why, sizes) {
  yield* turned_away(error._tag, why, sizes);
  return yield* Effect3.fail(error);
});
var issues_of = SchemaIssue.makeFormatterStandardSchemaV1();
var fields_of = (error) => Arr3.join(
  new Set(Arr3.map(issues_of(error.issue).issues, ({ path }) => Arr3.join(Arr3.map((path ?? []).slice(0, 2), String), "."))),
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
var ErrorGzip = class extends Schema6.TaggedError()("ErrorGzip", {
  bytes: Schema6.Int,
  cause: Schema6.Defect()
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
var is_undecoded = (defect) => Predicate8.isTagged(defect, "HttpApiSchemaError");
var is_unread = (defect) => Predicate8.isTagged(defect, "HttpServerError");
var undecoded = (defect) => {
  if (is_undecoded(defect))
    return turned_away(defect.name, "undecoded", { "replay.part": defect.kind, "replay.fields": fields_of(defect.cause) });
  if (is_unread(defect) && defect.reason._tag === "RequestParseError")
    return turned_away(defect.reason._tag, defect.reason.reason === "BodyTooLarge" ? "came_heavy" : "undecoded");
  return Effect3.void;
};
var mounted = (method, path, endpoint) => endpoint.pipe(Effect3.map((answer) => HttpRouter.route(method, path, Effect3.tapDefect(answer, undecoded))));
var over_seams = (routes2, seams) => routes2.pipe(HttpRouter.provideRequest(seams), Layer3.provide([seams, HttpServer.layerServices]));

// src/server/store.ts
import * as Arr13 from "effect/Array";
import * as Context3 from "effect/Context";
import * as Effect7 from "effect/Effect";
import * as Layer6 from "effect/Layer";
import * as Num3 from "effect/Number";
import * as Option11 from "effect/Option";
import * as Schema11 from "effect/Schema";
import * as Stream4 from "effect/Stream";

// src/story/model.ts
import * as Arr4 from "effect/Array";
import * as Option4 from "effect/Option";
import * as Order2 from "effect/Order";
import * as Record4 from "effect/Record";
import * as Str2 from "effect/String";

// src/say/index.ts
import * as Predicate9 from "effect/Predicate";
var STEP_NAME = /^[a-z][a-z0-9-]{0,39}$/;

// src/story/model.ts
var PLAIN = {
  problem: { _tag: "Problem" },
  error: { _tag: "Error" },
  failed: { _tag: "Failed" },
  slow: { _tag: "Slow" },
  rage: { _tag: "Rage" },
  dead: { _tag: "Dead" }
};
var story_filter_of = (said2) => Option4.fromNullishOr(said2).pipe(
  Option4.flatMap((word) => Option4.orElse(Record4.get(PLAIN, word), () => step_filter(word))),
  Option4.getOrUndefined
);
var step_filter = (word) => {
  const [way, step = "", ...rest] = Str2.split(word, ":");
  if (rest.length > 0 || !STEP_NAME.test(step)) return Option4.none();
  return way === "reached" ? Option4.some({ _tag: "Reached", step }) : way === "left" ? Option4.some({ _tag: "LeftAt", step }) : Option4.none();
};
var story_filter_said = (filter19) => {
  switch (filter19._tag) {
    case "Reached":
      return `reached:${filter19.step}`;
    case "LeftAt":
      return `left:${filter19.step}`;
    case "Problem":
    case "Error":
    case "Failed":
    case "Slow":
    case "Rage":
    case "Dead":
      return Str2.toLowerCase(filter19._tag);
  }
};
var story_matches = (summary, filter19) => Option4.exists(Option4.fromUndefinedOr(summary), (said2) => summary_matches(said2, filter19));
var summary_matches = (summary, filter19) => {
  switch (filter19._tag) {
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
      return summary.steps.includes(filter19.step);
    case "LeftAt":
      return Option4.contains(Arr4.last(summary.steps), filter19.step);
  }
};
var problems_of = (summary) => Option4.match(Option4.fromUndefinedOr(summary), {
  onNone: () => 0,
  onSome: (said2) => said2.errors + said2.failed + said2.slow + said2.rage + said2.dead
});

// src/testing/bucket.ts
import * as Arr5 from "effect/Array";
import * as Effect4 from "effect/Effect";
import * as Layer4 from "effect/Layer";
import * as Option5 from "effect/Option";
import * as Predicate10 from "effect/Predicate";
import * as Record5 from "effect/Record";
import * as Schema7 from "effect/Schema";
var Kept = Schema7.Struct({
  body: Schema7.NullOr(Schema7.instanceOf(ArrayBuffer)),
  meta: Schema7.optionalKey(BucketMeta)
});
var memory_objects = (objects, page = 2) => ({
  put: (key, body, meta) => Effect4.sync(() => {
    objects[key] = Predicate10.isUndefined(meta) ? { body } : { body, meta };
  }),
  get: (key) => Effect4.sync(() => Option5.fromNullishOr(objects[key]?.body)),
  list: (listing) => Effect4.suspend(() => page_of(Record5.keys(objects), listing, Math.min(listing.limit ?? LIST_MOST, page))).pipe(
    Effect4.map(({ taken, rest }) => ({
      objects: Arr5.map(taken, (key) => ({
        key,
        customMetadata: listing.include?.includes("customMetadata") === true ? objects[key]?.meta : void 0
      })),
      ...rest
    }))
  ),
  delete: (keys3) => Effect4.sync(() => {
    Arr5.forEach(keys3, (key) => {
      delete objects[key];
    });
  })
});
var memory_bucket = (page = 2) => {
  const objects = {};
  return { ...bucket_of_layer(Layer4.succeed(ReplayObjects, memory_objects(objects, page))), objects };
};

// src/server/health.ts
import * as Arr6 from "effect/Array";
import * as Clock from "effect/Clock";
import * as Effect5 from "effect/Effect";
import * as Layer5 from "effect/Layer";
import * as Option6 from "effect/Option";
import * as Schema8 from "effect/Schema";
import * as Stream2 from "effect/Stream";
import { Base64 } from "effect/encoding";
var PROBES = "probe/";
var DRAWN = "drawn/";
var HEALTH_MS = 26 * 60 * 60 * 1e3;
var drawn_key = (visit, report) => `${DRAWN}${visit}/${report.player}/${report.problem}`;
var DrawnMeta = Schema8.Struct({ at: Schema8.FiniteFromString });
var decode_meta = Schema8.decodeUnknownOption(DrawnMeta);
var heard_at = (object) => Option6.map(decode_meta(object.customMetadata), (meta) => meta.at);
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
    Stream2.filter((object) => !Option6.exists(heard_at(object), (at) => at >= before)),
    Stream2.map((object) => object.key),
    Stream2.runCollect
  );
  yield* delete_all(objects, old);
  yield* Effect5.annotateCurrentSpan({ "replay.swept": old.length });
  return old.length;
});

// src/server/sources.ts
import * as Arr12 from "effect/Array";
import * as Clock2 from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect6 from "effect/Effect";
import * as Option10 from "effect/Option";
import * as Schema10 from "effect/Schema";
import * as Stream3 from "effect/Stream";
import * as Struct9 from "effect/Struct";

// src/sources/source.ts
import * as Arr8 from "effect/Array";
import * as Option7 from "effect/Option";
import * as Record7 from "effect/Record";
import * as Schema9 from "effect/Schema";
import * as Str4 from "effect/String";

// src/sources/known.ts
import * as Arr7 from "effect/Array";
import * as HashMap from "effect/HashMap";
import * as Record6 from "effect/Record";
import * as Str3 from "effect/String";
var KNOWN = {
  search: {
    Google: ["google.com", "images.google.com", "lens.google.com", "com.google.android.googlequicksearchbox", "gbp", "gmb"],
    Bing: ["bing.com"],
    DuckDuckGo: ["duckduckgo.com", "com.duckduckgo.mobile.android", "ddg"],
    Yahoo: ["search.yahoo.com"],
    Brave: ["search.brave.com"],
    Ecosia: ["ecosia.org"],
    Kagi: ["kagi.com"],
    Startpage: ["startpage.com"],
    Qwant: ["qwant.com"],
    Yandex: ["yandex.com", "ya.ru"],
    Baidu: ["baidu.com"],
    Naver: ["search.naver.com"],
    Sogou: ["sogou.com"],
    Seznam: ["search.seznam.cz"]
  },
  ai: {
    ChatGPT: ["chatgpt.com", "openai.com", "com.openai.chatgpt", "openai"],
    Claude: ["claude.ai", "claude.com", "com.anthropic.claude"],
    Perplexity: ["perplexity.ai", "ai.perplexity.app.android"],
    Gemini: ["gemini.google.com", "bard.google.com", "com.google.android.apps.bard"],
    Copilot: ["copilot.microsoft.com", "copilot.com", "copilot.cloud.microsoft"],
    Grok: ["grok.com", "x.ai"],
    DeepSeek: ["deepseek.com"],
    Mistral: ["chat.mistral.ai"],
    "Meta AI": ["meta.ai"],
    "You.com": ["you.com"],
    Poe: ["poe.com"],
    Kimi: ["kimi.com", "kimi.moonshot.cn"],
    Qwen: ["chat.qwen.ai"]
  },
  social: {
    LinkedIn: ["linkedin.com", "lnkd.in", "com.linkedin.android"],
    X: ["x.com", "twitter.com", "t.co", "com.twitter.android", "twitter"],
    Facebook: ["facebook.com", "fb.com", "fb.me", "com.facebook.katana", "fb"],
    Instagram: ["instagram.com", "com.instagram.android", "ig"],
    Threads: ["threads.com", "threads.net", "com.instagram.barcelona"],
    Bluesky: ["bsky.app", "bsky"],
    Mastodon: ["mastodon.social", "mastodon.online", "org.joinmastodon.android"],
    Reddit: ["reddit.com", "redd.it", "com.reddit.frontpage"],
    "Hacker News": ["news.ycombinator.com", "hackernews", "hn"],
    "Product Hunt": ["producthunt.com", "producthunt"],
    YouTube: ["youtube.com", "youtu.be", "com.google.android.youtube", "yt"],
    TikTok: ["tiktok.com"],
    Pinterest: ["pinterest.com", "pin.it"],
    Snapchat: ["snapchat.com"],
    Strava: ["strava.com", "com.strava"],
    Quora: ["quora.com"],
    Pantip: ["pantip.com"],
    VK: ["vk.com"],
    Weibo: ["weibo.com", "weibo.cn"],
    Xiaohongshu: ["xiaohongshu.com", "xhslink.com", "rednote"]
  },
  messaging: {
    WhatsApp: ["whatsapp.com", "wa.me", "com.whatsapp", "wa"],
    Messenger: ["messenger.com", "m.me", "com.facebook.orca"],
    LINE: ["line.me", "lin.ee", "jp.naver.line.android"],
    Telegram: ["telegram.org", "t.me", "org.telegram.messenger"],
    WeChat: ["weixin.qq.com", "wechat.com", "com.tencent.mm"],
    Slack: ["slack.com", "com.slack"],
    Discord: ["discord.com", "discordapp.com", "com.discord"],
    Teams: ["teams.microsoft.com", "teams.live.com", "teams.cloud.microsoft", "com.microsoft.teams"],
    "Google Chat": ["chat.google.com"],
    Signal: ["signal.org", "org.thoughtcrime.securesms"],
    KakaoTalk: ["com.kakao.talk", "kakao"],
    Zalo: ["zalo.me", "com.zing.zalo"],
    Viber: ["viber.com", "com.viber.voip"],
    SMS: ["com.google.android.apps.messaging"]
  },
  email: {
    Gmail: ["mail.google.com", "com.google.android.gm"],
    Outlook: ["outlook.com", "outlook.live.com", "outlook.office.com", "outlook.office365.com", "outlook.cloud.microsoft", "com.microsoft.office.outlook"],
    "Yahoo Mail": ["mail.yahoo.com"],
    "iCloud Mail": ["icloud.com"],
    "Proton Mail": ["mail.proton.me", "protonmail"],
    Fastmail: ["fastmail.com"],
    HEY: ["hey.com"],
    "Zoho Mail": ["mail.zoho.com"],
    Newsletter: [],
    Email: ["e-mail", "mail"],
    Mailchimp: ["list-manage.com", "campaign-archive.com"]
  }
};
var WORDS = /* @__PURE__ */ (() => HashMap.fromIterable(
  Arr7.flatMap(
    Record6.toEntries(KNOWN),
    ([channel, sources]) => Arr7.flatMap(
      Record6.toEntries(sources),
      ([name, words]) => Arr7.map([Str3.toLowerCase(name), ...words], (word) => [word, { channel, name }])
    )
  )
))();
var ALONE = ["google.com"];
var known_word = (word) => HashMap.get(WORDS, word);
var names_of = (host) => {
  const parts = Str3.split(host, ".");
  return Arr7.filter(
    Arr7.map(parts, (_, at) => Arr7.join(Arr7.drop(parts, at), ".")),
    (name) => name === host || name.includes(".") && !Arr7.contains(ALONE, name)
  );
};
var COUNTRY = /(^|\.)(google|yahoo|yandex|pinterest)\.(?:com?\.)?[a-z]{2,3}$/;
var known_host = (host) => Arr7.findFirst(names_of(host.replace(COUNTRY, "$1$2.com")), known_word);

// src/sources/source.ts
var META_CLICK = "fbclid";
var AD_NETWORKS = {
  gclid: "Google",
  gbraid: "Google",
  wbraid: "Google",
  dclid: "Google",
  msclkid: "Microsoft",
  ttclid: "TikTok",
  li_fat_id: "LinkedIn",
  twclid: "X",
  rdt_cid: "Reddit",
  yclid: "Yandex"
};
var PAID = /^(?:cp[acmv]|ppc|sem|display|banner|re(?:targeting|marketing)|ads?|advert(?:s|ising)?|sponsored)$|(?:^|[-_ ])paid(?:$|[-_ ])/;
var MEDIUMS = [
  [/^(?:e-?mail|newsletter|edm)$/, "email"],
  [/(?:^|[-_ ])social(?:$|[-_ ])/, "social"],
  [/^(?:sms|messag(?:e|es|ing)|chat|im)$/, "messaging"],
  [/^(?:organic|search)$/, "search"],
  [/^(?:ai|llm)$/, "ai"]
];
var word_of = (said2) => Option7.fromUndefinedOr(said2).pipe(
  Option7.map((tag) => clip(contacts_masked(Str4.toLowerCase(Str4.trim(tag))), NAME_MOST)),
  Option7.filter(Str4.isNonEmpty)
);
var url_of = Option7.liftThrowable((address) => new URL(address));
var host_of = (referrer) => Option7.fromUndefinedOr(referrer).pipe(
  Option7.map(Str4.trim),
  Option7.filter(Str4.isNonEmpty),
  Option7.flatMap((said2) => url_of(said2.includes("://") ? said2 : `https://${said2}`)),
  Option7.map(({ hostname }) => clip(Str4.toLowerCase(hostname).replace(/^www\./, ""), NAME_MOST)),
  Option7.filter(Str4.isNonEmpty)
);
var known = (word) => Option7.flatMap(word, (said2) => Option7.orElse(known_word(said2), () => known_host(said2)));
var named2 = (channel) => (name) => ({ channel, name });
var source_of = (came) => {
  const tag = word_of(came.utm?.source);
  const medium = word_of(came.utm?.medium);
  const host = host_of(came.referrer);
  const app = Option7.fromUndefinedOr(came.app).pipe(Option7.map(Str4.trim), Option7.filter(Str4.isNonEmpty));
  const click = Option7.fromUndefinedOr(came.ad);
  const by_tag = known(tag);
  const by_host = Option7.flatMap(host, known_host);
  const by_app = Option7.isSome(host) ? Option7.none() : known(word_of(came.app));
  const who = Option7.firstSomeOf([
    Option7.map(by_tag, ({ name }) => name),
    tag,
    by_host.pipe(
      Option7.orElse(() => by_app),
      Option7.map(({ name }) => name)
    ),
    host,
    app,
    medium
  ]);
  const by_medium = Option7.flatMap(medium, (said2) => Arr8.findFirst(MEDIUMS, ([words]) => words.test(said2)));
  const ad = click.pipe(
    Option7.flatMap((name) => Record7.get(AD_NETWORKS, name)),
    Option7.map(named2("ads"))
  );
  const paid = medium.pipe(
    Option7.filter((said2) => PAID.test(said2)),
    Option7.flatMap(() => Option7.map(who, named2("ads")))
  );
  const in_channel = Option7.flatMap(by_medium, ([, channel]) => Option7.map(who, named2(channel)));
  const mailed = Option7.filter(in_channel, ({ channel }) => channel === "email");
  const meta = click.pipe(
    Option7.filter((name) => name === META_CLICK),
    Option7.map(() => named2("social")("Facebook or Instagram"))
  );
  const elsewhere = Option7.map(Option7.firstSomeOf([tag, host, app]), named2("site"));
  return Option7.getOrElse(
    Option7.firstSomeOf([ad, paid, mailed, by_tag, by_host, by_app, meta, in_channel, elsewhere]),
    () => ({ channel: "direct" })
  );
};
var is_channel = Schema9.is(Schema9.Literals(CHANNELS));
var source_filter_of = (said2) => Option7.flatMap(Option7.fromNullishOr(said2), (word) => {
  const [channel, ...rest] = Str4.split(word, ":");
  const name = Option7.filter(Option7.some(Str4.trim(Arr8.join(rest, ":"))), Str4.isNonEmpty);
  if (!is_channel(channel) || channel === "direct" && Option7.isSome(name) || rest.length > 0 && Option7.isNone(name)) return Option7.none();
  return Option7.some({ channel, name });
});
var came_from = (visit, filter19) => {
  const source = source_of(visit);
  return visit.bot !== true && source.channel === filter19.channel && Option7.match(filter19.name, {
    onNone: () => true,
    onSome: (name) => source.channel !== "direct" && Str4.toLowerCase(source.name) === Str4.toLowerCase(name)
  });
};

// src/sources/signals.ts
import * as Arr9 from "effect/Array";
import * as Option8 from "effect/Option";
import * as Record8 from "effect/Record";
var STAYED_MS = 1e4;
var DEEP_PAGES = 3;
var DEEP_DOWN = 90;
var signals_of = (went, goals = []) => {
  const steps = went.story?.steps ?? [];
  const stayed = went.ms >= STAYED_MS || went.opened > 1 || steps.length > 0;
  const vain = Option8.exists(Option8.fromUndefinedOr(went.story), ({ rage, dead }) => rage + dead > 0);
  const shows = {
    stayed,
    left: !stayed,
    // A page that fits its window is read to its end as it opens: only somebody who stayed read it.
    deep: stayed && (went.opened >= DEEP_PAGES || (went.depth ?? 0) >= DEEP_DOWN),
    problem: problems_of(went.story) > 0,
    vain,
    step: steps.length > 0,
    goal: Arr9.some(goals, (goal) => Arr9.contains(steps, goal))
  };
  return Arr9.filter(SIGNALS, (signal) => shows[signal]);
};
var some5 = (key, value) => Option8.match(Option8.fromNullishOr(value), { onNone: () => ({}), onSome: (one) => Record8.singleton(key, one) });
var visit_of_head = (head3) => ({
  referrer: head3.referrer,
  ms: Math.max(0, head3.last - head3.started),
  opened: head3.opened,
  ...some5("utm", head3.utm),
  ...some5("ad", head3.ad),
  ...some5("story", head3.story),
  ...some5("bot", head3.bot)
});

// src/sources/sum.ts
import * as Arr11 from "effect/Array";
import * as Num2 from "effect/Number";
import * as Order3 from "effect/Order";
import * as Predicate11 from "effect/Predicate";
import * as Record9 from "effect/Record";

// src/sources/table.ts
import * as Arr10 from "effect/Array";
import * as Option9 from "effect/Option";
var filter_of_source = (source) => ({
  channel: source.channel,
  name: source.channel === "direct" ? Option9.none() : Option9.some(source.name)
});
var source_filter_said = ({ channel, name }) => Option9.match(name, { onNone: () => channel, onSome: (said2) => `${channel}:${said2}` });

// src/sources/sum.ts
var SOURCES_KEPT = 50;
var STEPS_NAMED = 40;
var visit_read = (visit, goals = []) => ({
  source: source_of(visit),
  signals: signals_of(visit, goals),
  told: Predicate11.isNotUndefined(visit.story),
  steps: visit.story?.steps ?? [],
  robot: visit.bot === true
});
var tally = (reads) => {
  const showing = (signal) => Arr11.countBy(reads, ({ signals }) => Arr11.contains(signals, signal));
  return {
    visits: reads.length,
    told: Arr11.countBy(reads, ({ told }) => told),
    signals: {
      stayed: showing("stayed"),
      left: showing("left"),
      deep: showing("deep"),
      problem: showing("problem"),
      vain: showing("vain"),
      step: showing("step"),
      goal: showing("goal")
    }
  };
};
var most_first = Order3.flip(Order3.mapInput(Order3.Number, ({ visits }) => visits));
var word_of2 = (source) => source_filter_said(filter_of_source(source));
var by_visits_then_name = Order3.combine(
  most_first,
  Order3.mapInput(Order3.String, ({ source }) => word_of2(source))
);
var sum_of = (reads, kept = SOURCES_KEPT) => {
  const people = Arr11.filter(reads, ({ robot }) => !robot);
  const channels = Arr11.map(CHANNELS, (channel) => ({ channel, ...tally(Arr11.filter(people, ({ source }) => source.channel === channel)) }));
  const by_source = Record9.values(Arr11.groupBy(people, ({ source }) => word_of2(source)));
  const sources = Arr11.map(by_source, (own) => ({ source: own[0].source, ...tally(own) }));
  const ranked = Arr11.sort(sources, by_visits_then_name);
  const past = Arr11.drop(ranked, kept);
  const steps = Arr11.map(Record9.toEntries(Arr11.groupBy(Arr11.flatMap(people, (read) => Arr11.dedupe(read.steps)), (step) => step)), ([name, reached2]) => ({
    name,
    visits: reached2.length
  }));
  return {
    all: tally(people),
    channels: Arr11.sort(
      Arr11.filter(channels, ({ visits }) => visits > 0),
      most_first
    ),
    sources: Arr11.take(ranked, kept),
    rest: { sources: past.length, visits: Num2.sumAll(Arr11.map(past, ({ visits }) => visits)) },
    steps: Arr11.take(Arr11.sort(steps, most_first), STEPS_NAMED),
    robots: reads.length - people.length
  };
};

// src/server/sources.ts
var SOURCES_MOST = 5e3;
var SOURCES_DAYS = 30;
var Days = Schema10.Int.check(Schema10.isBetween({ minimum: 1, maximum: 366 }));
var SourcesAsked = Schema10.Struct({
  days: Schema10.optionalKey(Days),
  device: Schema10.optionalKey(Device),
  goals: Schema10.String.pipe(Schema10.Array, Schema10.optionalKey)
});
var oldest_key = Effect6.fnUntraced(function* (days2) {
  const now = yield* Clock2.currentTimeMillis;
  return head_key(replay_name(now - Duration.toMillis(Duration.days(days2)), "~"));
});
var is_among = (row, { from, device }) => Option10.match(Option10.fromUndefinedOr(from), { onNone: () => true, onSome: (filter19) => came_from(row, filter19) }) && Option10.match(Option10.fromUndefinedOr(device), { onNone: () => true, onSome: (one) => row.device === one });
var among_said = ({ from, device, days: days2 }) => ({
  "replay.from": Option10.match(Option10.fromUndefinedOr(from), {
    onNone: () => "",
    onSome: ({ channel }) => source_filter_said({ channel, name: Option10.none() })
  }),
  "replay.device": device ?? "",
  "replay.days": days2 ?? 0
});
var sources_in = Effect6.fn("replay.sources.sum")(function* (objects, row_of2, asked2) {
  const days2 = asked2.days ?? SOURCES_DAYS;
  const on = Struct9.pick(asked2, ["device"]);
  const oldest = yield* oldest_key(days2);
  const reads = yield* listed(objects, { prefix: HEADS, include: ["customMetadata"] }).pipe(
    Stream3.takeWhile((object) => object.key <= oldest),
    // One more than the most, which only says that there is one.
    Stream3.take(SOURCES_MOST + 1),
    Stream3.map(
      (object) => Option10.map(row_of2(object), (row) => ({
        started: row.started,
        read: is_among(row, on) ? [visit_read(visit_of_head(row), asked2.goals)] : []
      }))
    ),
    Stream3.runCollect
  );
  const kept = Arr12.getSomes(Arr12.take(reads, SOURCES_MOST));
  const table = sum_of(Arr12.flatMap(kept, ({ read }) => read));
  const covers = {
    read: kept.length,
    whole: reads.length <= SOURCES_MOST,
    since: Arr12.last(kept).pipe(
      Option10.map(({ started }) => started),
      Option10.getOrNull
    )
  };
  yield* Effect6.annotateCurrentSpan({
    "replay.days": days2,
    "replay.device": asked2.device ?? "",
    "replay.heads": covers.read,
    "replay.whole": covers.whole,
    "replay.visits": table.all.visits,
    "replay.sources": table.sources.length + table.rest.sources
  });
  return { ...table, covers };
});

// src/server/store.ts
var ErrorReplays = class extends Schema11.TaggedError()("ErrorReplays", {
  reason: Schema11.Literals(["not_found", "head", "store"]),
  key: Schema11.String,
  cause: Schema11.optionalKey(Schema11.Defect())
}) {
};
var LIST_PAGE = 50;
var SCAN_MOST = 1e3;
var decode_head = Schema11.decodeUnknownOption(HeadStored);
var encode_head = Schema11.encodeEffect(HeadStored);
var id_in = (name) => Option11.fromNullOr(id_of_name(name));
var row_of = (key, metadata) => {
  const name = key.slice(HEADS.length);
  return Option11.flatMap(
    id_in(name),
    () => Option11.map(decode_head(metadata?.["head"]), (head3) => ({ name, ...head3 }))
  );
};
var unanswered = Effect7.fnUntraced(function* (error) {
  yield* Effect7.logWarning("replay bucket did not answer", error.cause).pipe(
    Effect7.annotateLogs({ "replay.call": error.call, "replay.key": error.key })
  );
  return yield* ErrorReplays.make({ reason: "store", key: error.key, cause: error });
});
var stored = (effect4) => Effect7.catchTag(effect4, "ErrorBucket", unanswered);
var Replays = class _Replays extends Context3.Service()("effect-session-replay/Replays") {
  /** Over the product's bucket (`ReplayStorage`). */
  static layer = Layer6.effect(
    _Replays,
    ReplayObjects.useSync((objects) => _Replays.of(make2(objects)))
  ).pipe(Layer6.provide(ReplayObjects.layer));
  /** Over a bucket in hand. */
  static layerFrom = (bucket) => Layer6.succeed(_Replays, _Replays.of(make2(objects_of(bucket))));
  /** Over a bucket in memory — what the tests write and read. */
  static layerTest = (objects = memory_bucket()) => _Replays.layerFrom(objects);
};
var found = (kept, key) => Effect7.fromOption(kept, () => ErrorReplays.make({ reason: "not_found", key }));
var named3 = (name) => found(id_in(name), name);
var rows_of = (heads) => Arr13.getSomes(Arr13.map(heads, (head3) => row_of(head3.key, head3.customMetadata)));
var from_cursor = (at) => Option11.match(at, { onNone: () => ({}), onSome: (cursor) => ({ cursor }) });
var heads_from = Effect7.fnUntraced(function* (objects, at, kept, read, size, keeps, oldest) {
  const page = yield* objects.list({
    prefix: HEADS,
    limit: size - kept.length,
    include: ["customMetadata"],
    ...from_cursor(at)
  });
  const recent = Arr13.filter(page.objects, ({ key }) => Option11.match(oldest, { onNone: () => true, onSome: (last4) => key <= last4 }));
  const rows = [...kept, ...Arr13.filter(rows_of(recent), keeps)];
  const next = page.truncated && recent.length === page.objects.length ? Option11.fromUndefinedOr(page.cursor) : Option11.none();
  const now_read = read + page.objects.length;
  return Option11.isSome(next) && rows.length < size && now_read < SCAN_MOST ? yield* heads_from(objects, next, rows, now_read, size, keeps, oldest) : { replays: rows, cursor: Option11.getOrNull(next) };
});
var gone = Effect7.fnUntraced(function* (objects, id, name) {
  const keys3 = yield* stored(keys_under(objects, chunks_prefix(id)));
  yield* stored(delete_all(objects, keys3));
  yield* stored(objects.delete([head_key(name)]));
  return keys3.length;
});
var plain = (objects) => ({
  put: Effect7.fn("replay.store.put")(function* ({ name, seq, body, head: head3 }) {
    const id = yield* named3(name);
    yield* Effect7.annotateCurrentSpan({ "replay.id": id, "replay.seq": seq, "replay.bytes": body.byteLength });
    const said2 = yield* encode_head(head3).pipe(
      Effect7.mapError((cause) => ErrorReplays.make({ reason: "head", key: head_key(name), cause }))
    );
    yield* stored(objects.put(chunk_key(id, seq), body));
    yield* stored(objects.put(head_key(name), null, { head: said2 }));
  }),
  list: Effect7.fn("replay.store.list")(function* (cursor, size = LIST_PAGE, filter19, among = {}) {
    const asked2 = Option11.fromUndefinedOr(filter19);
    if (Option11.isSome(asked2)) yield* Effect7.annotateCurrentSpan({ "replay.filter": story_filter_said(asked2.value) });
    yield* Effect7.annotateCurrentSpan(among_said(among));
    const keeps = (row) => is_among(row, among) && Option11.match(asked2, { onNone: () => true, onSome: (said2) => story_matches(row.story, said2) });
    const oldest = yield* Option11.fromUndefinedOr(among.days).pipe(Option11.map(oldest_key), Effect7.transposeOption);
    const page = yield* stored(heads_from(objects, Option11.fromNullOr(cursor), [], 0, size, keeps, oldest));
    yield* Effect7.annotateCurrentSpan({ "replay.rows": page.replays.length });
    return page;
  }),
  sources: Effect7.fn("replay.store.sources")(function* (asked2 = {}) {
    return yield* stored(sources_in(objects, (head3) => row_of(head3.key, head3.customMetadata), asked2));
  }),
  open: Effect7.fn("replay.store.open")(function* (name) {
    const id = yield* named3(name);
    const key = head_key(name);
    const [heads, keys3] = yield* Effect7.all(
      [
        stored(objects.list({ prefix: key, limit: 1, include: ["customMetadata"] })),
        stored(keys_under(objects, chunks_prefix(id)))
      ],
      { concurrency: 2 }
    );
    const head3 = Arr13.findFirst(heads.objects, (object) => object.key === key);
    const replay = yield* found(
      Option11.flatMap(head3, (object) => row_of(object.key, object.customMetadata)),
      key
    );
    const chunks = Arr13.getSomes(Arr13.map(keys3, (at) => Option11.fromNullOr(seq_of_key(at))));
    yield* Effect7.annotateCurrentSpan({ "replay.id": id, "replay.chunks": chunks.length });
    return { replay, chunks };
  }),
  chunk: Effect7.fn("replay.store.chunk")(function* (name, seq) {
    const id = yield* named3(name);
    yield* Effect7.annotateCurrentSpan({ "replay.id": id, "replay.seq": seq });
    const key = chunk_key(id, seq);
    const kept = yield* stored(objects.get(key));
    const bytes2 = yield* found(kept, key);
    yield* Effect7.annotateCurrentSpan({ "replay.bytes": bytes2.byteLength });
    return bytes2;
  }),
  forget: Effect7.fn("replay.store.forget")(function* (name) {
    const id = yield* named3(name);
    const chunks = yield* gone(objects, id, name);
    yield* Effect7.annotateCurrentSpan({ "replay.id": id, "replay.chunks": chunks });
  }),
  sweep: Effect7.fn("replay.store.sweep")(function* (before) {
    const heads = yield* listed(objects, { prefix: HEADS, include: ["customMetadata"] }).pipe(Stream4.runCollect, stored);
    const rows = rows_of(heads);
    const old = Arr13.filter(rows, (row) => row.last < before);
    const chunks = yield* Effect7.forEach(
      Arr13.getSomes(Arr13.map(old, (row) => Option11.map(id_in(row.name), (id) => ({ id, name: row.name })))),
      ({ id, name }) => gone(objects, id, name),
      { concurrency: AT_ONCE }
    );
    yield* Effect7.annotateCurrentSpan({
      "replay.swept": old.length,
      "replay.chunks": Num3.sumAll(chunks),
      "replay.unread": heads.length - rows.length
    });
    return old.length;
  })
});
var make2 = (objects) => {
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
    drawn: (name, report) => Effect7.andThen(named3(name), stored(keep_drawn(objects, name, report))),
    undrawn: (since) => stored(count_drawn(objects, since))
  };
};

// src/funnel/count.ts
import * as Arr15 from "effect/Array";
import * as Num4 from "effect/Number";
import * as Option12 from "effect/Option";
import * as Order4 from "effect/Order";
import * as Record10 from "effect/Record";

// src/funnel/steps.ts
import * as Arr14 from "effect/Array";
import * as Str5 from "effect/String";
var FUNNEL_STEP = /^(?:[a-z][a-z0-9-]{0,39}|\/\S{0,79})$/;
var FUNNEL_STEPS_MOST = 12;
var is_page = (step) => step.startsWith("/");
var page_is = (step, path) => {
  const named4 = Str5.split(step, "/");
  const parts = Str5.split(path, "/");
  const rest = Arr14.lastNonEmpty(named4) === "**";
  const wanted = rest ? Arr14.initNonEmpty(named4) : named4;
  return (rest ? parts.length >= wanted.length : parts.length === wanted.length) && Arr14.every(wanted, (part, at) => part === "*" ? parts[at] !== "" : part === parts[at]);
};
var funnel_steps_said = (steps) => Arr14.join(
  Arr14.map(steps, (step) => step.replaceAll(",", "%2C")),
  ","
);
var funnel_steps_in = (said2) => Arr14.dedupe(
  Arr14.filter(
    Arr14.map(Str5.split(said2, ","), (step) => Str5.trim(step).replaceAll("%2C", ",")),
    Str5.isNonEmpty
  )
);

// src/funnel/count.ts
var story_of = (visit) => Option12.fromNullishOr(visit.story);
var reached = (visit, step) => is_page(step) ? Arr15.some(visit.pages, (path) => page_is(step, path)) : Option12.exists(story_of(visit), ({ steps }) => steps.includes(step));
var how_far = (visit, steps) => Option12.isNone(story_of(visit)) && !Arr15.every(steps, is_page) ? Option12.none() : Option12.some(
  Arr15.findLastIndex(steps, (step) => reached(visit, step)).pipe(Option12.match({ onNone: () => 0, onSome: (at) => at + 1 }))
);
var left_at = (visit, steps, far) => Option12.contains(how_far(visit, steps), far);
var second_of = (visit, step) => Option12.flatMap(
  story_of(visit),
  ({ steps, when: when2 = [] }) => when2.length === steps.length ? Option12.map(
    Arr15.findFirstIndex(steps, (one) => one === step),
    (at) => Num4.sumAll(Arr15.take(when2, at + 1))
  ) : Option12.none()
);
var median = (numbers) => Arr15.get(Arr15.sort(numbers, Order4.Number), Math.floor((numbers.length - 1) / 2));
var wait_of = (visits, from, to) => {
  const waits = Arr15.getSomes(
    Arr15.map(
      visits,
      (visit) => Option12.zipWith(second_of(visit, from), second_of(visit, to), (before, after) => after - before).pipe(
        Option12.filter((seconds) => seconds >= 0)
      )
    )
  );
  return Option12.match(median(waits), { onNone: () => ({}), onSome: (seconds) => ({ wait: { seconds, visits: waits.length } }) });
};
var funnel_of = (visits, steps) => {
  const placed = Arr15.getSomes(Arr15.map(visits, (visit) => Option12.map(how_far(visit, steps), (far) => ({ visit, far }))));
  const all3 = Arr15.map(placed, ({ visit }) => visit);
  const beyond = (far) => Arr15.countBy(placed, (one) => one.far >= far);
  return {
    visits: placed.length,
    unsaid: visits.length - placed.length,
    before: placed.length - beyond(1),
    rows: Arr15.map(steps, (step, at) => ({
      step,
      reached: beyond(at + 1),
      skipped: Arr15.countBy(placed, ({ visit, far }) => far > at + 1 && !reached(visit, step)),
      left: at === steps.length - 1 ? 0 : beyond(at + 1) - beyond(at + 2),
      ...Option12.match(Arr15.get(steps, at - 1), { onNone: () => ({}), onSome: (before) => wait_of(all3, before, step) })
    }))
  };
};
var funnels_of = (visits, steps) => ({
  all: funnel_of(visits, steps),
  devices: Record10.map(
    { phone: 0, tablet: 0, desktop: 0 },
    (_, device) => funnel_of(
      Arr15.filter(visits, (visit) => visit.device === device),
      steps
    )
  )
});

// src/funnel/wire.ts
import * as Schema13 from "effect/Schema";
import { HttpApi as HttpApi2, HttpApiEndpoint as HttpApiEndpoint2, HttpApiGroup as HttpApiGroup2 } from "effect/http-api";

// src/funnel/shape.ts
import * as Schema12 from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";
var Count4 = Schema12.Int.check(Schema12.isGreaterThanOrEqualTo(0));
var Moment2 = Schema12.Int.check(Schema12.isGreaterThanOrEqualTo(0));
var FunnelStep = Schema12.String.check(Schema12.isPattern(FUNNEL_STEP));
var FunnelSteps = Schema12.Array(FunnelStep).check(Schema12.isMinLength(1), Schema12.isMaxLength(FUNNEL_STEPS_MOST));
var FunnelStepsSaid = Schema12.String.pipe(
  Schema12.decodeTo(FunnelSteps, SchemaTransformation.transform({ decode: funnel_steps_in, encode: funnel_steps_said }))
);
var FunnelPeriod = Schema12.Struct({ since: Schema12.optional(Moment2), until: Schema12.optional(Moment2) });
var FunnelVisit = Schema12.Struct({
  pages: Schema12.Array(Schema12.String),
  story: Schema12.Struct({
    steps: Schema12.Array(Schema12.String),
    when: Schema12.Int.pipe(Schema12.Array, Schema12.optionalKey)
  }).pipe(Schema12.NullishOr, Schema12.optionalKey)
});
var FunnelDevice = Replay.fields.device;
var FunnelRow = Schema12.Struct({
  step: FunnelStep,
  reached: Count4,
  skipped: Count4,
  left: Count4,
  wait: Schema12.optionalKey(Schema12.Struct({ seconds: Count4, visits: Count4 }))
});
var Funnel = Schema12.Struct({
  visits: Count4,
  unsaid: Count4,
  before: Count4,
  rows: Schema12.Array(FunnelRow)
});
var Funnels = Schema12.Struct({
  all: Funnel,
  devices: Schema12.Struct({ phone: Funnel, tablet: Funnel, desktop: Funnel })
});
var FunnelAnswer = Schema12.Struct({
  since: Moment2,
  until: Moment2,
  whole: Schema12.Boolean,
  robots: Count4,
  ...Funnels.fields
});

// src/funnel/wire.ts
var PERIOD = { steps: FunnelStepsSaid, ...FunnelPeriod.fields };
var FunnelApi = class extends HttpApiGroup2.make("funnel").add(
  HttpApiEndpoint2.get("count", "/replays/funnel", { query: PERIOD, success: FunnelAnswer, error: ReplayUnavailable }),
  HttpApiEndpoint2.get("visits", "/replays/funnel/visits", {
    query: {
      ...PERIOD,
      /** How many of the steps lie behind them (`how_far`): 0, those that left before the first. */
      far: Schema13.Int.check(Schema13.isBetween({ minimum: 0, maximum: FUNNEL_STEPS_MOST })),
      device: Schema13.optional(FunnelDevice),
      /** From the page before. */
      cursor: Schema13.optional(Schema13.Int.check(Schema13.isGreaterThanOrEqualTo(0)))
    },
    success: ReplayList,
    error: ReplayUnavailable
  })
).middleware(ReplayWatcher) {
};
var ReplayFunnelApi = class extends HttpApi2.make("replay-funnel").add(FunnelApi) {
};

// src/funnel/serve.ts
var FUNNEL_MOST = 5e3;
var heads_since = Effect8.fnUntraced(function* (replays, since, cursor, had, most) {
  const page = yield* replays.list(cursor, Math.min(LIST_MOST, most));
  const rows = Arr16.appendAll(had, page.replays);
  const past = Option13.exists(Arr16.last(page.replays), (row) => row.started < since);
  if (past || Option13.isNone(Option13.fromNullOr(page.cursor))) return { rows, whole: true };
  const left = most - LIST_MOST;
  return left > 0 ? yield* heads_since(replays, since, page.cursor, rows, left) : { rows, whole: false };
});
var visits_in = Effect8.fn("replay.funnel.read")(function* ({ since, until }) {
  const replays = yield* Replays;
  const { rows, whole } = yield* heads_since(replays, since ?? 0, null, [], FUNNEL_MOST);
  const now = yield* Clock3.currentTimeMillis;
  const newest = Option13.match(Arr16.head(rows), { onNone: () => now, onSome: (row) => Math.max(now, row.started + 1) });
  const end = until ?? newest;
  const oldest = Option13.match(Arr16.last(rows), { onNone: () => since ?? end, onSome: (row) => row.started });
  const from = whole ? since ?? oldest : Math.max(since ?? 0, oldest);
  const within = Arr16.filter(rows, (row) => row.started >= from && row.started < end);
  const visits = Arr16.filter(within, (row) => row.bot !== true);
  yield* Effect8.annotateCurrentSpan({
    "replay.heads": rows.length,
    "replay.visits": visits.length,
    "replay.robots": within.length - visits.length,
    "replay.whole": whole
  });
  return { visits, since: from, until: end, whole, robots: within.length - visits.length };
});
var funnel_endpoint = /* @__PURE__ */ HttpApiBuilder.endpoint(
  ReplayFunnelApi,
  "funnel",
  "count",
  /* @__PURE__ */ Effect8.fn("replay.watch.funnel", { kind: "server" })(function* ({ query }) {
    yield* Effect8.annotateCurrentSpan({ "replay.steps": Arr16.join(query.steps, ",") });
    const { visits, ...covers } = yield* visits_in(query).pipe(Effect8.catchTag("ErrorReplays", unavailable));
    return { ...covers, ...funnels_of(visits, query.steps) };
  })
);
var funnel_visits_endpoint = /* @__PURE__ */ HttpApiBuilder.endpoint(
  ReplayFunnelApi,
  "funnel",
  "visits",
  /* @__PURE__ */ Effect8.fn("replay.watch.funnel_visits", { kind: "server" })(function* ({ query }) {
    const { steps, far, device, cursor = 0 } = query;
    yield* Effect8.annotateCurrentSpan({ "replay.steps": Arr16.join(steps, ","), "replay.far": far });
    const { visits } = yield* visits_in(query).pipe(Effect8.catchTag("ErrorReplays", unavailable));
    const theirs = Arr16.filter(visits, (visit) => (device ?? visit.device) === visit.device && left_at(visit, steps, far));
    const next = cursor + LIST_PAGE;
    return { replays: theirs.slice(cursor, next), cursor: next < theirs.length ? String(next) : null };
  })
);

// src/server/ingest.ts
import * as Arr17 from "effect/Array";
import * as ByteSize from "effect/ByteSize";
import * as Clock4 from "effect/Clock";
import * as Effect9 from "effect/Effect";
import * as Layer7 from "effect/Layer";
import * as Option14 from "effect/Option";
import * as Predicate12 from "effect/Predicate";
import * as Record11 from "effect/Record";
import * as Schema14 from "effect/Schema";
import * as Str6 from "effect/String";
import * as Struct12 from "effect/Struct";
import { HttpIncomingMessage, HttpServerRequest as HttpServerRequest2, HttpServerResponse as HttpServerResponse2 } from "effect/http";
import { HttpApiBuilder as HttpApiBuilder2 } from "effect/http-api";
var AHEAD_MS = 24 * 60 * 60 * 1e3;
var WHERE_KEPT = 80;
var NETWORK_KEPT = 100;
var SaidText = Schema14.optionalKey(Schema14.String.pipe(Schema14.catchDecoding(() => Effect9.succeedNone)));
var SaidCount = (minimum, maximum) => Schema14.optionalKey(
  Schema14.Int.check(Schema14.isBetween({ minimum, maximum })).pipe(Schema14.catchDecoding(() => Effect9.succeedNone))
);
var CfSaid = Schema14.Struct({
  country: SaidText,
  city: SaidText,
  region: SaidText,
  continent: SaidText,
  asOrganization: SaidText,
  asn: SaidCount(1, 4294967295),
  colo: SaidText,
  clientTcpRtt: SaidCount(0, 6e4)
});
var decode_cf = Schema14.decodeUnknownOption(CfSaid);
var CF_FIELDS = Struct12.keys(CfSaid.fields);
var trimmed = (value, most) => clip(Str6.trim(value ?? ""), most);
var when = (value, make3) => Option14.match(value, { onNone: () => ({}), onSome: make3 });
var filled = (text) => Option14.liftPredicate(text, (said2) => said2 !== "");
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
    ...when(Option14.liftPredicate(continent, (text) => /^[A-Z]{2}$/.test(text)), (found2) => ({ continent: found2 })),
    ...when(filled(network), (found2) => ({ network: found2 })),
    ...when(Option14.fromUndefinedOr(cloudflare.asn), (found2) => ({ asn: found2 })),
    ...when(Option14.liftPredicate(colo, (text) => /^[A-Z]{3,4}$/.test(text)), (found2) => ({ colo: found2 })),
    ...when(Option14.filter(Option14.fromUndefinedOr(cloudflare.clientTcpRtt), (ms) => ms > 0), (found2) => ({ rtt_ms: found2 }))
  };
};
var cf_of = (request) => Predicate12.hasProperty(request.source, "cf") ? Option14.getOrElse(decode_cf(request.source.cf), () => ({})) : {};
var cf_unread = (request, read) => {
  const cf = Predicate12.hasProperty(request.source, "cf") ? request.source.cf : void 0;
  return Arr17.filter(
    CF_FIELDS,
    (field) => Predicate12.hasProperty(cf, field) && Predicate12.isNotNullish(cf[field]) && Predicate12.isUndefined(read[field])
  );
};
var door = Effect9.map(
  ReplayGate,
  (gate) => ReplayDoor.of(
    Effect9.fn("replay.door.check")(function* (endpoint) {
      const request = yield* HttpServerRequest2.HttpServerRequest;
      if (Option14.contains(choice_of(request, gate.cookie), "off")) return HttpServerResponse2.empty({ status: 204 });
      const head_chars = Str6.length(request.headers[HEAD_HEADER] ?? "");
      if (head_chars > MAX_HEAD_CHARS) {
        const sizes = { "replay.head_chars": head_chars, "replay.most": MAX_HEAD_CHARS };
        return yield* refused(ReplayRefused.make({ reason: "head" }), "head_heavy", sizes);
      }
      const said2 = said_weight(request);
      if (Option14.isSome(said2) && said2.value > MAX_CHUNK_BYTES)
        return yield* refused(ReplayTooLarge.make(), "said_heavy", weighed(said2.value, MAX_CHUNK_BYTES));
      const as_bytes = request.headers["content-type"] === BYTES ? request : request.modify({ headers: { ...request.headers, "content-type": BYTES } });
      return yield* endpoint.pipe(
        Effect9.provideService(HttpServerRequest2.HttpServerRequest, as_bytes),
        Effect9.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(MAX_CHUNK_BYTES))
      );
    })
  )
);
var ReplayDoorLive = Layer7.effect(ReplayDoor, door);
var gzipped = Effect9.fnUntraced(function* (payload) {
  return yield* Effect9.catchTag(
    gzip(payload),
    "ErrorGzip",
    ({ bytes: bytes2 }) => refused(ReplayRefused.make({ reason: "unreadable" }), "not_gzipped", { "replay.bytes": bytes2 })
  );
});
var stored_head = (head3, visits) => {
  const { tags, ...bare } = head3;
  return Option14.fromUndefinedOr(tags).pipe(
    Option14.map(visits.stored),
    Option14.filter((kept) => !Record11.isEmptyReadonlyRecord(kept)),
    Option14.match({ onNone: () => bare, onSome: (kept) => ({ ...bare, tags: kept }) })
  );
};
var chunk_endpoint = /* @__PURE__ */ HttpApiBuilder2.endpoint(
  ReplayApi,
  "ingest",
  "chunk",
  /* @__PURE__ */ Effect9.fn("replay.ingest.chunk", { kind: "server" })(function* ({ params: { id, seq }, headers, payload }) {
    const head3 = headers[HEAD_HEADER];
    const came = payload.byteLength;
    yield* Effect9.annotateCurrentSpan({ "replay.id": id, "replay.seq": seq, "replay.bytes": came });
    const ahead = head3.started - (yield* Clock4.currentTimeMillis);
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
    if (unread.length > 0) yield* Effect9.annotateCurrentSpan({ "replay.cf_unread": Arr17.join(unread, ",") });
    const where = where_said(cloudflare, agent);
    const name = replay_name(head3.started, id);
    const body = yield* gzipped(payload);
    const replays = yield* Replays;
    const gate = yield* ReplayGate;
    if (Option14.contains(choice_of(request, gate.cookie), "probe")) {
      yield* Effect9.annotateCurrentSpan({ "replay.probe": true });
      return yield* replays.probe.put({ name, seq, body, head: { ...head3, chunks: seq + 1, ...where } }).pipe(Effect9.catchTag("ErrorReplays", unavailable));
    }
    const visits = yield* ReplayVisits;
    const chunk = { id, name, seq, head: head3, where, agent, bytes: body.byteLength };
    const verdict = yield* visits.coming(chunk);
    if (verdict === "over") return yield* refused(ReplayOver.make(), "visit_over");
    yield* replays.put({ name, seq, body, head: { ...stored_head(head3, visits), chunks: seq + 1, ...where } }).pipe(Effect9.catchTag("ErrorReplays", unavailable));
    yield* visits.kept(chunk);
    if (seq === 0) {
      yield* Effect9.logDebug("replay visit begun").pipe(Effect9.annotateLogs({ "replay.name": name }));
      const events = yield* ReplayEvents;
      yield* events.begun({ name, head: head3, where });
    }
  })
);
var forget_endpoint = /* @__PURE__ */ HttpApiBuilder2.endpoint(
  ReplayApi,
  "ingest",
  "forget",
  /* @__PURE__ */ Effect9.fn("replay.ingest.forget", { kind: "server" })(function* ({ params: { id }, query }) {
    yield* Effect9.annotateCurrentSpan({ "replay.id": id });
    yield* admitted;
    const replays = yield* Replays;
    const name = replay_name(query.started, id);
    yield* replays.forget(name).pipe(Effect9.catchTag("ErrorReplays", unavailable));
    const visits = yield* ReplayVisits;
    yield* visits.forgotten({ id, name });
  })
);
var drawn_endpoint = /* @__PURE__ */ HttpApiBuilder2.endpoint(
  ReplayApi,
  "watch",
  "drawn",
  /* @__PURE__ */ Effect9.fn("replay.watch.drawn", { kind: "server" })(function* ({ params, payload }) {
    yield* Effect9.annotateCurrentSpan({ "replay.player": payload.player, "replay.problem": payload.problem });
    const replays = yield* Replays;
    yield* replays.drawn(params.name, payload).pipe(Effect9.catchTag("ErrorReplays", missing));
    yield* Effect9.logWarning("replay undrawn").pipe(
      Effect9.annotateLogs({ "replay.player": payload.player, "replay.problem": payload.problem })
    );
  })
);
var said = (key, value) => Option14.match(value, { onNone: () => ({}), onSome: (one) => Record11.singleton(key, one) });
var list_endpoint = /* @__PURE__ */ HttpApiBuilder2.endpoint(
  ReplayApi,
  "watch",
  "list",
  /* @__PURE__ */ Effect9.fn("replay.watch.list", { kind: "server" })(function* ({ query }) {
    const replays = yield* Replays;
    return yield* replays.list(query.cursor ?? null, void 0, story_filter_of(query.story), {
      ...said("from", source_filter_of(query.from)),
      ...said("device", Option14.fromUndefinedOr(query.device)),
      ...said("days", Option14.fromUndefinedOr(query.days))
    }).pipe(Effect9.catchTag("ErrorReplays", unavailable));
  })
);
var sources_endpoint = /* @__PURE__ */ HttpApiBuilder2.endpoint(
  ReplayApi,
  "watch",
  "sources",
  /* @__PURE__ */ Effect9.fn("replay.watch.sources", { kind: "server" })(function* ({ query }) {
    const replays = yield* Replays;
    return yield* replays.sources({
      ...said("days", Option14.fromUndefinedOr(query.days)),
      ...said("device", Option14.fromUndefinedOr(query.device)),
      goals: Arr17.filter(Str6.split(query.goal ?? "", ","), (step) => STEP_NAME.test(step))
    }).pipe(Effect9.catchTag("ErrorReplays", unavailable));
  })
);
var open_endpoint = /* @__PURE__ */ HttpApiBuilder2.endpoint(
  ReplayApi,
  "watch",
  "open",
  /* @__PURE__ */ Effect9.fn("replay.watch.open", { kind: "server" })(function* ({ params }) {
    const replays = yield* Replays;
    return yield* replays.open(params.name).pipe(Effect9.catchTag("ErrorReplays", missing));
  })
);
var watch_chunk_endpoint = /* @__PURE__ */ HttpApiBuilder2.endpoint(
  ReplayApi,
  "watch",
  "chunk",
  /* @__PURE__ */ Effect9.fn("replay.watch.chunk", { kind: "server" })(function* ({ params }) {
    const replays = yield* Replays;
    const bytes2 = yield* replays.chunk(params.name, params.seq).pipe(Effect9.catchTag("ErrorReplays", missing));
    return chunk_answer(bytes2);
  })
);
var watch_forget_endpoint = /* @__PURE__ */ HttpApiBuilder2.endpoint(
  ReplayApi,
  "watch",
  "forget",
  /* @__PURE__ */ Effect9.fn("replay.watch.forget", { kind: "server" })(function* ({ params }) {
    const replays = yield* Replays;
    yield* replays.forget(params.name).pipe(Effect9.catchTag("ErrorReplays", missing));
    return { forgotten: true };
  })
);
var watched_behind = /* @__PURE__ */ Layer7.succeed(
  ReplayWatcher,
  ReplayWatcher.of((endpoint) => endpoint)
);

// src/handler/index.ts
var ErrorAsked = class extends Schema15.TaggedError()("ErrorAsked", {
  question: Schema15.Literals(["watch", "admits"]),
  cause: Schema15.Defect()
}) {
};
var asked = Effect10.fn("replay.handler.ask")(
  function* (question, ask) {
    const failed = (cause) => ErrorAsked.make({ question, cause });
    const answer = yield* Effect10.try({
      try: () => {
        const said2 = ask();
        return Predicate13.isPromiseLike(said2) ? Effect10.tryPromise({ try: () => said2, catch: failed }) : Effect10.succeed(said2);
      },
      catch: failed
    });
    return yield* answer;
  },
  Effect10.catchTag(
    "ErrorAsked",
    (error) => Effect10.logWarning(`replay: the product's ${error.question} failed, so it is a no`, error.cause).pipe(
      Effect10.as(false)
    )
  )
);
var web_request = (request) => request.source instanceof Request ? request.source : new Request(new URL(request.url, "http://localhost"), { headers: request.headers });
var watcher = (watch) => Layer8.succeed(
  ReplayWatcher,
  ReplayWatcher.of(
    Effect10.fn("replay.watcher.check")(function* (endpoint) {
      const request = yield* HttpServerRequest3.HttpServerRequest;
      const allowed = yield* Option15.match(Option15.fromUndefinedOr(watch), {
        onNone: () => Effect10.succeed(false),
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
    ...Option15.match(Option15.fromUndefinedOr(options.admits), {
      onNone: () => ({}),
      onSome: (admits) => ({ admits: (address) => asked("admits", () => admits(address)) })
    })
  });
  const seams = Layer8.mergeAll(Layer8.fresh(Replays.layer), Layer8.fresh(ReplayDoorLive)).pipe(
    Layer8.provideMerge(Layer8.mergeAll(ReplayStorage.layer(options.bucket), gate)),
    Layer8.merge(watcher(options.watch))
  );
  const served2 = HttpRouter2.addAll(
    Effect10.all(
      [
        mounted("POST", `${base}/replay/:id/forget`, forget_endpoint),
        mounted("POST", `${base}/replay/:id/:seq([0-9]+)`, chunk_endpoint),
        mounted("GET", `${base}/admin/replays`, list_endpoint),
        mounted("GET", `${base}/admin/replays/sources`, sources_endpoint),
        mounted("GET", `${base}/admin/replays/funnel`, funnel_endpoint),
        mounted("GET", `${base}/admin/replays/funnel/visits`, funnel_visits_endpoint),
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
var served = Effect10.fn("replay.handler.fetch", { kind: "server" })(function* (app, request) {
  yield* Effect10.annotateCurrentSpan({ "http.method": request.method });
  const context2 = yield* Effect10.context();
  return yield* Effect10.promise(() => app.handler(request, context2));
});
var handler = (options) => {
  const base = options.endpoint ?? DEFAULT_ENDPOINT;
  const app = HttpRouter2.toWebHandler(routes(options), { disableLogger: true });
  return (request) => (
    // effect-allow(no-run): the fetch handler is the edge the platform calls in at, one run a request; the router's layer is built once
    Effect10.runPromise(is_replay_path(new URL(request.url).pathname, base) ? served(app, request) : Effect10.undefined)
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
