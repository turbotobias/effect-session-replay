# Funnels: the words for v0.14.0

What the release says of funnels, for whoever places it. Each part goes in the file it is named after.

## Changes

**How many visits reached each step, how many left there, and the very visits that left.** Name the steps, in order: one your
pages say (`say_step('booked')`), or a page by its path (`/pricing`, `/races/*`, `/docs/**`).

- **In the viewer**: a Funnel button. A bar for each step, its share beside its counts, and between two steps the drop. Tap it and
  the list holds those visits, to watch. The last 24 hours, 7 or 30 days; phones, tablets and computers apart.
  `viewer(root, { funnel: ['/pricing', 'signed-up', 'paid'] })` says which steps it starts with; with none, those the visits have said.
- **For your own console**: `funnel_of(visits, steps)` from `effect-session-replay/funnel`, over any visits you have: a month's, a
  phone's, those one advert brought. Plain, no Schema. `left_at` says which visits a drop counted.
- **Visits already stored count**, as they are. Nothing new is collected about anybody.
- **The time between two steps**, from visits recorded from now on: the middle one, and how many visits it is of. A visit's summary now
  says when its steps were reached (`StorySummary.when`, seconds).

What "in order" means: a visit is as far as the furthest step it reached. A step repeated counts once. A step skipped stops nobody: the
visit is counted there, and said to have skipped it. So nobody who paid is ever among those that left.

Not better, and what it cannot do:

- **It counts recorded visits, not all visitors**, and says so: a browser that asks not to be followed is never recorded, nor is a
  private page. Robots' visits are left out, and counted beside it.
- One visit is one tab's. Somebody who came back the next day is two visits: nothing links them, and nothing will.
- A visit names its first twelve steps and first twelve pages. Where a late page matters, say a step.
- One answer reads the newest 5,000 visits at most, and says when there were more.
- A visit recorded before v0.4.0, or with its story turned off, says no steps: a funnel with a said step leaves it out, and says how many.

The wire and the stored formats only grew: an older console reads a newer visit as before.

## README

Under **Without Effect**, after the viewer:

> **Funnels**: `viewer(root, { funnel: ['/pricing', 'signed-up', 'paid'] })`. How many visits reached each step, how many left, and a tap
> on a drop plays the visits that did. A step is a page's path, or one you say: `say_step('signed-up')`.

In **Options**, under Viewer:

| | `funnel` | the steps your visits say | The steps the funnel starts with, in order: `['/pricing', 'signed-up', 'paid']` |
| --- | --- | --- | --- |

## Design

A section after "A visit's story":

> ## A funnel (v0.14.0)
>
> `src/funnel/`. Counting is plain and takes any visits (`count.ts`): a head, or a product's own row with the same `pages` and `story`.
> The order is the funnel's, not the visit's, and a visit is as far as the furthest step it reached. The stricter rule, each step only
> after the one before, would list a visit that paid among those that left; and a head could not say it, since it keeps the order of its
> steps and the order of its pages, never the two together.
>
> `visits = before + every left + those that got all the way`, always: each visit is in one place, and `left_at` finds that place again.
> So a drop's list is the same rule over the same heads, and nothing is kept between the two.
>
> The server's half (`serve.ts`) reads heads through `Replays.list`, never a chunk: five listings of a thousand at the most, one after
> another. `since` and `until` in the answer are what it covered, and the drop is asked for with them.
>
> The wire is a group of its own (`FunnelApi`), so a product that mounts `WatchApi` changes nothing. The viewer's drawing is `draw.ts`.

## What a product must do

Nothing, to stay as it is. For a funnel:

- With `routes()` or `handler()`: nothing. The viewer has the button.
- Mounting the routes one by one: `funnel_route` at `GET <watch>/replays/funnel` and `funnel_visits_route` at
  `GET <watch>/replays/funnel/visits`, before `GET <watch>/replays/:name`, behind the same sign-in. A console written with Effect
  decodes the answer by `FunnelAnswer` from `effect-session-replay/funnel-api`.
- With visits in its own rows (the marks format): `funnels_of(rows, steps)` over its own query, and `left_at(row, steps, far)` for a drop.
- Say the steps on the way to its goal, where it says none yet (`say_step`).
- Say in the view that these are recorded visits, not all visitors.

## Costs measured

Against v0.13.1, 2026-12-24, on an M-series Mac.

| What is downloaded, kB gzipped | v0.13.1 | now |
| --- | --- | --- |
| A visitor's page: the DOM recorder, once the page is up | 16.6 | 16.7 |
| A visitor's page: the marks recorder | 10.9 | 11.0 |
| A visitor's page: the canvas recorder | 3 | 3 |
| The viewer, whole (a console's page, never a visitor's) | 43.2 | 46.9 |
| The Worker, whole | 122.8 | 124.6 |

A visitor's page grows by 0.1 kB: when each step was reached, in the visit's summary (`node scripts/cost.mjs --payload`).

It is no slower. `node scripts/formats.mjs --base <v0.13.1> --runs 5`: every figure is within its noise of v0.13.1's (the log's start 5.6 ms
against 5.7, typing 8.6 against 8.8; the marks' start 3.3 against 3.7, 200 clicks 1.5 against 1.4). What is sent is the same to the byte
shown. The Mac was busy with another build throughout, the two versions run in turn beside it.

A funnel of 5,000 visits, the most one answer reads: 150 to 185 ms of the Worker's time (360 the first time), five listings, a 2.8 kB
answer. Of 500 visits: 15 ms.
