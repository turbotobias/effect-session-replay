# Changes

Every change to the core gets a line here (DESIGN.md, "Rules for anyone changing the core"). The log only grows: a console on a newer
core reads a visit an older one recorded. `adopt.mjs` prints what lies between a product's pin and the new one.

## v0.16.0 — 2026-12-26 · What limits what is said by machines

The owner: "Find every single implicit state machine In this project and implement with https://github.com/turbotobias/interlock". A flag, a timer and a request under way that
decide what each other may be were kept apart, and the combinations nobody thought of were reached. Each such group is now one state machine
([Interlock](https://github.com/turbotobias/interlock)), its every state searched by a test; twenty-three of them, listed in DESIGN.md. **A product
needs no Interlock**: what ships is written from the machines and imports nothing (`pnpm machines`).

Every fault below was proved on the old code first, by a test that failed.

**Privacy**

- **A forgotten visit stays forgotten.** A chunk on its way as its visit was deleted was kept, and the visit was back in the list. The store keeps a
  note that it is forgotten for as long as it keeps visits, and answers 410 to what comes late. A marks visit the same, which answers 204.
- **The owner's visit is deleted** also when its first chunk got no answer, or sending had been given up; and that browser is marked.
- **A private page a script turned to is not recorded**: the DOM and the marks recorders asked only as a page loaded. They now ask at each change, and
  begin anew once it is left. Its address is said nowhere. A router says the next address while the private page still stands, so what that page put there
  is kept back for as long as it does (`record-dom/apart.ts`): a part goes as its size, a text as stars, until the next page changes it.
- **iPhone: "forget" works** after more than half an hour away, with the last chunk on its way, and when the server answers 408.
- **Forget in the console** deletes only the visit on the stage, once, and says when it is not known whether it did.

**Nothing lost, nothing twice**

- The next page of a tab wrote over a chunk whose answer had not come, and one back from the back-forward cache over a later page's. A number is
  spent as its chunk goes.
- A chunk was lost when the page closed during a send. A visit the Worker had called over (410) was pictured and sent again by the DOM recorder.
- Ten seconds without an answer from the gzip worker turned it off for the whole tab, as a refusal does; and one that failed while it rested was asked
  again, and waited for.
- A page's marks overwrote a newer visit of the same tab.
- A visit whose number 0 never came was never told of (`ReplayEvents.begun`): it is told with the first chunk kept, whatever its number. A bucket that did
  not answer after keeping a chunk failed the chunk, though it was kept.
- **The page watched**: styles a script adopted were told late or not at all; one part that could not be read ended a big page's picture; a button
  that did nothing went unsaid after taps that had been answered.
- **Canvases**: the last thing drawn was lost where copying took more than its share; one taken off the page and put back was not heard; an encoder that
  failed was made again without end; one with another site's picture on it, which nobody may read, stopped every canvas after it.
- **iPhone**: the next visit began under the wrong screen's name, with grey for every picture sent before, and with less room for its own; the app's
  background time was given back too early, or never; a chunk refused as the next was due counted that one refused too.

**The player**: no frame loop after `destroy()`; `play()` after live no longer jumps ahead; `live(from)` with an earlier moment goes back there; a frame
that fails stops the clock; what comes while paused is drawn; an encoder's error is said once.

**The console**: a board or a map never shows another period's numbers after one that failed; More adds each page once, to the list it was asked of; the wait
for the newest visit survives a visit forgotten. A visit nobody can draw, or anything else that breaks, is said and logged: it was "Loading…" for ever.

What it costs, kB gzipped (`node scripts/cost.mjs --payload`). What grew is what comes once a page is idle, 0.2 to 0.7 a machine:

| | v0.15.2 | Now |
| --- | --- | --- |
| `record()`: every page · once recorded | 1.8 · 16.8 | 2.1 · 20.4 |
| `record_marks()` | 1.2 · 11 | 1.5 · 12.7 |
| `recording()`, in an Effect app | 6.1 · 15.9 | 6.4 · 20.1 |
| `viewer()`, an owner's page · in an Effect app | 58.3 · 38.3 | 63.3 · 43.4 |
| `handler()` in a Worker | 140.9 | 142.1 |

- **To do in a product**: nothing. A test of its own that expects an empty bucket after a visit was forgotten finds the note, one byte under
  `forgotten/`. Keeping a chunk reads the bucket once more, and lists it once for any chunk but number 0. `forgotten` may be told more than once of one visit.
- **More taps are marked dead**: those a page left unanswered after ones it had answered were missed before. An app that builds the Swift package needs
  Swift 6.1 (Xcode 16.3).
- A release no longer waits on a product that `stays` where it is (`products.json`): Keawloon, on v0.9.0.

## v0.15.2 — 2026-12-26 · An iPhone app's visits, and a script's sign-ups, say whose they are too

- **`ReplayOptions(headers:)`**: an app's own headers on every request of the recorder's. It had no way to send `x-ours` and `x-app-channel`,
  so a visit recorded on the owner's phone, or in a simulator, was taken for a person's. None replaces one of the recorder's own.
- **A script in a phone's name is a robot everywhere, not in its visits alone.** Of one product's 69 sign-ups, about 50 were its own scripts': each
  ran a browser that says it is somebody's phone, which only the page can see through (`navigator.webdriver`). The gate now has such a browser
  say so to its own server, in a cookie that ends with it (`automated`), and `who_asks` and `ours_layer` read it: a sign-up, an error or a message it
  sends is `robot`/`automated`, as its visit was. No reader is given a cookie. A mark still says more (`OURS_MARK`).
- `claims_in(request)` (`effect-session-replay/who-mark`): what a request says of itself, for a product that has no secret to read marks with.
- **To do in a product**: an app that records passes the two headers it sends with its other requests. The web: nothing, where it reads requests
  with `who_asks`; one that builds the evidence itself uses `claims_in`.

## v0.15.1 — 2026-12-26 · Whose visit it is

The owner: "detection of me or Claude testing during development … make it distinct or hidden or definitely labeled … so that I don't
pollute analytics … make sure that's reliable across all of these places". Of one product's 216 recorded visits, 86 were an AI agent's
browser and at least 34 the owner's; none of the agent's had been told apart.

- **Every visit says who made it**: `who` is `person`, `owner`, `claude` (an AI agent at work for the owner), `test` or `robot`, and `why` is
  what said so. It is decided on the Worker as a chunk comes, and kept in the head beside `bot`. A head from before says nothing, and is a person's.
- **Ours is recorded, never counted.** Funnels, sources and heatmaps count people, and say how many of ours they left out (`ours`, beside
  `robots`). An AI agent's own browser (`Claude/20.3…` in its name) is told from its name alone, in every product, with nothing to set.
- **`effect-session-replay/who`**: `who_of(evidence)`, `is_person`, `is_ours`, `is_proved`, for everything else a product writes down: an error, a
  message, a sign-up, a payment. Plain code, no Effect. What a request says of itself takes a visit out of a count; only a proof
  (`is_proved`) may keep a message, a sign-up or a payment untold.
- **`effect-session-replay/who-mark`**: the owner's mark, `owner.<issued>.<signature>`, signed with a secret the product shares with whoever makes marks.
  A browser keeps it in the gate's own cookie, set by the server alone, 400 days; an app or a script sends it as `x-ours`. `ours_route` is the
  product's `GET /ours`, which reads a five-minute ticket and marks the browser; `with_mark` marks one signed in as the owner;
  `who_asks` reads a request; `ours_layer` gives it all to the core's door.
- **`Replays.label(name, said)`** relabels a visit kept, and gives back what it said, to undo it.
- **Seam `ReplayOurs`**, by default the browser's own name. `TMarksKept` carries `said`: a marks product keeps it in its row, and leaves ours
  out where it counts. Once ours, a visit stays ours: a later chunk that says less takes nothing back.
- Nothing more is downloaded by a visitor: the gate, `record()`, `record_marks()` and `recording()` weigh what they did.
- **`GET /ours` with no ticket** answers `{ who, why, mark }` (`OursAnswer`), kept in no cache. The cookie never reaches another site's script in the
  page, such as a chat: it asks here, and sends the mark on with what it writes, for its own server to read. A mark opens nothing.
- **To do in a product**: provide `ours_layer` with its secret and site; mount `ours_route`; stop dropping the owner's visits (`off` still
  works, and still records nothing); for marks, two columns, and `said()` on the conformance door.

(v0.15.0 was never tagged.)

## v0.14.1 — 2026-12-24 · A console decodes without the routes

- **`effect-session-replay/funnel-answer` and `/heat-answer`**: the Schemas a console written with Effect decodes a funnel and a heatmap
  by, and nothing else. In `/funnel-api` and `/heat-api` they come with the routes, so `HttpApi` and every other answer of the core's
  came along: 3 kB in the first load of every page of Pace's site, whose bundler keeps Effect in one chunk. Take the Schemas from the new
  paths. The old ones still have them.

## v0.14.0 — 2026-12-24 · Where visits come from, where they stop, where they tap, and iPhone apps

The owner: "Add support for heatmaps, funnels and mobile apps … tracking signals and sources as well".

`viewer()` has three buttons beside its list, **Sources**, **Funnel** and **Heatmap**, one shown at a time. A tap on a source, or on a
funnel's drop, and the list holds those very visits, to watch. All three count **visits already stored**, on demand: nothing new is
collected about anybody, no database is added, and a map or a table is gone as its visits are, after thirty days. All three say what they
are of: **recorded visits, not all visitors**, since a browser that asks not to be followed is never recorded.

A visitor's page, kB gzipped (`node scripts/cost.mjs --payload`, against v0.13.1), and the console's:

| | v0.13.1 | Now |
| --- | --- | --- |
| `record()`: every page · once recorded | 1.8 · 16.6 | 1.8 · 16.8 |
| `record_marks()` | 1.2 · 10.9 | 1.2 · 11 |
| `recording()`, in an Effect app | 5.9 · 15.8 | 6 · 15.9 |
| `viewer()`, an owner's page · in an Effect app | 43.2 · 23.3 | 58.3 · 38.3 |
| `handler()` in a Worker | 122.8 | 139.9 |

### Sources, and signs of how a visit went

- **Every visit has a source**: ads, search, social, AI assistants, messaging, email, another site or direct, and who it was (Google,
  LinkedIn, ChatGPT, `news.example`). Beside each: its visits, and how many stayed, went deep, met a problem, tapped in vain, reached a
  step and reached your goal, every share with its count. `viewer(root, { goals: ['paid'] })` says the goal; without it, whoever reads picks one.
- **The signs.** `stayed`: ten seconds or more, a second page, or a step; `left`: none of those. `deep`: three pages or more, or nine tenths
  down one. `problem`: what the list's problem filter finds. `vain`: rage or dead taps. `step`, `goal`: your own (`say_step`).
- **For your own console**: `sources_of(visits, goals)`, `source_of` and `signals_of` from `effect-session-replay/sources`, over visits in any
  format. On the server `Replays.sources({ days, device, goals })`; on the wire `GET /admin/replays/sources?days=30&device=phone&goal=paid`,
  and the list takes `from`, `device` and `days`: `?from=search:Google`, `?from=ai`, `?from=direct`.

### Funnels

- **How many visits reached each step, how many left there, and the very visits that left.** A step is one your pages say
  (`say_step('booked')`), or a page by its path (`/pricing`, `/races/*`, `/docs/**`). `viewer(root, { funnel: ['/pricing', 'signed-up', 'paid'] })`.
- A visit is as far as the furthest step it reached. A step repeated counts once; a step skipped stops nobody, and is said. So nobody who
  paid is ever among those that left.
- **The time between two steps**, from visits recorded from now on (`StorySummary.when`, seconds).
- **For your own console**: `funnel_of(visits, steps)` and `left_at` from `effect-session-replay/funnel`; the wire is `FunnelApi`,
  `effect-session-replay/funnel-api`.

### Heatmaps

- **Where people tapped on a page, how far down it they got, and where they tapped in vain**, drawn over the page itself as the newest of
  those visits had it. Phones, tablets and desktops are never mixed. In all three formats.
- A tap is placed by the page, so it lands right on one of another height; on a control the page has since moved, it is drawn where that
  control is now.
- A month's map is drawn at its first answer, up to forty visits, and grows as the rest are read. It says how many it is of.
- **For your own console**: `effect-session-replay/heat` (the sums, and `heat_layer`, which draws one over a page), `/server-heat` (the two
  routes), `/heat-api` (their Schemas).

### iPhone apps

- **A Swift package at the root of this repository**, `SessionReplay`: iOS 17 and later, Swift 6, no dependency. A visit goes to the same
  server, is in the same list and plays in the same viewer: screens, taps, scrolls, steps, the calls that failed, and when the app was left.
- **Nothing is seen that the app has not said may be seen.** A word, a picture or a drawing is a grey bar or box until its view is marked
  `.replayShown()`. Fields, web views, video, the camera, maps and whatever is `.replayHidden()` are never seen, marked or not.
- **A tree, not a film.** The screen's layers are read, not photographed: 2.5 ms a look on a list that scrolls, against 30 to 48 ms for a
  picture of the screen. A still screen is not looked at. Before `ReplayRecorder.start(…)` there is no observer, no timer and no request.
- [docs/apps.md](docs/apps.md) says how. Android has no recorder; DESIGN.md says what one must send.

### And

- **The list goes on**: More, under its last visit. Until now the viewer showed the newest 50 and no way past them.
- **A filtered list asks the bucket far less often**: a page the filter left one row short went on a visit at a time. A page of 50 whose
  filter keeps 1 visit in 20 took 88 listings, and takes 5; 49 of the newest and then none took 951, and takes 5. A filter that keeps
  nearly all reads somewhat more: 156 heads for a page, where it was 56.
- **The player** draws a finger's trail from where it lands, no longer from where the last one lifted.
- The message log has a `Tap` (a finger that scrolls was a `Press` too), its `Scroll` and the DOM format say the page's height, and the DOM
  format names a page a script turned to.

Not better, and what they cannot do:

- **Direct is whatever says nothing**: an address typed, a bookmark, and an app or a site that keeps it to itself. An AI assistant's app often
  sends no referrer. `fbclid` is on every link out of Facebook, so tag paid links (`utm_medium=paid_social`), or they count as social.
- One visit is one tab's. Somebody who came by an ad and bought the next day is two visits: nothing links them, and nothing will.
- One answer reads the newest 5,000 visits at most, and says when there were more. A visit names its first twelve steps and pages.
- A visit from before v0.4.0 has no story: it counts as a visit, and its shares are of those that have one.
- The page under a heatmap is one page, the newest visit's. A page only some visitors see is drawn as that visit had it. One visit gives a page
  a hundred taps at the most. No map says where they stopped to read.
- **The iPhone recorder was measured in the simulator, not on a phone.** Apple asks for the person's consent before it records (App Review
  Guideline 2.5.14).

