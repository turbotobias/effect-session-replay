import Foundation

enum Moment {
  /// Milliseconds since 1970, as every clock of the wire says it.
  static func now() -> Int { Int((Date().timeIntervalSince1970 * 1_000).rounded()) }
}

/// When to look again: often while a finger is on the screen, seldom while nothing changes, and never so often
/// that looking takes more than a fiftieth of the main thread.
struct Pace: Sendable, Equatable {
  /// How many looks in a row found nothing new.
  private(set) var calm = 0
  private var touchedAt = -Double.infinity
  /// What the last look took, and when the next may be at the earliest, whatever happens.
  private var cost = 0.0
  private var soonest = 0.0
  private var eased = 1.0

  static let share = 50.0
  /// A look no longer than this may be had at once for a finger that comes down, once for each: two frames at the most.
  static let quick = 0.03
  /// A look this young is of what a finger came down on: nobody sees a pad come and has tapped it so soon.
  static let young = 0.1

  enum Strain: Sendable { case none, saving, hot }

  /// A finger is on the screen: when to look next, of a look that was `due`.
  mutating func touched(_ now: Double, due: Double) -> Double {
    touchedAt = now
    calm = 0
    return max(min(due, now + 0.1 * eased), soonest)
  }

  /// Whether to look at once, to know what a finger came down on.
  func mayLook(_ now: Double) -> Bool { cost <= Self.quick || now >= soonest }

  /// How long after a look at `now` that took `cost` seconds the next may be.
  mutating func next(after now: Double, cost: Double, changed: Bool, strain: Strain) -> Double {
    calm = changed ? 0 : calm + 1
    let base = now - touchedAt < 1.5 ? 0.1 : 0.25
    let still = calm > 3 ? min(2, base * pow(2, Double(min(calm - 3, 5)))) : base
    eased =
      switch strain {
      case .none: 1
      case .saving: 3
      case .hot: 8
      }
    self.cost = cost
    soonest = now + cost * (Self.share + 1)
    return max(still * eased, cost * Self.share)
  }
}

