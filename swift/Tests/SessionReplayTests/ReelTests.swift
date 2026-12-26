import CoreGraphics
import Foundation
import Testing
import os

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

  /// What a chunk said, as it was before it was gzipped.
  func text(_ at: Int) throws -> String { String(decoding: try unzipped(asked[at].body), as: UTF8.self) }

  private func unzipped(_ data: Data) throws -> Data {
    try (data.dropFirst(10).dropLast(8) as NSData).decompressed(using: .zlib) as Data
  }
}

/// The same throws for the same number.
private struct Seeded: RandomNumberGenerator {
  private var state: UInt64
  init(_ seed: UInt64) { state = seed &+ 1 }

  mutating func next() -> UInt64 {
    state &+= 0x9E37_79B9_7F4A_7C15
    var mixed = state
    mixed = (mixed ^ (mixed >> 30)) &* 0xBF58_476D_1CE4_E5B9
    mixed = (mixed ^ (mixed >> 27)) &* 0x94D0_49BB_1331_11EB
    return mixed ^ (mixed >> 31)
  }
}

/// A server that answers anything at any time, and says what should not have come.
private actor Crowd {
  private(set) var wrong: [String] = []
  private var dice: Seeded
  private var under: [Substring: Int] = [:]
  private var forgotten: Set<Substring> = []
  private var stopped = false

  init(_ seed: UInt64) { dice = Seeded(seed &* 31 &+ 7) }

  func may() -> Bool { Int.random(in: 0..<12, using: &dice) > 0 }
  func stop() { stopped = true }

  func take(_ request: URLRequest) async -> Answer {
    let path = request.url?.path() ?? ""
    let id = path.split(separator: "/")[2]
    let forget = path.hasSuffix("/forget")
    if under[id, default: 0] > 0 { wrong.append("two at once: \(path)") }
    if forgotten.contains(id) { wrong.append("after it was forgotten: \(path)") }
    if stopped, !forget { wrong.append("after it was stopped: \(path)") }
    under[id, default: 0] += 1
    for _ in 0..<Int.random(in: 0..<20, using: &dice) { await Task.yield() }
    under[id, default: 0] -= 1
    switch Int.random(in: 0..<14, using: &dice) {
    case 0: return .unreachable
    case 1: return .status(503)
    case 2 where !forget: return .status(400)
    case 3 where !forget: return .status(410)
    default:
      if forget { forgotten.insert(id) }
      return .status(204)
    }
  }
}

