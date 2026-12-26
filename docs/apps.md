# Record an iPhone app

A Swift package at this repository's root, `SessionReplay`: iOS 17 and later, Swift 6.1 (Xcode 16.3) and later, SwiftUI and UIKit, no dependency. An app's visits go
to the server you have, and are in the same list and the same viewer as a site's. Android has no recorder: [DESIGN.md](../DESIGN.md) says
what one must send.

```swift
import SessionReplay

ReplayRecorder.start(
  ReplayOptions(endpoint: URL(string: "https://example.com/api")!, app: "Example", build: "1.4 (52)") {
    Settings.recordingAllowed // the person's own yes
  })

ReplayRecorder.screen("/orders/12") // a screen opened
ReplayRecorder.step("paid") // a step reached

Text("Your orders").replayShown() // the app's own words: seen
Text(customer.name) // said nothing of: a grey bar
```

`ReplayOptions(headers:)` puts headers of the app's own on every request of the recorder's. With `x-ours` (the owner's mark) and
`x-app-channel` (`simulator`, `debug`, `cable`, `testflight`, `store`), a visit of yours is labelled and left out of the counts.

**Before you ship it.** Apple's Guideline 2.5.14 asks for explicit consent, and a clear visual or audible sign, while a user's activity is
recorded. Whether a replay of grey bars counts as that is Apple's to say. Ask first, start only on a yes, and say in your privacy policy
and in App Privacy what is recorded. `ReplayRecorder.isRecording` is what the sign should show, not the setting: a yes may only
count from the next start.

## Steps

1. Xcode → Add Package Dependencies → this repository, at an exact version; or in `Package.swift`,
   `.package(url: "https://github.com/turbotobias/effect-session-replay", exact: "0.14.1")`.
2. `ReplayRecorder.start(…)` as the app starts, before its first view is made: marks are only put in views made after it.
   `allowed` is asked before every look and every chunk. False, and what was not sent is dropped.
3. `endpoint` is where the server mounts the core's `handler`, `routes` or `middleware`: chunks go to `<endpoint>/replay/:id/:seq`.
4. `.replayShown()` on the app's own labels, headings and buttons, never on a whole screen. `.replayShown(when:)` for a part
   that draws whatever words it is given. In UIKit, `view.replay = .shown`, or a class in `shown:` (its tab bar).
   `.replayUnmarked()` on what `ImageRenderer` or `drawingGroup` draws: a mark would come out in the picture.
5. `.replayHidden()`, or a class in `hidden:`, on a number pad of the app's own: where taps land would say what was typed, so
   nothing is said of a finger that came down there. The system's keyboard is known, and of a field only which one was tapped.
6. `screen`, `step`, `request` (told by the app's own client; kept when it failed or took 3 s) and `problem`, from any thread.
7. An opt-out calls `ReplayRecorder.stop(forgotten: true)`: the visit so far is deleted from the server too. With no line to the
   server it is asked again, for over an hour while the app runs; after that the visit goes when the server's own days are over.
   A yes is its giver's alone: call it when they sign out too, or the next person on a shared phone is recorded unasked.
8. `tags` holds no id that follows a person across visits. The recorder makes none: a visit's id lives in memory and is gone with it.

Proved with `node scripts/app-trial.mjs --sim <udid>`, measured with `--measure`; `--serve` plays any app's visits on this Mac.

## What it costs

A release build in the iPhone 17 Pro simulator, iOS 26.5, by `node scripts/app-trial.mjs --sim <udid> --measure`. **Not measured on a real
phone**, whose processor is slower than the Mac's.

| | Off | On |
| --- | --- | --- |
| **A list scrolling at 900 points a second**: CPU | 11.1 % | 13.8 % |
| · memory | 28.8 MB | 30.4 MB |
| · frames a second, frames late | 60, 0 | 60, 0 |
| · the main thread, a look (longest) | | 2.5 ms (5.1) |
| · the main thread, all looks | | 0.96 % |
| · sent, gzipped | | 108 kB a minute |
| **The same list, still**: CPU | 0.01 % | 0.19 % |
| · memory | 24.6 MB | 25.4 MB |
| · the main thread, all looks | | 0.04 % |
| · sent, gzipped | | 1.9 kB once |
