# iPhone apps: words for the release

For whoever merges `claude/mobile-apps-2e60e9`: each part below goes where its heading says. Nothing here is in `README.md`,
`CHANGES.md`, `DESIGN.md` or `docs/compare.md` yet.

## Changes

> **iPhone apps, recorded.** The owner, 2026-12-24: "Add support for … mobile apps". A Swift package at the root of this
> repository, `SessionReplay`: iOS 17 and later, Swift 6, no dependency. A visit in a native app goes to the same server, is in
> the same list, and plays in the same viewer: its screens, taps, scrolls and steps, the calls that failed, and when the app was left.
>
> - **Nothing is seen that the app has not said may be seen.** A word, a picture or a drawing is a grey bar or box of its size
>   until its view is marked `.replayShown()`. Fields, web views, video, the camera, maps and whatever is `.replayHidden()` are
>   never seen, marked or not. What a view is cannot be told: it is kept back.
> - **A tree, not a film.** The screen's layers are read, not photographed: 2.5 ms a look on a list that scrolls, against 30 to
>   48 ms for a picture of the screen. A still screen is not looked at.
> - **Off is off.** Before `ReplayRecorder.start(…)` there is no observer, no timer, no mark in a view and no request.
> - **On the line**, a mark of its own: `away`, "Left the app, back after 20 s". An app's visit is in the list as the browser `App`.
> - **The player** draws a finger's trail from where it lands, no longer from where the last one lifted. This is so for a page
>   recorded on a phone too.
>
> The wire, the stored visits and every export only grew: an app's visit is the DOM format, and a server or a console on
> v0.13.1 takes it and plays it, without the new mark. rrweb's own player (2.1.7, Pace's older console) plays it too. A page's
> download is the same to a tenth of a kB; the viewer is 43.7 kB (was 43.2).
>
> A product must: nothing. To record its app, see `docs/apps.md`.

## README