/// Whether something was said, from any thread.
private final class Said: Sendable {
  private let heard = OSAllocatedUnfairLock(initialState: false)
  var yet: Bool { heard.withLock { $0 } }
  func now() { heard.withLock { $0 = true } }
  /// Whether it was, given the time a busy machine may take.
  func soon() async throws -> Bool {
    for _ in 0..<1_000 where !yet { try await Task.sleep(for: .milliseconds(2)) }
    return yet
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

  private static let long = 31 * 60_000

  /// Time enough for what should not happen to have happened.
  private func settled() async throws { try await Task.sleep(for: .milliseconds(60)) }

  @Test func `left for long, a visit is forgotten though the next has not begun`() async throws {
    let door = Door()
    let reel = try reel(door)
    await reel.take(look(0, at: 1_000))
    await leave(reel, at: 2_000)
    await reel.take(.back(at: 2_000 + Self.long))
    await reel.take(.stop(forgotten: true))
    let paths = await door.paths
    #expect(paths.count == 2)
    #expect(paths.last == paths[0].replacingOccurrences(of: "/0", with: "/forget"))
  }

  @Test func `left for long with its last chunk on its way, a visit is forgotten after it`() async throws {
    let door = Door()
    let reel = try reel(door)
    await door.shut(true)
    await reel.take(look(0, at: 1_000))
    await reel.take(.away(at: 2_000) {})
    while await door.asked.isEmpty { await Task.yield() }
    await reel.take(.back(at: 2_000 + Self.long))
    async let stopped: Void = reel.take(.stop(forgotten: true))
    try await settled()
    #expect(await door.asked.count == 1)
    await door.shut(false)
    await stopped
    #expect(await door.answered.map { $0.hasSuffix("/forget") } == [false, true])
  }

  @Test func `too long a visit, the app's time is held until its last chunk is answered`() async throws {
    let door = Door()
    let reel = try reel(door) { $0.mostMs = 1_000 }
    let done = Said()
    await door.shut(true)
    await reel.take(look(0, at: 1_000))
    await reel.take(step("late", at: 3_000))
    while await door.asked.isEmpty { await Task.yield() }
    #expect(await reel.over)
    await reel.take(.away(at: 3_100) { done.now() })
    try await settled()
    #expect(!done.yet)
    await door.shut(false)
    #expect(try await done.soon())
  }

  @Test func `told it is over, it does not send what it had gathered since`() async throws {
    let door = Door([.status(410)])
    let reel = try reel(door) { $0.every = .milliseconds(150) }
    await door.shut(true)
    await reel.take(look(0, at: 1_000))
    await reel.take(.away(at: 2_000) {})
    while await door.asked.isEmpty { await Task.yield() }
    await reel.take(.back(at: 2_100))
    await reel.take(step("since", at: 2_200))
    await door.shut(false)
    try await Task.sleep(for: .milliseconds(400))
    #expect(await door.asked.count == 1)
  }

  @Test func `the next visit begins on the screen that was opened while the last was over`() async throws {
    let door = Door([.status(410)])
    let reel = try reel(door)
    await reel.take(.screen("/jobs", at: 900))
    await reel.take(look(0, at: 1_000))
    await leave(reel, at: 2_000)
    await reel.take(.back(at: 3_000))
    await reel.take(.screen("/account", at: 3_100))
    await leave(reel, at: 4_000)
    await reel.take(.back(at: 4_000 + Self.long))
    await reel.take(look(0, at: 4_100 + Self.long))
    await leave(reel, at: 5_000 + Self.long)
    let head = try #require(await door.asked.last?.head)
    #expect(head.contains(#""pages":["/account"]"#))
  }

  /// A look at one picture, and at a box, whose pixels are told of if they are `told`.
  private func picture(_ number: Int, told: [Pixels], at: Int) -> News {
    let place = Place(CGRect(x: 0, y: 0, width: 1, height: 1))
    let parts = [Part(key: 1, parent: nil, what: .picture(number), place: place), Part(key: UInt(number) + 1, parent: nil, what: .box, place: place)]
    return .look(Sheet(width: 402, height: 874, dark: false, parts: parts), pixels: told, at: at)
  }

  @Test func `nothing in a visit says that it came after another`() async throws {
    let door = Door()
    let reel = try reel(door)
    let red = Pixels(number: 1, width: 1, height: 1, bytes: [255, 0, 0, 255])
    let blue = Pixels(number: 2, width: 1, height: 1, bytes: [0, 0, 255, 255])
    await reel.take(picture(1, told: [red], at: 1_000))
    await reel.take(picture(2, told: [blue], at: 1_100))
    await leave(reel, at: 2_000)
    await reel.take(.back(at: 2_000 + Self.long))
    // Whoever reads them reads them again, for another visit.
    await reel.take(picture(3, told: [Pixels(number: 3, width: 1, height: 1, bytes: [0, 0, 255, 255])], at: 2_100 + Self.long))
    await leave(reel, at: 3_000 + Self.long)
    let (first, next) = (try await door.text(0), try await door.text(1))
    #expect(next.contains("background-image:url(data:image") && next.contains(#""class":"p p1""#))
    func least(_ said: String) -> Int? { said.matches(of: #/"id":(\d+)/#).compactMap { Int($0.1) }.filter { $0 > 100 }.min() }
    #expect(least(first) == 101 && least(next) == 101)
  }

  /// Seven million characters that no picture can be made smaller of, and most of a second to make them.
  private func noise(_ number: Int) -> Pixels {
    var bytes = [UInt8](repeating: 0, count: 1_200 * 1_200 * 4)
    bytes.withUnsafeMutableBytes { all in all.baseAddress.map { arc4random_buf($0, all.count) } }
    return Pixels(number: number, width: 1_200, height: 1_200, bytes: bytes)
  }

  @Test func `a visit has all the room for pictures there is, whatever the last one took`() async throws {
    let door = Door()
    let reel = try reel(door)
    await reel.take(picture(10, told: [noise(10), noise(11)], at: 1_000))
    await leave(reel, at: 2_000)
    await reel.take(.back(at: 2_000 + Self.long))
    await reel.take(picture(1, told: [Pixels(number: 1, width: 1, height: 1, bytes: [0, 0, 255, 255])], at: 2_100 + Self.long))
    await leave(reel, at: 3_000 + Self.long)
    let last = try await door.text(await door.asked.count - 1)
    #expect(last.contains("background-image:url(data:image"))
  }

  @Test func `refused as more was due to go, only what was refused counts`() async throws {
    let door = Door([.status(400), .status(400)])
    let reel = try reel(door) { $0.every = .milliseconds(200) }
    let first = look(0, at: 1_000)
    let heavy = noise(1)
    await door.shut(true)
    await reel.take(first)
    for _ in 0..<1_000 { if await door.asked.isEmpty { try await Task.sleep(for: .milliseconds(5)) } else { break } }
    await reel.take(step("one", at: 1_100))
    // Busy past the time it was due, and the refusal heard first.
    async let busy: Void = reel.take(picture(2, told: [heavy], at: 1_200))
    try await Task.sleep(for: .milliseconds(20))
    await door.shut(false)
    await busy
    for _ in 0..<1_000 { if await door.asked.count < 3 { try await Task.sleep(for: .milliseconds(5)) } else { break } }
    #expect(await !reel.over)
    #expect(await door.asked.count >= 3)
  }

  @Test func `stopped, it holds no app's time`() async throws {
    let door = Door()
    let reel = try reel(door)
    let done = Said()
    await reel.take(look(0, at: 1_000))
    await reel.take(.stop(forgotten: false))
    await reel.take(.away(at: 2_000) { done.now() })
    #expect(try await done.soon())
  }

  @Test func `a server that had not the time to hear a chunk out is sent it again`() async throws {
    let door = Door([.status(408)])
    let reel = try reel(door)
    await reel.take(look(0, at: 1_000))
    await leave(reel, at: 2_000)
    await reel.take(.back(at: 3_000))
    await leave(reel, at: 4_000)
    #expect(await door.paths.map { $0.suffix(2) } == ["/0", "/0", "/1"])
  }

  @Test func `a server that had not the time to hear it out is asked again to forget`() async throws {
    let door = Door([.status(204), .status(408)])
    let reel = try reel(door) { $0.forget = [.milliseconds(1)] }
    await reel.take(look(0, at: 1_000))
    await leave(reel, at: 2_000)
    await reel.take(.stop(forgotten: true))
    #expect(await door.paths.map { $0.hasSuffix("/forget") } == [false, true, true])
  }

  @Test func `stopped while it asks whether it may, it sends nothing`() async throws {
    let door = Door()
    let asked = Said()
    let may = Said()
    let reel = try reel(
      door,
      allowed: {
        asked.now()
        while !may.yet { await Task.yield() }
        return true
      })
    await reel.take(look(0, at: 1_000))
    await reel.take(.away(at: 2_000) {})
    while !asked.yet { await Task.yield() }
    await reel.take(.stop(forgotten: false))
    may.now()
    try await settled()
    #expect(await door.asked.isEmpty)
  }

  @Test(arguments: 0..<40) func `whatever comes when, a visit is sent one chunk at a time, and nothing once it is stopped`(_ seed: UInt64) async throws {
    var dice = Seeded(seed)
    let door = Crowd(seed)
    let fixed = Reel.Fixed(
      endpoint: try #require(URL(string: "https://app.test/api")), agent: "Trial/1",
      about: .init(build: "1", language: "en", timeZone: "UTC", dark: false, reducedMotion: false, pixelRatio: 3), tags: [], signedIn: false)
    var limits = Reel.Limits()
    limits.every = .milliseconds(1)
    limits.retry = .milliseconds(1)
    limits.forget = Array(repeating: .milliseconds(1), count: 40)
    limits.waiting = 900
    let reel = Reel(fixed, limits: limits, allowed: { await door.may() }) { request, _ in await door.take(request) }
    let left = (0..<60).map { _ in Said() }
    var at = 1_000
    for turn in 0..<60 {
      at += 50
      switch Int.random(in: 0..<10, using: &dice) {
      case 0..<4: await reel.take(look(CGFloat(turn), at: at))
      case 4: await reel.take(step("on", at: at))
      case 5: await reel.take(.screen("/\(turn)", at: at))
      case 6: try await Task.sleep(for: .milliseconds(2))
      case 7: at += 31 * 60_000; await reel.take(.back(at: at))
      case 8: await reel.take(.back(at: at))
      default: break
      }
      await reel.take(.away(at: at) { left[turn].now() })
      if Bool.random(using: &dice) { await reel.take(.back(at: at + 10)) }
    }
    await reel.take(.stop(forgotten: true))
    await door.stop()
    await reel.take(look(0, at: at + 100))
    await reel.take(.stop(forgotten: true))
    for one in left { #expect(try await one.soon()) }
    #expect(await door.wrong == [])
    #expect(await reel.waitingBytes == 0)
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
