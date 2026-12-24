import Foundation

/// One thing that happened in a visit, beside what its screens looked like: the wire's story marks
/// (`src/story/mark.ts`), with the same words, limits and cuts.
///
/// Nothing a person typed is ever in one: a problem is the app's own words, emails and long numbers in it
/// masked; a request is its method, its path with keys cut, its status and how long it took.
enum StoryMark: Sendable, Equatable {
  case error(at: Int, what: String, where: String)
  case request(at: Int, method: String, path: String, status: Int, ms: Int)
  case rage(at: Int, x: Int, y: Int)
  case step(at: Int, name: String)
  /// The app was left, and come back to after `ms`.
  case away(at: Int, ms: Int)

  /// A request this long or longer is slow.
  static let slowMs = 3_000
  /// The status of a request no server answered.
  static let noAnswer = 0

  var json: Json {
    switch self {
    case .error(let at, let what, let place):
      .object([.init("k", .string("error")), .init("at", .int(at)), .init("what", .string(what)), .init("where", .string(place))])
    case .request(let at, let method, let path, let status, let ms):
      .object([
        .init("k", .string("request")), .init("at", .int(at)), .init("method", .string(method)), .init("path", .string(path)),
        .init("status", .int(status)), .init("ms", .int(ms)),
      ])
    case .rage(let at, let x, let y):
      .object([.init("k", .string("rage")), .init("at", .int(at)), .init("x", .int(x)), .init("y", .int(y))])
    case .step(let at, let name):
      .object([.init("k", .string("step")), .init("at", .int(at)), .init("name", .string(name))])
    case .away(let at, let ms):
      .object([.init("k", .string("away")), .init("at", .int(at)), .init("ms", .int(ms))])
    }
  }

  /// A request worth a mark: refused, unanswered or slow. None for one that went well.
  static func asked(at: Int, method: String, path: String, status: Int, ms: Int) -> StoryMark? {
    let failed = status == noAnswer || status >= 400
    guard failed || ms >= slowMs else { return nil }
    return .request(
      at: at, method: String(method.uppercased().prefix(10)), path: Words.cutPath(path), status: min(max(status, 0), 999),
      ms: min(max(ms, 0), 1_000_000_000))
  }
}

/// A visit's marks, counted: what a console's list filters by, on the head of every chunk.
struct StorySummary: Sendable, Equatable {
  private(set) var errors = 0
  private(set) var failed = 0
  private(set) var slow = 0
  private(set) var rage = 0
  private(set) var steps: [String] = []
  /// When each of `steps` was reached, in whole seconds: the first since 1970, each other since the one before it. What
  /// a funnel says the time between two steps by.
  private(set) var when: [Int] = []

  static let countMost = 100_000
  static let stepsKept = 12

  mutating func count(_ mark: StoryMark) {
    func more(_ count: Int) -> Int { min(Self.countMost, count + 1) }
    switch mark {
    case .error: errors = more(errors)
    case .request(_, _, _, let status, let ms):
      if status == StoryMark.noAnswer || status >= 400 {
        failed = more(failed)
      } else if ms >= StoryMark.slowMs {
        slow = more(slow)
      }
    case .rage: rage = more(rage)
    case .step(let at, let name):
      guard !steps.contains(name), steps.count < Self.stepsKept else { return }
      steps.append(name)
      when.append(max(0, (at + 500) / 1_000 - when.reduce(0, +)))
    case .away: break
    }
  }

  var json: Json {
    .object([
      .init("errors", .int(errors)), .init("failed", .int(failed)), .init("slow", .int(slow)), .init("rage", .int(rage)),
      // An app has neither: a tap that did nothing is not told from one on a still part, and no page loads.
      .init("dead", .int(0)), .init("steps", .array(steps.map(Json.string))), .init("load", .int(0)),
    ] + (when.isEmpty ? [] : [.init("when", .array(when.map(Json.int)))]))
  }
}

/// What a mark may say (`src/story/mark.ts`, `src/domain/mask.ts`): one line, and nobody's own details.
enum Words {
  /// One line of at most `most` characters, every email and phone number in it stars. Whoever says it waits for this,
  /// so no more is read than could be kept: however long it is, it costs the same.
  static func kept(_ said: String, most: Int) -> String {
    let near = said.prefix(most * 4)
    var words = near.split(whereSeparator: \.isWhitespace)
    // Cut through a word, that word is let go of: half an email looks like none.
    if near.endIndex < said.endIndex, near.last?.isWhitespace == false, words.count > 1 { words.removeLast() }
    return clip(contactsMasked(words.joined(separator: " ")), most)
  }

  /// Cut to `most` UTF-16 units, as the server counts them, never through a character.
  static func clip(_ said: String, _ most: Int) -> String {
    var units = 0
    return String(said.prefix { character in
      units += String(character).utf16.count
      return units <= most
    })
  }

  /// Every email and phone number in it stars, as long as they were. Read once from end to end: a pattern that tries
  /// each place again takes seconds over a long word.
  static func contactsMasked(_ said: String) -> String {
    var out = Array(said)
    func star(_ range: Range<Int>) { for at in range where !out[at].isWhitespace { out[at] = "*" } }
    func runs(_ belongs: (Character) -> Bool, _ found: (Range<Int>) -> Void) {
      var from: Int?
      for at in 0...out.count {
        if at < out.count, belongs(out[at]) {
          from = from ?? at
        } else if let begun = from {
          found(begun..<at)
          from = nil
        }
      }
    }
    runs({ !$0.isWhitespace && !"<>()".contains($0) }) { word in
      if let sign = out[word].lastIndex(of: "@"), sign > word.lowerBound { star(word) }
    }
    // Nine digits or more, with nothing between them but what stands in a phone number.
    runs({ $0.isWholeNumber || $0.isWhitespace || "+().-".contains($0) }) { run in
      guard let first = out[run].firstIndex(where: \.isWholeNumber), let last = out[run].lastIndex(where: \.isWholeNumber),
        out[first...last].count(where: \.isWholeNumber) >= 9
      else { return }
      star((first > run.lowerBound && out[first - 1] == "+" ? first - 1 : first)..<last + 1)
    }
    return String(out)
  }

  /// A path with no query and no hash, every part of it that looks like a key cut to `:key`.
  static func cutPath(_ path: String) -> String {
    let bare = path.prefix(2_000).prefix { $0 != "?" && $0 != "#" }
    let parts = bare.split(separator: "/", omittingEmptySubsequences: false).map { part -> String in
      isKey(part) ? ":key" : String(part.prefix(60))
    }
    return clip(parts.joined(separator: "/"), 200)
  }

  private static func isKey(_ part: Substring) -> Bool {
    if part.contains("@") { return true }
    if part.wholeMatch(of: #/[0-9a-fA-F-]{12,}/#) != nil || part.wholeMatch(of: #/[0-9]{5,}/#) != nil { return true }
    guard part.wholeMatch(of: #/[A-Za-z0-9_.~-]{16,}/#) != nil else { return false }
    return part.contains { $0.isNumber } && part.contains { $0.isLetter }
  }
}
