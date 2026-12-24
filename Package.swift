// swift-tools-version: 6.0
import PackageDescription

// The recorder for iPhone apps (docs/next/mobile-apps.md): a visit in a native app, sent to the same
// server as a page's, and played in the same viewer. macOS is here for its tests alone.
let package = Package(
  name: "effect-session-replay",
  platforms: [.iOS(.v17), .macOS(.v14)],
  products: [.library(name: "SessionReplay", targets: ["SessionReplay"])],
  targets: [
    .target(name: "SessionReplay", path: "swift/Sources/SessionReplay"),
    .testTarget(name: "SessionReplayTests", dependencies: ["SessionReplay"], path: "swift/Tests/SessionReplayTests"),
  ]
)
