# Heatmaps: the words for the release

What the coordinating session places in `CHANGES.md`, `README.md`, `DESIGN.md` and `docs/compare.md`. Gone once it has.

## Changes

> ## v0.14.0 — Heatmaps
>
> The owner, 2026-12-24: "Add support for heatmaps, funnels and mobile apps".

**Where people tapped on a page, how far down it they got, and where they tapped in vain**, over many visits, drawn over the
page itself. Phones, tablets and desktops are never mixed.

- **Out of the visits already kept.** Nothing more is asked of anyone, nothing is kept beside the visits, and a map holds no
  visit's name. It is gone as its visits are, after thirty days.
- **In all three formats**, from the first visit still kept. A tap is placed by the page (its place in the window, and how far
  the page was scrolled), so it lands right on a page of another height; on a control the page has since moved, it is drawn
  where that control is now.
- **`viewer()` has it**: "Heatmap", beside Refresh. A page, one day, seven or thirty, a device, and taps, scroll or in vain;
  beside the map, what was tapped most, by its words.
- **For a console of its own**: `effect-session-replay/heat` (the sums, and `heat_layer`, which draws one over a page),
  `…/server-heat` (the two routes), `…/heat-api` (their Schemas).
- **It says what it is of.** A month's map is drawn at its first answer, up to forty visits, and grows as the rest are read: "80 visits, 3 not
  read".

The wire and the stored formats only grew:

- the message log has a `Tap` (a click or a tap: a finger that scrolls was a `Press` too, and could not be told from one), and its
  `Scroll` says the page's height;
- the DOM format says the page's height with its picture and its scrolls, and names a page a script turned to (a custom
  event, `page`);
- marks: unchanged.

A visit from before gives a map from what it holds. A log's taps are read from its presses, less those the page scrolled
after; without the page's height a tap keeps its distance from the top.

Not better, and what it cannot do:

- The page under the map is one page: today's (`heat_page`), or in `viewer()` the newest visit's own. What was tapped on a
  page that has since changed is drawn on what is there now, unless the control tapped still has its words.
- A map of a page only some visitors see (signed in, a basket with something in it) is drawn over the page as the console's
  own browser gets it.
- One visit gives a page a hundred taps at the most, and one map is 25 answers, of up to 40 visits each.
- The marks format says how far down a page a visit got, not where on it they stopped to read; no map of attention is made.

## README

In "How it compares", the line "**Choose another** for heatmaps, funnels or mobile apps" loses "heatmaps". `docs/compare.md`
line 19 the same.

Where the README lists what the viewer shows, one line:

> **Heatmaps** of every page: taps, how far down they got, and taps in vain, on phone, tablet and desktop apart.

A picture for it: `HEAT_SHOTS=<folder> pnpm exec vitest run test/heat-page.test.ts` draws `viewer-taps`, `viewer-scroll` and
`viewer-vain` of a made-up shop.

## Design

> ## Heatmaps (v0.14.0)
>
> `src/heat/`. A visit in any format is first said the same way (`marks.ts`, `log.ts`, `dom.ts`: opened, scrolled, tapped, in
> vain), then followed once (`follow.ts`) to its taps and its depth on each page. A sum (`sum.ts`) is the taps themselves and
> one reach a visit, sorted, so its order says nothing of who came first: sums of sums are the sum of all, in any order and
> however split.
>
> - **Taps are kept as taps, not as squares of a grid.** A tap has its place in the window, the scroll, the window and the page's
>   height, so it is placed when it is drawn, on the page drawn: another height moves nothing above it, another width moves
>   it in proportion. A page's month is a few kB gzipped.
> - **On what stays in the window** (a bar, a header) a tap is drawn there, however far down they were.
> - **In vain** is the story's word (`story/mark.ts`), rage and dead; the marks format's own bursts too. Quick taps the page
>   answered are none.
> - **On demand, not at ingest.** Both were made and measured (below). A sum at ingest would have to be read, added to and
>   written back at every chunk: two more calls to the bucket for each, while the visitor's tab waits, and two chunks at once
>   would lose one of them, for maps that mostly nobody opens. It would also know nothing of the visits from before it, and a
>   sum once kept is wrong for as long as it is kept if the way of counting is ever mended. On demand a map costs only who
>   looks at it, is right for every visit still kept, and is gone with its visits.
> - **An answer is bounded** (`HEAT_MOST`): 40 visits, 600 chunks, 6 MB gzipped, 4 visits at a time, and one visit larger than
>   6 MB is said not to be read. It says of how many visits it is and where to go on from; `heat_read` asks until there is no
>   more, at most 25 times, and every answer is drawn as it lands.
> - **Which visits** is the store's to say (`HeatVisits`): the core's own store reads its heads (`of_replays`), a marks product its
>   own table (`of_marks(list)`, two queries).
> - **The page beneath runs nothing** (`heat_page`): a frame with no script, so it is no visit and records none; of the console's own
>   site, or none: a visit's path is a visitor's word.

