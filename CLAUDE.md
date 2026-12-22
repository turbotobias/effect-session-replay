# effect-session-replay

- What it is and how it is put together: [DESIGN.md](DESIGN.md). How it is written: [docs/effect-rules.md](docs/effect-rules.md).
- While building: the one test that reaches the change (`pnpm exec vitest run test/x.test.ts`). At the end: `pnpm check`
  and `pnpm test`.
- `dist/` is built from `src/` (`pnpm build`) and committed; `test/dist.test.ts` holds them together.
- Four products pin this repository by tag. A change to the core gets an entry in [CHANGES.md](CHANGES.md) with what a
  product must do, and is released by `node scripts/release.mjs <x.y.z>`, which runs every product's tests before the tag.
- `node scripts/cost.mjs --payload` says what a tab downloads: run it on any change to the recorder or the viewer.
- The demo is published by `node scripts/demo.mjs --publish`.
