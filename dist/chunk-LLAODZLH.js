// Built from src/ by scripts/build.mjs: edit the TypeScript, never this.

// src/handler/index.ts
import * as Effect14 from "effect/Effect";
import * as Layer10 from "effect/Layer";
import * as Option26 from "effect/Option";
import * as Predicate21 from "effect/Predicate";
import * as Schema24 from "effect/Schema";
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
var RAGE_TAPS = 3;
var RAGE_MS = 1e3;
var RAGE_PX = 30;
var burst_of = (recent, tap) => [
  // @effect-diagnostics-next-line preferEffectArray:off a guest's page counts its taps with it, and carries no effect/Array
  ...recent.filter(([at, x, y]) => tap[0] - at < RAGE_MS && Math.hypot(x - tap[1], y - tap[2]) < RAGE_PX),
  tap
];
var STEPS_KEPT = 12;
var words_kept = (text, most) => contacts_masked(text.replace(/\s+/g, " ").replace(/^ | $/g, "")).slice(0, most);
var STEP = /^[a-z][a-z0-9-]{0,39}$/;
var said_in = (value, key) => Predicate4.hasProperty(value, key) ? value[key] : void 0;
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
  Schema.Struct({ k: Schema.Literal("step"), at: At, name: StepName }),
  Schema.Struct({ k: Schema.Literal("away"), at: At, ms: Ms })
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
  // A native recorder's own agent (`swift/`): no browser at all.
  [/ SessionReplayApp\//, "App"],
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
import * as Predicate8 from "effect/Predicate";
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

// src/domain/dom.ts
import * as Predicate7 from "effect/Predicate";
var DOM_EVENT = {
  DomContentLoaded: 0,
  Load: 1,
  FullSnapshot: 2,
  IncrementalSnapshot: 3,
  Meta: 4,
  Custom: 5,
  Plugin: 6
};
var DOM_SOURCE = {
  Mutation: 0,
  MouseMove: 1,
  MouseInteraction: 2,
  Scroll: 3,
  ViewportResize: 4,
  Input: 5,
  TouchMove: 6,
  MediaInteraction: 7,
  StyleSheetRule: 8,
  /** What was drawn on a canvas, in the core's own shape (`./canvas.ts`); rrweb's, which this is not, was never recorded. */
  Canvas: 9,
  Drag: 12,
  StyleDeclaration: 13,
  AdoptedStyleSheet: 15
};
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
var DOM_NODE = {
  Document: 0,
  DocumentType: 1,
  Element: 2,
  Text: 3,
  CDATA: 4,
  Comment: 5
};
var PAGE_TAG = "page";
var STORY_TAG = "story";
var data_field = (event, key) => field_of(event.data, key);
var is_dom_event = (value) => Number.isFinite(field_of(value, "type")) && Number.isFinite(field_of(value, "timestamp"));
var field_of = (value, key) => Predicate7.isObjectOrArray(value) ? Reflect.get(value, key) : void 0;
var is_left_out = (node) => {
  const attributes = field_of(node, "attributes");
  return Predicate7.isObjectOrArray(attributes) && (Predicate7.hasProperty(attributes, "rr_width") || Predicate7.hasProperty(attributes, "rr_height"));
};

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
        () => bucket.put(key, body, Predicate8.isUndefined(meta) ? void 0 : { customMetadata: { ...meta } })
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
    delete: (keys5) => Arr2.isReadonlyArrayNonEmpty(keys5) ? called("delete", keys5[0], () => bucket.delete([...keys5]), { "replay.keys": keys5.length }) : Effect2.void
  };
}
var objects_under = (objects, prefix) => ({
  put: (key, body, meta) => objects.put(prefix + key, body, meta),
  get: (key) => objects.get(prefix + key),
  delete: (keys5) => objects.delete(Arr2.map(keys5, (key) => prefix + key)),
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
var delete_all = Effect2.fn("replay.bucket.delete_all")(function* (objects, keys5) {
  yield* Effect2.annotateCurrentSpan({ "replay.keys": keys5.length });
  yield* Effect2.forEach(Arr2.chunksOf(keys5, DELETE_MOST), (some16) => objects.delete(some16), {
    concurrency: AT_ONCE,
    discard: true
  });
});
var decode_offset = Schema5.decodeEffect(
  Schema5.FiniteFromString.check(Schema5.isInt(), Schema5.isGreaterThanOrEqualTo(0))
);
var page_of = Effect2.fnUntraced(function* (keys5, listing, most) {
  const from = yield* Option2.match(Option2.fromUndefinedOr(listing.cursor), {
    onNone: () => Effect2.succeed(0),
    onSome: (cursor) => Effect2.mapError(decode_offset(cursor), (cause) => ErrorBucket.make({ call: "list", key: listing.prefix, cause }))
  });
  const under = Arr2.sort(
    Arr2.filter(keys5, (key) => key.startsWith(listing.prefix)),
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
  delete: (keys5) => run((objects) => objects.delete(Predicate8.isString(keys5) ? [keys5] : keys5))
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
import * as Predicate9 from "effect/Predicate";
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
var is_undecoded = (defect) => Predicate9.isTagged(defect, "HttpApiSchemaError");
var is_unread = (defect) => Predicate9.isTagged(defect, "HttpServerError");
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
import * as Predicate10 from "effect/Predicate";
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
var story_filter_said = (filter30) => {
  switch (filter30._tag) {
    case "Reached":
      return `reached:${filter30.step}`;
    case "LeftAt":
      return `left:${filter30.step}`;
    case "Problem":
    case "Error":
    case "Failed":
    case "Slow":
    case "Rage":
    case "Dead":
      return Str2.toLowerCase(filter30._tag);
  }
};
var story_matches = (summary, filter30) => Option4.exists(Option4.fromUndefinedOr(summary), (said2) => summary_matches(said2, filter30));
var summary_matches = (summary, filter30) => {
  switch (filter30._tag) {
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
      return summary.steps.includes(filter30.step);
    case "LeftAt":
      return Option4.contains(Arr4.last(summary.steps), filter30.step);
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
import * as Predicate11 from "effect/Predicate";
import * as Record5 from "effect/Record";
import * as Schema7 from "effect/Schema";
var Kept = Schema7.Struct({
  body: Schema7.NullOr(Schema7.instanceOf(ArrayBuffer)),
  meta: Schema7.optionalKey(BucketMeta)
});
var memory_objects = (objects, page = 2) => ({
  put: (key, body, meta) => Effect4.sync(() => {
    objects[key] = Predicate11.isUndefined(meta) ? { body } : { body, meta };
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
  delete: (keys5) => Effect4.sync(() => {
    Arr5.forEach(keys5, (key) => {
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
var came_from = (visit, filter30) => {
  const source = source_of(visit);
  return visit.bot !== true && source.channel === filter30.channel && Option7.match(filter30.name, {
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
var visit_of_head = (head6) => ({
  referrer: head6.referrer,
  ms: Math.max(0, head6.last - head6.started),
  opened: head6.opened,
  ...some5("utm", head6.utm),
  ...some5("ad", head6.ad),
  ...some5("story", head6.story),
  ...some5("bot", head6.bot)
});

// src/sources/sum.ts
import * as Arr11 from "effect/Array";
import * as Num2 from "effect/Number";
import * as Order3 from "effect/Order";
import * as Predicate12 from "effect/Predicate";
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
  told: Predicate12.isNotUndefined(visit.story),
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
var is_among = (row, { from, device }) => Option10.match(Option10.fromUndefinedOr(from), { onNone: () => true, onSome: (filter30) => came_from(row, filter30) }) && Option10.match(Option10.fromUndefinedOr(device), { onNone: () => true, onSome: (one) => row.device === one });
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
    () => Option11.map(decode_head(metadata?.["head"]), (head6) => ({ name, ...head6 }))
  );
};
var unanswered = Effect7.fnUntraced(function* (error) {
  yield* Effect7.logWarning("replay bucket did not answer", error.cause).pipe(
    Effect7.annotateLogs({ "replay.call": error.call, "replay.key": error.key })
  );
  return yield* ErrorReplays.make({ reason: "store", key: error.key, cause: error });
});
var stored = (effect6) => Effect7.catchTag(effect6, "ErrorBucket", unanswered);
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
var rows_of = (heads) => Arr13.getSomes(Arr13.map(heads, (head6) => row_of(head6.key, head6.customMetadata)));
var from_cursor = (at) => Option11.match(at, { onNone: () => ({}), onSome: (cursor) => ({ cursor }) });
var heads_from = Effect7.fnUntraced(function* (objects, at, kept, read, ask, size2, keeps, oldest) {
  const page = yield* objects.list({ prefix: HEADS, limit: ask, include: ["customMetadata"], ...from_cursor(at) });
  const recent = Arr13.filter(page.objects, ({ key }) => Option11.match(oldest, { onNone: () => true, onSome: (last7) => key <= last7 }));
  const found_here = Arr13.getSomes(
    Arr13.map(
      recent,
      (head6, before) => row_of(head6.key, head6.customMetadata).pipe(
        Option11.filter(keeps),
        Option11.map((row) => ({ row, far: before + 1 }))
      )
    )
  );
  const room = size2 - kept.length;
  const last_that_fits = found_here.length > room ? Arr13.get(found_here, room - 1) : Option11.none();
  if (Option11.isSome(last_that_fits)) return yield* heads_from(objects, at, kept, read, last_that_fits.value.far, size2, keeps, oldest);
  const rows = [...kept, ...Arr13.map(found_here, ({ row }) => row)];
  const next = page.truncated && recent.length === page.objects.length ? Option11.fromUndefinedOr(page.cursor) : Option11.none();
  const now_read = read + page.objects.length;
  if (Option11.isNone(next) || rows.length >= size2 || now_read >= SCAN_MOST) return { replays: rows, cursor: Option11.getOrNull(next) };
  const wanted = found_here.length < page.objects.length ? Math.max(size2 - rows.length, ask * 2) : size2 - rows.length;
  return yield* heads_from(objects, next, rows, now_read, Math.min(wanted, SCAN_MOST - now_read), size2, keeps, oldest);
});
var gone = Effect7.fnUntraced(function* (objects, id, name) {
  const keys5 = yield* stored(keys_under(objects, chunks_prefix(id)));
  yield* stored(delete_all(objects, keys5));
  yield* stored(objects.delete([head_key(name)]));
  return keys5.length;
});
var plain = (objects) => ({
  put: Effect7.fn("replay.store.put")(function* ({ name, seq, body, head: head6 }) {
    const id = yield* named3(name);
    yield* Effect7.annotateCurrentSpan({ "replay.id": id, "replay.seq": seq, "replay.bytes": body.byteLength });
    const said2 = yield* encode_head(head6).pipe(
      Effect7.mapError((cause) => ErrorReplays.make({ reason: "head", key: head_key(name), cause }))
    );
    yield* stored(objects.put(chunk_key(id, seq), body));
    yield* stored(objects.put(head_key(name), null, { head: said2 }));
  }),
  list: Effect7.fn("replay.store.list")(function* (cursor, size2 = LIST_PAGE, filter30, among = {}) {
    const asked2 = Option11.fromUndefinedOr(filter30);
    if (Option11.isSome(asked2)) yield* Effect7.annotateCurrentSpan({ "replay.filter": story_filter_said(asked2.value) });
    yield* Effect7.annotateCurrentSpan(among_said(among));
    const keeps = (row) => is_among(row, among) && Option11.match(asked2, { onNone: () => true, onSome: (said2) => story_matches(row.story, said2) });
    const oldest = yield* Option11.fromUndefinedOr(among.days).pipe(Option11.map(oldest_key), Effect7.transposeOption);
    const page = yield* stored(heads_from(objects, Option11.fromNullOr(cursor), [], 0, Math.min(size2, SCAN_MOST), size2, keeps, oldest));
    yield* Effect7.annotateCurrentSpan({ "replay.rows": page.replays.length });
    return page;
  }),
  sources: Effect7.fn("replay.store.sources")(function* (asked2 = {}) {
    return yield* stored(sources_in(objects, (head6) => row_of(head6.key, head6.customMetadata), asked2));
  }),
  open: Effect7.fn("replay.store.open")(function* (name) {
    const id = yield* named3(name);
    const key = head_key(name);
    const [heads, keys5] = yield* Effect7.all(
      [
        stored(objects.list({ prefix: key, limit: 1, include: ["customMetadata"] })),
        stored(keys_under(objects, chunks_prefix(id)))
      ],
      { concurrency: 2 }
    );
    const head6 = Arr13.findFirst(heads.objects, (object) => object.key === key);
    const replay = yield* found(
      Option11.flatMap(head6, (object) => row_of(object.key, object.customMetadata)),
      key
    );
    const chunks = Arr13.getSomes(Arr13.map(keys5, (at) => Option11.fromNullOr(seq_of_key(at))));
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
        const opened2 = yield* probes.open(name);
        const chunks = yield* Effect7.forEach(opened2.chunks, (seq) => probes.chunk(name, seq), { concurrency: AT_ONCE });
        yield* probes.forget(name);
        yield* Effect7.annotateCurrentSpan({ "replay.chunks": chunks.length });
        return { replay: opened2.replay, chunks };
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
  const named5 = Str5.split(step, "/");
  const parts = Str5.split(path, "/");
  const rest = Arr14.lastNonEmpty(named5) === "**";
  const wanted = rest ? Arr14.initNonEmpty(named5) : named5;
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
  const all4 = Arr15.map(placed, ({ visit }) => visit);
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
      ...Option12.match(Arr15.get(steps, at - 1), { onNone: () => ({}), onSome: (before) => wait_of(all4, before, step) })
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
  const { rows, whole: whole3 } = yield* heads_since(replays, since ?? 0, null, [], FUNNEL_MOST);
  const now = yield* Clock3.currentTimeMillis;
  const newest = Option13.match(Arr16.head(rows), { onNone: () => now, onSome: (row) => Math.max(now, row.started + 1) });
  const end = until ?? newest;
  const oldest = Option13.match(Arr16.last(rows), { onNone: () => since ?? end, onSome: (row) => row.started });
  const from = whole3 ? since ?? oldest : Math.max(since ?? 0, oldest);
  const within = Arr16.filter(rows, (row) => row.started >= from && row.started < end);
  const visits = Arr16.filter(within, (row) => row.bot !== true);
  yield* Effect8.annotateCurrentSpan({
    "replay.heads": rows.length,
    "replay.visits": visits.length,
    "replay.robots": within.length - visits.length,
    "replay.whole": whole3
  });
  return { visits, since: from, until: end, whole: whole3, robots: within.length - visits.length };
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
import * as Predicate13 from "effect/Predicate";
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
var when = (value, make4) => Option14.match(value, { onNone: () => ({}), onSome: make4 });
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
var cf_of = (request) => Predicate13.hasProperty(request.source, "cf") ? Option14.getOrElse(decode_cf(request.source.cf), () => ({})) : {};
var cf_unread = (request, read) => {
  const cf = Predicate13.hasProperty(request.source, "cf") ? request.source.cf : void 0;
  return Arr17.filter(
    CF_FIELDS,
    (field2) => Predicate13.hasProperty(cf, field2) && Predicate13.isNotNullish(cf[field2]) && Predicate13.isUndefined(read[field2])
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
var stored_head = (head6, visits) => {
  const { tags, ...bare } = head6;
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
    const head6 = headers[HEAD_HEADER];
    const came = payload.byteLength;
    yield* Effect9.annotateCurrentSpan({ "replay.id": id, "replay.seq": seq, "replay.bytes": came });
    const ahead = head6.started - (yield* Clock4.currentTimeMillis);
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
    const name = replay_name(head6.started, id);
    const body = yield* gzipped(payload);
    const replays = yield* Replays;
    const gate = yield* ReplayGate;
    if (Option14.contains(choice_of(request, gate.cookie), "probe")) {
      yield* Effect9.annotateCurrentSpan({ "replay.probe": true });
      return yield* replays.probe.put({ name, seq, body, head: { ...head6, chunks: seq + 1, ...where } }).pipe(Effect9.catchTag("ErrorReplays", unavailable));
    }
    const visits = yield* ReplayVisits;
    const chunk = { id, name, seq, head: head6, where, agent, bytes: body.byteLength };
    const verdict = yield* visits.coming(chunk);
    if (verdict === "over") return yield* refused(ReplayOver.make(), "visit_over");
    yield* replays.put({ name, seq, body, head: { ...stored_head(head6, visits), chunks: seq + 1, ...where } }).pipe(Effect9.catchTag("ErrorReplays", unavailable));
    yield* visits.kept(chunk);
    if (seq === 0) {
      yield* Effect9.logDebug("replay visit begun").pipe(Effect9.annotateLogs({ "replay.name": name }));
      const events = yield* ReplayEvents;
      yield* events.begun({ name, head: head6, where });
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

// src/heat/server.ts
import * as Arr30 from "effect/Array";
import * as Effect13 from "effect/Effect";
import * as Num6 from "effect/Number";
import * as Option25 from "effect/Option";
import { HttpApiBuilder as HttpApiBuilder3 } from "effect/http-api";

// src/heat/api.ts
import * as Schema17 from "effect/Schema";
import { HttpApi as HttpApi3, HttpApiEndpoint as HttpApiEndpoint3, HttpApiGroup as HttpApiGroup3 } from "effect/http-api";

// src/heat/answer.ts
import * as Schema16 from "effect/Schema";

// src/heat/shape.ts
import * as Schema15 from "effect/Schema";
var HeatDevice = Schema15.Literals(["phone", "tablet", "desktop"]);
var HeatVain = Schema15.Literals(["rage", "dead"]);
var Px2 = Schema15.Int;
var Name = Schema15.String.check(Schema15.isMaxLength(60));
var HeatTap = Schema15.Struct({
  /** Across the page. */
  x: Px2,
  /** Down the window, and how far down the page the window was: together, down the page. */
  y: Px2,
  top: Px2,
  /** Their window. */
  w: Px2,
  h: Px2,
  /** The page's height as they had it, when the visit says. */
  page: Schema15.optionalKey(Px2),
  /** On what stays in place as the page scrolls (a bar, a header), when the visit says. */
  fixed: Schema15.optionalKey(Schema15.Literal(true)),
  vain: Schema15.optionalKey(HeatVain),
  /** A few words of the control tapped, as the recording has them: never of a field, nor of what is masked. */
  name: Schema15.optionalKey(Name)
});
var HeatReach = Schema15.Struct({ y: Px2, w: Px2, h: Px2, page: Schema15.optionalKey(Px2) });
var HeatSum = Schema15.Struct({ taps: Schema15.Array(HeatTap), reach: Schema15.Array(HeatReach) });
var Heat = Schema15.Struct({ phone: HeatSum, tablet: HeatSum, desktop: HeatSum });
var HeatPart = Schema15.Struct({ path: Schema15.String, device: HeatDevice, sum: HeatSum });
var At2 = Schema15.Finite;
var Size = { w: Schema15.optionalKey(Schema15.Finite), h: Schema15.optionalKey(Schema15.Finite), page: Schema15.optionalKey(Schema15.Finite) };
var Spot = { x: Schema15.Finite, y: Schema15.Finite, name: Schema15.optionalKey(Schema15.String) };
var HeatDoing = Schema15.Union([
  Schema15.Struct({ k: Schema15.Literal("page"), at: At2, path: Schema15.String, ...Size }),
  Schema15.Struct({ k: Schema15.Literal("view"), at: At2, ...Size }),
  Schema15.Struct({ k: Schema15.Literal("scroll"), at: At2, x: Schema15.Finite, y: Schema15.Finite, page: Size.page }),
  Schema15.Struct({ k: Schema15.Literal("depth"), at: At2, path: Schema15.String, pct: Schema15.Finite }),
  Schema15.Struct({
    k: Schema15.Literal("tap"),
    at: At2,
    ...Spot,
    page: Size.page,
    fixed: Schema15.optionalKey(Schema15.Boolean),
    /** What draws its own answer (a canvas): quick taps on it are no rage. */
    drawn: Schema15.optionalKey(Schema15.Boolean)
  }),
  Schema15.Struct({ k: Schema15.Literals(["rage", "dead"]), at: At2, ...Spot })
]);

// src/heat/answer.ts
var HeatAnswer = Schema16.Struct({
  heat: Heat,
  /** The visits it is of: those read that opened the page. */
  visits: Schema16.Int,
  /** Visits that opened it and could not be read: nothing left of them, or too large to. */
  unread: Schema16.Int,
  /** Where the next answer goes on from; none, when this was the last. */
  cursor: Schema16.NullOr(Schema16.String)
});
var HeatPage = Schema16.Struct({ path: Schema16.String, visits: Schema16.Int });
var HeatPages = Schema16.Struct({
  pages: Schema16.Array(HeatPage),
  /** The visits they were counted over. */
  visits: Schema16.Int,
  /** Every visit of the period was counted: more than the most one answer reads, and it was not. */
  whole: Schema16.Boolean
});

// src/heat/api.ts
var Moment3 = Schema17.FiniteFromString.check(Schema17.isBetween({ minimum: 0, maximum: 864e13 }));
var Period = { since: Moment3, until: Moment3 };
var HeatGroup = class extends HttpApiGroup3.make("heat").add(
  HttpApiEndpoint3.get("sum", "/heat", {
    query: {
      path: Schema17.String.check(Schema17.isMaxLength(300)),
      ...Period,
      cursor: Schema17.optional(Schema17.String.check(Schema17.isMaxLength(2e3)))
    },
    success: HeatAnswer,
    error: ReplayUnavailable
  }),
  HttpApiEndpoint3.get("pages", "/heat/pages", { query: Period, success: HeatPages, error: ReplayUnavailable })
).middleware(ReplayWatcher) {
};
var HeatApi = class extends HttpApi3.make("replay-heat").add(HeatGroup) {
};

// src/heat/follow.ts
import * as Arr19 from "effect/Array";
import * as Option16 from "effect/Option";
import * as Order6 from "effect/Order";
import * as Predicate14 from "effect/Predicate";

// src/heat/sum.ts
import * as Arr18 from "effect/Array";
import * as Num5 from "effect/Number";
import * as Option15 from "effect/Option";
import * as Order5 from "effect/Order";
import * as Record12 from "effect/Record";
var TABLET_PX = 600;
var DESKTOP_PX = 1024;
var heat_device = (width) => width < TABLET_PX ? "phone" : width < DESKTOP_PX ? "tablet" : "desktop";
var TAPS = /* @__PURE__ */ Order5.combineAll([
  Order5.mapInput(Order5.Number, (tap) => tap.top + tap.y),
  Order5.mapInput(Order5.Number, (tap) => tap.x),
  Order5.mapInput(Order5.Number, (tap) => tap.top),
  Order5.mapInput(Order5.Number, (tap) => tap.w),
  Order5.mapInput(Order5.Number, (tap) => tap.h),
  Order5.mapInput(Order5.Number, (tap) => tap.page ?? 0),
  Order5.mapInput(Order5.Number, (tap) => tap.fixed === true ? 1 : 0),
  Order5.mapInput(Order5.String, (tap) => tap.vain ?? ""),
  Order5.mapInput(Order5.String, (tap) => tap.name ?? "")
]);
var REACHES = /* @__PURE__ */ Order5.combineAll([
  Order5.mapInput(Order5.Number, (reach) => reach.y),
  Order5.mapInput(Order5.Number, (reach) => reach.w),
  Order5.mapInput(Order5.Number, (reach) => reach.h),
  Order5.mapInput(Order5.Number, (reach) => reach.page ?? 0)
]);
var sum_of2 = (sums) => ({
  taps: Arr18.sort(
    Arr18.flatMap(sums, (sum) => sum.taps),
    TAPS
  ),
  reach: Arr18.sort(
    Arr18.flatMap(sums, (sum) => sum.reach),
    REACHES
  )
});
var heat_sum = (heats) => ({
  phone: sum_of2(Arr18.map(heats, (heat) => heat.phone)),
  tablet: sum_of2(Arr18.map(heats, (heat) => heat.tablet)),
  desktop: sum_of2(Arr18.map(heats, (heat) => heat.desktop))
});
var heat_of = (parts, path) => {
  const on = (device) => sum_of2(Arr18.map(Arr18.filter(parts, (part) => part.path === path && part.device === device), (part) => part.sum));
  return { phone: on("phone"), tablet: on("tablet"), desktop: on("desktop") };
};

// src/heat/follow.ts
var TAPS_MOST = 100;
var OF_TAP_PX = 12;
var OF_TAP_MS = 800;
var GROWN = 1.05;
var heat_path = (address) => {
  const path = address.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, "").replace(/[?#].*$/s, "");
  return path === "" ? "/" : path;
};
var whole = (value) => Math.round(value);
var heat_parts = (doings, rage) => {
  const cells = /* @__PURE__ */ new Map();
  const now = { path: Option16.none(), w: 0, h: 0, x: 0, top: 0, page: 0, y: 0 };
  const burst = { taps: [], of: /* @__PURE__ */ new Map(), drawn: false };
  const marks = [];
  const here = () => now.path.pipe(
    Option16.filter(() => now.w > 0 && now.h > 0),
    Option16.map((path) => {
      const device = heat_device(now.w);
      const key = `${device} ${path}`;
      const cell = cells.get(key) ?? { path, device, taps: [], w: 0, h: 0, page: 0, y: 0 };
      cells.set(key, cell);
      return cell;
    })
  );
  const seen = () => {
    now.y = Math.max(now.y, now.top + now.h);
    Option16.map(here(), (cell) => {
      cell.w = whole(now.w);
      cell.h = whole(now.h);
      cell.y = Math.max(cell.y, whole(now.top + now.h));
      cell.page = Math.max(cell.page, whole(now.page));
    });
  };
  const sized = (said2) => {
    now.w = said2.w ?? now.w;
    now.h = said2.h ?? now.h;
    now.page = said2.page ?? now.page;
  };
  const gathered = (doing) => ({
    at: doing.at,
    x: doing.x,
    y: doing.y,
    tap: {
      x: whole(doing.x + now.x),
      y: whole(doing.y),
      top: whole(now.top),
      w: whole(now.w),
      h: whole(now.h),
      ...doing.fixed === true ? { fixed: true } : {},
      ...(doing.name ?? "") === "" ? {} : { name: (doing.name ?? "").slice(0, 60) }
    },
    vain: Option16.none()
  });
  const tapped = (doing, cell) => {
    const tap = gathered(doing);
    cell.taps.push(tap);
    const at = [doing.at, doing.x, doing.y];
    burst.taps = burst_of(burst.taps, at);
    burst.of.set(at, tap);
    burst.drawn = burst.taps.length > 1 && burst.drawn ? true : doing.drawn === true;
    if (rage === "said" || burst.drawn || burst.taps.length < RAGE_TAPS) return;
    Arr19.forEach(burst.taps, (one) => {
      const of = burst.of.get(one);
      if (Predicate14.isNotUndefined(of)) of.vain = Option16.some("rage");
    });
  };
  Arr19.forEach(doings, (doing) => {
    if ((doing.k === "tap" || doing.k === "dead") && doing.x === 0 && doing.y === 0) return;
    switch (doing.k) {
      case "page":
        now.path = Option16.some(heat_path(doing.path));
        now.page = 0;
        now.x = 0;
        now.top = 0;
        now.y = 0;
        burst.taps = [];
        sized(doing);
        return seen();
      case "view":
        sized(doing);
        return seen();
      case "scroll":
        now.x = doing.x;
        now.top = Math.max(0, doing.y);
        sized(Predicate14.isUndefined(doing.page) ? {} : { page: doing.page });
        return seen();
      case "depth": {
        const page = doing.pct > 0 && doing.pct < 100 ? now.y * 100 / doing.pct : now.y;
        if (Option16.contains(now.path, heat_path(doing.path)) && page > now.page * GROWN) now.page = page;
        return seen();
      }
      case "tap":
        sized(Predicate14.isUndefined(doing.page) ? {} : { page: doing.page });
        seen();
        return void Option16.map(here(), (cell) => tapped(doing, cell));
      case "rage":
      case "dead":
        return void marks.push({ vain: doing.k, at: doing.at, x: doing.x, y: doing.y, made: Option16.map(here(), (cell) => ({ cell, tap: gathered(doing) })) });
    }
  });
  const all4 = Arr19.flatMap(Arr19.fromIterable(cells.values()), (cell) => cell.taps);
  const apart = (tap, mark) => Math.hypot(tap.x - mark.x, tap.y - mark.y);
  Arr19.forEach(
    Arr19.sort(marks, Order6.mapInput(Order6.Number, (mark) => mark.vain === "dead" ? 0 : 1)),
    (mark) => {
      if (mark.vain === "rage") {
        const of = Arr19.filter(all4, (tap) => apart(tap, mark) < RAGE_PX && Math.abs(tap.at - mark.at) <= RAGE_MS);
        return Arr19.forEach(of, (tap) => {
          tap.vain = Option16.some("rage");
        });
      }
      const near = Arr19.filter(all4, (tap) => apart(tap, mark) <= OF_TAP_PX && Math.abs(tap.at - mark.at) <= OF_TAP_MS);
      const nearest = Arr19.head(Arr19.sort(near, Order6.mapInput(Order6.Number, (tap) => Math.abs(tap.at - mark.at))));
      Option16.match(nearest, {
        onSome: (tap) => {
          tap.vain = Option16.some("dead");
        },
        // A dead tap no event says: the story's own word of where it was.
        onNone: () => void Option16.map(mark.made, ({ cell, tap }) => {
          tap.vain = Option16.some("dead");
          cell.taps.push(tap);
        })
      });
    }
  );
  return Arr19.map(Arr19.fromIterable(cells.values()), (cell) => {
    const page = cell.page > 0 ? { page: Math.max(cell.page, cell.y) } : {};
    return {
      path: cell.path,
      device: cell.device,
      sum: sum_of2([
        {
          taps: Arr19.map(Arr19.take(cell.taps, TAPS_MOST), ({ tap, vain }) => ({
            ...tap,
            ...page,
            ...Option16.match(vain, { onNone: () => ({}), onSome: (said2) => ({ vain: said2 }) })
          })),
          reach: [{ y: cell.y, w: cell.w, h: cell.h, ...page }]
        }
      ])
    };
  });
};

// src/heat/visits.ts
import * as Arr29 from "effect/Array";
import * as Context5 from "effect/Context";
import * as Effect12 from "effect/Effect";
import * as Layer9 from "effect/Layer";
import * as Option23 from "effect/Option";
import * as Order9 from "effect/Order";
import * as Record14 from "effect/Record";
import * as Schema23 from "effect/Schema";

// src/domain/log.ts
import * as Arr20 from "effect/Array";
import * as Option17 from "effect/Option";
import * as Predicate15 from "effect/Predicate";
import * as Rec from "effect/Record";
import * as Schema18 from "effect/Schema";
var At3 = Schema18.Finite;
var Px3 = Schema18.Int;
var Side = Schema18.Union([
  Schema18.TaggedStruct("Scroll", { at: At3, x: Px3, y: Px3, height: Schema18.optionalKey(Px3) }),
  Schema18.TaggedStruct("Pointer", { at: At3, x: Px3, y: Px3 }),
  Schema18.TaggedStruct("Press", { at: At3, x: Px3, y: Px3 }),
  Schema18.TaggedStruct("Tap", { at: At3, x: Px3, y: Px3, height: Px3, fixed: Schema18.Boolean }),
  Schema18.TaggedStruct("Viewport", { at: At3, width: Px3, height: Px3 }),
  Schema18.TaggedStruct("Visibility", { at: At3, visible: Schema18.Boolean }),
  Schema18.TaggedStruct("Page", { at: At3, path: Schema18.String }),
  Schema18.TaggedStruct("Story", { at: At3, mark: StoryMark }),
  Schema18.TaggedStruct("Canvas", { at: At3, id: Schema18.Int, x: Px3, y: Px3, width: Px3, height: Px3, ...CanvasFrame.fields }),
  Schema18.TaggedStruct("CanvasGone", { at: At3, id: Schema18.Int })
]);
var LogChunk = Schema18.Struct({
  format: Schema18.Literal(LOG_FORMAT),
  wire: Schema18.Int,
  build: Schema18.String,
  frames: Schema18.Array(Schema18.Unknown),
  side: Schema18.Array(Side)
});
var LogChunkJson = Schema18.fromJsonString(LogChunk);
var LogChunkShell = Schema18.Struct({ ...LogChunk.fields, side: Schema18.Array(Schema18.Unknown) });
var decode_shell = Schema18.decodeUnknownOption(LogChunkShell);
var decode_side = Schema18.decodeUnknownOption(Side);
var log_chunk_of = (value) => Option17.map(decode_shell(value), (shell) => ({
  ...shell,
  side: Arr20.getSomes(Arr20.map(shell.side, (item) => decode_side(item)))
}));

// src/marks/format.ts
import * as Arr21 from "effect/Array";
import * as Option18 from "effect/Option";
import * as Schema20 from "effect/Schema";

// src/marks/fields.ts
import * as Effect10 from "effect/Effect";
import * as Schema19 from "effect/Schema";
var Whole = (minimum, maximum) => Schema19.Int.check(Schema19.isBetween({ minimum, maximum }));
var maybe = (schema) => schema.pipe(
  Schema19.catchDecoding(() => Effect10.succeedNone),
  Schema19.optionalKey
);
var or = (schema, fallback) => schema.pipe(
  Schema19.catchDecoding(() => Effect10.succeedSome(fallback)),
  Schema19.withDecodingDefault(Effect10.succeed(fallback))
);

// src/marks/plain.ts
var MARKS_FORMAT = "tt1";
var MAX_RECORDING_MS = 30 * 60 * 1e3;
var MAX_MS = 4 * 60 * 60 * 1e3;
var MARKS_MAX_CHUNKS = 400;

// src/marks/format.ts
var Ms2 = Whole(0, MAX_MS);
var Px4 = Whole(-1e6, 1e6);
var Size2 = Whole(0, 1e6);
var Text2 = (max2) => Schema20.String.check(Schema20.isMaxLength(max2));
var PageMark = Schema20.Struct({ k: Schema20.Literal("page"), t: Ms2, path: Text2(300), title: Text2(200), w: Size2, h: Size2, dh: Size2 });
var ResizeMark = Schema20.Struct({ k: Schema20.Literal("resize"), t: Ms2, w: Size2, h: Size2, dh: Size2 });
var ScrollMark = Schema20.Struct({ k: Schema20.Literal("scroll"), t: Ms2, x: Px4, y: Px4 });
var MoveMark = Schema20.Struct({ k: Schema20.Literal("move"), t: Ms2, x: Px4, y: Px4 });
var TouchMark = Schema20.Struct({ k: Schema20.Literal("touch"), t: Ms2, x: Px4, y: Px4 });
var ClickMark = Schema20.Struct({ k: Schema20.Literal("click"), t: Ms2, x: Px4, y: Px4, tag: Text2(20), text: Text2(60) });
var HiddenMark = Schema20.Struct({ k: Schema20.Literal("hidden"), t: Ms2 });
var VisibleMark = Schema20.Struct({ k: Schema20.Literal("visible"), t: Ms2 });
var MarkEvent = Schema20.Union([
  Schema20.Struct({ k: Schema20.Literal("start"), t: Ms2, format: Schema20.Literal(MARKS_FORMAT) }),
  PageMark,
  ResizeMark,
  ScrollMark,
  MoveMark,
  TouchMark,
  ClickMark,
  Schema20.Struct({ k: Schema20.Literal("key"), t: Ms2 }),
  HiddenMark,
  VisibleMark,
  Schema20.Struct({ k: Schema20.Literal("link"), t: Ms2, href: Text2(300), text: Text2(60) }),
  Schema20.Struct({ k: Schema20.Literal("chat"), t: Ms2 }),
  Schema20.Struct({ k: Schema20.Literal("wrote"), t: Ms2 }),
  Schema20.Struct({ k: Schema20.Literal("copy"), t: Ms2, text: Schema20.optional(Text2(80)) }),
  Schema20.Struct({
    k: Schema20.Literal("depth"),
    t: Ms2,
    path: Text2(300),
    pct: Schema20.Finite.check(Schema20.isBetween({ minimum: 0, maximum: 100 }))
  }),
  Schema20.Struct({ k: Schema20.Literal("error"), t: Ms2, what: Text2(300), where: Text2(200) }),
  Schema20.Struct({
    k: Schema20.Literal("request"),
    t: Ms2,
    method: Text2(10),
    path: Text2(200),
    status: Whole(0, 999),
    ms: Size2
  }),
  Schema20.Struct({ k: Schema20.Literal("dead"), t: Ms2, x: Px4, y: Px4, tag: Text2(20), text: Text2(60) }),
  Schema20.Struct({ k: Schema20.Literal("load"), t: Ms2, path: Text2(200), ms: Size2 }),
  Schema20.Struct({ k: Schema20.Literal("step"), t: Ms2, name: Schema20.String.check(Schema20.isPattern(/^[a-z][a-z0-9-]{0,39}$/)) })
]);
var decode_event = Schema20.decodeUnknownOption(MarkEvent);
var events_of = (chunk) => Arr21.isArray(chunk) ? Arr21.flatMap(chunk, (item) => Option18.toArray(decode_event(item))) : [];

// src/server-marks/store.ts
import * as Arr23 from "effect/Array";
import * as Context4 from "effect/Context";
import * as Effect11 from "effect/Effect";
import * as Layer8 from "effect/Layer";
import * as Option19 from "effect/Option";
import * as Order7 from "effect/Order";
import * as Predicate16 from "effect/Predicate";
import * as Schema22 from "effect/Schema";
import * as Stream5 from "effect/Stream";

// src/marks/visit.ts
import * as Arr22 from "effect/Array";
import * as Schema21 from "effect/Schema";
import * as Str7 from "effect/String";
var Between = (minimum, maximum) => Schema21.Finite.check(Schema21.isBetween({ minimum, maximum }));
var MarksClient = Schema21.Struct({
  time_zone: maybe(Text2(60)),
  languages: maybe(Schema21.Array(Text2(35)).check(Schema21.isMaxLength(5))),
  /** The whole screen's size, in CSS pixels. */
  screen: maybe(Schema21.Tuple([Whole(0, 2e4), Whole(0, 2e4)])),
  pixel_ratio: maybe(Between(0.1, 10)),
  touch_points: maybe(Whole(0, 32)),
  dark: maybe(Schema21.Boolean),
  reduced_motion: maybe(Schema21.Boolean),
  /** Opened from the home screen, as an app. */
  standalone: maybe(Schema21.Boolean),
  cores: maybe(Whole(0, 1024)),
  /** Gigabytes, rounded, and only in Chromium. */
  memory: maybe(Between(0, 1024)),
  /** `4g`, `3g`: what Chromium thinks of the connection. */
  connection: maybe(Text2(10)),
  save_data: maybe(Schema21.Boolean),
  /** The page they landed on. */
  landing: maybe(Text2(300)),
  /** The page they came from, as much of it as their browser tells. */
  referrer: maybe(Text2(300)),
  utm: maybe(
    Schema21.Struct({
      source: maybe(Text2(100)),
      medium: maybe(Text2(100)),
      campaign: maybe(Text2(100)),
      term: maybe(Text2(100)),
      content: maybe(Text2(100))
    })
  ),
  /** Came through an ad: `gclid` (Google), `fbclid` (Meta), …: the name, never the id. */
  ad: maybe(Text2(20)),
  /** Has written in the product's chat on an earlier visit (`ReplayMarksTags.wrote`, as the visit started). */
  chatted_before: maybe(Schema21.Boolean)
});
var count = or(Whole(0, 1e5), 0);
var MarksSummary = Schema21.Struct({
  clicks: count,
  /** Bursts of 3 or more clicks on one spot within a second, which says something did not work. */
  rage: count,
  /** Time they moved, scrolled, clicked or typed, without gaps over 10 seconds. */
  active_ms: or(Whole(0, MAX_MS), 0),
  input: or(Schema21.Literals(["mouse", "touch", ""]), ""),
  /** 1 opened the chat, 2 wrote in it. */
  chat: or(Schema21.Literals([0, 1, 2]), 0),
  /** Sites they left for, through links. */
  left_for: or(Schema21.Array(Text2(100)).check(Schema21.isMaxLength(20)), []),
  /** How far down a page they got, at most, in %. */
  depth: or(Whole(0, 100), 0),
  copies: count,
  /** Times they switched to another tab or app. */
  hidden: count,
  /** Each page and how long they were on it. */
  pages: or(Schema21.Array(Schema21.Tuple([Text2(200), Whole(0, MAX_MS)])).check(Schema21.isMaxLength(50)), []),
  /**
   * What the visit's story says so far (v0.4.0, `effect-session-replay/story`): errors, requests failed and
   * slow, rage (the tally's own) and dead taps, the slowest load, the product's steps reached. What a
   * product's list filters by; a chunk from before has none.
   */
  story: maybe(StorySummary)
});
var Said = (minimum, maximum) => Schema21.NumberFromString.check(Schema21.isInt(), Schema21.isBetween({ minimum, maximum }));
var LANGUAGE2 = /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8}){0,6}$/;
var MarksAddress = Schema21.Struct({
  /** The visit: a UUID, made by the tab. */
  id: Schema21.String.check(Schema21.isUUID()),
  seq: Said(0, MARKS_MAX_CHUNKS - 1),
  /** Ms from the recording's start to this chunk's last event. */
  d: Said(0, MAX_MS),
  /** Every page so far, `/,/en/me` (`paths_of`). */
  paths: Schema21.String.check(Schema21.isMaxLength(4e3)),
  /** What they did so far. */
  s: MarksSummary.pipe(Schema21.fromJsonString, maybe),
  /** The recording's format; rrweb's chunks, before, had none. */
  f: maybe(Schema21.Literal(MARKS_FORMAT)),
  /** The page's language, as the product says it (`ReplayMarksTags.language`). */
  lang: maybe(Schema21.String.check(Schema21.isMaxLength(35), Schema21.isPattern(LANGUAGE2))),
  /** The window, as the visit started. */
  w: maybe(Said(1, 1e4)),
  h: maybe(Said(1, 1e4)),
  /** The host they came from, when another site's. */
  ref: maybe(Schema21.String.check(Schema21.isMaxLength(200))),
  e: MarksClient.pipe(Schema21.fromJsonString, maybe)
});
var marks_chunk_key = (id, seq) => `${id}/${String(seq).padStart(4, "0")}`;
var marks_prefix = (id) => `${id}/`;
var marks_seq_of = (id, key) => {
  const prefix = marks_prefix(id);
  const seq = key.slice(prefix.length);
  return key.startsWith(prefix) && /^\d{1,5}$/.test(seq) ? Number(seq) : null;
};

// src/server-marks/store.ts
var MarksFormat = Schema22.Literals([MARKS_FORMAT, "rrweb"]);
var MarksChunks = Schema22.Struct({
  seqs: Schema22.Array(Schema22.Int),
  format: MarksFormat
});
var MarksStore = class _MarksStore extends Context4.Service()("effect-session-replay/MarksStore") {
  /** Over the product's bucket (`ReplayStorage`). */
  static layer = Layer8.effect(
    _MarksStore,
    ReplayObjects.useSync((objects) => _MarksStore.of(make3(objects)))
  ).pipe(Layer8.provide(ReplayObjects.layer));
  /** Over a bucket in hand. */
  static layerFrom = (bucket) => Layer8.succeed(_MarksStore, _MarksStore.of(make3(objects_of(bucket))));
  /** Over a bucket in memory: what the tests write and read. */
  static layerTest = (objects = memory_bucket()) => _MarksStore.layerFrom(objects);
};
var stored2 = (effect6) => Effect11.catchTag(effect6, "ErrorBucket", unanswered);
var chunks_of = (objects, id) => stored2(
  listed(objects, { prefix: marks_prefix(id), limit: LIST_MOST, include: ["customMetadata"] }).pipe(
    Stream5.take(MARKS_MAX_CHUNKS * 2),
    Stream5.runCollect
  )
);
var not_found = (key) => ErrorReplays.make({ reason: "not_found", key });
var plain2 = (objects) => ({
  put: Effect11.fn("replay.marks_store.put")(function* ({ id, seq, body, format }) {
    yield* Effect11.annotateCurrentSpan({ "replay.id": id, "replay.seq": seq, "replay.bytes": body.byteLength });
    yield* stored2(objects.put(marks_chunk_key(id, seq), body, Predicate16.isUndefined(format) ? void 0 : { format }));
  }),
  open: Effect11.fn("replay.marks_store.open")(function* (id) {
    const kept = yield* chunks_of(objects, id);
    const seqs = Arr23.sort(
      Arr23.getSomes(Arr23.map(kept, (object) => Option19.fromNullOr(marks_seq_of(id, object.key)))),
      Order7.Number
    );
    const format = Arr23.some(kept, (object) => object.customMetadata?.["format"] === MARKS_FORMAT) ? MARKS_FORMAT : "rrweb";
    yield* Effect11.annotateCurrentSpan({ "replay.id": id, "replay.chunks": seqs.length, "replay.format": format });
    return { seqs, format };
  }),
  chunk: Effect11.fn("replay.marks_store.chunk")(function* (id, seq) {
    yield* Effect11.annotateCurrentSpan({ "replay.id": id, "replay.seq": seq });
    const key = marks_chunk_key(id, seq);
    const kept = yield* stored2(objects.get(key));
    return yield* Effect11.fromOption(kept, () => not_found(key));
  }),
  forget: Effect11.fn("replay.marks_store.forget")(function* (id) {
    const kept = yield* chunks_of(objects, id);
    yield* Effect11.annotateCurrentSpan({ "replay.id": id, "replay.chunks": kept.length });
    yield* stored2(
      delete_all(
        objects,
        Arr23.map(kept, (object) => object.key)
      )
    );
    return kept.length;
  })
});
var make3 = (objects) => {
  const probes = plain2(objects_under(objects, PROBES));
  return {
    ...plain2(objects),
    probe: {
      put: probes.put,
      take: Effect11.fn("replay.marks_probe.take")(function* (id) {
        const { format, seqs } = yield* probes.open(id);
        yield* Effect11.annotateCurrentSpan({ "replay.chunks": seqs.length });
        if (seqs.length === 0) return yield* not_found(marks_prefix(id));
        const chunks = yield* Effect11.forEach(seqs, (seq) => probes.chunk(id, seq), { concurrency: AT_ONCE });
        yield* probes.forget(id);
        return { format, chunks };
      })
    },
    drawn: (id, report) => stored2(keep_drawn(objects, id, report)),
    undrawn: (since) => stored2(count_drawn(objects, since))
  };
};

// src/heat/dom.ts
import * as Arr26 from "effect/Array";
import * as Option21 from "effect/Option";
import * as Predicate19 from "effect/Predicate";

// src/player-dom/wire.ts
import * as Arr24 from "effect/Array";
import * as Predicate17 from "effect/Predicate";
var is_fields = (value) => Predicate17.isObjectOrArray(value);
var objects_of2 = (value) => Arr24.isArray(value) ? Arr24.filter(value, is_fields) : [];
var field = (value, key) => is_fields(value) ? value[key] : void 0;
var list = (value, key) => objects_of2(field(value, key));
var text_of = (value) => Predicate17.isString(value) ? value : "";
var number = (value) => Predicate17.isNumber(value) && Number.isFinite(value) ? value : void 0;

// src/story/read.ts
import * as Arr25 from "effect/Array";
import * as Option20 from "effect/Option";
import * as Predicate18 from "effect/Predicate";
import * as Record13 from "effect/Record";
var number_in = (value, key) => Option20.filter(Option20.liftPredicate(said_in(value, key), Predicate18.isNumber), Number.isFinite);
var text_in = (value, key, most) => Option20.map(Option20.liftPredicate(said_in(value, key), Predicate18.isString), (said2) => said2.slice(0, most));
var whole2 = (value, at_most = 1e9) => Option20.map(value, (said2) => said2 <= 0 ? 0 : Math.min(at_most, Math.round(said2)));
var place_in = (value, key) => Math.round(Option20.getOrElse(number_in(value, key), () => 0));
var or_empty = (said2) => Option20.getOrElse(said2, () => "");
var READ = {
  error: (value, at) => Option20.map(text_in(value, "what", 300), (what) => ({ k: "error", at, what, where: or_empty(text_in(value, "where", 200)) })),
  request: (value, at) => Option20.map(
    Option20.all({ path: text_in(value, "path", 200), status: whole2(number_in(value, "status"), 999), ms: whole2(number_in(value, "ms")) }),
    ({ path, status, ms }) => ({ k: "request", at, method: Option20.getOrElse(text_in(value, "method", 10), () => "GET"), path, status, ms })
  ),
  rage: (value, at) => Option20.some({ k: "rage", at, x: place_in(value, "x"), y: place_in(value, "y") }),
  dead: (value, at) => Option20.some({
    k: "dead",
    at,
    x: place_in(value, "x"),
    y: place_in(value, "y"),
    tag: or_empty(text_in(value, "tag", 20)),
    text: or_empty(text_in(value, "text", 60))
  }),
  load: (value, at) => number_in(value, "ms").pipe(
    whole2,
    Option20.map((ms) => ({ k: "load", at, path: or_empty(text_in(value, "path", 200)), ms }))
  ),
  step: (value, at) => text_in(value, "name", 40).pipe(
    Option20.filter((name) => STEP.test(name)),
    Option20.map((name) => ({ k: "step", at, name }))
  ),
  away: (value, at) => number_in(value, "ms").pipe(
    whole2,
    Option20.map((ms) => ({ k: "away", at, ms }))
  )
};
var STORY_KINDS = /* @__PURE__ */ Record13.keys(READ);
var mark_of = (value) => {
  if (!Predicate18.isObject(value)) return void 0;
  const kind = Arr25.findFirst(STORY_KINDS, (each) => each === said_in(value, "k"));
  return Option20.all([kind, number_in(value, "at")]).pipe(
    Option20.flatMap(([k, at]) => READ[k](value, at)),
    Option20.getOrUndefined
  );
};

// src/heat/dom.ts
var CONTROLS = /* @__PURE__ */ new Set(["a", "button", "label", "summary"]);
var FIELDS = /* @__PURE__ */ new Set(["input", "textarea", "select", "option", "script", "style", "noscript"]);
var WORDS_WALKED = 200;
var naming = () => {
  const nodes = /* @__PURE__ */ new Map();
  const waiting = [];
  const learn = (node, up) => {
    const kids = list(node, "childNodes");
    const type = field(node, "type");
    const attributes = field(node, "attributes");
    const tag = text_of(field(node, "tagName"));
    nodes.set(field(node, "id"), {
      tag,
      label: text_of(field(attributes, "aria-label")),
      control: CONTROLS.has(tag) || field(attributes, "role") === "button",
      silent: FIELDS.has(tag) || is_left_out(node) || Predicate19.isNotUndefined(field(attributes, "contenteditable")),
      text: type === DOM_NODE.Text ? text_of(field(node, "textContent")) : "",
      up,
      kids: Arr26.map(kids, (kid) => field(kid, "id"))
    });
    Arr26.forEach(kids, (kid) => learn(kid, field(node, "id")));
  };
  const placed = (add) => {
    const id = field(add["node"], "id");
    const parent = nodes.get(add["parentId"]);
    learn(add["node"], add["parentId"]);
    if (Predicate19.isUndefined(parent)) return;
    const before = parent.kids.indexOf(add["nextId"]);
    parent.kids = Arr26.filter(parent.kids, (kid) => kid !== id);
    parent.kids.splice(before < 0 ? parent.kids.length : before, 0, id);
  };
  const drawn = (event) => {
    if (event.type === DOM_EVENT.FullSnapshot) {
      nodes.clear();
      return learn(data_field(event, "node"), void 0);
    }
    Arr26.forEach(list(event.data, "removes"), (gone2) => {
      const parent = nodes.get(gone2["parentId"]);
      if (Predicate19.isNotUndefined(parent)) parent.kids = Arr26.filter(parent.kids, (kid) => kid !== gone2["id"]);
    });
    Arr26.forEach(list(event.data, "adds"), placed);
    Arr26.forEach(list(event.data, "texts"), (said2) => {
      const node = nodes.get(said2["id"]);
      if (Predicate19.isNotUndefined(node)) node.text = text_of(said2["value"]);
    });
  };
  const spaced = (id, room) => {
    const node = nodes.get(id);
    if (Predicate19.isUndefined(node) || node.silent || room <= 0) return "";
    return Arr26.reduce(
      node.kids,
      node.text,
      (said2, kid) => said2.length >= room ? said2 : `${said2}${nodes.get(kid)?.tag === "" ? spaced(kid, room - said2.length) : ` ${spaced(kid, room - said2.length)} `}`
    );
  };
  const held = (id) => {
    const node = nodes.get(id);
    return Predicate19.isUndefined(node) ? [] : [{ ...node, id }, ...held(node.up)];
  };
  return {
    /** The picture, or a change to it: kept until a tap asks. */
    changed: (event) => {
      if (event.type === DOM_EVENT.FullSnapshot) waiting.length = 0;
      waiting.push(event);
    },
    /** What a tap on a node was on, in a few words; and whether that draws its own answer. */
    of: (id) => {
      Arr26.forEach(waiting, drawn);
      waiting.length = 0;
      const holders = held(id);
      const on = Option21.orElse(
        Arr26.findFirst(holders, (node) => node.control),
        () => Arr26.head(holders)
      );
      const name = Option21.map(on, (node) => words_kept(node.label === "" ? spaced(node.id, WORDS_WALKED) : node.label, 60));
      return {
        name: Arr26.some(holders, (node) => node.silent) ? Option21.none() : Option21.filter(name, (words) => words !== "" && !words.includes("**")),
        drawn: Arr26.some(holders, (node) => node.tag === "canvas")
      };
    }
  };
};
var height = (page) => Option21.match(Option21.fromUndefinedOr(number(page)), { onNone: () => ({}), onSome: (said2) => ({ page: said2 }) });
var is_custom = (event, tag) => event.type === DOM_EVENT.Custom && data_field(event, "tag") === tag;
var heat_of_dom = (events) => {
  const names = naming();
  const says_pages = Arr26.some(events, (event) => is_custom(event, PAGE_TAG));
  const on = { document: void 0 };
  const picture = (event) => {
    const at = event.timestamp;
    const size2 = { w: number(data_field(event, "width")) ?? 0, h: number(data_field(event, "height")) ?? 0, ...height(data_field(event, "page")) };
    return says_pages ? [{ k: "view", at, ...size2 }] : [{ k: "page", at, path: text_of(data_field(event, "href")), ...size2 }];
  };
  const changed = (event) => {
    const at = event.timestamp;
    const id = data_field(event, "id");
    const x = number(data_field(event, "x")) ?? 0;
    const y = number(data_field(event, "y")) ?? 0;
    switch (data_field(event, "source")) {
      case DOM_SOURCE.Mutation:
        names.changed(event);
        return [];
      case DOM_SOURCE.ViewportResize:
        return [{ k: "view", at, w: number(data_field(event, "width")) ?? 0, h: number(data_field(event, "height")) ?? 0 }];
      case DOM_SOURCE.Scroll:
        return id === on.document ? [{ k: "scroll", at, x, y, ...height(data_field(event, "page")) }] : [];
      case DOM_SOURCE.MouseInteraction: {
        if (data_field(event, "type") !== DOM_CLICK) return [];
        const { name, drawn } = names.of(id);
        return [{ k: "tap", at, x, y, drawn, ...Option21.match(name, { onNone: () => ({}), onSome: (said2) => ({ name: said2 }) }) }];
      }
      default:
        return [];
    }
  };
  return heat_parts(
    Arr26.flatMap(events, (event) => {
      const at = event.timestamp;
      if (event.type === DOM_EVENT.Meta) return picture(event);
      if (event.type === DOM_EVENT.IncrementalSnapshot) return changed(event);
      if (event.type === DOM_EVENT.FullSnapshot) {
        names.changed(event);
        on.document = field(data_field(event, "node"), "id");
        const offset = data_field(event, "initialOffset");
        return [{ k: "scroll", at, x: number(field(offset, "left")) ?? 0, y: number(field(offset, "top")) ?? 0 }];
      }
      if (is_custom(event, PAGE_TAG)) return [{ k: "page", at, path: text_of(field(data_field(event, "payload"), "path")) }];
      if (!is_custom(event, STORY_TAG)) return [];
      const mark = mark_of(data_field(event, "payload"));
      if (Predicate19.isUndefined(mark)) return [];
      if (mark.k === "rage") return [{ k: "rage", at: mark.at, x: mark.x, y: mark.y }];
      return mark.k === "dead" ? [{ k: "dead", at: mark.at, x: mark.x, y: mark.y, ...mark.text === "" ? {} : { name: mark.text } }] : [];
    }),
    "said"
  );
};

// src/heat/log.ts
import * as Arr27 from "effect/Array";
import * as Option22 from "effect/Option";
import * as Order8 from "effect/Order";
import * as Predicate20 from "effect/Predicate";
var SWIPE_MS = 700;
var by_time = /* @__PURE__ */ Order8.mapInput(Order8.Number, (item) => item.at);
var swiped = (after, at) => Option22.exists(
  Arr27.findFirst(after, (item) => item._tag === "Scroll" || item._tag === "Page" || item._tag === "Press"),
  (item) => item._tag === "Scroll" && item.at - at <= SWIPE_MS
);
var height2 = (page) => Predicate20.isUndefined(page) ? {} : { page };
var heat_of_log = (side) => {
  const samples = Arr27.sort(side, by_time);
  const says_taps = Arr27.some(samples, (item) => item._tag === "Tap" || item._tag === "Scroll" && Predicate20.isNotUndefined(item.height));
  const has_mouse = Arr27.some(samples, (item) => item._tag === "Pointer");
  return heat_parts(
    Arr27.flatMap(samples, (item, index) => {
      const at = item.at;
      switch (item._tag) {
        case "Page":
          return [{ k: "page", at, path: item.path }];
        case "Viewport":
          return [{ k: "view", at, w: item.width, h: item.height }];
        case "Scroll":
          return [{ k: "scroll", at, x: item.x, y: item.y, ...height2(item.height) }];
        case "Tap":
          return [{ k: "tap", at, x: item.x, y: item.y, ...height2(item.height), fixed: item.fixed === true }];
        case "Press":
          return says_taps || !has_mouse && swiped(samples.slice(index + 1), at) ? [] : [{ k: "tap", at, x: item.x, y: item.y }];
        case "Story":
          return item.mark.k === "rage" ? [{ k: "rage", at: item.mark.at, x: item.mark.x, y: item.mark.y }] : item.mark.k === "dead" ? [{ k: "dead", at: item.mark.at, x: item.mark.x, y: item.mark.y, ...item.mark.text === "" ? {} : { name: item.mark.text } }] : [];
        case "Pointer":
        case "Visibility":
        case "Canvas":
        case "CanvasGone":
          return [];
      }
    }),
    "said"
  );
};

// src/heat/marks.ts
import * as Arr28 from "effect/Array";
var named4 = (text) => text === "" ? {} : { name: text };
var doing_of = (event) => {
  const at = event.t;
  switch (event.k) {
    case "page":
      return [{ k: "page", at, path: event.path, w: event.w, h: event.h, page: event.dh }];
    case "resize":
      return [{ k: "view", at, w: event.w, h: event.h, page: event.dh }];
    case "scroll":
      return [{ k: "scroll", at, x: event.x, y: event.y }];
    case "depth":
      return [{ k: "depth", at, path: event.path, pct: event.pct }];
    case "click":
      return [{ k: "tap", at, x: event.x, y: event.y, ...named4(event.text), drawn: event.tag === "canvas" }];
    case "dead":
      return [{ k: "dead", at, x: event.x, y: event.y, ...named4(event.text) }];
    case "start":
    case "move":
    case "touch":
    case "key":
    case "hidden":
    case "visible":
    case "link":
    case "chat":
    case "wrote":
    case "copy":
    case "error":
    case "request":
    case "load":
    case "step":
      return [];
  }
};
var heat_of_marks = (events) => heat_parts(Arr28.flatMap(events, doing_of), "bursts");

// src/heat/visits.ts
var HeatPeriod = Schema23.Struct({ since: Schema23.Finite, until: Schema23.Finite });
var HeatListed = Schema23.Struct({
  id: Schema23.String,
  /** What its chunks weigh as kept, gzipped, and how many there are. */
  bytes: Schema23.Finite,
  chunks: Schema23.Finite,
  /** Anything that finds this visit's place in the list again. */
  cursor: Schema23.String
});
var HeatFound = Schema23.Struct({ visits: Schema23.Array(HeatListed), cursor: Schema23.Option(Schema23.String) });
var HEADS_PAGE = 500;
var HEADS_MOST = 5e3;
var PAGES_MOST = 200;
var HeatVisits = class _HeatVisits extends Context5.Service()("effect-session-replay/HeatVisits") {
  /** Over the core's own store: visits kept as Effect UI's log, or in the DOM format. */
  static of_replays = Layer9.effect(
    _HeatVisits,
    Replays.useSync((replays) => _HeatVisits.of({ ...over_heads(replays), read: read_replay(replays) }))
  );
  /** Over a marks product's bucket, and its own list. */
  static of_marks = (list2) => Layer9.effect(
    _HeatVisits,
    MarksStore.useSync((store) => _HeatVisits.of({ ...list2, read: read_marks(store) }))
  );
};
var BY_VISITS = Order9.combine(
  Order9.mapInput(Order9.flip(Order9.Number), (page) => page.visits),
  Order9.mapInput(Order9.String, (page) => page.path)
);
var heat_pages = (visits) => Arr29.take(
  Arr29.sort(
    Arr29.map(
      Record14.toEntries(Arr29.groupBy(Arr29.flatMap(visits, (pages) => Arr29.dedupe(Arr29.map(pages, heat_path))), (path) => path)),
      ([path, opened2]) => ({ path, visits: opened2.length })
    ),
    BY_VISITS
  ),
  PAGES_MOST
);
var HeadsPlace = Schema23.fromJsonString(Schema23.Tuple([Schema23.NullOr(Schema23.String), Schema23.String]));
var place_said = Schema23.encodeSync(HeadsPlace);
var place_read = Schema23.decodeUnknownOption(HeadsPlace);
var opened = (row, path) => Arr29.some(row.pages, (page) => heat_path(page) === path) || row.opened > row.pages.length;
var over_heads = (replays) => {
  const walked = Effect12.fnUntraced(function* (period, from, kept, take11, enough, read) {
    const [page, after] = from;
    const list2 = yield* replays.list(page, HEADS_PAGE);
    const rows = Arr29.filter(list2.replays, (row) => row.name > after && row.started >= period.since && row.started < period.until);
    const all4 = [...kept, ...Arr29.flatMap(rows, (row) => take11(row, page))];
    const past = Arr29.some(list2.replays, (row) => row.started < period.since);
    const next = past ? Option23.none() : Option23.map(Option23.fromNullOr(list2.cursor), (cursor) => [cursor, ""]);
    const so_far = read + list2.replays.length;
    return Option23.isNone(next) || all4.length >= enough || so_far >= HEADS_MOST ? { kept: all4, next } : yield* walked(period, next.value, all4, take11, enough, so_far);
  });
  return {
    on: Effect12.fn("replay.heat.visits")(function* (asked2) {
      const from = asked2.cursor.pipe(
        Option23.flatMap(place_read),
        Option23.getOrElse(() => [null, ""])
      );
      const { kept, next } = yield* walked(
        asked2,
        from,
        [],
        (row, page) => opened(row, asked2.path) ? [{ id: row.name, bytes: row.bytes, chunks: row.chunks, cursor: place_said([page, row.name]) }] : [],
        asked2.most,
        0
      );
      yield* Effect12.annotateCurrentSpan({ "replay.visits": kept.length });
      const visits = Arr29.take(kept, asked2.most);
      const cut = kept.length > visits.length ? Option23.map(Arr29.last(visits), (visit) => visit.cursor) : Option23.none();
      return { visits, cursor: Option23.orElse(cut, () => Option23.map(next, place_said)) };
    }),
    pages: Effect12.fn("replay.heat.opened")(function* (period) {
      const { kept, next } = yield* walked(period, [null, ""], [], (row) => [row.pages], Number.POSITIVE_INFINITY, 0);
      yield* Effect12.annotateCurrentSpan({ "replay.visits": kept.length });
      return { pages: heat_pages(kept), visits: kept.length, whole: Option23.isNone(next) };
    })
  };
};
var ErrorHeatChunk = class extends Schema23.TaggedError()("ErrorHeatChunk", {
  bytes: Schema23.Int,
  cause: Schema23.Defect()
}) {
};
var ChunkJson = Schema23.fromJsonString(Schema23.Unknown);
var chunk_json = Effect12.fn("replay.heat.chunk")(function* (bytes2) {
  yield* Effect12.annotateCurrentSpan({ "replay.bytes": bytes2.byteLength });
  const damaged = (cause) => ErrorHeatChunk.make({ bytes: bytes2.byteLength, cause });
  const text = yield* Effect12.tryPromise({
    try: () => new Response(new Blob([bytes2]).stream().pipeThrough(new DecompressionStream("gzip"))).text(),
    catch: (cause) => ErrorHeatChunk.make({ bytes: bytes2.byteLength, cause })
  });
  return yield* Schema23.decodeEffect(ChunkJson)(text).pipe(Effect12.mapError(damaged));
});
var chunks_read = (seqs, chunk) => Effect12.forEach(
  seqs,
  (seq) => chunk(seq).pipe(
    Effect12.flatMap(chunk_json),
    Effect12.asSome,
    Effect12.catchTags({
      ErrorHeatChunk: (error) => Effect12.logWarning("replay chunk left out of a heatmap", error.cause).pipe(Effect12.annotateLogs({ "replay.seq": seq }), Effect12.as(Option23.none())),
      ErrorReplays: (error) => error.reason === "not_found" ? Effect12.succeedNone : Effect12.fail(error)
    })
  ),
  { concurrency: AT_ONCE }
).pipe(Effect12.map(Arr29.getSomes));
var BY_T = Order9.mapInput(Order9.Number, (event) => event.t);
var BY_TIMESTAMP = Order9.mapInput(Order9.Number, (event) => event.timestamp);
var parts_of_marks = (chunks) => heat_of_marks(Arr29.sort(Arr29.flatMap(chunks, events_of), BY_T));
var parts_of_dom = (chunks) => heat_of_dom(Arr29.sort(Arr29.flatMap(chunks, (chunk) => Arr29.isArray(chunk) ? Arr29.filter(chunk, is_dom_event) : []), BY_TIMESTAMP));
var parts_of_log = (chunks) => heat_of_log(Arr29.flatMap(Arr29.getSomes(Arr29.map(chunks, log_chunk_of)), (chunk) => chunk.side));
var forgotten = (error) => error.reason === "not_found" ? Effect12.succeed([]) : Effect12.fail(error);
var read_replay = (replays) => Effect12.fn("replay.heat.read")(function* ({ id }) {
  yield* Effect12.annotateCurrentSpan({ "replay.name": id });
  const { replay, chunks } = yield* replays.open(id);
  const read = yield* chunks_read(chunks, (seq) => replays.chunk(id, seq));
  return replay.format === RRWEB_FORMAT ? Arr29.map(parts_of_dom(read), (part) => ({ ...part, path: part.path.slice(0, PATH_KEPT) })) : parts_of_log(read);
}, Effect12.catchTag("ErrorReplays", forgotten));
var read_marks = (store) => Effect12.fn("replay.heat.read")(function* ({ id }) {
  yield* Effect12.annotateCurrentSpan({ "replay.id": id });
  const { seqs, format } = yield* store.open(id);
  const read = yield* chunks_read(seqs, (seq) => store.chunk(id, seq));
  return format === MARKS_FORMAT ? parts_of_marks(read) : parts_of_dom(read);
});

// src/heat/server.ts
var HEAT_MOST = {
  /** Visits. */
  visits: 40,
  /** Their chunks: a call to the bucket each. */
  chunks: 600,
  /** Their bytes as kept, gzipped: some ten times that once read. */
  bytes: 6e6,
  /** One visit's: a larger one is said not to be read, and never is. */
  visit_bytes: 6e6,
  /** Visits read at the same time: each is held whole while it is summed. */
  at_once: 4
};
var heat_taken = (visits) => {
  const [, sums] = Arr30.mapAccum(visits, { bytes: 0, chunks: 0 }, (so_far, visit) => {
    const light = visit.bytes <= HEAT_MOST.visit_bytes;
    const now = { bytes: so_far.bytes + (light ? visit.bytes : 0), chunks: so_far.chunks + (light ? visit.chunks : 0) };
    return [now, { visit, ...now }];
  });
  const fit = Arr30.takeWhile(sums, (sum) => sum.bytes <= HEAT_MOST.bytes && sum.chunks <= HEAT_MOST.chunks);
  return Arr30.map(Arr30.take(sums, Num6.max(1, fit.length)), (sum) => sum.visit);
};
var unanswered2 = (error) => error._tag === "ErrorReplays" ? unavailable(error) : Effect13.andThen(Effect13.logWarning("replay heatmap visits did not answer", error.cause), refused(ReplayUnavailable.make(), "visits"));
var heat_endpoint = /* @__PURE__ */ HttpApiBuilder3.endpoint(
  HeatApi,
  "heat",
  "sum",
  /* @__PURE__ */ Effect13.fn("replay.watch.heat", { kind: "server" })(function* ({ query }) {
    const visits = yield* HeatVisits;
    const path = heat_path(query.path);
    const asked2 = { path, since: query.since, until: query.until, cursor: Option25.fromUndefinedOr(query.cursor), most: HEAT_MOST.visits };
    const found2 = yield* visits.on(asked2).pipe(Effect13.catch(unanswered2));
    const taken = heat_taken(found2.visits);
    const light = Arr30.filter(taken, (visit) => visit.bytes <= HEAT_MOST.visit_bytes);
    const read = yield* Effect13.forEach(light, (visit) => Effect13.map(visits.read(visit), (parts) => ({ parts, heat: heat_of(parts, path) })), {
      concurrency: HEAT_MOST.at_once
    }).pipe(Effect13.catch(unanswered2));
    const nothing = Arr30.countBy(read, ({ parts }) => parts.length === 0);
    const on_page = Arr30.filter(read, ({ parts }) => Arr30.some(parts, (part) => part.path === path));
    const unread = taken.length - light.length + nothing;
    const cut = taken.length < found2.visits.length ? Option25.map(Arr30.last(taken), (visit) => visit.cursor) : found2.cursor;
    yield* Effect13.annotateCurrentSpan({
      "replay.visits": on_page.length,
      "replay.unread": unread,
      "replay.bytes": Num6.sumAll(Arr30.map(light, (visit) => visit.bytes)),
      "replay.more": Option25.isSome(cut)
    });
    return { heat: heat_sum(Arr30.map(on_page, ({ heat }) => heat)), visits: on_page.length, unread, cursor: Option25.getOrNull(cut) };
  })
);
var heat_pages_endpoint = /* @__PURE__ */ HttpApiBuilder3.endpoint(
  HeatApi,
  "heat",
  "pages",
  /* @__PURE__ */ Effect13.fn("replay.watch.heat_pages", { kind: "server" })(function* ({ query }) {
    const visits = yield* HeatVisits;
    return yield* visits.pages(query).pipe(Effect13.catch(unanswered2));
  })
);

// src/handler/index.ts
var ErrorAsked = class extends Schema24.TaggedError()("ErrorAsked", {
  question: Schema24.Literals(["watch", "admits"]),
  cause: Schema24.Defect()
}) {
};
var asked = Effect14.fn("replay.handler.ask")(
  function* (question, ask) {
    const failed = (cause) => ErrorAsked.make({ question, cause });
    const answer = yield* Effect14.try({
      try: () => {
        const said2 = ask();
        return Predicate21.isPromiseLike(said2) ? Effect14.tryPromise({ try: () => said2, catch: failed }) : Effect14.succeed(said2);
      },
      catch: failed
    });
    return yield* answer;
  },
  Effect14.catchTag(
    "ErrorAsked",
    (error) => Effect14.logWarning(`replay: the product's ${error.question} failed, so it is a no`, error.cause).pipe(
      Effect14.as(false)
    )
  )
);
var web_request = (request) => request.source instanceof Request ? request.source : new Request(new URL(request.url, "http://localhost"), { headers: request.headers });
var watcher = (watch) => Layer10.succeed(
  ReplayWatcher,
  ReplayWatcher.of(
    Effect14.fn("replay.watcher.check")(function* (endpoint) {
      const request = yield* HttpServerRequest3.HttpServerRequest;
      const allowed = yield* Option26.match(Option26.fromUndefinedOr(watch), {
        onNone: () => Effect14.succeed(false),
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
    ...Option26.match(Option26.fromUndefinedOr(options.admits), {
      onNone: () => ({}),
      onSome: (admits) => ({ admits: (address) => asked("admits", () => admits(address)) })
    })
  });
  const kept = HeatVisits.of_replays.pipe(Layer10.fresh, Layer10.provideMerge(Layer10.fresh(Replays.layer)));
  const seams = Layer10.mergeAll(kept, Layer10.fresh(ReplayDoorLive)).pipe(
    Layer10.provideMerge(Layer10.mergeAll(ReplayStorage.layer(options.bucket), gate)),
    Layer10.merge(watcher(options.watch))
  );
  const served2 = HttpRouter2.addAll(
    Effect14.all(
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
        mounted("POST", `${base}/admin/replays/:name/forget`, watch_forget_endpoint),
        mounted("GET", `${base}/admin/heat`, heat_endpoint),
        mounted("GET", `${base}/admin/heat/pages`, heat_pages_endpoint)
      ],
      { concurrency: 1 }
    )
  );
  return over_seams(served2, seams);
};
var is_replay_path = (path, base = DEFAULT_ENDPOINT) => path.startsWith(`${base}/replay/`) || path === `${base}/admin/replays` || path.startsWith(`${base}/admin/replays/`) || path === `${base}/admin/heat` || path === `${base}/admin/heat/pages`;
var served = Effect14.fn("replay.handler.fetch", { kind: "server" })(function* (app, request) {
  yield* Effect14.annotateCurrentSpan({ "http.method": request.method });
  const context2 = yield* Effect14.context();
  return yield* Effect14.promise(() => app.handler(request, context2));
});
var handler = (options) => {
  const base = options.endpoint ?? DEFAULT_ENDPOINT;
  const app = HttpRouter2.toWebHandler(routes(options), { disableLogger: true });
  return (request) => (
    // effect-allow(no-run): the fetch handler is the edge the platform calls in at, one run a request; the router's layer is built once
    Effect14.runPromise(is_replay_path(new URL(request.url).pathname, base) ? served(app, request) : Effect14.undefined)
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