The wire, the stored visits and every export only grew: an older console plays a newer visit, without what it does not know.

A product must: nothing, to stay as it is. For the three views in a console of its own:

- **Sources**: mount `sources_route` beside `list_route`, **before** the route that opens a visit by its name. With its own rows (marks):
  `sources_of(rows.map(visit_of_marks), goals)`, and `came_from` for the list. A product's own fake of the store needs `sources`.
- **Funnels**: `funnel_route` at `GET <watch>/replays/funnel` and `funnel_visits_route` at `…/funnel/visits`, also before the visit's own. With
  its own rows: `funnels_of(rows, steps)` and `left_at(row, steps, far)`.
- **Heatmaps**: `heat_route` and `heat_pages_route` behind its own sign-in, with `HeatVisits.of_replays`, or `HeatVisits.of_marks` over its own table;
  then `heat_read` and `heat_layer`. `frame-src` needs `'self'`.

## v0.13.1 — 2026-12-23 · A tap on a canvas is not a dead one

- **A tap on a canvas is never a dead tap, nor quick ones rage.** A canvas draws its answer, and the page stays as it was: a map
  or a game that did just what was asked was marked "nothing happened".

## v0.13.0 — 2026-12-23 · What is drawn on a canvas, recorded

The owner: "can you make it possible to record canvas as well currently the canvas is empty in a recording … i have like rust
app running on WebAssembly and it uses a canvas for display and it's just blank … it needs to be performant as well".

`record({ canvas: '#map' })`, and the same option of `record_page`, `recorded` and `start_recording`: a CSS selector. 2D, WebGL,
WebGPU, and a canvas a worker draws on. Measured by `scripts/canvas.mjs --cost` (new): a canvas of 2,560 by 1,600, all of it
moving, 2,000 draws a frame; two runs each, on a fast Mac.

| | Recorded | Not |
| --- | --- | --- |
| The page's thread, ms a frame, Chromium | 0.32 · 0.34 | 0.25 · 0.21 |
| The same, WebKit | 0.76 · 0.77 | 0.67 · 0.70 |
| Frames a second, both | 60 | 60 |
| Sent while all of it moves, kB a minute, Chromium · WebKit | 850 · 1,490 | |
| Sent while it is still | 0 | |
| Downloaded, by a page that has such a canvas alone, kB | 2.7 | |

- **It is a film**: up to four frames a second through the browser's own video encoder, which works off the page's thread. A
  frame is copied small, on the GPU, as the page's drawing ends. A page is never made to wait: past 2 % of its thread, or
  when the encoder is behind, frames are let go by.
- **Only a canvas you name.** Nothing in a picture can be masked. One inside a `mask` or a `block` part, or on a private page,
  is never taken.
- **Its colours are the canvas's**, within 7 of 255 in the tests: each film says the colour space its encoder used, which a decoder
  otherwise guesses, and wrongly.
- **Every moment.** A jump reads ten seconds of film at the most, and nine canvases at once were drawn within 0.2 to 0.9 s.
- **A canvas not recorded keeps its size.** The player's frame runs no script, and there a browser draws a `<canvas>` as the
  words inside it: every page with one was replayed with a hole of the wrong size.
- **The log's player** gives a console `canvases_at(log, at)`, where each was in the window and its film, and
  `draw_film(canvas, film)`.

Tried on a real one: Pace's map (Rust, Bevy, WebAssembly, WebGPU) and its panels, two canvases, 60 frames a second recorded.

Not better, and what it cannot do:
- A WebGL or WebGPU canvas that was already still when the recorder came is seen from its next drawing on: nobody can read it
  before.
