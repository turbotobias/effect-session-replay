#if canImport(UIKit) && !os(watchOS)
  import UIKit
  import os

  /// What the app says as it starts a recording.
  public struct ReplayOptions: Sendable {
    /// Where the app's server mounts the core's door: chunks go to `<endpoint>/replay/:id/:seq`.
    public var endpoint: URL
    /// The app's name, as a console says it.
    public var app: String
    /// The build recorded: `"1.24.4 (73)"`.
    public var build: String
    /// The app's own words for whose visit it is: at most eight, a short name and a value each. An id that follows
    /// a person across visits is the app's to leave out: the recorder makes none.
    public var tags: [String: String]
    public var signedIn: Bool
    /// Headers of the app's own on every request of the recorder's, asked as it starts: whose phone it is and how the
    /// build came to it (`x-ours`, `x-app-channel`), for the server to say whose visit it is. None replaces one of
    /// the recorder's.
    public var headers: [String: String]
    /// Whether this person may be recorded: asked before each look and each chunk, never kept. False, and all that
    /// was not sent is dropped.
    public var allowed: @MainActor @Sendable () -> Bool
    /// Views whose words and pictures are the app's own, by class: its tab bar.
    public var shown: [UIView.Type]
    /// Views that are somebody's own, by class: a pad of the app's that a number is typed on.
    public var hidden: [UIView.Type]

    public init(
      endpoint: URL, app: String, build: String, tags: [String: String] = [:], signedIn: Bool = false,
      headers: [String: String] = [:], shown: [UIView.Type] = [], hidden: [UIView.Type] = [],
      allowed: @escaping @MainActor @Sendable () -> Bool
    ) {
      self.endpoint = endpoint
      self.app = app
      self.build = build
      self.tags = tags
      self.signedIn = signedIn
      self.headers = headers
      self.shown = shown
      self.hidden = hidden
      self.allowed = allowed
    }
  }

  /// What a recording has cost so far.
  public struct ReplayCosts: Sendable, Equatable {
    /// How many times the screen was looked at, and how many of those found it changed.
    public internal(set) var looks = 0
    public internal(set) var changes = 0
    /// The main thread's time, all of it and the longest look.
    public internal(set) var mainSeconds = 0.0
    public internal(set) var longestSeconds = 0.0
    /// What was sent, gzipped.
    public internal(set) var bytes = 0
  }

  /// A recorder of this app's visits: what its screens looked like, what was tapped and what happened, sent to the
  /// product's own server and played in its console.
  ///
  /// Nothing runs until `start`: no observer, no timer, no view of its own, no request.
  public enum ReplayRecorder {
    private enum Life {
      case off
      case recording(Watch)
      /// The visit that was stopped last, while the app runs: it can still be forgotten.
      case stopped(Reel)
    }

    @MainActor private static var life = Life.off
    /// The line to the reel, for what is said from any thread. None, and what is said is dropped where it is said.
    private static let line = OSAllocatedUnfairLock<AsyncStream<News>.Continuation?>(initialState: nil)
    private static let log = Logger(subsystem: "effect-session-replay", category: "recorder")

    @MainActor private static var watch: Watch? {
      if case .recording(let watch) = life { watch } else { nil }
    }

    @MainActor public static var isRecording: Bool { watch != nil }

    /// Records from now on. Call it as the app starts, before its first screen: marks are put in views made after it.
    /// Does nothing when `allowed` says no.
    @MainActor public static func start(_ options: ReplayOptions) {
      guard watch == nil, options.allowed() else { return }
      ReplayMarks.wanted = true
      let made = Watch(options)
      life = .recording(made)
      line.withLock { $0 = made.news }
      made.begin()
    }

    /// Records no more, and drops what was not sent. With `forgotten`, the visit so far is deleted from the server too:
    /// what an opt-out calls. A server nobody reaches is asked again while the app runs; after that the visit goes when
    /// the server's own days are over.
    @MainActor public static func stop(forgotten: Bool = false) {
      line.withLock { $0 = nil }
      ReplayMarks.wanted = false
      switch life {
      case .recording(let watch):
        life = .stopped(watch.reel)
        watch.end(forgotten: forgotten)
      case .stopped(let reel) where forgotten: Task { await reel.take(.stop(forgotten: true)) }
      case .stopped, .off: break
      }
    }

    /// A screen opened: its name as a path (`/jobs/12`), any part of it that looks like a key cut.
    public static func screen(_ path: String) { say { .screen(path, at: $0) } }

    /// A step of the app's own reached: a lowercase name with dashes, never a person's words.
    public static func step(_ name: String) {
      guard name.wholeMatch(of: #/[a-z][a-z0-9-]{0,39}/#) != nil else {
        return log.fault("not a step's name: \(name, privacy: .public)")
      }
      say { .event(WireEvent(at: $0, what: .mark(.step(at: $0, name: name)))) }
    }

    /// A request the app's own client made: kept when it failed (`status` 0 when nobody answered) or took three
    /// seconds or more. Its path alone, keys cut; never its query or its body.
    public static func request(_ method: String, _ path: String, status: Int, ms: Int) {
      say { at in
        StoryMark.asked(at: at, method: method, path: path, status: status, ms: ms).map { .event(WireEvent(at: at, what: .mark($0))) }
      }
    }

    /// Something the app caught going wrong, in the app's own words: emails and long numbers in it are masked.
    public static func problem(_ what: String, in place: String = "") {
      say { .event(WireEvent(at: $0, what: .mark(.error(at: $0, what: Words.kept(what, most: 300), where: Words.kept(place, most: 200))))) }
    }

    /// What this recording has cost, or none while nothing is recorded.
    @MainActor public static func costs() async -> ReplayCosts? {
      guard let watch else { return nil }
      var costs = watch.costs
      costs.bytes = await watch.reel.sentBytes
      return costs
    }

    /// Said to the reel, and not so much as made while nothing is recorded.
    private static func say(_ news: (Int) -> News?) {
      guard let line = line.withLock({ $0 }), let one = news(Moment.now()) else { return }
      line.yield(one)
    }
  }
#endif
