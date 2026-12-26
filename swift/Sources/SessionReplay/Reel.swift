import Foundation
import os

/// What the main thread tells the reel, in the order it happened.
enum News: Sendable {
  /// A look at the screen that found something else than the one before.
  case look(Sheet, pixels: [Pixels], at: Int)
  case screen(String, at: Int)
  case event(WireEvent)
  /// The app was left: everything goes now, and `done` is called when it has, or cannot. Nothing waits for it.
  case away(at: Int, done: @Sendable () -> Void)
  case back(at: Int)
  /// No more is recorded: what was not sent is dropped. With `forgotten`, so is what was.
  case stop(forgotten: Bool)
}

/// What a server said to a chunk.
enum Answer: Sendable, Equatable {
  case status(Int)
  case unreachable
}

/// The visit, off the main thread: what the main thread saw, made into the wire's events, gathered into chunks
/// and sent one at a time.
///
/// A visit is in memory alone. Its id is made here, sent with its chunks and never kept, so nothing on the phone
/// or the server says that two visits are one person's.
actor Reel {
  typealias Send = @Sendable (URLRequest, Data) async -> Answer
  typealias Allowed = @Sendable () async -> Bool

  struct Fixed: Sendable {
    var endpoint: URL
    /// What the app says it is, as a browser would: its name and build, the phone and its system.
    var agent: String
    var about: Head.About
    var tags: [Head.Tag]
    var signedIn: Bool
    /// The app's own, beneath the recorder's.
    var headers: [String: String] = [:]
  }

  struct Limits: Sendable {
    /// A chunk goes this long after its first event.
    var every: Duration = .seconds(10)
    /// Or at this many characters.
    var weight = 400_000
    /// What waits for a server that does not answer, in bytes: past it the oldest is dropped.
    var waiting = 2_000_000
    /// Away for longer than this is another visit.
    var gapMs = 30 * 60 * 1_000
    /// No visit is longer.
    var mostMs = 2 * 60 * 60 * 1_000
    var retry: Duration = .seconds(20)
    /// The most one chunk may be, gzipped, and still be taken: the server's own limit is 2 MB.
    var chunk = 1_900_000
    /// Refused this often on end, a visit is no longer tried.
    var refusals = 3
    /// How long after each try that nobody answered a visit is asked to be forgotten again.
    var forget: [Duration] = [.seconds(2), .seconds(10), .seconds(60), .seconds(300), .seconds(900), .seconds(3_600)]
  }

  private struct Chunk {
    let seq: Int
    let head: String
    let body: Data
  }

  private let fixed: Fixed
  private let limits: Limits
  private let send: Send
  /// Whether the person may still be recorded, asked before each chunk goes.
  private let allowed: Allowed
  private let log = Logger(subsystem: "effect-session-replay", category: "recorder")

  private var id = ""
  private var head: Head
  private var begun = false
  /// Nothing more of this visit is wanted: it is too long, or the server said so.
  private(set) var over = false
  private var stopped = false
  private var forgotten = false
  private var refused = 0
  private var seq = 0
  private var page = Page()
  private var sheet: Sheet?
  private var path = "/"
  /// The next look is said whole: a visit's first, and the one after a chunk that was lost.
  private var whole = true
  private var events: [String] = []
  private var weight = 0
  private var leftAt: Int?
  private var queue: [Chunk] = []
  private var sending = false
  private var woken = false
  /// Who waits for the line to be empty, or given up on for now.
  private var idle: [@Sendable () -> Void] = []
  private var timer: Task<Void, Never>?
  private var again: Task<Void, Never>?
  /// All that was sent, for the costs a recorder says of itself.
  private(set) var sentBytes = 0
  /// What waits for the server to answer.
  var waitingBytes: Int { queue.reduce(0) { $0 + $1.body.count } }

  init(_ fixed: Fixed, limits: Limits = Limits(), allowed: @escaping Allowed = { true }, send: @escaping Send) {
    self.fixed = fixed
    self.limits = limits
    self.allowed = allowed
    self.send = send
    head = Head(started: 0, last: 0, width: 0, height: 0, signedIn: fixed.signedIn, about: fixed.about, tags: fixed.tags)
  }

  func take(_ news: News) async {
    if stopped {
      // Stopped first, and asked to be forgotten after.
      if case .stop(true) = news, !forgotten { await forget() }
      return
    }
    if over {
      switch news {
      case .back, .stop: break
      case .away(let at, let done):
        leftAt = at
        return done()
      case .look, .screen, .event: return
      }
    }
    switch news {
    case .look(let seen, let pixels, let at): look(seen, pixels, at)
    case .screen(let name, let at):
      path = Words.cutPath(name)
      if let sheet, begun { opened(sheet, at) }
    case .event(let event):
      if begun { add(event) }
    case .away(let at, let done):
      if begun { add(WireEvent(at: at, what: .alive)) }
      leftAt = at
      flush()
      // Not waited for here: what comes next is a new screen to look at, and where it may be tapped.
      idle.append(done)
      wake()
    case .back(let at): back(at)
    case .stop(let forgotten): await stop(forgotten)
    }
  }

  /* ── What was seen ──────────────────────────────────────────────────────── */

  private func look(_ seen: Sheet, _ pixels: [Pixels], _ at: Int) {
    if !begun { begin(at) }
    for one in pixels { page.learn(number: one.number, hash: one.hash, css: one.address) }
    if whole || sheet.map({ $0.width != seen.width || $0.height != seen.height }) ?? true {
      if whole || sheet == nil { opened(seen, at) } else { add(WireEvent(at: at, what: .screen(path: path, width: seen.width, height: seen.height))) }
    }
    sheet = seen
    head.width = seen.width
    head.height = seen.height
    if whole {
      whole = false
      return add(WireEvent(at: at, what: .page(page.whole(seen))))
    }
    let change = page.changed(to: seen)
    if !change.isEmpty { add(WireEvent(at: at, what: .change(change))) }
  }

  private func opened(_ sheet: Sheet, _ at: Int) {
    head.open(path)
    add(WireEvent(at: at, what: .screen(path: path, width: sheet.width, height: sheet.height)))
  }

  private func begin(_ at: Int) {
    id = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
    head = Head(started: at, last: at, width: 0, height: 0, signedIn: fixed.signedIn, about: fixed.about, tags: fixed.tags)
    seq = 0
    page = Page()
    sheet = nil
    whole = true
    events = []
    weight = 0
    refused = 0
    begun = true
  }

  /// What waits, let go of, but for one that may be on its way: the next look is said whole.
  private func drop() {
    queue.removeSubrange((sending ? min(1, queue.count) : 0)...)
    events = []
    weight = 0
    whole = true
  }

  /// A chunk will never arrive: what waits behind it changes a page nobody has, so it goes too, and the page is said
  /// whole again.
  private func lost() {
    drop()
    guard let sheet, begun, !over else { return }
    whole = false
    // As it was when last heard of: it has not changed since.
    let at = head.last
    opened(sheet, at)
    add(WireEvent(at: at, what: .page(page.whole(sheet))))
  }

  /// The server would not have it, or it is more than one may be. Tried so often, and no more: a page too heavy once is
  /// too heavy again.
  private func turnedDown() {
    refused += 1
    if refused >= limits.refusals {
      over = true
      drop()
    } else {
      lost()
    }
  }

  private func back(_ at: Int) {
    let away = leftAt.map { max(0, at - $0) }
    leftAt = nil
    guard let away else { return }
    if away > limits.gapMs {
      // Another visit: the next look begins it.
      begun = false
      over = false
      queue = []
    } else if begun, !over {
      add(WireEvent(at: at, what: .mark(.away(at: at, ms: away))))
    }
  }

  private func add(_ event: WireEvent) {
    if event.at - head.started > limits.mostMs {
      flush()
      over = true
      return
    }
    if case .mark(let mark) = event.what { head.story.count(mark) }
    head.events += 1
    head.last = max(head.last, event.at)
    let text = event.json.text()
    events.append(text)
    weight += text.utf8.count
    if weight >= limits.weight { return flush() }
    guard timer == nil else { return }
    timer = Task { [limits] in
      try? await Task.sleep(for: limits.every)
      if !Task.isCancelled { self.flush() }
    }
  }

  /* ── Sent ───────────────────────────────────────────────────────────────── */

  /// What was gathered, made a chunk of and put in line.
  private func flush() {
    timer?.cancel()
    timer = nil
    guard begun, !events.isEmpty else { return }
    let body = Data(("[" + events.joined(separator: ",") + "]").utf8)
    let many = events.count
    events = []
    weight = 0
    do {
      let packed = try Gzip.pack(body)
      guard packed.count <= limits.chunk else {
        log.error("a chunk of \(many) events is too heavy: \(packed.count) bytes")
        return turnedDown()
      }
      head.bytes += packed.count
      queue.append(Chunk(seq: seq, head: head.header, body: packed))
      seq += 1
      if seq > 4_999 { over = true }
    } catch {
      log.error("a chunk of \(many) events was not packed: \(String(describing: error), privacy: .public)")
      return turnedDown()
    }
    if queue.count > 1, waitingBytes > limits.waiting { drop() }
    wake()
  }

  /// The line set going, once: a second start would ask again at once what was not answered.
  private func wake() {
    guard !sending, !woken else { return }
    woken = true
    Task { await self.pump() }
  }

  /// Everything in line sent, in turn, until one is not answered.
  private func pump() async {
    woken = false
    guard !sending else { return }
    sending = true
    defer {
      sending = false
      for one in idle { one() }
      idle = []
    }
    again?.cancel()
    again = nil
    while let next = queue.first {
      let to = id
      guard await allowed() else {
        // No longer: what was not sent never is.
        queue = []
        return drop()
      }
      guard to == id, queue.first?.seq == next.seq else { continue }
      let answer = await send(request("replay/\(to)/\(next.seq)", head: next.head), next.body)
      // Another visit began, or this one was stopped, while it was on its way.
      guard to == id, queue.first?.seq == next.seq else { continue }
      switch answer {
      case .status(200..<300):
        sentBytes += next.body.count
        refused = 0
        queue.removeFirst()
      case .status(410):
        over = true
        queue = []
      case .status(429), .status(500...), .unreachable:
        log.info("chunk \(next.seq) waits: \(String(describing: answer), privacy: .public)")
        return wait()
      case .status(let status):
        // Refused for good: what came after it is built on it.
        log.error("chunk \(next.seq) refused: \(status)")
        queue = []
        turnedDown()
      }
    }
  }

  private func wait() {
    again = Task { [limits] in
      try? await Task.sleep(for: limits.retry)
      if !Task.isCancelled { self.tryAgain() }
    }
  }

  /// In a task of its own: the one that waited is over, and what it sent would be called off with it.
  private func tryAgain() {
    again = nil
    wake()
  }

  private func stop(_ forgotten: Bool) async {
    stopped = true
    over = true
    timer?.cancel()
    again?.cancel()
    timer = nil
    again = nil
    events = []
    queue = []
    sheet = nil
    page = Page()
    if forgotten { await forget() }
  }

  /// The visit deleted from the server too, if any of it went there.
  private func forget() async {
    forgotten = true
    guard begun, seq > 0 else { return }
    // One that is on its way would arrive after it was forgotten, and be kept: it is waited for.
    if sending { await withCheckedContinuation { done in idle.append { done.resume() } } }
    for pause in limits.forget + [.zero] {
      switch await send(request("replay/\(id)/forget?started=\(head.started)", head: nil), Data()) {
      case .status(200..<300): return
      case .status(429), .status(500...), .unreachable: break
      case .status(let status): return log.error("a visit was not forgotten: \(status)")
      }
      if pause != .zero { try? await Task.sleep(for: pause) }
    }
    log.error("a visit was not forgotten: nobody answered")
  }

  private func request(_ way: String, head: String?) -> URLRequest {
    let base = fixed.endpoint.absoluteString
    var request = URLRequest(url: URL(string: (base.hasSuffix("/") ? base : base + "/") + way) ?? fixed.endpoint)
    request.httpMethod = "POST"
    for (name, value) in fixed.headers { request.setValue(value, forHTTPHeaderField: name) }
    request.setValue(fixed.agent, forHTTPHeaderField: "User-Agent")
    if let head {
      request.setValue(head, forHTTPHeaderField: "x-replay-head")
      request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
    }
    return request
  }

  /// The recorder's own line to the server: no cookie, no cache, nothing kept, and silent when the phone saves data.
  static func line() -> Send {
    let quiet = URLSessionConfiguration.ephemeral
    quiet.httpCookieStorage = nil
    quiet.httpShouldSetCookies = false
    quiet.urlCache = nil
    quiet.urlCredentialStorage = nil
    quiet.timeoutIntervalForRequest = 20
    quiet.allowsConstrainedNetworkAccess = false
    quiet.networkServiceType = .background
    let session = URLSession(configuration: quiet)
    return { request, body in
      do {
        let (_, answer) = try await session.upload(for: request, from: body)
        return (answer as? HTTPURLResponse).map { .status($0.statusCode) } ?? .unreachable
      } catch {
        return .unreachable
      }
    }
  }
}