- A browser with no video encoder (Safari before 16.4) leaves its place empty. Firefox has one on a computer, and is not tested.
- What a worker draws is looked at, not heard: up to a second late once it has been still.
- A canvas with another site's picture on it, sent without CORS, cannot be read by any page.
- `record()` loads 16.4 kB once recorded (was 16), with or without a canvas; the log's recorder 15.8 (was 15.4);
  the viewer 42.9 (was 41.3).

The wire and every export only grew: an older console plays such a visit as before, its canvases empty.

A product must: nothing. To record a canvas, name it. Where a visit is played under a Content-Security-Policy, `img-src` needs
`blob:`.

## v0.12.0 — 2026-12-23 · The marks recorder and Effect UI's rebuilt, and a tap before the recorder counts

The owner, of the two recorders v0.11.0 had left as they were: "rebuild them". Measured by `scripts/formats.mjs` (new), each
beside v0.11.1 in the same browser; medians of 5, the runs interleaved, on a fast Mac that had other work.

| ms of the page's thread, unless it says | v0.12.0 | v0.11.1 |
| --- | --- | --- |
| **The log**: 300 letters typed on a page whose Model is 30 kB | 9.5 | 174.2 |
| · sent for it, kB | 8 | 135.1 |
| 300 rows hovered on it | 6.8 | 166.3 |
| Its list of 200 replaced, 40 times | 24.1 | 22.3 |
| A frame of its player | 0.015 | 1.4 |
| Opening a visit in its player | 35.6 | 36.4 |
| **Marks**: loaded and started with no Effect on the page, a CPU 4x slower | 18.8 | 155.1 |
| · downloaded for it, kB | 10.8 | 72.3 |
| Started, where Effect is there already | 4.5 | 3.8 |
| 6,000 moves of the pointer | 3.1 | 3 |

- **A log says what moved.** Effect UI hands the recorder the whole Model at each message; the recorder encoded all of it, and
  sent it. Now the fields that are not the very values they were go through its encoder, and the chunk says them as
  `~moved`. Each instance is said whole the first time in every chunk, so a chunk that is lost takes no other with it. What
  is redacted is still Effect UI's encoder to say.
- **A moment of a log is found, not walked to.** The player made every state up to the moment again at each frame.
- **Marks need no Effect.** `record_marks()`, from `effect-session-replay`, is the marks recorder as a plain function, for a
  page that runs none: 1.2 kB with the page and 10.7 kB once recorded, where a page brought 72.3 kB. The Effect of the same name in
  `effect-session-replay/record-marks` runs the same engine, and takes what it took.
- **Nothing runs on a page where nothing happens**: the marks' beat starts with a mark.

Put right:
- **A tap before the recorder has loaded is a person's.** A visitor who tapped once and left, while the recorder's file was on
  its way, was never kept: the visit waits for a person, and the recorder had not been there to see one. `record()` and
  `recording()` now hear a first touch from the page's first moment. They keep that there was one, never where or what.
- Effect UI's recorder warned "failed to encode" at each update of a component that has no props. Nothing had failed.

Not better:
- Lists replaced whole at each message cost what they did: nothing of them is as it was.
- What the marks recorder does at a move, a tap or a scroll costs what it did, some microseconds each.
- Beside Effect, the marks recorder is 15 kB (was 12.2) and the log's 13.8 (was 12.4). `record()` loads 1.8 kB with the page
  (was 1.4), and 16 once recorded (was 15.3): hearing a first touch, and what is shared cut in more files.

The wire and every export only grew. **A log recorded by v0.12.0 is played by v0.12.0's player**: an older one cannot read a
Model said in part, and holds the last whole one. A product records and plays with one pin, so both move at once; a console
left open over the deploy is reloaded.

A product must: nothing. A test that reads a chunk's frames itself, and not through `filled`, reads them through it. A
product that records marks on a page with no Effect of its own can call the plain `record_marks()` instead, and leave its
seams out: `ReplayTransport` is `endpoint`, `ReplayPages` is `private` and `here`, `ReplayMarksBlocks` is `block` and `chat`,
`ReplayMarksTags` is `language` and `wrote`, `ReplayStory` is `cut`.
Its recorder is then a file of the core's own (`marks-page`), and not of a module of yours: a service worker that keeps an
app's files by their names leaves that one out (Setyang's did not, and its test said so).

## v0.11.1 — 2026-12-22 · Type-checks beside Cloudflare's types

v0.11.0 did not compile in a program that has Cloudflare's types beside the DOM's (Pace, turbotobias): theirs declare an
`Element` too, whose `remove()` a `<select>`'s is not. Five places in the DOM recorder, and three in the viewer. Nothing
it does has changed.

`pnpm check` now compiles the core that way as well (`tsconfig.product.json`), and a release runs each product's own type
check before its tests (`products.json`), in a folder outside this one, so its tools are its own.

A product must: nothing. One on v0.10.0 reads v0.11.0's notes below.

## v0.11.0 — 2026-12-22 · The DOM recorder and its player rebuilt for speed

The owner: "Make it crazy fast … start at the fundamental level … solve performance in terms of bundle size but mostly
in terms of cpu, ram … move it off to the main thread". Measured by `scripts/stress.mjs` (new): a page of 6,000 nodes, and
a ten-minute visit of 12,000 changes, on a fast Mac; medians of 5, the runs interleaved.

| ms of the page's thread | v0.11.0 | v0.10.0 | rrweb 2.4.0 |
| --- | --- | --- | --- |
| Start recording | 8.7 | 18.4 | 21.2 |
| Longest the page stands still at the start | 7.5 | 17.2 | 20.1 |
| 1,000 cards added | 0.6 to 6.7 | 50.8 | 22.7 |
| A table of 545 rows turned round | 3.7 | 33.7 | 22 |
| 1,500 tips put in and taken out | 3.3 | 3.5 | 8.2 |
| 3,000 moves of the pointer | 2.6 | 2.5 | 0.4 |
| 400 rules inserted | 1.8 | 4.1 | 0.3 |
| Sending it | 16.3 | 45.7 | 26.1 |
| Three seconds of nothing, a sheet adopted | 5.6 | 182.6 | 1 |
| Heap | 1.6 MB | 1.7 MB | 10.3 MB |

| The player | v0.11.0 | v0.10.0 |
| --- | --- | --- |
| A jump, median | 16.4 ms | 856.5 ms |
| A jump, worst | 30.8 ms | 1,812 ms |
| Five seconds back | 3.5 ms | 1,588 ms |
| A second of play | 163 ms | 162 ms |
| Of it, the player's own script | 8.7 ms | 39.7 ms |
| Heap | 7.8 MB | 6.5 MB |

A small page on a mid phone (`scripts/cost.mjs`, a CPU 4x slower): `record()` is 1.4 kB at load and 15.3 kB once a visitor
is recorded (24.4 and 12.1). It takes 6 ms to boot (26), 78 to 100 ms of CPU a minute (143 to 209) and 0.4 MB (1).

**Not faster:** a second of play, which is the browser's own drawing. **Heavier:** the viewer, 41.3 kB (37.5), and the
player's heap. rrweb is still ahead on the pointer's moves and on rules.

How (DESIGN.md, "How it is fast"):
- **The recorder a page downloads is plain code**, entered through one function (`record-dom/engine.ts`, `watch.ts`).
  `record()` hands it the browser's clock and `fetch`; `record_page` and `recording()` hand it Effect's, with the same
  spans and logs as before.
- **What changed is read once, when the page is done with it.** Selectors are asked once a parent, not once a node.
  Adopted styles are read when a script reaches for them, not ten times a second.
- **The first picture is 2,000 nodes**; the rest follow in slices of 4 to 12 ms while the browser is idle, and go as soon as
  all are read.
- **A chunk of 32 kB or more is gzipped in a worker** (`worker`: on in `record()` and `recording()`, off in `record_page`
  and `start_dom_recording`). A few words go as they are.
- **The player keeps the page as plain objects**, with what takes each change back. A seek walks there, either way, and the
  frame is given the difference once.

Put right, found by `scripts/fuzz.mjs` (new), which makes pages up, changes them at random and compares every moment
replayed with the page as it was (v0.10.0 drew 64 of 144 wrong; this one, none of 2,064 on 344 pages):
- **Recorder.** A rule a script put into a `<style>` it had just moved was drawn twice. A scroll was said of a part since
  moved, which starts at its top. A left-out part shown, hidden or resized later kept its first size, and one put back no
  longer left out was recorded no further. A popover shown again lost its scroll. A box unticked and ticked again in one go
  could be left unticked.
- **Player.** Dialogs and popovers were stacked in the page's order, not the order they opened in; and one that a dialog had
  closed could stay closed, or open, after a jump. A part scrolled while hidden stayed at its top. Going back over a changed
  rule could put it elsewhere in its sheet.
- **Also.** A visit that began while the last one's chunk was gzipped was forgotten by the tab. Something the recorder could
  not read is logged, and never thrown into a call of the page's.

Behaviour a product may notice:
- A big page comes as a first picture and the rest as changes of the same moment. Play it with this version's player, or
  any that reads the wire.
- A visitor who leaves a very big page within a second of its load may take the last of it along: on a CPU 6x slower, a
  fifth of 12,000 nodes. v0.10.0 stood still until it had them all.
