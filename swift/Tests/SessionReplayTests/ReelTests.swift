import CoreGraphics
import Foundation
import Testing

@testable import SessionReplay

/// A server of the test's own: it keeps what it is sent, and answers as it is told.
private actor Door {
  private(set) var asked: [(path: String, head: String?, body: Data)] = []
  /// What each request said beside its head: its name, and whose phone it was.
  private(set) var said: [[String: String]] = []
  /// The paths it has answered, in the order it did.
  private(set) var answered: [String] = []
  private var answers: [Answer]
  private var held: [CheckedContinuation<Void, Never>] = []
  private var shut = false

  init(_ answers: [Answer] = []) { self.answers = answers }

  /// Answers nobody until it is opened.
  func shut(_ now: Bool) {
    shut = now
    if !now {
      for one in held { one.resume() }
      held = []
    }
  }

  func take(_ request: URLRequest, _ body: Data) async -> Answer {
    let path = request.url?.path() ?? ""
    asked.append((path, request.value(forHTTPHeaderField: "x-replay-head"), body))
    said.append(request.allHTTPHeaderFields ?? [:])
    let answer = answers.isEmpty ? .status(204) : answers.removeFirst()
    if shut { await withCheckedContinuation { held.append($0) } }
    answered.append(path)
    return answer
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
  private func reel(
    _ door: Door, headers: [String: String] = [:], _ change: (inout Reel.Limits) -> Void = { _ in }, allowed: @escaping Reel.Allowed = { true }
  ) throws -> Reel {
    var limits = Reel.Limits()
    limits.every = .seconds(600)
    limits.retry = .seconds(600)
    change(&limits)
    let fixed = Reel.Fixed(
      endpoint: try #require(URL(string: "https://app.test/api")), agent: "Trial/1 (iPhone) SessionReplayApp/1",
      about: .init(build: "1", language: "en", timeZone: "UTC", dark: false, reducedMotion: false, pixelRatio: 3), tags: [], signedIn: false,
      headers: headers)
    return Reel(fixed, limits: limits, allowed: allowed) { request, body in
      // As the system's own line does: one that is called off reaches nobody.
      Task.isCancelled ? .unreachable : await door.take(request, body)
    }
  }

  /// The app left, and all that waited sent, or given up on for now: what the phone's background time is held for.
  private func leave(_ reel: Reel, at: Int) async {
    await withCheckedContinuation { gone in
      Task { await reel.take(.away(at: at) { gone.resume() }) }
    }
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
    await leave(reel, at: 2_000)
    #expect(try await door.kinds(0) == ["4", "2", "3.0", "5.story", "5.alive"])
    let head = try #require(await door.asked[0].head)
    #expect(head.contains(#""pages":["/jobs"]"#) && head.contains(#""steps":["opened"]"#) && head.contains(#""events":5"#))
  }

  @Test func `the app's own headers go with every request, and none in place of the recorder's`() async throws {
    let door = Door()
    let reel = try reel(door, headers: ["x-ours": "owner.1.mark", "x-app-channel": "cable", "User-Agent": "Another"])
    await reel.take(look(0, at: 1_000))
    await leave(reel, at: 2_000)
    await reel.take(.stop(forgotten: true))
    let said = await door.said
    #expect(said.count == 2)
    #expect(said.allSatisfy { $0["x-ours"] == "owner.1.mark" && $0["x-app-channel"] == "cable" && $0["User-Agent"] == "Trial/1 (iPhone) SessionReplayApp/1" })
  }

  @Test func `nothing said before the first look is sent, and nothing is asked for`() async throws {
    let door = Door()
    let reel = try reel(door)
    await reel.take(step("early", at: 1))
    await leave(reel, at: 2)
    #expect(await door.asked.isEmpty)
  }

  @Test func `come back soon it is the same visit, and says how long it was away; later it is another`() async throws {
    let door = Door()
    let reel = try reel(door)
    await reel.take(look(0, at: 1_000))
    await leave(reel, at: 2_000)
    await reel.take(.back(at: 62_000))
    await reel.take(look(9, at: 62_100))
    await leave(reel, at: 63_000)
    await reel.take(.back(at: 63_000 + 31 * 60_000))
    await reel.take(look(9, at: 63_100 + 31 * 60_000))
    await leave(reel, at: 64_000 + 31 * 60_000)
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
    await leave(reel, at: 2_000)
    await reel.take(.back(at: 3_000))
    await leave(reel, at: 4_000)
    let tails = await door.paths.map { $0.suffix(2) }
    #expect(tails == ["/0", "/0", "/1"])
  }

  @Test func `a chunk nobody answered is sent again by itself, with nothing new to say`() async throws {
    let door = Door([.unreachable, .status(503)])
    let reel = try reel(door) { $0.retry = .milliseconds(1) }
    await reel.take(look(0, at: 1_000))
    await leave(reel, at: 2_000)
    for _ in 0..<500 where await reel.waitingBytes > 0 { try await Task.sleep(for: .milliseconds(2)) }
    #expect(await door.paths.map { $0.suffix(2) } == ["/0", "/0", "/0"])
    #expect(await reel.waitingBytes == 0)
  }

  @Test func `after a chunk the server would not take, the page is said whole again`() async throws {
    let door = Door([.status(413)])
    let reel = try reel(door)
    await reel.take(look(0, at: 1_000))
    await leave(reel, at: 2_000)
    await reel.take(.back(at: 3_000))
    await reel.take(look(4, at: 3_100))
    await leave(reel, at: 4_000)
    #expect(try await door.kinds(1).contains("2"))
  }

  @Test func `told it is over, it sends no more`() async throws {
    let door = Door([.status(410)])
    let reel = try reel(door)
    await reel.take(look(0, at: 1_000))
    await leave(reel, at: 2_000)
    await reel.take(.back(at: 3_000))
    await reel.take(look(4, at: 3_100))
    await leave(reel, at: 4_000)
    #expect(await door.asked.count == 1)
  }

  @Test func `stopped, it drops what it had; forgotten, it asks the server to as well`() async throws {
    let door = Door()
    let reel = try reel(door)
    await reel.take(look(0, at: 1_000))
    await leave(reel, at: 2_000)
    await reel.take(.back(at: 3_000))
    await reel.take(step("typed", at: 3_100))
    await reel.take(.stop(forgotten: true))
    await reel.take(step("after", at: 3_200))
    let paths = await door.paths
    #expect(paths.count == 2)
    #expect(paths[1].hasSuffix("/forget"))
  }

  @Test func `left on a slow line, it goes on with what comes next`() async throws {
    let door = Door()
    let reel = try reel(door)
    await door.shut(true)
    await reel.take(look(0, at: 1_000))
    await reel.take(.away(at: 2_000) {})
    // It would not return, were the answer waited for.
    await reel.take(.back(at: 3_000))
    await reel.take(look(4, at: 3_100))
    await door.shut(false)
    await leave(reel, at: 4_000)
    #expect(await door.paths.map { $0.suffix(2) } == ["/0", "/1"])
  }

  @Test func `forgotten while a chunk is on its way, it is forgotten after it`() async throws {
    let door = Door()
    let reel = try reel(door)
    await door.shut(true)
    await reel.take(look(0, at: 1_000))
    await reel.take(.away(at: 2_000) {})
    while await door.asked.isEmpty { await Task.yield() }
    async let stopped: Void = reel.take(.stop(forgotten: true))
    for _ in 0..<200 { await Task.yield() }
    #expect(await door.asked.count == 1)
    await door.shut(false)
    await stopped
    let answered = await door.answered
    #expect(answered.count == 2 && answered[0].hasSuffix("/0") && answered[1].hasSuffix("/forget"))
  }

  @Test func `a visit that is over, or that nobody would forget at first, is forgotten all the same`() async throws {
    let door = Door([.status(410), .unreachable, .status(503)])
    let reel = try reel(door) { $0.forget = [.milliseconds(1), .milliseconds(1), .milliseconds(1)] }
    await reel.take(look(0, at: 1_000))
    await leave(reel, at: 2_000)
    #expect(await reel.over)
    await reel.take(.stop(forgotten: true))
    #expect(await door.paths.map { $0.hasSuffix("/forget") } == [false, true, true, true])
  }

  @Test func `stopped first, it can be forgotten after, once`() async throws {
    let door = Door()
    let reel = try reel(door)
    await reel.take(look(0, at: 1_000))
    await leave(reel, at: 2_000)
    await reel.take(.stop(forgotten: false))
    await reel.take(.stop(forgotten: true))
    await reel.take(.stop(forgotten: true))
    #expect(await door.paths.map { $0.hasSuffix("/forget") } == [false, true])
  }

  @Test func `no longer allowed, what was not sent never is`() async throws {
    let door = Door()
    let reel = try reel(door, allowed: { false })
    await reel.take(look(0, at: 1_000))
    await leave(reel, at: 2_000)
    #expect(await door.asked.isEmpty)
    #expect(await reel.waitingBytes == 0)
  }

  @Test func `behind a chunk that was refused nothing goes that was built on it`() async throws {
    let door = Door([.unreachable, .status(400)])
    let reel = try reel(door)
    await reel.take(look(0, at: 1_000))
    await leave(reel, at: 2_000)
    await reel.take(.back(at: 3_000))
    await reel.take(look(4, at: 3_100))
    await leave(reel, at: 4_000)
    await reel.take(.back(at: 5_000))
    await leave(reel, at: 6_000)
    let tails = await door.paths.map { $0.suffix(2) }
    #expect(tails == ["/0", "/0", "/2"])
    #expect(try await door.kinds(2).prefix(2) == ["4", "2"])
  }

  @Test func `a page too heavy to be taken is not sent, and not tried for ever`() async throws {
    let door = Door()
    let reel = try reel(door) { $0.chunk = 10 }
    for turn in 0..<6 {
      await reel.take(look(CGFloat(turn), at: 1_000 + turn * 1_000))
      await leave(reel, at: 1_500 + turn * 1_000)
      await reel.take(.back(at: 1_600 + turn * 1_000))
    }
    #expect(await door.asked.isEmpty)
    #expect(await reel.over)
  }

  @Test func `a server gone for long costs no more memory than it may`() async throws {
    let door = Door(Array(repeating: .unreachable, count: 50))
    let reel = try reel(door) { $0.waiting = 400 }
    for turn in 0..<20 {
      await reel.take(look(CGFloat(turn), at: 1_000 + turn * 1_000))
      await leave(reel, at: 1_500 + turn * 1_000)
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
    #expect(pace.touched(20, due: 30) == 20.1)
    #expect(pace.next(after: 20.1, cost: 0.001, changed: true, strain: .none) == 0.1)
  }

  @Test func `a finger hurries it no further than it may take, nor on a hot phone`() {
    var pace = Pace()
    _ = pace.next(after: 10, cost: 0.04, changed: true, strain: .none)
    #expect(pace.touched(10.1, due: 11.5) == 10 + 0.04 * 51)
    #expect(!pace.mayLook(10.1) && pace.mayLook(12.1))
    _ = pace.next(after: 20, cost: 0.002, changed: true, strain: .hot)
    #expect(pace.touched(20.2, due: 22) == 20.2 + 0.1 * 8)
    #expect(pace.mayLook(20.2))
  }

  @Test func `however slow a look is, it takes no more than a fiftieth of the time`() {
    var pace = Pace()
    #expect(pace.next(after: 1, cost: 0.02, changed: true, strain: .none) == 1)
    #expect(pace.next(after: 1, cost: 0.001, changed: true, strain: .hot) == 2)
  }
}
