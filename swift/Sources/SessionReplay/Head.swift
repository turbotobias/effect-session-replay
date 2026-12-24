import Foundation

/// What a visit says of itself with every chunk (`src/domain/shape.ts`, `ReplayHead`), in the header a chunk
/// travels with. Every limit here is the server's: a head it would refuse is never made.
struct Head: Sendable, Equatable {
  let started: Int
  var last: Int
  private(set) var pages: [String] = []
  private(set) var opened = 0
  var events = 0
  var bytes = 0
  var width: Int
  var height: Int
  var signedIn: Bool
  let about: About
  var tags: [Tag]
  var story = StorySummary()

  /// What the phone and the app say of themselves, once a visit.
  struct About: Sendable, Equatable {
    var build: String
    var language: String?
    var timeZone: String?
    var dark: Bool
    var reducedMotion: Bool
    var pixelRatio: Double
  }

  /// One of the app's words for whose visit it is.
  struct Tag: Sendable, Equatable {
    let name: String
    let value: String
  }

  static let most = 2_048
  static let pagesNamed = 12
  static let pathKept = 80

  /// A screen opened: named while there is room, and counted.
  mutating func open(_ path: String) {
    let page = Words.clip(path, Self.pathKept)
    if pages.last == page { return }
    if pages.count < Self.pagesNamed { pages.append(page) }
    opened += 1
  }

  /// The tags a head may carry, from what the app said: names that are names, values cut, none empty, at most eight.
  static func tags(_ said: [(String, String)]) -> [Tag] {
    let kept = said.compactMap { name, value -> Tag? in
      let cut = Words.clip(value, 120)
      guard !cut.isEmpty, name.wholeMatch(of: #/[a-z][a-z0-9_]{0,23}/#) != nil else { return nil }
      return Tag(name: name, value: cut)
    }
    return Array(kept.prefix(8))
  }

  /// As its header says it: ASCII, and never past what the server takes. Too heavy, it lets go of what the phone
  /// said of itself first, then of the tags, last first, then of the screens' names: they are counted all the same.
  var header: String {
    var text = json(details: true, tags: tags, pages: pages).text(ascii: true)
    var (left, named) = (tags, pages)
    if text.utf8.count > Self.most { text = json(details: false, tags: left, pages: named).text(ascii: true) }
    while text.utf8.count > Self.most, !left.isEmpty || !named.isEmpty {
      if left.isEmpty { named.removeLast() } else { left.removeLast() }
      text = json(details: false, tags: left, pages: named).text(ascii: true)
    }
    return text
  }

  private func json(details: Bool, tags: [Tag], pages: [String]) -> Json {
    var fields: [Json.Field] = [
      .init("started", .int(started)), .init("last", .int(last)), .init("pages", .array(pages.map(Json.string))),
      .init("opened", .int(opened)), .init("events", .int(events)), .init("bytes", .int(bytes)), .init("width", .int(width)),
      .init("height", .int(height)), .init("signed_in", .bool(signedIn)), .init("referrer", .string("")),
      .init("format", .string("rrweb")), .init("build", .string(Words.clip(about.build, 40))), .init("story", story.json),
    ]
    if let language = about.language, language.count <= 35,
      language.wholeMatch(of: #/[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8}){0,6}/#) != nil
    {
      fields.append(.init("language", .string(language)))
    }
    if let zone = about.timeZone, zone.wholeMatch(of: #/[A-Za-z][A-Za-z0-9_+\-\/]{0,63}/#) != nil {
      fields.append(.init("time_zone", .string(zone)))
    }
    if details {
      fields.append(.init("dark", .bool(about.dark)))
      if about.reducedMotion { fields.append(.init("reduced_motion", .bool(true))) }
      if (0.25...10).contains(about.pixelRatio) { fields.append(.init("pixel_ratio", .number(about.pixelRatio))) }
    }
    if !tags.isEmpty { fields.append(.init("tags", .object(tags.map { .init($0.name, .string($0.value)) }))) }
    return .object(fields)
  }
}