- A chunk goes 2.5 s after its first event, where a timer ran all the time.
- A chunk of a few words is `application/json`, not gzipped; the Worker gzips it, as it did a closing page's.
- The player tells `cast`, `drawn` and `resize` once the frame is written, in the visit's order.

The wire, the stored log and every export are unchanged. The marks recorder and the Effect UI recorder are not rebuilt:
they cost what they did (`scripts/bench.mjs`).

A product must: nothing. A product that turns `worker` on under a Content-Security-Policy adds `blob:` to `worker-src`.

## v0.10.0 — 2026-12-22 · Checked by Effect's own checker, every failure said, and the recorders faster again

The owner: "take a deep pass on this entire project and make sure it's all optimized appropriately for using and
leveraging Effect"; the README and the repository's description "simpler and more dense and concise".

- **Effect's own checker runs in `pnpm check`** (`@effect/tsgo`, over tsrs), with the house rules as its severities
  and `effect-lint` for what it has no rule for. Both are at zero; what stays outside says why on its line
  (docs/effect-rules.md).
- **The recorders are close to v0.8.4's speed again**, which v0.9.0 had lost (`scripts/bench.mjs`'s visit, a CPU 4× slower,
  medians). DOM: 1.7 to 6.3 ms more script over two sets of visits (34.1 to 35.8 in the larger, 11 each), and 3.4 ms
  more to start (40 each); it was 31 ms over.
  Marks: 10 ms over (64.7 against 54.6, 9 each) before its last cuts, and not measured again since. Those took out a
  tab's first `Intl.DateTimeFormat`, 31 ms of script that v0.8.4 had too: the time zone's name is asked of `Temporal`,
  0.6 ms, where there is one.
- **Every failure is said, with what explains it**: which chunk, how large and why (`ErrorReplayChunk`); what the viewer
  asked and what came back (`ErrorReplayViewer`); why a request was refused, on its span; a chunk not sent, a page not
  recorded, a change not drawn, in the console. A failed conformance check says what it asked, expected and got.
- **The README** is 173 lines (was 304), the full comparison in docs/compare.md.

Put right:
- **Server.** A sweep takes one visit at a time, so one the platform cuts short has made room (it listed every visit
  first). Two `routes()` in one router keep apart. A head that does not read is a typed 502. A failed write in Node no
  longer hangs. A disk that fails is no "not found".
- **Privacy.** A tapped button or link around a masked part sent that part's words in its mark (the story's dead taps, in
  all three recorders; the marks' clicks), and a link inside an `unnamed` part sent its address. Neither leaves the tab now.
- **Recorders.** The Effect UI recorder lost what it gathered while a chunk was on its way when the page closed. The
  marks recorder lost every click when `unnamed` was empty. A visit gets its id on a page that is not https too.
- **Player.** A style written as properties was drawn as `[object Object]`. A recorded page's own security policy no
  longer blocks its styles. A field of files no longer leaves the page blank. A page that comes late while a visit is
  followed is not drawn over a newer one.
- **Viewer.** What could not be read is said on the page. A chunk that is gone is asked for once. Following a visit
  with nothing yet, an older list answering late, and a refused `follow()` work.
- **Masking emails** takes time in proportion to the text: 40,000 letters without a space took 3 s of a guest's tab, now
  0.2 ms. It masks the same ones (400,000 random texts, old against new).

Behaviour a product may notice:
- Spans are named `replay.*`; the closing page's own span is part of `replay.dom.send`.
- A marks body cut short is a 400 (was 413). A cursor or a SQL body that is not one fails.
- `chunk_events` fails on text that is no JSON list, where it gave none.
- The conformance's marks suite also checks a browser marked "on" and a third machine.
- `effect-session-replay/server` also exports `AT_ONCE`, `LIST_MOST` and `page_of`; the Vite plugin is TypeScript.

The wire, the stored log and the buckets' layout are unchanged. Cost, gzipped: `record()` 24.4 kB at load (was 24.6),
+12.1 kB once recorded (12.5); `recording()` +5.8 kB (5.8); the viewer 37.5 kB (37.6); the Worker 123.1 kB (122.6).

A product must: nothing.

## v0.9.0 — 2026-12-10 · The whole core the Effect way

The owner: "a serious pass on the entire code base … so much stuff that should use effect that does not
use effect … never deleting types … be very generous with using schemas … checks and balances that detects any usage
that could have been written in effect … telemetry on everything and tests on everything." `scripts/effect-lint.mjs`
counted 1,320 places across 28 rules (docs/effect-rules.md); there are none now, and `pnpm check` fails if one comes
back. What stays outside Effect says why, next to it: 63 lines, and two per-node loops on measured hot paths
(record-dom `capture.ts`, player-dom `play.ts`).

- **Schemas for every shape**, read through `Schema.decodeUnknownEffect` where data comes in; errors are
  `Schema.TaggedError` (same class names and `_tag`s). Where Schema would cost a recorded page or the player 13–15 kB
  (`test/browser.test.ts` keeps it out of them), the Schemas live beside the code as types only and the reading is
  Predicate and Option, accepting and rejecting what it did before.
- **Types kept**: no casts, `any` or `!` left; branded ids (`id_of_name`, `seq_of_key`), literal unions (`browser_of`,
  `os_of`, `ErrorReplaySend.reason`). Types only became more precise.
- **Telemetry**: every effectful export is an `Effect.fn` span (`Effect.fnUntraced` on hot paths), annotated with the
  visit id and sizes on the server.
- **Timers, listeners and requests in a Scope**: the recorder's flush, the viewer's follow and polling, every
  listener (one `listen.ts` for the three recorders); `destroy()` and a page's end stop all of it.
- **The server**: buckets are services with typed errors (`src/server/bucket.ts`); `handler()`, `middleware()` and the
  Vite plugin run each request once at the edge, in its own span.
- **Tests on everything**: 182 new, every exported function among them, on `it.effect` and the TestClock; the domain's
  answers pinned to v0.8.4's (4,000 random inputs a function and 300 recordings gave the same answers).
- **effect-lint** also counts `Effect.run*With` as a run.

Behaviour a product may notice:
- The viewer's follow asks 1.5 s after the last answer, not on a fixed beat; `destroy()` also stops follow, the
  newest-visit wait and requests in flight; a malformed `#replay=` opens nothing (it threw); it warns in the console
  when a visit can't be read or drew nothing.
- The player draws a malformed part of the log as nothing, where it threw; pausing cancels the pending frame.
- `folder_bucket` makes its folder on first use; a drawn report whose `at` is malformed reads as 0 (was NaN) so a
  sweep removes it; Node's `next` gets an `ErrorMiddleware` around the cause.
- The marks recorder also checks "wrote in chat" before a hidden or closing page's last chunk.
- The conformance fails a check on a body that isn't base64 or JSON, where the run crashed.

The wire, the stored log and the buckets' layout are unchanged. Cost, gzipped: `record()` 24.6 kB at load
(was 23.4), +12.5 kB once recorded (11.4); `recording()` +5.8 kB (5.0); the viewer
37.6 kB (34.3); the Worker +122.6 kB (119.3).

A product must: nothing.

## v0.8.4 — 2026-12-09 · A page in Thai keeps the end of its visit

From the same reading of Keawloon's visits: a page going away sends its last chunk as it is when it is small, and
small was counted in letters. A Thai letter is three bytes, so a last chunk of 60,000 letters was 180 KB, past the
64 KB a page going away may send; the browser refused it and the visit's last moments were lost. It is now small in
bytes too (record-dom `flush`); a larger one is gzipped and sent the usual way. Nothing else changes.

## v0.8.3 — 2026-12-09 · Problems that were problems, said whole, and a phone's visit in a phone

Keawloon's owner, 2026-12-09, watching a guest's visit: "GET /api/pay/:key got no answer … what did happen? Did it
retry or is there any real bug from this?"; "Page showed in thirteen seconds. I'm not sure what that means"; "please
investigate all errors from all session replays"; and "include the shell of an iPhone … in the core, of course". Every
mark of Keawloon's 91 visits with marks (5–8 December) was read: most were the recorder's own false alarms.

- **A request cut off as its page is left or reloaded is no mark.** One that got no answer is marked only if the page
  is still there a second later and was not left meanwhile (`NO_ANSWER_WAIT_MS`); a `keepalive` request, sent to
  outlive its page, never. (Keawloon's pay page reloaded on "paid" with one more ask out: "got no answer", though
  the server had answered.)
- **Errors an app's own browser makes are not the page's.** Instagram's and LINE's browsers inject scripts, and
  WebKit names the page itself as where they failed (`_AutofillCallbackHandler`, 5 visits): an error at the page's
  own address is not ours (`error_said`'s new `page`). Nor `ResizeObserver loop …`, the browser on its layout.
- **Quick taps that change the page are not rage**: a stepper's "+" tapped four times, the count going up each time.
- **A tap that shares, prints or saves is not dead**: `navigator.share`, `print()` and a download link count as the
  page doing something.
- **A page's load is when it showed**: its first contentful paint, where the browser says it (the load event's end
  where not), and not when it was hidden first. The load event waits on every frame a page adds: Keawloon's pay page
  was read at five seconds and "loaded" at sixteen. The core's English: "Took {s} to show the page".