In "What the core owns": the recorder's `Tap`; and in "The log, versioned": `Scroll.height`, `Tap`.

## What a product must do

Nothing: visits are recorded as before, and an older console plays the new ones.

To show heatmaps:

- **`viewer()` over `handler()`**: nothing. It is there.
- **Its own console**: the two routes behind its own sign-in, with `HeatVisits`, then `heat_read` and `heat_layer`:

  ```ts
  // The server. A marks product says which visits opened a page, out of its own table; over the core's store, `HeatVisits.of_replays`.
  const heat = heat_route.pipe(Effect.provide(HeatVisits.of_marks({ on, pages })))

  // The console.
  const layer = heat_layer(element, { beneath: heat_page('/pricing'), words: ({ taps }) => `${taps} taps`, label: 'Heatmap' })
  layer.draw(read.heat.phone, 'taps')
  ```

  `element` has a height of its own: the layer scrolls inside it. The page beneath is loaded in a frame, so where the site
  sends `X-Frame-Options` or `frame-ancestors` its own origin must be let in, and the console's `frame-src` needs `'self'`.

The three consoles are written, each on its branch `claude/replay-heatmaps`: turbotobias (`/admin/heatmap`), Setyang
(`/admin/visits/heat`), Pace (`/admin/heat`).

## Costs measured

2026-12-24, an M-series Mac, against v0.13.1.

What a visitor's page downloads (`scripts/cost.mjs --payload`), kB gzipped:

| | v0.13.1 | Now |
| --- | --- | --- |
| `record()`, once recorded | 16.6 | 16.7 |
| The log's recorder, once recorded | 15.8 | 15.9 |
| Marks, and every page's first load | 1.2 · 10.9 | 1.2 · 10.9 |
| `viewer()`, an owner's page | 43.2 | 50.9 |

No recorder is slower (`scripts/formats.mjs --base`, `scripts/stress.mjs --base`), ms of the main thread, the median of the runs:

| | v0.13.1 | Now |
| --- | --- | --- |
| The log: start · typing · hovering · new lists | 5.9 · 8.7 · 6.3 · 22.3 | 5.8 · 9.1 · 6.3 · 23 |
| what it sends of them, kB | 4.7 · 8 · 8.3 · 20.6 | 4.7 · 8 · 8.3 · 20.6 |
| Marks: load and start, on a CPU four times slower | 15.6 | 13.8 |
| `record()`: start · texts · reorder · moves · sending | 10.5 · 1.1 · 4 · 1.9 · 10.9 | 10.2 · 1.2 · 4.2 · 2 · 10.5 |
| what it sends of them, kB | 382.2 | 383 |

The marks recorder's source is unchanged, so its differences (its start 2.2 and 3.6 ms) are the measure's own noise, and say how
much of it there is.

What a map costs the server (`scripts/heat.mjs --runs 4`): made-up visits of three minutes over four pages, a call to the bucket
taken as 30 ms, which is assumed, not measured on R2.

| | Marks | Log | DOM |
| --- | --- | --- | --- |
| A visit, kB gzipped · chunks | 19 · 36 | 54 · 18 | 101 · 36 |
| **On demand**: CPU ms a visit read | 12 | 9 | 26 |
| calls to the bucket a visit | 37 | 20 | 38 |
| one answer: visits · s · CPU ms | 16 · 1.3 · 190 | 33 · 1.9 · 290 | 16 · 3.4 · 420 |
| what it sends, kB | 1.2 | 2.2 | 1.2 |
| **At ingest**: CPU ms a visit recorded | 35 | 18 | 72 |
| more calls to the bucket a visit | 72 | 36 | 72 |
| more a chunk waits, ms | 60 | 60 | 60 |

The median of four runs, on a Mac busy with other sessions' work: the calls are exact, and an idle machine takes less of the
rest. An answer stopped at 16 visits because these are long ones, of 36 chunks: 600 chunks an answer.
