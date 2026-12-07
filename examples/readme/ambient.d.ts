// What the README's snippets take as given: Cloudflare's module for a Worker's bindings, here with only the R2 bucket.
declare module 'cloudflare:workers' {
  export const env: { readonly REPLAYS: import('effect-session-replay/handler').TReplayBucket }
}
