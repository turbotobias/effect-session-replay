# How it compares

Checked 2026-12-07 on each product's pricing page, docs and repository. Prices and limits change.

| | License | Where it runs | Free | Recorder, gzipped | Masked by default | Do Not Track · GPC | On the timeline | Beyond replay |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **effect-session-replay** | Apache-2.0 | A library on your server, visits in your bucket. No database | Free; storage is yours | **1.8 kB**, +17 kB when recorded | Typing; in an app, everything until shown | ✅ · ✅ | Errors, failed requests, rage taps | Sources, funnels, heatmaps, iPhone apps |
| [rrweb](https://github.com/rrweb-io/rrweb) | MIT | A library; you build the server and the viewer | Free | 22.6 kB (record only) | Passwords | ❌ · ❌ | With plugins, no viewer | — |
| [PostHog](https://posthog.com/pricing) | MIT, `ee/` apart | Cloud, or ~50 services (ClickHouse, Kafka…) self-hosted, unsupported | 5,000 a month | 129.8 kB, recorder extra | Inputs | Opt-in · ❌ | Console, network | Analytics, heatmaps, funnels, mobile |
| [OpenReplay](https://openreplay.com/pricing) | AGPL-3.0 | Cloud, or ~15 services on one VM | Self-hosted | 67.9 kB | Inputs | Opt-in · ❌ | Console, network, errors | Analytics, heatmaps, funnels, mobile |
| [Sentry](https://sentry.io/pricing) | FSL, Apache-2.0 after 2 years | Cloud, or ~70 services self-hosted | 50 a month | 55.1 kB | All text and inputs | Not documented | Errors, console, network | Tracing, mobile |
| [LaunchDarkly](https://launchdarkly.com/pricing) (was Highlight) | Proprietary; SDK Apache-2.0 | Cloud | 5,000 a month | 150.9 kB | All text and images | Not documented | ? | Flags, errors, logs, traces |
| [LogRocket](https://logrocket.com/pricing) | Proprietary | Cloud; self-hosted on Enterprise | 1,000 a month | 17.2 kB loader, recorder extra | Passwords | Not documented | Console, network, errors | Analytics, mobile |
| [FullStory](https://www.fullstory.com/pricing) | Proprietary | Cloud | 30,000 a month | 2.9 kB loader, recorder extra | Inputs | Not documented | Console, network, errors | Heatmaps, mobile |
| [Microsoft Clarity](https://learn.microsoft.com/en-us/clarity/faq) | Proprietary; SDK MIT | Cloud, kept 30 days | Free, no limit | 27.1 kB | Inputs, numbers, emails | ❌ · ❌ | Script errors | Heatmaps, mobile |
| [Datadog](https://www.datadoghq.com/pricing/list/) | Proprietary; SDK Apache-2.0 | Cloud, kept 30 days | Trial only | 70.1 kB | All text, inputs, images | Not documented | Console, network, errors | RUM, analytics, mobile |

**Choose this** for the replay and its marked bugs on your own storage, with sources, funnels and heatmaps counted from the same visits, and
no service to run. **Choose another** for Android, product analytics over every event, people followed from visit to visit, or someone
else's cloud. They mix: keep PostHog or Sentry for those, and tag a visit with their id (`tags: { trace }`) to go between them.

What it counts is recorded visits: whoever asks not to be tracked is in none of its numbers, by design.

Sizes: this one as [`scripts/cost.mjs`](../scripts/cost.mjs) measures what loads; the others by bundlephobia, the whole
package minified and gzipped, so a loader that fetches its recorder later looks smaller than it is. Hotjar takes no new
sign-ups; Contentsquare has replaced it.
