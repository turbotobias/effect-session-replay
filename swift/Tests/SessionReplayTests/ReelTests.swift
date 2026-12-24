import CoreGraphics
import Foundation
import Testing

@testable import SessionReplay

/// A server of the test's own: it keeps what it is sent, and answers as it is told.
private actor Door {
  private(set) var asked: [(path: String, head: String?, body: Data)] = []
  private var answers: [Answer]

  init(_ answers: [Answer] = []) { self.answers = answers }

  func take(_ request: URLRequest, _ body: Data) -> Answer {
    asked.append((request.url?.path() ?? "", request.value(forHTTPHeaderField: "x-replay-head"), body))
    return answers.isEmpty ? .status(204) : answers.removeFirst()
  }

  var paths: [String] { asked.map(\.path) }

  /// Every event a chunk held, by its kind: `4`, `2`, `3.0`, `5.story`.
  func kinds(_ at: Int) throws -> [String] {
    let events = try #require(try JSONSerialization.jsonObject(with: unzipped(asked[at].body)) as? [[String: Any]])
    return events.map { event in
      let data = event["data"] as? [String: Any]
      let of = (data?["source"] as? Int).map { ".\($0)" } ?? (data?["tag"] as? String).map { ".\($0)" } ?? ""
      return "\(event["type"] ?? "?")\(of)"
    }
  }

  private func unzipped(_ data: Data) throws -> Data {
    try (data.dropFirst(10).dropLast(8) as NSData).decompressed(using: .zlib) as Data
  }
}

@Suite struct ReelTests {
  private func reel(_ door: Door, _ change: (inout Reel.Limits) -> Void = { _ in }) throws -> Reel {
    var limits = Reel.Limits()
    limits.every = .seconds(600)
    limits.retry = .seconds(600)
    change(&limits)
    let fixed = Reel.Fixed(
      endpoint: try #require(URL(string: "https://app.test/api")), agent: "Trial/1 (iPhone) SessionReplayApp/1",
      about: .init(build: "1", language: "en", timeZone: "UTC", dark: false, reducedMotion: false, pixelRatio: 3), tags: [], signedIn: false)
    return Reel(fixed, limits: limits) { await door.take($0, $1) }
  }

  private func look(_ y: CGFloat, at: Int) -> News {
    let part = Part(key: 1, parent: nil, what: .box, place: Place(CGRect(x: 0, y: y, width: 10, height: 10)), fill: Ink(red: 1, green: 0, blue: 0, alpha: 1))
    return .look(Sheet(width: 402, height: 874, dark: false, parts: [part]), pixels: [], at: at)
  }

  private func step(_ name: String, at: Int) -> News { .event(WireEvent(at: at, what: .mark(.step(at: at, name: name)))) }

  @Test func `a visit begins whole, goes on by what changed, and goes as the app is left`() async throws {
    let door = Door()
    let reel = try reel(door)
    await reel.take(.screen("/jobs", at: 1_000))
    await reel.take(look(0, at: 1_001))
    await reel.take(look(0, at: 1_250))
    await reel.take(look(5, at: 1_500))
    await reel.take(step("opened", at: 1_600))
    await confirmation { left in await reel.take(.away(at: 2_000) { left() }) }
    #expect(try await door.kinds(0) == ["4", "2", "3.0", "5.story", "5.alive"])
    let head = try #require(await door.asked[0].head)
    #expect(head.contains(#""pages":["/jobs"]"#) && head.contains(#""steps":["opened"]"#) && head.contains(#""events":5"#))
  }

  @Test func `nothing said before the first look is sent, and nothing is asked for`() async throws {
    let door = Door()
    let reel = try reel(door)
    await reel.take(step("early", at: 1))
    await confirmation { left in await reel.take(.away(at: 2) { left() }) }
    #expect(await door.asked.isEmpty)
  }