- **`story_told(mark, words)`**: what a problem means, said whole, for a player to show under a problem picked;
  `TStoryWords.told` gives a product's own, the core's English (`STORY_TOLD_EN`) where it gives none.
- **A visit on a phone is drawn in a phone** (`player-dom`, `./shell.ts`): an iPhone's sides and buttons beside the
  page, in the width a player leaves either side of a tall page; above and below it runs on past the page and is cut
  by the player's own box, so it takes no height. `dom_player(…, { shell: false })` draws none. `player.fit(box)`
  sets the page as large as fits, its phone's sides beside it; `player.size()` is the visitor's window.

A product must: nothing. It may give `told` in its words, and fit its player with `player.fit`.

## v0.8.2 — 2026-12-07 · tsrs, and the README's code laid out

The owner, 2026-12-07: the cost lines read clunky; better code formatting and design; the imports as Effect would
have them; tsrs, which every repo must use; a one-line prompt for an agent; "Light" said only as a measure.


- **Types are checked by tsrs**, TypeScript 7.1's Rust port (`pnpm check`), as in Pace and turbotobias.
- **The README's snippets** are each a file in `examples/readme/`, type-checked as shown, every import
  included; `examples/one-line.ts` is gone. Each snippet's cost is a comment at its end, one figure a line.
- **`docs/setup.md`**: the steps a coding agent follows, which the README's one-line prompt points to.

A product must: nothing.

## v0.8.1 — 2026-12-07 · A live demo, a viewer that follows a visit, and the README by Effect first

The owner, 2026-12-07: Effect first in the README, the options grouped, the cost of every example, a prompt to set it up
with an agent, a demo of using and watching side by side, and alpha said plainly.

- **`viewer(…).follow(name?)`**: a visit played as it happens, `FOLLOW_LAG_MS` (4.5 s) behind so it plays
  smoothly: the newest by default, waiting for a first one; each chunk is added as it lands. Play, the range or a
  moment leave the live edge, and **● Live** goes back to it. `list: false` draws the player alone, for an embed.
- **The live demo** (`demo/`, <https://turbotobias.github.io/effect-session-replay/>): an app on the left, its replay
  on the right as it happens. The recorder, the server (`handler` in a service worker, over the Cache API) and the
  viewer are the library's own, and all of it stays in the visitor's browser. `node scripts/demo.mjs [--serve | --publish]`.
- **`scripts/cost.mjs`**: what every README example costs (payload, start, CPU, memory, network), measured in
  Chromium at a 4× slower CPU and in Node. The README's numbers are its output.
- **README**: Effect first; alpha said at the top; the options grouped by what they decide; the cost under every
  example; a prompt for a coding agent; SvelteKit and Next.js taken out.
- The release's and the tests' environment variables are renamed with the core: `EFFECT_SESSION_REPLAY_CANDIDATE`,
  `EFFECT_SESSION_REPLAY_CHROMIUM`.
- **A product must:** nothing.

## v0.8.0 — 2026-12-07 · The core is named effect-session-replay

The owner, 2026-12-07: every instance named effect-session-replay. The package, the repository
(`github.com/turbotobias/effect-session-replay`; GitHub redirects the old address), the folder (`~/code/effect-session-replay`),
every subpath (`effect-session-replay/gate`, `/server`, `/marks`, …), the services' keys, the Vite plugin, the probe's
LaunchAgent (`com.effect-session-replay.probe`) and its log folder. Nothing a visit stores changes: its chunks, heads and tables
read as before.

- **A product must:** rename the dependency to `"effect-session-replay": "github:turbotobias/effect-session-replay#v0.8.0"`,
  every import `replay-core…` to `effect-session-replay…` (and any `inline` or `paths` that name it), and its conformance
  test to `test/effect-session-replay.test.ts` (products.json runs that name). `adopt.mjs` refuses a product that still
  pins the old name and says so. A migration already applied keeps its file name.
- The tab's keys in `sessionStorage` are renamed with it, so a tab open across the deploy starts a new visit.
- **The Vite plugin is named as Vite's own are:** `import sessionReplay from 'effect-session-replay/vite'` (also a
  named export), `plugins: [sessionReplay()]`; the plugin's name is `vite-plugin-effect-session-replay`. In dev the
  visits are kept in `.session-replay/` and played at `/__session-replay/`.

## v0.7.0 — 2026-12-07 · One line to add, for anyone: no Effect needed

The owner, 2026-12-07: make it crazy ergonomic, for developers who use Effect and for those who don't, with the
README, the description and the topics put to an SSR panel. Nothing changes for a product on the core: every subpath
it imports is as it was.

- **`effect-session-replay`** (the root, `src/browser`): `record(options)` records the page with no Effect of your own, and the
  answer stops it; `recording(options)` is the same as an Effect. Every option has a default: `endpoint` (`/api`),
  `private`, `cookie` (`replay`), `mask`, `block`, `build` and `tags` (whose visit it is, as `ReplayTags`). The gate
  runs first, so a tab that is not recorded never fetches the recorder; on a server it does nothing.
- **`effect-session-replay/handler`**: `handler(options)`, the ingest and watch routes as a `fetch` handler that answers only
  its own paths (`undefined` for any other request), and `routes(options)`, the same as an `HttpRouter` layer. Only
  `bucket` is required; `watch(request)` says who may see visits, and with none nobody may; `admits(ip)` is the
  gate's rate limit. `memory_bucket` is exported from it.
- **`effect-session-replay/node`**: `folder_bucket(dir)` (replays in a folder, which ignores itself in git) and
  `middleware(options)` for Express, Connect and Node's own `http`.
- **`dist/`**: `handler` and `node` built to JavaScript (`scripts/build.mjs`, `pnpm build`), what the `node` export
  condition gives, so plain Node runs them with no bundler. Bundlers and Workers read `src/` as before.
  `test/dist.test.ts` fails when `dist/` is not the build of today's `src/`; `MANIFEST.json` covers `dist/` too.
- **`effect-session-replay/viewer`**: `viewer(element, options)`, a ready console of plain DOM in a shadow root: the visits
  listed with their problems and tags, a search over them, the player with its story on the timeline (a moment
  clicked jumps there), speed, **Forget** (the visit deleted for good, once confirmed), the open visit kept in the
  address (`#replay=<name>`, so a link opens it; `link: false` for a page whose router owns the hash), and the drawn
  check told to `drawn`. The core's models stay free of UI; this is one optional page built on them.
- **`effect-session-replay/vite`**: `replay()` in a Vite config. In dev every page served from an `index.html` records itself,
  the visits are kept in `.replay/`, and `/__replay/` plays them, to this machine only. A build records to
  `endpoint` when one is named, and adds nothing when none is.
- **README** rewritten for a developer who has never heard of the core, and measured: 36 synthetic developers in nine
  kinds, three seats a version (the SSR method). The Effect material moved to `docs/effect.md`.
- **Proof**: `test/easy.test.ts` runs the handler's routes and rights, a Vite dev server over a project with the core
  in its `node_modules` (a page recorded in Chromium, played on `/__replay/`, the typed name masked, the failed
  request on the story, the visit found by its tag), a build with and without an `endpoint`, and the routes served by
  plain Node. `examples/one-line.ts` type-checks every snippet in the README.
- **`effect` is a `~4.1.5` peer** (was exactly `4.1.5`): an app on another 4.1 patch installs without a clash, and
  the core runs on its copy. `adopt.mjs` still holds a product to the exact version the core is tested on (its dev
  dependency), and passes over the plugin's `vite` peer.
- `record({ mask: 'body' })` masks every letter on the page while the layout plays, proven in `test/easy.test.ts`:
  what a page of health or children's data asks for.
- `vite` 8.4.0 as a dev dependency (the version vitest already had: no new package in the lockfile), and an optional
  peer for the plugin.

**A product must:** nothing. Its `untouched` check now covers `dist/` too, which the tag carries.

## v0.6.0 — 2026-12-07 · The DOM format is the core's own: a film of the page, Effect only

The owner, 2026-12-07: the core is Effect only, and a DOM replay must be picture perfect, like a movie, because it is
for the bug that cannot be made again. rrweb's recorder and player are gone. The core's own take their place, on the
same wire, so every visit kept before still plays.

- **`record-dom` records with the core's capture** (`src/record-dom/capture.ts`):
  - the picture, with every stylesheet whole (`_cssText`), where each part was scrolled, an open dialog (modal or
    not), a popover shown (`rr_popover_open`, new) and the styles a script adopted;
  - then every change: what was added, removed, written and set, a field changed by a person or by a script, the
    pointer (its resting place never dropped), presses, taps and clicks, scrolls, the window, a popover toggled, the
    adopted styles changed in place.
  - The same masking as before, and more: words in `alt`, `title`, `placeholder` and `aria-label` are masked as
    text is; anything editable is masked as personal; inside a personal part every attribute that may hold words
    (`data-*`, `aria-*`, `value`, `content`) has every letter masked, and a contact is masked in them anywhere; a
    `mailto:`, `tel:` or `sms:` address is masked however it is written; an `<option selected>` is not said; a field
    that held a typed value keeps it masked after a script makes it a button.
  - A part that becomes left out after the picture is sent again as its size, and nothing put in it after; a
    `personal` or `blocked` selector the browser cannot read stops the capture before it starts (nothing sent).
  - A stylesheet's rules changed by script (`insertRule`, `deleteRule`, in an `@media` too, a rule's
    `setProperty`) and a `<link>` that loads after it was added are recorded; a shadow root's inside is not (no
    product draws with one).