#if canImport(UIKit) && !os(watchOS)
  import QuartzCore
  import UIKit
  import os

  /// The recorder's part on the main thread: when to look, where fingers are, and when the app is left.
  ///
  /// It looks as the main thread is about to rest, after the app's own changes are drawn. A screen where nothing
  /// happens never wakes it: there is no timer but one, once, when a change came too soon after the last look. When that
  /// is, and that an app which is left is not looked at, is one state (`Vigil`), which `hear` alone moves.
  @MainActor final class Watch {
    let reel: Reel
    let news: AsyncStream<News>.Continuation
    private(set) var costs = ReplayCosts()

    private let options: ReplayOptions
    private let eye: Look
    private let stream: AsyncStream<News>
    /// Looks the reel has not taken yet: with one waiting, there is no use in another.
    private let waiting = OSAllocatedUnfairLock(initialState: 0)
    /// The reel wants no more of this visit: there is nothing to look for.
    private let over = OSAllocatedUnfairLock(initialState: false)
    private var worker: Task<Void, Never>?
    private var observer: CFRunLoopObserver?
    private var heard: [any NSObjectProtocol] = []
    private var fingers: [(window: Weak<UIWindow>, finger: Finger)] = []

    private var vigil = Vigil.State.calm(from: 0)
    private var alarm: (at: Int64, task: DispatchWorkItem)?
    private var pace = Pace()
    /// The main thread worked since the last look: what is on the screen may be something else.
    private var stale = true
    private var last: Sheet?
    /// When the app was left, while it is.
    private var leftAt: Int?
    private var lastAt = 0.0
    private var changedAt = 0.0
    /// Where nothing may be known of a finger, and where only which field it is.
    private var hidden: [CGRect] = []
    private var fields: [CGRect] = []
    /// The windows the last look saw: what is on any other is not known.
    private var looked: Set<ObjectIdentifier> = []
    private var keyboard = CGRect.null
    private var taps: [(at: Double, point: CGPoint)] = []

    init(_ options: ReplayOptions) {
      self.options = options
      eye = Look(shown: options.shown, hidden: options.hidden)
      (stream, news) = AsyncStream.makeStream(of: News.self)
      let allowed = options.allowed
      reel = Reel(Watch.fixed(options), allowed: { await allowed() }, send: Reel.line())
    }

    func begin() {
      worker = Task.detached(priority: .utility) { [stream, reel, waiting, over] in
        for await one in stream {
          await reel.take(one)
          let done = await reel.over
          over.withLock { $0 = done }
          if case .look = one { waiting.withLock { $0 -= 1 } }
        }
      }
      // After Core Animation's own, which is at 2,000,000: the layers are as they will be drawn.
      let made = CFRunLoopObserverCreateWithHandler(nil, CFRunLoopActivity.beforeWaiting.rawValue, true, 2_000_001) { [weak self] _, _ in
        MainActor.assumeIsolated { self?.rest() }
      }
      observer = made
      CFRunLoopAddObserver(CFRunLoopGetMain(), made, .commonModes)
      hear(UIApplication.didEnterBackgroundNotification) { $0.left() }
      hear(UIApplication.willEnterForegroundNotification) { $0.came() }
      let center = NotificationCenter.default
      heard.append(
        center.addObserver(forName: UIResponder.keyboardWillChangeFrameNotification, object: nil, queue: .main) { [weak self] note in
          let frame = (note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue ?? .null
          MainActor.assumeIsolated { self?.keyboard = frame }
        })
      if UIApplication.shared.applicationState == .background { hear(.left) }
    }

    private func hear(_ name: Notification.Name, _ then: @escaping @MainActor @Sendable (Watch) -> Void) {
      heard.append(
        NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
          MainActor.assumeIsolated { if let self { then(self) } }
        })
    }

    func end(forgotten: Bool) {
      hear(.end)
      if let observer { CFRunLoopRemoveObserver(CFRunLoopGetMain(), observer, .commonModes) }
      observer = nil
      for one in heard { NotificationCenter.default.removeObserver(one) }
      heard = []
      for one in fingers { one.finger.view?.removeGestureRecognizer(one.finger) }
      fingers = []
      news.yield(.stop(forgotten: forgotten))
      news.finish()
    }

    /* ── Looking ──────────────────────────────────────────────────────────── */

    /// When the next look may be: none while the app is left, once this is ended, and for a visit that is over.
    private var due: Double? {
      if over.withLock({ $0 }) { return nil }
      return switch vigil {
      case .calm(let from): Double(from) / 1_000
      case .waiting(let until): Double(until) / 1_000
      case .asleep, .ended: nil
      }
    }

    /// A time as the state has it, never less than it is.
    private static func ms(_ seconds: Double) -> Int64 { Int64((seconds * 1_000).rounded(.up)) }

    private func hear(_ event: Vigil.Event?) {
      let now = Int64(CACurrentMediaTime() * 1_000)
      if let event { Vigil.step(&vigil, event, now: now) } else { Vigil.wake(&vigil, now: now) }
      let due = Vigil.due(vigil)
      guard alarm?.at != due else { return }
      alarm?.task.cancel()
      alarm = due.map { at in
        // It wakes the main thread, which then rests, and looks.
        let task = DispatchWorkItem { [weak self] in
          self?.alarm = nil
          self?.hear(nil)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(Int(max(0, at - now))), execute: task)
        return (at, task)
      }
    }

    private func rest() {
      guard let due else { return }
      stale = true
      let now = CACurrentMediaTime()
      if now >= due { return look(now) }
      if case .calm = vigil { hear(.early) }
    }

    /// `finger`: one came down, and where nothing may be known of it has to be known now, though the reel is busy yet.
    private func look(_ now: Double, finger: Bool = false) {
      guard options.allowed() else { return ReplayRecorder.stop() }
      let strain: Pace.Strain =
        switch ProcessInfo.processInfo.thermalState {
        case .serious, .critical: .hot
        case .nominal, .fair: ProcessInfo.processInfo.isLowPowerModeEnabled ? .saving : .none
        @unknown default: .saving
        }
      let busy = waiting.withLock { $0 } > 0
      // The app may rest from here on: with the reel busy, what changed is still to be seen.
      guard !busy || finger, let scene = Watch.scene() else { return hear(.blind(more: busy)) }
      let windows = scene.windows.filter(Watch.isOurs).sorted { $0.windowLevel < $1.windowLevel }
      touch(windows)
      let size = scene.coordinateSpace.bounds.size
      guard size.width > 0, size.height > 0, !windows.isEmpty else { return hear(.blind(more: false)) }
      let seen = eye.see(windows, size: size, dark: scene.traitCollection.userInterfaceStyle == .dark, budget: busy ? 0 : 0.002)
      var sheet = seen.sheet
      hidden = seen.hidden
      fields = seen.fields
      looked = Set(windows.map(ObjectIdentifier.init))
      // The keyboard says where it is on the whole screen.
      let keys = scene.coordinateSpace.convert(keyboard, from: scene.screen.coordinateSpace).intersection(CGRect(origin: .zero, size: size))
      if !keys.isNull, keys.height > 1 {
        hidden.append(keys)
        sheet.parts.append(Part(key: 1, parent: nil, what: .hidden, place: Place(keys)))
      }
      let changed = !busy && (sheet != last || !seen.pixels.isEmpty)
      if changed {
        last = sheet
        changedAt = now
        waiting.withLock { $0 += 1 }
        news.yield(.look(sheet, pixels: seen.pixels, at: Moment.now()))
      }
      lastAt = CACurrentMediaTime()
      stale = false
      let cost = lastAt - now
      costs.looks += 1
      costs.changes += changed ? 1 : 0
      costs.mainSeconds += cost
      costs.longestSeconds = max(costs.longestSeconds, cost)
      hear(.looked(wait: Watch.ms(pace.next(after: now, cost: cost, changed: changed || busy, strain: strain)), more: seen.more || busy))
    }

    private static func scene() -> UIWindowScene? {
      let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
      return scenes.first { $0.activationState == .foregroundActive } ?? scenes.first { $0.activationState == .foregroundInactive }
    }

    /// A window of the app's own: the system's (its keyboard's, a share sheet's) are never looked into.
    private static func isOurs(_ window: UIWindow) -> Bool {
      guard !window.isHidden, window.alpha > 0.01 else { return false }
      return type(of: window) == UIWindow.self || Bundle(for: type(of: window)) == .main
    }

    /* ── Left and come back to ────────────────────────────────────────────── */

    /// What waits to be sent has this long once the app is left. iOS gives about 30 s, then closes an app that does not
    /// hand them back at once: the recorder never comes near, however slow the server.
    private static let leaving = 10.0

    private func left() {
      hear(.left)
      let at = Moment.now()
      leftAt = at
      let time = Borrowed()
      time.task = UIApplication.shared.beginBackgroundTask(withName: "replay") { time.back() }
      DispatchQueue.main.asyncAfter(deadline: .now() + Watch.leaving) { time.back() }
      news.yield(.away(at: at, done: { Task { @MainActor in time.back() } }))
    }

    /// The time iOS lends an app that is left, handed back once.
    @MainActor private final class Borrowed {
      var task = UIBackgroundTaskIdentifier.invalid

      func back() {
        guard task != .invalid else { return }
        UIApplication.shared.endBackgroundTask(task)
        task = .invalid
      }
    }

    private func came() {
      hear(.came)
      stale = true
      over.withLock { $0 = false }
      last = nil
      let at = Moment.now()
      // Long enough for another visit, which has none of the pictures of the last: each is told of again.
      if let leftAt, Int64(at - leftAt) > Visit.GAP_MS { eye.forget() }
      leftAt = nil
      news.yield(.back(at: at))
    }

    /* ── Fingers ──────────────────────────────────────────────────────────── */

    private func touch(_ windows: [UIWindow]) {
      fingers.removeAll { $0.window.value == nil }
      for window in windows where !fingers.contains(where: { $0.window.value === window }) {
        let finger = Finger(self)
        window.addGestureRecognizer(finger)
        fingers.append((Weak(window), finger))
      }
    }

    /// A finger is on the screen, or was until now: false where nothing is heard of it.
    private func touched(_ now: Double) -> Bool {
      guard let due else { return false }
      hear(.touched(at: Watch.ms(pace.touched(now, due: due))))
      return true
    }

    /// One came down: where, as a replay may have it, and none where nothing may be known.
    fileprivate func down(_ point: CGPoint, in window: UIWindow?) -> CGPoint? {
      let now = CACurrentMediaTime()
      guard touched(now) else { return nil }
      // A field or a pad may have come since the last look: where nothing may be known is asked again. Where it
      // cannot be, nothing is said of this finger.
      if stale, now - lastAt > Pace.young, pace.mayLook(now) { look(now, finger: true) }
      return due == nil || (stale && now - lastAt > Pace.young) ? nil : place(point, in: window)
    }

    /// Where one went, of what may be known: the last of it is where it is now. `heard`: something is said of this finger.
    fileprivate func went(_ moves: [(at: Double, point: CGPoint)], in window: UIWindow?, heard: Bool) -> CGPoint? {
      guard touched(CACurrentMediaTime()), heard else { return nil }
      let seen = moves.compactMap { move in place(move.point, in: window).flatMap { isField($0) ? nil : (at: move.at, point: $0) } }
      guard let newest = moves.last?.at, let last = seen.last else { return nil }
      say(.moves(seen.map { .init(x: Int($0.point.x), y: Int($0.point.y), ago: Int(((newest - $0.at) * 1_000).rounded())) }))
      return last.point
    }

    fileprivate func up(_ told: [Press.Command]) {
      if touched(CACurrentMediaTime()) { tell(told) }
    }

    fileprivate func tell(_ told: [Press.Command]) {
      for one in told {
        switch one {
        case .start(let x, let y): say(.touch(.start, x: Int(x), y: Int(y)))
        case .end(let x, let y): say(.touch(.end, x: Int(x), y: Int(y)))
        case .tap(let x, let y):
          say(.touch(.click, x: Int(x), y: Int(y)))
          rage(CGPoint(x: Int(x), y: Int(y)), CACurrentMediaTime())
        }
      }
    }

    /// Where a finger was, as a replay may have it: in a field that field's middle, and none in a part kept back, for of a
    /// pad's keys even the middle says which.
    private func place(_ point: CGPoint, in window: UIWindow?) -> CGPoint? {
      guard let window, looked.contains(ObjectIdentifier(window)), let scene = window.windowScene else { return nil }
      let there = window.convert(point, to: scene.coordinateSpace)
      if hidden.contains(where: { $0.contains(there) }) { return nil }
      return fields.first { $0.contains(there) }.map { CGPoint(x: $0.midX, y: $0.midY) } ?? there
    }

    private func isField(_ point: CGPoint) -> Bool { fields.contains { $0.contains(point) } }

    private func say(_ what: WireEvent.What) { news.yield(.event(WireEvent(at: Moment.now(), what: what))) }

    /// Three taps on one spot in a second, and nothing on the screen changed since the first.
    private func rage(_ point: CGPoint, _ now: Double) {
      taps = taps.filter { now - $0.at < 1 && hypot($0.point.x - point.x, $0.point.y - point.y) < 30 } + [(now, point)]
      guard taps.count >= 3, let first = taps.first?.at else { return }
      taps = []
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in
        guard let self, vigil != .ended, changedAt < first else { return }
        let at = Moment.now() - 400
        news.yield(.event(WireEvent(at: at, what: .mark(.rage(at: at, x: Int(point.x), y: Int(point.y))))))
      }
    }

    /* ── What the phone says of itself ────────────────────────────────────── */

    private static func fixed(_ options: ReplayOptions) -> Reel.Fixed {
      let device = UIDevice.current
      let system = device.systemVersion.replacingOccurrences(of: ".", with: "_")
      let kind = device.userInterfaceIdiom == .pad ? "iPad; CPU OS" : "iPhone; CPU iPhone OS"
      let name = options.app.filter { $0.isASCII && ($0.isLetter || $0.isNumber) }
      let version = options.build.prefix { $0.isASCII && !$0.isWhitespace }
      return Reel.Fixed(
        endpoint: options.endpoint, agent: "\(name)/\(version) (\(kind) \(system) like Mac OS X) SessionReplayApp/1",
        about: Head.About(
          build: options.build, language: Locale.preferredLanguages.first, timeZone: TimeZone.current.identifier,
          dark: UITraitCollection.current.userInterfaceStyle == .dark, reducedMotion: UIAccessibility.isReduceMotionEnabled,
          pixelRatio: Double(UITraitCollection.current.displayScale)),
        tags: Head.tags(options.tags.sorted { $0.key < $1.key }.map { ($0.key, $0.value) }), signedIn: options.signedIn, headers: options.headers)
    }
  }

  private struct Weak<Held: AnyObject> {
    weak var value: Held?
    init(_ value: Held) { self.value = value }
  }

  /// Hears every finger on a window and takes none: no touch is held up, cancelled or claimed by it. One at a time, and
  /// what may be said of it is its own state (`Press`): two windows' fingers know nothing of each other.
  final class Finger: UIGestureRecognizer, UIGestureRecognizerDelegate {
    private weak var watch: Watch?
    private var press = Press.State.up
    /// The touch that is heard, for as long as the system has it.
    private weak var first: UITouch?
    private var from = CGPoint.zero
    private var beganAt = 0.0
    /// Where it went since that was last told.
    private var moves: [(at: Double, point: CGPoint)] = []

    init(_ watch: Watch) {
      self.watch = watch
      super.init(target: nil, action: nil)
      cancelsTouchesInView = false
      delaysTouchesBegan = false
      delaysTouchesEnded = false
      requiresExclusiveTouchType = false
      delegate = self
    }

    func gestureRecognizer(_ one: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
    override func canPrevent(_ other: UIGestureRecognizer) -> Bool { false }
    override func canBePrevented(by other: UIGestureRecognizer) -> Bool { false }

    private func hear(_ event: Press.Event, at: Double) -> [Press.Command] {
      var told: [Press.Command] = []
      Press.step(&press, event, now: Int64((at * 1_000).rounded())) { told.append($0) }
      return told
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
      guard first == nil, let touch = touches.first else { return }
      first = touch
      from = touch.location(in: nil)
      beganAt = touch.timestamp
      moves = []
      let place = watch?.down(from, in: view as? UIWindow)
      watch?.tell(hear(place.map { .came(x: Int64($0.x), y: Int64($0.y)) } ?? .kept, at: beganAt))
    }

    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
      guard let first, touches.contains(first) else { return }
      let point = first.location(in: nil)
      if case .dragged = press {} else {
        guard hypot(point.x - from.x, point.y - from.y) > 10 else { return }
        _ = hear(.strayed, at: first.timestamp)
      }
      guard first.timestamp - (moves.last?.at ?? beganAt) >= 0.05 else { return }
      moves.append((first.timestamp, point))
      if moves.count >= 10 { tellMoves() }
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) { finish(touches, true) }
    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) { finish(touches, false) }

    private func finish(_ touches: Set<UITouch>, _ whole: Bool) {
      if let first, touches.contains(first) {
        tellMoves()
        self.first = nil
        watch?.up(hear(.gone(whole: whole), at: first.timestamp))
      }
      if (numberOfTouches == 0 || first == nil), state == .possible { state = .failed }
    }

    private func tellMoves() {
      guard let newest = moves.last?.at else { return }
      let gone = moves
      moves = []
      guard let at = watch?.went(gone, in: view as? UIWindow, heard: press != .hidden) else { return }
      _ = hear(.moved(x: Int64(at.x), y: Int64(at.y)), at: newest)
    }

    override func reset() {
      super.reset()
      first = nil
      moves = []
      _ = hear(.lost, at: beganAt)
    }
  }
#endif