  @Test func `come back soon it is the same visit, and says how long it was away; later it is another`() async throws {
    let door = Door()
    let reel = try reel(door)
    await reel.take(look(0, at: 1_000))
    await reel.take(.away(at: 2_000) {})
    await reel.take(.back(at: 62_000))
    await reel.take(look(9, at: 62_100))
    await reel.take(.away(at: 63_000) {})
    await reel.take(.back(at: 63_000 + 31 * 60_000))
    await reel.take(look(9, at: 63_100 + 31 * 60_000))
    await reel.take(.away(at: 64_000 + 31 * 60_000) {})
    let paths = await door.paths
    #expect(paths.count == 3)
    let ids = paths.map { $0.split(separator: "/")[2] }
    #expect(ids[0] == ids[1] && ids[0] != ids[2])
    #expect(paths[1].hasSuffix("/1") && paths[2].hasSuffix("/0"))
    #expect(try await door.kinds(1) == ["5.story", "3.0", "5.alive"])
    #expect(try await door.kinds(2) == ["4", "2", "5.alive"])
  }

  @Test func `a chunk nobody answered is sent again, before what came after it`() async throws {
    let door = Door([.unreachable])
    let reel = try reel(door)
    await reel.take(look(0, at: 1_000))
    await reel.take(.away(at: 2_000) {})
    await reel.take(.back(at: 3_000))
    await reel.take(.away(at: 4_000) {})
    let tails = await door.paths.map { $0.suffix(2) }
    #expect(tails == ["/0", "/0", "/1"])
  }

  @Test func `after a chunk the server would not take, the page is said whole again`() async throws {
    let door = Door([.status(413)])
    let reel = try reel(door)
    await reel.take(look(0, at: 1_000))
    await reel.take(.away(at: 2_000) {})
    await reel.take(.back(at: 3_000))
    await reel.take(look(4, at: 3_100))
    await reel.take(.away(at: 4_000) {})
    #expect(try await door.kinds(1).contains("2"))
  }

  @Test func `told it is over, it sends no more`() async throws {
    let door = Door([.status(410)])
    let reel = try reel(door)
    await reel.take(look(0, at: 1_000))
    await reel.take(.away(at: 2_000) {})
    await reel.take(.back(at: 3_000))
    await reel.take(look(4, at: 3_100))
    await confirmation { left in await reel.take(.away(at: 4_000) { left() }) }
    #expect(await door.asked.count == 1)
  }

  @Test func `stopped, it drops what it had; forgotten, it asks the server to as well`() async throws {
    let door = Door()
    let reel = try reel(door)
    await reel.take(look(0, at: 1_000))
    await reel.take(.away(at: 2_000) {})
    await reel.take(.back(at: 3_000))
    await reel.take(step("typed", at: 3_100))
    await reel.take(.stop(forgotten: true))
    await reel.take(step("after", at: 3_200))
    let paths = await door.paths
    #expect(paths.count == 2)
    #expect(paths[1].hasSuffix("/forget"))
  }

  @Test func `a server gone for long costs no more memory than it may`() async throws {
    let door = Door(Array(repeating: .unreachable, count: 50))
    let reel = try reel(door) { $0.waiting = 400 }
    for turn in 0..<20 {
      await reel.take(look(CGFloat(turn), at: 1_000 + turn * 1_000))
      await reel.take(.away(at: 1_500 + turn * 1_000) {})
      await reel.take(.back(at: 1_600 + turn * 1_000))
    }
    #expect(await reel.waitingBytes <= 1_200)
  }
}

@Suite struct PaceTests {
  @Test func `still, it looks ever more seldom; touched, often again`() {
    var pace = Pace()
    let first = pace.next(after: 10, cost: 0.001, changed: true, strain: .none)
    var last = first
    for _ in 0..<10 { last = pace.next(after: 10, cost: 0.001, changed: false, strain: .none) }
    #expect(first == 0.25 && last == 2)
    pace.touched(20)
    #expect(pace.next(after: 20.1, cost: 0.001, changed: true, strain: .none) == 0.1)
  }

  @Test func `however slow a look is, it takes no more than a fiftieth of the time`() {
    var pace = Pace()
    #expect(pace.next(after: 1, cost: 0.02, changed: true, strain: .none) == 1)
    #expect(pace.next(after: 1, cost: 0.001, changed: true, strain: .hot) == 2)
  }
}