- **`player-dom` draws with `dom_player`** (`src/player-dom/play.ts`):
  - It replaces rrweb's `Replayer` call for call: `play`, `pause`, `add` (`addEvent`), `live` (`startLive`),
    `total` (`getMetaData().totalTime`), `time` (`getCurrentTime`), `speed` and `skip` (`setConfig`), `on('resize'
    | 'cast' | 'finish' | 'drawn')` (`event-cast`, `fullsnapshot-rebuilded`), `iframe`, `wrapper`, `destroy`.
  - Its options are `root`, `rules` (`insertStyleRules`), `speed`, `skip` and `tail` (`mouseTail`).
  - Nothing of the page runs in it.
  - A `:hover` rule is drawn where the pointer is, found as the browser finds it.
  - A modal dialog is closed by `close()`.
  - A recording from before keeps its `<noscript>` hidden, a class set on what is hovered keeps it hovered, and a
    rule a script added lands at its place past the player's own hover rules.
  - A frame's page never takes the drawn page's place: v0.3.2's white replays cannot happen in it.
  - It brings its own look: no stylesheet to import.
- **The proof**: `test/play.test.ts` records a booking page in Chromium (a linked stylesheet, `:hover`, adopted
  styles changed in place, typing, a box ticked, the list changed, a modal dialog, a popover, an inner and a page
  scroll, SVG, a left-out part, rules written by script, a late stylesheet). At four moments, every part's place, size and colours, and the dialog, popover,
  fields and scrolls, are the visitor's.
- **Smaller**: a guest's page loads 31 kB gzipped to record, down from 47 kB. The recorder itself is 13 kB, down
  from 30 kB.
- **Gone**: the `@rrweb/record` peer and the `@rrweb/*` dev dependencies; `dom.test.ts`'s accessors made to look
  native for rrweb.

**A product must:**

- **Keawloon:**
  - Pin `v0.6.0`, and drop `@rrweb/record`, `@rrweb/replay` and `@rrweb/types`, and rrweb's `style.css` from its
    build.
  - Draw with `dom_player` instead of `new Replayer`, by the names above.
  - Type its events as `TDomEvent` instead of `eventWithTime`.
- **Pace, Setyang, turbotobias:** nothing but the pin.

## v0.5.2 — 2026-12-06 · A tap's words read apart, and a Worker reads the story and `say`

Found by Setyang's console (its PR #10). A product needs nothing but the pin; one that typed around the story in its
Worker can drop the workaround.

- **A dead tap, a click and a link say their words apart.** Each read `textContent`, which runs child elements
  together: a plan button of `<b>Yearly</b><span>2 months free</span>` was kept as "Yearly2 months free". They read
  `spaced_text` now (`src/story/collect.ts`): a space between child elements, layout-free (no reflow on a tap, as
  `innerText` would force), and no further than the first 200 characters, so a big tappable card costs no more than
  its first words. Visits recorded before keep their words as they were.
- **`effect-session-replay/story` has no DOM in it.** It re-exported the collector, which listens to a tab and named `Window`
  through `say`, so a product's Worker that only read a summary (`story_filter_of`, `summary_of`) failed to type
  without the DOM's types. The collector is the recorders' own now, exported by no entry (no product imported it).
- **`effect-session-replay/say` types in a Worker.** `hear_early` listens on a `TEarlyTab` of its own shape, not the DOM's
  `Window`, and in a Worker (no `location`) hears nothing. `tsconfig.worker.json` checks `story` and `say` both.

## 2026-12-06 · The core is open source, with a README to build from and two films of what it does

