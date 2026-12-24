# Sources and signals: the words for v0.14.0

What the release says of where visits come from, for whoever places it. Each part goes in the file it is named after.

## Changes

**Where visits come from, and which sources bring visits that lead to something.** Every visit has a source: ads, search, social, AI
assistants, messaging, email, another site or direct, and who it was (Google, LinkedIn, ChatGPT, `news.example`). Each source has its
visits, and how many of them stayed, went deep, met a problem, tapped in vain, reached a step and reached your goal.

- **In the viewer**: a Sources button. Every share has its count beside it. The last 24 hours, 7 or 30 days; phones, tablets and
  computers apart. Tap a line and the list holds its visits, to watch. `viewer(root, { goals: ['paid'] })` says what your goal is;
  without it, whoever reads picks one of the steps your visits have reached.
- **The list goes on**: More, under its last visit. Until now the viewer showed the newest 50 and no way past them.
- **For your own console**: `sources_of(visits, goals)` from `effect-session-replay/sources`, over any visits you have, in any format:
  `visit_of_head` reads a log's or the DOM's, `visit_of_marks` a marks product's own row. `source_of` and `signals_of` read one visit.
- **On the server**: `Replays.sources({ days, device, goals })`, and `Replays.list` narrowed to a source, a device or a time. On the
  wire, `GET /admin/replays/sources?days=30&device=phone&goal=paid`, and `from`, `device` and `days` on the list:
  `?from=search:Google`, `?from=ai`, `?from=direct`.
- **Visits already stored count**, as they are: a head has held all of it since v0.4.0. **Nothing new is collected about anybody**, and no
  recorder changed by a byte.

What each sign means:

| Sign | A visit that |
| --- | --- |
| `stayed` | lasted ten seconds or more, or opened a second page, or reached a step |
| `left` | did none of those: every visit is one of these two |
| `deep` | stayed, and opened three pages or more, or read nine tenths down one (the marks format says how far) |
| `problem` | met an error, a request that failed or was slow, or tapped in vain: what the list's `problem` filter finds |
| `vain` | tapped one spot over and over, or something that did nothing |
| `step` | reached any step your pages say (`say_step`) |
| `goal` | reached the step, or one of the steps, you call the goal |

Not better, and what it cannot do:

- **It counts recorded visits, not all visitors**, and says so in the view: a browser that asks not to be followed is never recorded, nor
  is a private page. A known robot's visits are left out, and counted beside it.
- **Direct is whatever says nothing**: an address typed, a bookmark, and an app or a site that keeps it to itself. Some of it came from
  a chat or an email.
- An AI assistant's **app** often sends no referrer. ChatGPT tags its links, so it is seen; others may be direct.
- `fbclid` is on every link out of Facebook and Instagram, so it is no ad's by itself: tag paid links (`utm_medium=paid_social`), or
  they count as social.
- One visit is one tab's. Somebody who came by an ad and bought the next day by typing the address is two visits: nothing links them,
  and nothing will.
- One answer reads the newest 5,000 visits at most, and says when there were more. It names the 50 sources with the most visits.
- A visit recorded before v0.4.0 has no story: it counts as a visit, and its shares are of those that have one.
- A visit names its first twelve steps: a goal reached as the thirteenth is not seen.

## README

Under **Without Effect**, after the viewer:

> **Sources**: `viewer(root, { goals: ['paid'] })`. Where visits come from (search, ads, social, AI assistants, …), how many from each
> stayed, met a problem and reached your goal, and a tap on a source plays its visits. `say_step('paid')` is how a page says it.

In **Options**, under Viewer:

| | `goals` | picked in the viewer | The steps that are your goal, any of them: `['paid']`. What sources are measured by |
| --- | --- | --- | --- |

In **What it costs**, the viewer's row: `viewer()` 46.8 kB, +26.8 kB in an Effect app, with this change alone (measure it again once all four
are merged).

## Design

A section after "A visit's story":

> ## Where visits come from (v0.14.0)
>
> `src/sources/`. A visit's source is **read, never stored**: `source_of` takes what a head already holds (the referrer's host, the
> landing link's `utm_*`, the *name* of an ad click's id, and the app, for a product that keeps it), so a better table of hosts names
> old visits better too. What says most is read first: an ad's click or a paid tag, an email tag, a known tag, a known site, a known app,
> then the visit's own words. A tag's words are masked as everything said by a page is: an address in one is never shown.
>
> The channels and the signs are closed sets: a console that misses a word for one does not compile. The known hosts are one small table
> (`known.ts`); a host it does not know is another site, by its own name, so nothing is ever guessed. No visitor's page loads any of it.
>
> Counting is plain and takes any visits (`sum.ts`). `stayed + left = visits`, always. A share is of the visits that could say: `problem`,
> `vain`, `step` and `goal` come from a visit's story, so one recorded without a story is in none of those shares.
>
> **A line's number is its list's length.** The table and the list read the same heads by the same rule (`came_from`), the time and the
> device in both, robots in neither. The server's half (`src/server/sources.ts`) reads heads, never a chunk, 5,000 at most, and `covers`
> says how many it read and whether that was all.
>
> What a page draws a table from (`table.ts`, `say.ts`) is apart from what reads a visit (`source.ts`, `known.ts`), so the viewer
> carries neither the hosts nor Schema.

## What a product must do

Nothing: what a product calls today works as before. To show it:

- **A product on the core's store** (Pace): mount `sources_route` beside `list_route`, **before** the route that opens a visit by its
  name (`/admin/replays/:name`), and draw `rows_of(answer)`.
- **A product with its own rows** (turbotobias, Setyang): `sources_of(rows.map(visit_of_marks), goals)` over its rows, and `came_from` for
  the list. Bound how many rows one request reads, and say so in the view.
- `ReplaysService` has a new method, `sources`, and `list` a fourth parameter: a product's own fake of the store needs `sources`.

## Costs measured

| | Before | After |
| --- | --- | --- |
| `record()`, with the page · once recorded, kB | 1.8 · 16.6 | 1.8 · 16.6 |
| `record_marks()` | 1.2 · 10.9 | 1.2 · 10.9 |
| `recording()`, in an Effect app | 5.9 · 15.8 | 5.9 · 15.8 |
| `viewer()` · in an Effect app | 43.2 · 23.3 | 46.8 · 26.8 |
| `handler()` in a Worker | 129.8 | 129.9 |

`node scripts/cost.mjs --payload`. A table over 5,000 visits: 70 to 130 ms of CPU and 2 kB sent (Node, this Mac, a bucket in memory), in six
listings of the bucket.
