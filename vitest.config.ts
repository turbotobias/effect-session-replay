import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // A Mac full of other work runs a test ten times slower: slow is no failure, a hang still is.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    server: { deps: { inline: ['@effect/vitest'] } },
  },
})