![A booking page on the left, its replay a moment behind on the right, the visit's story below](docs/replay.gif)

No file a product runs changed, so there is no tag, and a product needs nothing. The next release's tag carries the
`LICENSE`.

- **Public, under Apache-2.0** (`LICENSE`). `package.json` says so. It stays `private`, so there is no npm package:
  a product pins a tag, as before.
- **README.md, rewritten for whoever implements it next, a person or an agent.** It covers why Effect (seams as
  services, spans, `HttpApi`, conformance), the three formats, the pin, the four parts of wiring, the seams, the
  story, the drawn check and privacy. Its code is in `examples/tab.ts` and `examples/worker.ts`, which `pnpm check`
  now type-checks (`tsconfig.json` includes `examples`).
- **Two films, made by the core itself** (`node scripts/film.mjs`, filmed with scrawl, in `docs/`):
  - a booking page recorded by `record-dom`, played by rrweb's `Replayer` through `censorer` half a second behind.
    The story's marks (load, `POST /api/book · 500`, the error, a rage tap) appear as the replay reaches them.
  - the probe's drill: a player that draws white, `drawn_problem` naming it `blank`, and `tell_drawn` telling the
    film's own door.

  Each take is kept only if it shows what it is for: the marks, or the problem named.
- DESIGN.md's tree says the repository is public.

## v0.5.1 — 2026-12-06 · Every source file reads as a module to a product's bundler

v0.5.0's `marks_problem` had its return type written inline (`Extract<…> | undefined =>`). es-module-lexer cannot
read that line. A product's Vite reads each dependency's exports with that lexer, and retries a file it cannot read
as JSX, which fails on TypeScript. Setyang's deploy stopped at its link previews, a Vite server over the console's
pages; nothing had shipped.

- `marks_problem` returns the new `TMarksOwnProblem | undefined`. The answers are the same.
- `test/lexed.test.ts` lexes every file under `src/` with vitest's own es-module-lexer, the one Vite's optimizer
  runs. It fails on v0.5.0's file.
- `test/record-marks.test.ts` waits until a flush has sent, at most 2 s, instead of 20 ms. Under load the fixed
  wait was too short, and the first try at this release failed on it.
- A product needs nothing more than the pin.

## v0.5.0 — 2026-12-06 · Every player says when it did not draw, and a probe plays one every night

v0.3.3 ended Keawloon's white replays, but not what let a day of them go unseen: no player said it drew nothing,
and nothing played a visit end to end. Now every format's player checks what it drew, tells its product, and a
nightly probe records a visit of its own in each product, through production, and plays it.

- **One check a format, one name for each problem** (`effect-session-replay/health`, and each player's own): `drawn_problem`
  (DOM, v0.3.3), **`marks_drawn_problem(stage, doc, status)`** (`player-marks`: no marks, marks with nowhere to go,
  today's page gone or white) and **`log_problem({ chunks, read, log })`** with **`drawn_or_problem(draw)`**
  (`player`: a chunk that did not read, a log of nothing, no part mounted, a player that threw). The problems are one
  list, `REPLAY_PROBLEMS`; `page_problem(doc, status)` is the page check under the first two.
- **A console tells its product** (`tell_drawn(drawn_path(watch, visit), { player, problem })`, a beacon) at
  **`POST <watch>/replays/:name/drawn`** (`drawn_route`, `server`) or **`POST <watch>/replays/:id/drawn`**
  (`marks_drawn_route`, `server-marks`), behind its `ReplayWatcher`. The store keeps it once a visit, player and
  problem, under `drawn/`, and the Worker logs it (`replay undrawn`, the player and the problem): the product's
  telemetry. **`GET <ingest>/replay/health`** (`health_route`) and **`GET <base>/replays/health`**
  (`marks_health_route`) answer how many in the last 26 hours, a count and nothing of any visit.
- **The nightly probe** (`scripts/probe.mjs`, launchd `com.effect-session-replay.probe`): Chromium opens each product's own
  public page with the product's cookie set to **`probe`**, moves, clicks and scrolls; the product's real recorder
  sends to production's ingest; the probe reads its visit back, plays it in that format's player in Chromium, reads
  the product's health count, and pages a person (ntfy) on anything wrong. It types nothing and opens no reader's
  visit. **The gate records a browser whose choice is `probe`** though it is a machine; **the Worker keeps its visit
  apart**, under `probe/`: listed nowhere, the product's seams never told (no visit row, no "someone is here"), read
  back once at **`POST <ingest>/replay/:id/probe?started=`** (`probe_route`) or **`POST <base>/replays/probe?id=`**
  (`marks_probe_route`), and gone. A browser that sets `probe` itself only hides its own visit. `sweep` takes a
  probe's leftovers and old reports with the rest.
- **Conformance** checks both: a probe's chunk is kept apart and told to nothing, read back once byte for byte and
  then gone, and the count answers; the marks suite also reports through the watch wire and counts it.
- **Played in Chromium, every format** (`test/play.test.ts`): a marks visit recorded by the core's marks recorder
  plays over today's page with its marks placed, and a page gone or white is named; a log visit is read and every
  part's state drawn at every moment, and a chunk that does not read is named.

**A product must** (the conformance suite fails until it has):

- **Mount** the probe and the count under its ingest (`probe_route` and `health_route`; marks: `marks_probe_route`
  and `marks_health_route`), and the report under its watch wire (`drawn_route`; marks: `marks_drawn_route`), beside
  the routes it mounts now. A static segment (`/replays/health`) is matched before a param one (`/replays/:id`).
- **Report from its players**: ask its format's check once a visit has drawn (each page a marks player loads), and
  `tell_drawn` what it hears, once a visit.
- **Be probed**: give `products.json` its `probe` (its origin, a public page, its gate's cookie, its ingest base and
  format), then deploy, since its recorder's gate and its Worker change.
## v0.4.0 — 2026-12-06 · A visit's story: what went wrong, on the line, and visits found by it

Every recorder now collects a visit's **story** beside its format, and every player reads it back: our own script
errors, a request to our site that failed or was slow (its path with keys cut, its status, its ms — never a body),
rage taps (3+ within a second on one spot), dead taps (a tap on something tappable after which nothing changed for a
second), each page's load time, and the product's own steps. Each visit's summary of them goes with every chunk, so a
list can be filtered by what happened (DESIGN.md, "A visit's story").

- **`effect-session-replay/story`** (new): the marks, the collector, the summary (`TStorySummary`, `story_counted`), and the
  console's model: `story_said` and `STORY_WORDS_EN`, `first_problem`, `next_problem`, the filters (`TStoryFilter`,
  `story_filter_of`, `story_matches`, `problems_of`).
- **`effect-session-replay/say`** (new, a few hundred bytes): `say_step(name)`, `say_problem(what)`, and `hear_early()` for a
  page's errors before its recorder has loaded. Said before the recorder listens, it waits in the tab.
- **Each format keeps the marks**: rrweb a custom event (`story`); the log a `Story` side sample; `tt1` the kinds
  `error`, `request`, `dead`, `load`, `step` (rage stays the clicks' own). A player that does not know one leaves it
  out, never the chunk: `log_chunk_of` reads a log chunk's side samples one by one.
- **The summary**: `ReplayHead.story` (rrweb, the log) and `MarksSummary.story` (`tt1`), both optional.
- **Players**: `story_of_log` (`player`), `story_of_dom` (`player-dom`), `story_of_marks` (`player-marks`, rage
  from the clicks, so visits before v0.4.0 have theirs).
- **The store's list filters** by a visit's story: `Replays.list(cursor, size, filter)` and the watch wire's
  `?story=` (`problem`, `error`, `failed`, `slow`, `rage`, `dead`, `reached:<step>`, `left:<step>`), reading through
  at most 1,000 heads a page.
- **`ReplayStory`** (new seam, default on): whether to collect, and how a request's path is cut (`cut_path`).
- **What it costs a guest's tab** (`scripts/bench.mjs`, new; Chromium at 4× slower CPU, a 12 s scripted visit with 40
  taps and 13 requests, interleaved with v0.3.3, median of 7): script time 31 → 37 ms for the DOM recorder and 57 →
  63 ms for the marks recorder over the whole visit; each recorder's own code +2.6–2.9 kB gzipped (DOM 5.1 → 7.8 kB,
  marks 6.8 → 9.7, log 6.7 → 9.5); bytes sent +13 % (the marks themselves).
- **Tested** in happy-dom (`test/story.test.ts`: the collector, each recorder, each player, the store's filter) and in
  Chromium with real taps (`test/play.test.ts`: our error and not another site's, the failed request, rage, a dead tap
  and not a live one, the step, the head's summary).

**A product must:** nothing but the pin for its recorder to collect (on by default). To show it and find visits by it:

- **Pace:** read chunks with `log_chunk_of`; draw `story_of_log` on the player's line with "Skip to the first
  problem" (a new piece goes into `/design` first, D501); filter the list by `?story=`; say its steps with `say_step`.
- **Keawloon:** give `ReplayStory` its `cutPath`; say its booking steps; keep `head.story` in its `visit` rows
  (`ReplayVisits.kept`) beside its outcomes, and filter its list by them; draw `story_of_dom` on its players' lines.
- **turbotobias, Setyang:** keep `address.s.story` in their `replays` rows (`ReplayMarksVisits.kept`) and filter by
  it; draw `story_of_marks` on their players' lines.

## v0.3.3 — 2026-12-06 · A left-out frame holds nothing: no more white replays

Keawloon's every visit played white from v0.2.0 on (29 of its 32 recorded visits on their first chunk alone). rrweb
leaves out a blocked element's children, but not a blocked frame's page: once a same-origin frame loads, it records
the frame's document as a change attaching it to the frame (`isAttachIframe`). The player's `censorer` draws the
frame as a panel, a `div`, so rrweb had no frame to put that document in and built it into the replay's own page:
the page gone, white. Nothing said so: the players draw quietly, and no check drew a visit.

- **`left_out`** (`effect-session-replay/domain`, re-exported by `player-dom`): what lies inside a left-out part, followed
  through a recording. The **recorder** never sends it (a frame's page was being sent, against "every frame is sent
  as its size alone"), and the **`censorer`** never draws it, so every visit already recorded plays.
- **`drawn_problem(doc, events)`** (`player-dom`): what is wrong with what a player drew — `no-picture`,
  `no-page`, `blank` — for a product's player to report to its own telemetry, never to show a white page quietly.
- **Played in a real browser** (`test/play.test.ts`): Chromium through Playwright, rrweb's own `Replayer`, the
  `censorer`, as a console draws a visit. A visit with a recorded frame page is drawn at every moment; one recorded
  here by the core's recorder sends nothing of its frame and plays drawn; and v0.3.2's drawing of it is caught
  white. Every release runs it (`release.mjs` runs the core's tests). Dev dependencies, for that test only:
  `@rrweb/replay` 2.1.7 (Keawloon's player), `playwright-core` 1.63.0 (Pace's), `esbuild` 0.28.2 (Keawloon's).

**A product must:**

- **Keawloon:** the pin (`adopt.mjs 0.3.3`), then deploy: its players and its recorder change. Its players
  should ask `drawn_problem` once rrweb has drawn (`fullsnapshot-rebuilded`), after a jump and while playing, and
  report what they hear.
- **Pace, turbotobias, Setyang:** nothing but the pin; none draws the DOM format.

## v0.3.2 — 2026-12-05 · Setyang joins, on marks

Setyang, the fourth product, records its marketing site as marks (`tt1`): its pages are server-drawn and the same for
every visitor, so its console draws today's page under the marks, as turbotobias.com does.

- **`record-marks`**: a copy out of a field, out of the product's `ReplayMarksBlocks.unnamed` or out of its chat
  names nothing (a `copy` mark with no text), as a click there already did. Setyang's hero shows the address a typed
  shop name makes; a copy of it said what was typed. `test/record-marks.test.ts` holds the three.
- **The server half type-checks without the DOM.** A Worker's own `tsconfig` (no `dom` lib) failed on the gate and
  the seams (`document`, `location`, `sessionStorage`) and on `masked_text`'s `Element`. The gate and the seams
  declare the little of the page they read, `masked_text` takes any `TMaskedIn` (`closest`), and the core's own
  `check` now proves the Worker's entry points under `tsconfig.worker.json` (no DOM). Types only: nothing runs
  differently.
- **`products.json`** lists Setyang, checked for this release on the branch that moves it
  (`--branch setyang=claude/effect-session-replay-fc29a9`).

**A product must:**

- **Pace, Keawloon, turbotobias:** nothing but the pin (`adopt.mjs 0.3.2`).
- **Setyang:** pin `github:turbotobias/effect-session-replay#v0.3.2`, add `effect-session-replay` to vitest's `server.deps.inline`, give
  its seams (DESIGN.md, "Setyang: marks"), and run `conformance_marks` and `untouched` in `test/effect-session-replay.test.ts`.

## v0.3.1 — 2026-12-05 · The seams page-light again

v0.3.0's marks seams defined `ErrorMarksVisits` with `Schema.TaggedError`, so every page that imports
`effect-session-replay/seams` shipped `effect/Schema`: Keawloon's recorder, loaded by each guest who shares a visit, grew from
140 KB to 192 KB (45 to 63 KB zipped).

- **`ErrorMarksVisits`** is a `Data.TaggedError` with the same constructor (`new ErrorMarksVisits({ cause })`) and
  tag; the marks seams' `Context.Reference`s are marked pure. Keawloon's recorder is back to 144 KB.
- **`test/browser.test.ts`** follows the runtime imports of `record-dom`, `player-dom`, `seams` and `gate`, and fails
  if any reaches `effect/Schema`.

**A product must:** nothing but the pin (`adopt.mjs 0.3.1`). turbotobias: `ErrorMarksVisits` is no longer a Schema,
which it never used as one.

## v0.3.0 — 2026-12-05 · turbotobias.com's marks (`tt1`)

A third format, for a product that records what its reader did rather than its page: turbotobias.com's own, moved
in whole and under its own name, so the visits it kept still read (DESIGN.md, "turbotobias.com: marks").

- **New subpaths**, each its own, nothing of the log's or rrweb's changed: `effect-session-replay/marks` (the events, a chunk's
  address, the tally), `record-marks` (the recorder), `server-marks` (the door, the watch wire, `MarksStore`),
  `player-marks` (the player's model), `conformance-marks` (the suite a marks product runs).
- **New seams**, with defaults: `ReplayMarksBlocks`, `ReplayMarksTags`, `ReplayMarksEvents`, `ReplayMarksWords`; and
  `ReplayMarksVisits`, which a marks product gives (its rows).
- **`adopt.mjs`** installs where the product's package keeps its lockfile: the workspace's root, or a package that
  stands alone (turbotobias's `apps/turbotobias`).
- **`products.json`** lists turbotobias, checked for this release on the branch that moves it
  (`--branch turbotobias=claude/effect-session-replay-21bfca`).

**A product must:**

- **Pace, Keawloon:** nothing but the pin (`adopt.mjs 0.3.0`).
- **turbotobias:** pin `github:turbotobias/effect-session-replay#v0.3.0` in `apps/turbotobias`, add `effect-session-replay` to vitest's
  `server.deps.inline`, give its seams (above), and run `conformance_marks` and `untouched` in
  `test/effect-session-replay.test.ts`.

## v0.2.0 — 2026-12-05 · The rrweb format, a DOM recorder and player, and the store in SQL

Keawloon joins. Its guest pages are not an `@effect/ui` app, so the core takes a second format, `rrweb`, for any page
that is not one. All of it is additive: a product on the log changes nothing.

**In it**

- **The format `rrweb`**: `ReplayHead.format` is `eui-log` or `rrweb`. A head may carry the product's **tags**
  (`tags`: at most 8, a name of lowercase letters, digits and `_`, a value up to 120 characters), which the header lets
  go first when it is too heavy.
- **`effect-session-replay/record-dom`**: the DOM recorder over `@rrweb/record` 2.1.7, an exact and optional peer. It runs on
  the same gate, visit, transport and head as the log's recorder. Every field is masked, every email and run of nine
  digits or more anywhere, the product's `personal` parts every letter. Nothing is sent until a person's own touch. A
  chunk goes every 2.5 s or 400 events, gzipped, and an `alive` mark every 15 s while the page is in view. A closing
  page's small last chunk goes as it is, `keepalive`. It stops at 2 h, and when the Worker answers 410. Its chunk
  carries no Schema and no `HttpClient`: 45 kB gzipped with rrweb's 23 (Keawloon's bundle).
- **`effect-session-replay/player-dom`**: a chunk's bytes to rrweb's events, the visit's line (pages, taps), where a live follow
  starts, and what was kept back drawn as kept back: a hatched panel in the product's words (`censor_rules`), every
  masked letter a bar (`censorer`). Drawing is rrweb's `Replayer`, the product's. 6 kB gzipped for a console that only
  draws.
- **`ReplayStorage`'s SqlClient half** (`effect-session-replay/server` `sql_storage`, `sql_bucket`): heads and chunks in the
  product's own database, in the core's table `replay_object`. `REPLAY_MIGRATIONS` and `migration_sql()` are its
  migration, to put in the product's own migrations to the letter; `migrate()` runs it for a test.
- **Seams**: `ReplayShare` (which visit: the recorder's own, the product's by its id, or none), `ReplayMask`
  (`personal`, `blocked`, `cut`), `ReplayTags` (what the tab tells beside its head), `ReplayVisits` (the product's
  say over each chunk at its Worker: `coming` may answer **410, `ReplayOver`**, `kept`, which tags the store keeps
  (`stored`), and `forgotten`), `TDomWords` (the panel's words). Each has the core's default.
- **The ingest** gzips a chunk sent as it is (a closing page's), so every chunk a console reads is gzip.
- **`domain`** exports the DOM events' numbers (`dom.ts`) and the masks (`mask.ts`), plain.
- **Conformance**: 8 rrweb checks for a product that hands `dom` (its mask, its cuts, the tags it never keeps, its
  words), 2 SQL checks for one that hands `sql` (its `SqlClient`, migrations applied). A product that hands neither
  still answers its twenty.
- **`untouched`** skips what a product builds into a folder git ignores: a bundle of the pin is not a fork.
- **`adopt.mjs`** checks an optional peer (`@effect/ui`, `@rrweb/record`) only when the product uses it.
  **`release.mjs --branch <product>=<branch>`** checks a product joining with a release on the branch that moves it.

**What a product must do**

- **Pace**: nothing but the pin (`adopt.mjs 0.2.0`). Its conformance answers the same twenty.
- **Keawloon** (joins): pin `github:turbotobias/effect-session-replay#v0.2.0`, with `@rrweb/record` 2.1.7 and no `@effect/ui`.
  Put `migration_sql()` in a migration of its own. Mount `chunk_route` and `forget_route` under `/api`. Give its
  seams (its gate's rules, `ReplayShare` from the chat's box, its mask, tags and visits). Run conformance with `dom`
  and `sql`, and `untouched`, in `test/effect-session-replay.test.ts`.
- **A product recording the rrweb format**: give at least `ReplayTransport`, `ReplayPages` and `ReplayGate` to
  `record_page`, and read chunks with `effect-session-replay/player-dom`.

## v0.1.1 — 2026-12-05 · Every product checked before a release, and none can edit its copy

Nothing a page or a Worker runs changed. What changed is how a release is made and kept.

- **`scripts/release.mjs <x.y.z>`** makes every release from now on. It writes the version and `MANIFEST.json`, and
  runs the core's checks. Then it runs every product in `products.json` on the candidate, each in a scratch worktree
  of its own branch. It tags only when all of them are green (DESIGN.md, "How a change reaches every product").
- **`effect-session-replay/untouched`**, the guard a product's own test runs. It fails on a pin that is not a tag, on a patch,
  override or resolution of the core, on an installed copy that differs from `MANIFEST.json`, and on a copy of a core
  service in the product. `scripts/verify.mjs` runs the same check from a shell.
- **`adopt.mjs`** checks the install with the guard, and takes `--ref <commit>` for a release's check.
- **`products.json`** lists every product (Pace) and what each other one waits for (Keawloon, Setyang, Desk).

**A product must:** add the guard to the test that runs conformance:

```ts
import { untouched } from 'effect-session-replay/untouched'
it.effect('the pinned core is untouched', () =>
  Effect.gen(function* () {
    assert.deepStrictEqual(yield* untouched({ package_dir: fileURLToPath(new URL('..', import.meta.url)) }), [])
  }),
)
```

## v0.1.0 — 2026-12-05 · Out of Pace

Pace's session replay (its D598, one day old) taken out of `apps/web`, with Pace's parts replaced by seams.

**In it**

- **`domain`**: the visit's Schemas: `ReplayHead`, `Replay`, the list and the opened visit, `LogChunk` (format
  `eui-log`, `MessageLog.wireVersion`, the build), the side stream, the trim that keeps a chunk light (`~same`,
  `~truncated`), and the names and keys in the bucket. A `Schema.Redacted` is sent as `~redacted` and played as a
  stand-in.
- **`gate`**: plain, with no Effect: who is never recorded (the owner's browser, machines, Do Not Track or GPC, a tab
  that cannot, a private page), from the product's `TGateRules`.
- **`record`**: the recorder over `MessageLog`. It sends gzipped chunks every 10 s and when the tab is hidden, keeps a
  visit across pages in `sessionStorage`, and deletes what it sent when the product says the owner signed in.
- **`api`**: `ReplayApi`, the wire as `HttpApi` (`ingest`, public; `watch`, behind `ReplayWatcher`), with errors that
  carry their status. `replay_api(ingest, watch)` is the wire as a product mounts it, for a client.
- **`server`**: the handlers as routes for a product's router, the core's `ReplayDoor`, `where_of` (what Cloudflare
  read off the address, never the postal code or the coordinates), and `Replays` over the bucket, with `sweep` for
  retention.
- **`player`**: the visit as each part's state at a moment, the line of what happened, the reader's window, and the
  clock.
- **`seams`**: `ReplayGate`, `ReplayWatcher`, `ReplayIdentity`, `ReplayStorage`, `ReplayTransport`, `ReplayPages`,
  `ReplayWords` and `ReplayEvents`.
- **`conformance`**: 20 checks a product runs against its own seams and Worker, in-process. **`testing`**: a bucket in
  memory, paged two at a time, and the sample product (its seams, its door, its conformance input).

**What a product must do**

- Pin `github:turbotobias/effect-session-replay#v0.1.0`. Be on `effect` 4.1.5 and `@effect/ui` at
  `https://pkg.pr.new/Effect-TS/ui/@effect/ui@9a74c82`, exactly. Under vitest, add `effect-session-replay` to
  `server.deps.inline`: the core ships TS source.
- Give the seams (DESIGN.md, "The seams, as services"), mount the routes, and run `conformance` in a test.
- Set the bucket's lifecycle rule (`RETENTION_RULE`), or call `Replays.sweep` on a schedule.

**Different from Pace's D598**

- The head travels in **`x-replay-head`** (was `x-pace-replay`). A tab that was open across the deploy that moved
  Pace onto the core has the rest of its visit refused (400); what it sent before is kept.
- The chunk's door is middleware (`ReplayDoor`) on the endpoint, so it runs before anything is decoded. A path or a
  head that does not decode is an empty 400, from `HttpApi`. A body with no content type is read as bytes.
- A visit from a robot's network is kept and passed to `ReplayEvents` with `where.bot`. Whom to tell is the
  product's choice.
- The console's routes are the core's (`watch`). The admin choice cookie and the rrweb player stay Pace's.

**Not yet**

- `ReplayStorage`'s SqlClient half (heads in SQL, for a list that filters) is not built. The bucket is the store.
- The player draws states, not the page. A product whose pages are not `@effect/ui` cannot record with it
  (DESIGN.md, "What Keawloon needs before it can switch").