Replace "Choose another for heatmaps, funnels or mobile apps" (with the other branches' words). Under **What is recorded**, or as
a part of its own after **Without Effect**:

> ## iPhone apps
>
> Add this repository as a Swift package (`SessionReplay`, iOS 17 and later), and start it before the first screen:
>
> ```swift
> import SessionReplay
>
> ReplayRecorder.start(
>   ReplayOptions(endpoint: URL(string: "https://example.com/api")!, app: "Example", build: "1.4 (52)") {
>     Settings.recordingAllowed // the person's own yes
>   })
>
> ReplayRecorder.screen("/orders/12") // a screen opened
> ReplayRecorder.step("paid")         // a step reached
>
> Text("Your orders").replayShown()   // the app's own words: seen
> Text(customer.name)                 // said nothing of: a grey bar
> ```
>
> The visits are in the same viewer. Every word and picture is a grey bar until you say it may be shown, and what is typed never
> is. Apple asks for the person's consent first (App Review Guideline 2.5.14).

In **What it costs**, a row:

> | An iPhone app | +0.3 MB | | 1 % of the main thread and 108 kB sent a minute while a list scrolls, nothing while it is still | +1.6 MB |

In `docs/compare.md`: iPhone apps, yes, SwiftUI and UIKit, everything masked unless shown; Android, no.

## Setup, for `docs/apps.md` or `docs/setup.md`

1. Xcode → Add Package Dependencies → this repository, at an exact version; or in `Package.swift`,
   `.package(url: "https://github.com/turbotobias/effect-session-replay", exact: "0.14.0")`.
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
8. `tags` holds no id that follows a person across visits. The recorder makes none: a visit's id lives in memory and is gone with it.

Proved with `node scripts/app-trial.mjs --sim <udid>`, measured with `--measure`; `--serve` plays any app's visits on this Mac.

## Design

> ## iPhone apps (v0.14.0)
>
> `swift/`, a package of its own beside `src/`. The two meet at the wire and nowhere else: a native visit is the DOM format, a
> page of absolutely placed boxes, so the server, the store, the story, the viewer and any console that plays that format take it
> as it is.
>
> **A tree, not a film.** Both were tried on a real screen of each app (iPhone 17 Pro simulator, iOS 26.5, a debug build):
>
> | The main thread, ms a look | Pace, races over its map | Setyang, its jobs |
> | --- | --- | --- |
> | The tree of layers, read | 0.8 (166 layers) | 5.0–5.8 (470 layers) |
> | A picture, `drawHierarchy` | 32–42 | 40–48 |
> | A picture, `layer.render`, at 1× | closes the app | 33–36, most of it black |
>
> `drawHierarchy` must run on the main thread and takes two to three frames of it at every scale. Then a film needs an encoder,
> and everything private painted over by somebody who knows where it is: one missed place is a leak. A tree is read in part of a
> frame, sends 108 kB a minute while a list scrolls (a canvas's film, v0.13.0: 850 to 1,490), is sharp at any size, and holds only
> what was put in it. What is hidden is never read.
>
> **It fails closed.** SwiftUI says nobody which layer is which view, so the recorder does not guess what is private. Every layer
> with something painted in it is a bar or a box, unless it lies between the two ends of a mark `replayShown()` laid round it, and
> inside their frame. A field, a web view, a player, a camera, a drawing layer whose class is not known: never, marked or not. A finger that comes down on a part kept back,
> or where the recorder does not know what is there now, is left out whole, to its lift: a pad's middle key is still a key. The
> trial app holds 24 words of somebody's, typed, drawn, in pictures, in UIKit and in SwiftUI. The proof looks for each in every
> byte that was sent and, by eye (Vision), in every picture. It then runs the same app with all of its screen marked shown, and
> must find them.
>
> **A Metal layer is never read.** `render(in:)` on one the app is drawing to closes the app: Pace's map did. A map, a game
> or a video is a panel.
>
> **It works when the app rests.** A look follows the app's own changes, as the main thread is about to sleep: ten a second at the
> most while a finger is down, four otherwise, slower each time nothing changed, and never more than a fiftieth of the main
> thread, but for one look as a finger comes down: it has to know what is there. A still screen wakes nobody. What changed is worked out, packed and sent by an actor off the main thread. Low Power
> Mode and a hot phone make it look less; a server that is away costs 2 MB of memory at the most, then what waited goes and the next look is a whole page. So does what
> waits behind a chunk the server refused; refused three times on end, the visit is given up.
> Left, the app is held awake for what is still to be sent, 10 s at the most: iOS lends about 30, and closes an app that does not hand
> them back.
>
> **iOS 26's glass** is known by its views' and layers' class names (`Look.ofBars`, `Look.drawing`). One Apple renames is drawn
> plainer, and hides as much. SwiftUI hangs its glass after what stands on it, and the recorder puts it under. A glass's tint cannot be
> read: a red button of glass plays clear.
>
> **What another platform must send** (Android has no recorder, and no product has an Android app). The same requests:
>
> - `POST <endpoint>/replay/<id>/<seq>`: `id` 32 hex digits, random, new each visit and never kept; `seq` from 0. The body is a JSON
>   list of events, gzipped, 2 MB at the most. The header `x-replay-head` is `ReplayHead` (`src/domain/shape.ts`) as ASCII JSON of
>   at most 2,048 characters, with `format: "rrweb"`. The answer: 204 kept, 410 the visit is over (start another), 413 too large
>   (drop it), 429 or 5xx (try later).
> - The events, in the DOM format (`src/domain/dom.ts`): a `Meta` (4) with the screen's size and `href` as `app:///orders/12`, then a
>   `FullSnapshot` (2) of `html`, `head` with one `style`, and `body` (id 5) with a box for each view; then `Mutation`s (3, source
>   0), a finger as `TouchStart` (7), `TouchMove` (6), `TouchEnd` (9), a tap as `Click` (2) on the body, and `Custom` (5) events tagged `story` and
>   `alive`. A screen opened is a `Meta` alone. After a chunk that was lost, the next look is a whole `FullSnapshot`.
> - A part kept back is an element with `rr_width` and `rr_height`: the player draws its panel.
> - Bars in the place of any text the app has not marked: never its letters, how many there are, or a hash of them.
> - In the head's `story`, beside `steps`, `when`: whole seconds, the first step's since 1970 and each other's since the one before it.
>   A funnel says the time between two steps by it.
>
> `test/fixtures/app-visit.json` is such a visit, whole, and `test/app.test.ts` holds the reader to it.

## What a product must do

**Nothing**, to stay as it is. Both apps have it wired in, behind a switch that is off (`Replays.switchedOn = false`). The two
branches are pushed and not merged. They name this package at `exactVersion: 0.14.0`, so they build once that tag is out.

**Pace**, `refs/heads/claude/replay-mobile-apps`. Its Worker takes an app's visits today, at `/api/replay`.

**Setyang**, `refs/heads/claude/replay-mobile-apps`. Its Worker does not. Before the switch there:

- **A door for the DOM format.** `/api/platform/replays` takes marks alone. The app sends to `/api/platform/replay/:id/:seq` and
  `/forget`: mount the core's `routes` there, for signed-in staff and with its own bucket prefix, 30 days kept. The core keeps
  the town and network of a connection beside the country; the words below name the country alone, so leave the rest out there.
- **A place in the console.** The console plays marks. The app's visits need `effect-session-replay/viewer`, or a list and `player-dom`.
- **SPEC §11** says the site's own pages alone are recorded, never a shop's, where Setyang is the shop's processor. A staff
  member's use of the app is Setyang's own to handle, and their customers' data never leaves the phone; still, it is the
  owner's to change, with the words below.

### The decision: turning it on

It is Tobias's, and nothing of the below is done. In order: the words, the App Store's labels, the switch, a release.

1. **Consent, and a sign.** Apple's Guideline 2.5.14 asks for explicit consent *and* a clear visual or audible sign while a user's activity is
   recorded. The consent is built: a setting, no until the person says yes, and a no deletes the visit so far. **The sign is
   not built.** Whether a replay of grey bars counts as such a recording is Apple's to say. The safe way is a small dot by the
   setting's name and in the app's bar while it records.
2. **Who is asked.** A setting nobody opens records nobody. A question asked once is Tobias's to want.
3. **The words**, exactly:

#### Pace: `apps/web/app/eui/views/legal/privacy.ts`

In the section "The Pace app", after "Your account in the app.":

> **How you use the app.** Only if you turn on Record how I use the app (You → App): the screens you open, where you tap and scroll, what the
> app says on its own buttons and headings, the requests that failed, and when you left the app. Names, races, times, the map and everything you type
> are grey boxes, made so on your phone before anything is sent. No position, no heart rate, and nothing that ties one visit to
> another or to your account. With each we keep the town, region and country your connection appears to be from and the network it comes through, whether it
> is an iPhone or an iPad, its iOS version, language, time zone and screen. Turn it off at any time: recording stops at once, and the visit
> under way is deleted.

In "Why we may.", replace "and your consent where it is asked for (heart rate, Apple Health)" with:

> and your consent where it is asked for (heart rate, Apple Health, recordings of the app)

In "How long we keep it", replace "Recordings of visits: 30 days." with:

> Recordings of visits, to the site and in the app: 30 days.

`apps/apple/PrivacyInfo.xcprivacy`, two more in `NSPrivacyCollectedDataTypes`:

```xml
<dict>
  <key>NSPrivacyCollectedDataType</key>
  <string>NSPrivacyCollectedDataTypeProductInteraction</string>
  <key>NSPrivacyCollectedDataTypeLinked</key>
  <false/>
  <key>NSPrivacyCollectedDataTypeTracking</key>
  <false/>
  <key>NSPrivacyCollectedDataTypePurposes</key>
  <array>
    <string>NSPrivacyCollectedDataTypePurposeAnalytics</string>
  </array>
</dict>
<dict>
  <key>NSPrivacyCollectedDataType</key>
  <string>NSPrivacyCollectedDataTypeOtherDiagnosticData</string>
  <key>NSPrivacyCollectedDataTypeLinked</key>
  <false/>
  <key>NSPrivacyCollectedDataTypeTracking</key>
  <false/>
  <key>NSPrivacyCollectedDataTypePurposes</key>
  <array>
    <string>NSPrivacyCollectedDataTypePurposeAnalytics</string>
  </array>
</dict>
```

And in that file's comment, under "Collected": `- how the app is used, for whoever turned it on  Phone/Replays.swift`.

App Store Connect → App Privacy: **Usage Data → Product Interaction** and **Diagnostics → Other Diagnostic Data**, each: Analytics; not linked
to the user; not used for tracking. The town a connection comes from is **Location → Coarse Location**, if Tobias keeps it with
an app's visits: Analytics, not linked, not tracking, and `NSPrivacyCollectedDataTypeCoarseLocation` in the file.

#### Setyang: `site/i18n/en.json`, `site/i18n/th.json`

`privacy.collect.body`, after the paragraph "Shop owners and staff, as they use the app …":

> Shop owners and staff who turn it on (Settings → Your account → Record how I use the app), on the iPhone: a visit to the app, so
> we can see where it goes wrong. The screens opened, the taps and the scrolling, the app's own words on its buttons and headings, the requests
> that failed, and when the app was left. Names, phone numbers, sums, notes, photos and everything typed are grey boxes, made so
> on the phone before anything is sent. With it, the country the connection comes from, the iOS version, the language, the time zone and the
> size of the screen. Not tied to any other visit or to the person. Kept for 30 days, and seen by our staff alone.
> It is off until someone turns it on, for that phone alone, and turning it off deletes the visit under way.

> เจ้าของร้านและพนักงานที่เปิดใช้เอง (ตั้งค่า → บัญชีของคุณ → บันทึกการใช้แอปของฉัน) บน iPhone: การใช้แอปแต่ละครั้ง
> เพื่อให้เราเห็นว่าตรงไหนมีปัญหา ได้แก่ หน้าจอที่เปิด การแตะและการเลื่อน คำของแอปเองบนปุ่มและหัวข้อ คำขอที่ไม่สำเร็จ และเวลาที่ออกจากแอป ชื่อ เบอร์โทร
> ยอดเงิน บันทึก รูปถ่าย และทุกอย่างที่พิมพ์ จะเป็นช่องสีเทาตั้งแต่ในเครื่อง ก่อนส่งออกมา
> พร้อมประเทศที่เชื่อมต่อ เวอร์ชัน iOS ภาษา เขตเวลา และขนาดหน้าจอ ไม่เชื่อมกับการใช้ครั้งอื่นหรือกับตัวบุคคล เก็บไว้ 30 วัน
> และมีแต่ทีมงานของเราที่ดู ปิดไว้จนกว่าจะมีคนเปิด เฉพาะเครื่องนั้น และเมื่อปิด การใช้ครั้งที่กำลังบันทึกอยู่จะถูกลบ

`privacy.why.body`, a sentence at its end:

> We record a visit to the iPhone app only with the consent of the person using it, who can withdraw it at any time.

> เราบันทึกการใช้แอป iPhone เฉพาะเมื่อผู้ใช้ยินยอมเท่านั้น และถอนความยินยอมได้ทุกเมื่อ

`privacy.keep.body`, replace "and recorded visits to this website for 30 days" with:

> and recorded visits, to this website and to the iPhone app, for 30 days

and "การเข้าชมเว็บไซต์นี้ที่บันทึกไว้เก็บ 30 วัน" with:

> การเข้าชมเว็บไซต์นี้และการใช้แอป iPhone ที่บันทึกไว้เก็บ 30 วัน

`ios/App/PrivacyInfo.xcprivacy` and App Privacy: **no change.** Product Interaction, Other Usage Data, Performance Data and Other
Diagnostic Data are declared already, for Analytics too, linked and not used for tracking. SPEC §11, "Recorded visits", a sentence at
its end:

> The iPhone app's own visits are recorded only for a person who turned it on (Settings → Your account), as the DOM format of effect-session-replay
> v0.14.0: the app's own words and grey boxes, no customer, sum, photo or typed word, never tied to the person, 30 days, for our
> staff alone. A no deletes the visit under way.

A Thai speaker should read the Thai once before it is published.

## Costs measured

The trial app (`swift/Trial`), a release build in the iPhone 17 Pro simulator, iOS 26.5, on a Mac busy with other work, by
`node scripts/app-trial.mjs --sim <udid> --measure`. **Not measured on a real phone**, whose processor is slower than the Mac's.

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
