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

  /// Nobody answered, or neither yes nor no: it can be asked again.
  var isUnknown: Bool {
    switch self {
    case .status(408), .status(429), .status(500...), .unreachable: true
    case .status: false
    }
  }
}

/// The visit, off the main thread: what the main thread saw, made into the wire's events, gathered into chunks
/// and sent one at a time.
///
/// How far it is, what is on its way and what is due is one state (`Visit`, `swift/Machines/visit.machine.ts`), which
/// `hear` alone moves: after each `await` the visit may be another, and what was let go of meanwhile is not heard.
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
    /// No visit is longer.
    var mostMs = 2 * 60 * 60 * 1_000
    var retry: Duration = .seconds(20)
    /// The most one chunk may be, gzipped, and still be taken: the server's own limit is 2 MB.
    var chunk = 1_900_000
    /// How long after each try that nobody answered a visit is asked to be forgotten again.
    var forget: [Duration] = [.seconds(2), .seconds(10), .seconds(60), .seconds(300), .seconds(900), .seconds(3_600)]
  }

  private struct Chunk {
    let seq: Int64
    let head: String
    let body: Data
  }

  private let fixed: Fixed
  private let limits: Limits
  private let send: Send
  /// Whether the person may still be recorded, asked before each chunk goes.
  private let allowed: Allowed
  private let log = Logger(subsystem: "effect-session-replay", category: "recorder")

  private var visit = Visit.State.resting(far: Visit.Far(next: .new, made: 0, refused: 0, left: nil, flush: nil))
  /// What is under way for it. An answer to another number is to what was let go of.
  private var doing: (work: Visit.Work, number: Int)?
  private var asked = 0
  /// The one timer, for when the visit is due.
  private var alarm: (at: Int64, task: Task<Void, Never>)?
  /// The clock of what is due counts from here: it goes on while the phone sleeps, and nobody sets it.
  private let born = ContinuousClock.now
  /// Who waits for nothing to be under way.
  private var idle: [@Sendable () -> Void] = []

  private var id = ""
  private var head: Head
  private var page = Page()
  private var sheet: Sheet?
  private var path = "/"
  /// The next look is said whole: a visit's first, and the one after a chunk that was lost.
  private var whole = true
  private var events: [String] = []
  private var weight = 0
  private var queue: [Chunk] = []
  /// All that was sent, for the costs a recorder says of itself.
  private(set) var sentBytes = 0
  /// What waits for the server to answer.
  var waitingBytes: Int { queue.reduce(0) { $0 + $1.body.count } }
  /// Nothing more of this visit is wanted: it is too long, the server said so, or it was stopped.
  var over: Bool {
    switch visit.far?.next {
    case .on, .new: false
    case .over, nil: true
    }
  }

  init(_ fixed: Fixed, limits: Limits = Limits(), allowed: @escaping Allowed = { true }, send: @escaping Send) {
    self.fixed = fixed
    self.limits = limits
    self.allowed = allowed
    self.send = send
    head = Head(started: 0, last: 0, width: 0, height: 0, signedIn: fixed.signedIn, about: fixed.about, tags: fixed.tags)
  }

  /// Returns at once, but for a visit that is to be forgotten: then when it is, or was given up on.
  func take(_ news: News) async {
    hear(news)
    settle()
    if case .stop(forgotten: true) = news, visit.isBusy { await withCheckedContinuation { done in idle.append { done.resume() } } }
  }

  private func hear(_ news: News) {
    switch news {
    case .look(let seen, let pixels, let at): look(seen, pixels, at)
    case .screen(let name, let at):
      path = Words.cutPath(name)
      if let sheet, visit.goesOn { opened(sheet, at) }
    case .event(let event): add(event)
    case .away(let at, let done):
      add(WireEvent(at: at, what: .alive))
      pack()
      // Not waited for here: what comes next is a new screen to look at, and where it may be tapped.
      idle.append(done)
      hear(.away(at: Int64(at)))
    case .back(let at): hear(.back(at: Int64(at)))
    case .stop(let forgotten): hear(.stop(forget: forgotten))
    }
  }

  /* ── The visit ──────────────────────────────────────────────────────────── */

  /// Where the visit moves, by what happened or, with none, by the clock alone. What was due by now comes first, and all
  /// it tells is done in the state that leaves: what happened only came late to it.
  private func hear(_ event: Visit.Event?) {
    let now = Int64((ContinuousClock.now - born) / .milliseconds(1))
    var told: [Visit.Command] = []
    Visit.wake(&visit, now: now) { told.append($0) }
    run(told)
    guard let event else { return }
    told = []
    Visit.step(&visit, event, now: now) { told.append($0) }
    run(told)
  }

  /// What the visit tells, done in order.
  private func run(_ told: [Visit.Command]) {
    for one in told {
      switch one {
      case .begin(let at): begin(Int(at))
      case .pack: pack()
      case .sent(let seq):
        sentBytes += queue.first { $0.seq == seq }?.body.count ?? 0
        queue.removeAll { $0.seq == seq }
      case .drop(let but): drop(but: but)
      case .whole: again()
      case .returned(let at, let away): add(WireEvent(at: Int(at), what: .mark(.away(at: Int(at), ms: Int(away)))))
      case .clear: clear()
      }
    }
  }

  /// Once all is said: what is under way, and the timer, made what the visit now asks for, and who waited told.
  private func settle() {
    let wanted = Visit.work(visit).first
    if doing?.work != wanted {
      doing = nil
      if let wanted { start(wanted) }
    }
    let due = Visit.due(visit)
    if alarm?.at != due {
      alarm?.task.cancel()
      alarm = due.map { at in (at, Task { await ring(at) }) }
    }
    if visit.isBusy { return }
    let rested = idle
    idle = []
    for one in rested { one() }
  }

  private func ring(_ at: Int64) async {
    try? await Task.sleep(until: born + .milliseconds(at), clock: .continuous)
    if Task.isCancelled { return }
    alarm = nil
    hear(nil)
    settle()
  }

  /// In a task of its own, which nothing calls off: what is let go of on its way may still arrive.
  private func start(_ work: Visit.Work) {
    asked += 1
    let number = asked
    doing = (work, number)
    Task {
      guard doing?.number == number else { return }
      let answer = await does(work)
      guard doing?.number == number else { return }
      doing = nil
      hear(answer)
      settle()
    }
  }

  private func does(_ work: Visit.Work) async -> Visit.Event {
    switch work {
    case .ask: return await allowed() ? .allowed : .denied
    case .send(let seq):
      // Stopped as it was about to go: it does not.
      guard let chunk = queue.first(where: { $0.seq == seq }) else { return .refused }
      let answer = await send(request("replay/\(id)/\(seq)", head: chunk.head), chunk.body)
      switch answer {
      case .status(200..<300): return queue.first { $0.seq > seq }.map { .taken(next: $0.seq) } ?? .through
      case .status(410): return .gone
      case _ where answer.isUnknown:
        log.info("chunk \(seq) waits: \(String(describing: answer), privacy: .public)")
        return .unheard(wait: Reel.ms(limits.retry))
      case .status, .unreachable:
        log.error("chunk \(seq) refused: \(String(describing: answer), privacy: .public)")
        return .refused
      }
    case .forget(let tries):
      let answer = await send(request("replay/\(id)/forget?started=\(head.started)", head: nil), Data())
      switch answer {
      case .status(200..<300): return .settled
      case _ where answer.isUnknown && tries < limits.forget.count: return .unforgotten(wait: Reel.ms(limits.forget[Int(tries)]))
      case .status, .unreachable:
        log.error("a visit was not forgotten: \(String(describing: answer), privacy: .public)")
        return .settled
      }
    }
  }

  private static func ms(_ time: Duration) -> Int64 { max(1, Int64(time / .milliseconds(1))) }

  /* ── What was seen ──────────────────────────────────────────────────────── */

  private func look(_ seen: Sheet, _ pixels: [Pixels], _ at: Int) {
    guard let far = visit.far else { return }
    if far.next == .new { hear(.looked(at: Int64(at))) }
    guard visit.goesOn else { return }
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
    sheet = nil
    whole = true
    // Its elements and pictures are numbered from the start: nothing in it says that another came before.
    page = Page()
  }

  /// What waits, let go of, but for one that may be on its way: the next look is said whole.
  private func drop(but seq: Int64?) {
    queue.removeAll { $0.seq != seq }
    events = []
    weight = 0
    whole = true
  }

  /// A chunk will never arrive: what waited behind it changed a page nobody has, and the page is said whole again.
  private func again() {
    guard let sheet else { return }
    whole = false
    // As it was when last heard of: it has not changed since.
    let at = head.last
    opened(sheet, at)
    add(WireEvent(at: at, what: .page(page.whole(sheet))))
  }

  private func clear() {
    events = []
    weight = 0
    queue = []
    sheet = nil
    page = Page()
  }

  private func add(_ event: WireEvent) {
    guard visit.goesOn else { return }
    if event.at - head.started > limits.mostMs {
      pack()
      return hear(.full)
    }
    if case .mark(let mark) = event.what { head.story.count(mark) }
    head.events += 1
    head.last = max(head.last, event.at)
    let text = event.json.text()
    events.append(text)
    weight += text.utf8.count
    if weight >= limits.weight { return pack() }
    if visit.far?.flush == nil { hear(.gathered(wait: Reel.ms(limits.every))) }
  }

  /* ── Sent ───────────────────────────────────────────────────────────────── */

  /// What was gathered, made a chunk of and put in line. One too heavy once is too heavy again: it is never sent.
  private func pack() {
    guard let far = visit.far, visit.goesOn, !events.isEmpty else { return }
    let body = Data(("[" + events.joined(separator: ",") + "]").utf8)
    let many = events.count
    events = []
    weight = 0
    do {
      let packed = try Gzip.pack(body)
      guard packed.count <= limits.chunk else {
        log.error("a chunk of \(many) events is too heavy: \(packed.count) bytes")
        return hear(.heavy)
      }
      head.bytes += packed.count
      queue.append(Chunk(seq: far.made, head: head.header, body: packed))
      hear(.packed(much: queue.count > 1 && waitingBytes > limits.waiting))
    } catch {
      log.error("a chunk of \(many) events was not packed: \(String(describing: error), privacy: .public)")
      hear(.heavy)
    }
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

extension Visit.State {
  /// How far it has come: none once it was stopped.
  fileprivate var far: Visit.Far? {
    switch self {
    case .resting(let far), .asking(let far, _), .sending(let far, _), .waiting(let far, _, _): far
    case .stopping, .stopped, .forgetting, .pausing, .ended: nil
    }
  }

  fileprivate var goesOn: Bool { far?.next == .on }

  /// Something is under way that an app is not closed for, if it can be helped.
  fileprivate var isBusy: Bool {
    switch self {
    case .asking, .sending, .stopping, .forgetting, .pausing: true
    case .resting, .waiting, .stopped, .ended: false
    }
  }
}
