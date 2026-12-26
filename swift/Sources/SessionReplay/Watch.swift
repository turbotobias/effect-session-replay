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
  /// happens never wakes it: there is no timer but one, once, when a change came too soon after the last look.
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

    private var pace = Pace()
    private var due = 0.0
    private var asked = false
    private var asleep = false
    /// The main thread worked since the last look: what is on the screen may be something else.
    private var stale = true
    private var ended = false
    private var last: Sheet?
    private var lastAt = 0.0
    private var changedAt = 0.0
    /// Where nothing may be known of a finger, and where only which field it is.
    private var hidden: [CGRect] = []
    private var fields: [CGRect] = []
    /// The windows the last look saw: what is on any other is not known.
    private var looked: Set<ObjectIdentifier> = []
    private var keyboard = CGRect.null
    private var taps: [(at: Double, point: CGPoint)] = []
    /// Where the finger on the screen was last said to be: none for one that came down where nothing may be known, to
    /// its end, for what it touched may be gone by then.
    private var finger: CGPoint?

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
      asleep = UIApplication.shared.applicationState == .background
    }

    private func hear(_ name: Notification.Name, _ then: @escaping @MainActor @Sendable (Watch) -> Void) {
      heard.append(
        NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
          MainActor.assumeIsolated { if let self { then(self) } }
        })
    }

    func end(forgotten: Bool) {
      ended = true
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

    private func rest() {
      if asleep || ended || over.withLock({ $0 }) { return }
      stale = true
      let now = CACurrentMediaTime()
      guard now >= due else { return look(in: due - now) }
      look(now)
    }

    private func look(in seconds: Double) {
      guard !asked else { return }
      asked = true
      // It wakes the main thread, which then rests, and looks.
      DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { [weak self] in self?.asked = false }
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
      guard !busy || finger, let scene = Watch.scene() else {
        due = now + 0.25
        // The app may rest from here on: what changed is still to be seen.
        if busy { look(in: 0.25) }
        return
      }
      let windows = scene.windows.filter(Watch.isOurs).sorted { $0.windowLevel < $1.windowLevel }
      touch(windows)
      let size = scene.coordinateSpace.bounds.size
      guard size.width > 0, size.height > 0, !windows.isEmpty else {
        due = now + 0.25
        return
      }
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
      due = lastAt + pace.next(after: now, cost: cost, changed: changed || busy, strain: strain)
      if seen.more || busy { look(in: due - lastAt) }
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
      asleep = true
      let time = Borrowed()
      time.task = UIApplication.shared.beginBackgroundTask(withName: "replay") { time.back() }
      DispatchQueue.main.asyncAfter(deadline: .now() + Watch.leaving) { time.back() }
      news.yield(.away(at: Moment.now(), done: { Task { @MainActor in time.back() } }))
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
      asleep = false
      stale = true
      over.withLock { $0 = false }
      due = 0
      last = nil
      news.yield(.back(at: Moment.now()))
    }

    /* ── Fingers ──────────────────────────────────────────────────────────── */

    private func touch(_ windows: [UIWindow]) {
      fingers.removeAll { $0.window.value == nil }
      for window in windows where !fingers.contains(where: { $0.window.value === window }) {
        let finger = Finger { [weak self] in self?.felt($0, $1) }
        window.addGestureRecognizer(finger)
        fingers.append((Weak(window), finger))
      }
    }

    private func felt(_ step: Finger.Step, _ window: UIWindow?) {
      if ended || asleep || over.withLock({ $0 }) { return }
      let now = CACurrentMediaTime()
      due = pace.touched(now, due: due)
      switch step {
      case .began(let point):
        // A field or a pad may have come since the last look: where nothing may be known is asked again. Where it
        // cannot be, nothing is said of this finger.
        if stale, now - lastAt > Pace.young, pace.mayLook(now) { look(now, finger: true) }
        if ended { return }
        finger = stale && now - lastAt > Pace.young ? nil : place(point, in: window)
        if let finger { say(.touch(.start, x: Int(finger.x), y: Int(finger.y))) }
      case .moved(let moves):
        guard finger != nil else { return }
        let seen = moves.compactMap { move in place(move.point, in: window).flatMap { isField($0) ? nil : (at: move.at, point: $0) } }
        guard let newest = moves.last?.at, let last = seen.last else { return }
        finger = last.point
        say(.moves(seen.map { .init(x: Int($0.point.x), y: Int($0.point.y), ago: Int(((newest - $0.at) * 1_000).rounded())) }))
      case .ended(let tapped):
        guard let at = finger else { return }
        finger = nil
        say(.touch(.end, x: Int(at.x), y: Int(at.y)))
        if tapped {
          say(.touch(.click, x: Int(at.x), y: Int(at.y)))
          rage(at, now)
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
        guard let self, !ended, changedAt < first else { return }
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

  /// Hears every finger on a window and takes none: no touch is held up, cancelled or claimed by it.
  final class Finger: UIGestureRecognizer, UIGestureRecognizerDelegate {
    enum Step {
      case began(CGPoint)
      case moved([(at: Double, point: CGPoint)])
      case ended(tapped: Bool)
    }

    private let tell: (Step, UIWindow?) -> Void
    private weak var first: UITouch?
    private var from = CGPoint.zero
    private var beganAt = 0.0
    private var far = false
    private var moves: [(at: Double, point: CGPoint)] = []

    init(_ tell: @escaping (Step, UIWindow?) -> Void) {
      self.tell = tell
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

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
      guard first == nil, let touch = touches.first else { return }
      first = touch
      from = touch.location(in: nil)
      beganAt = touch.timestamp
      far = false
      moves = []
      tell(.began(from), view as? UIWindow)
    }

    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
      guard let first, touches.contains(first) else { return }
      let point = first.location(in: nil)
      if hypot(point.x - from.x, point.y - from.y) > 10 { far = true }
      guard far, first.timestamp - (moves.last?.at ?? beganAt) >= 0.05 else { return }
      moves.append((first.timestamp, point))
      if moves.count >= 10 { tellMoves() }
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) { finish(touches, true) }
    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) { finish(touches, false) }

    private func finish(_ touches: Set<UITouch>, _ whole: Bool) {
      if let first, touches.contains(first) {
        tellMoves()
        self.first = nil
        tell(.ended(tapped: whole && !far && first.timestamp - beganAt < 0.6), view as? UIWindow)
      }
      if (numberOfTouches == 0 || first == nil), state == .possible { state = .failed }
    }

    private func tellMoves() {
      if moves.isEmpty { return }
      tell(.moved(moves), view as? UIWindow)
      moves = []
    }

    override func reset() {
      super.reset()
      first = nil
      moves = []
    }
  }
#endif
