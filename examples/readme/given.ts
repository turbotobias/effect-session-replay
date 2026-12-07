/** What every README snippet takes as given: your user, your auth, your app. */
import type { Layer } from 'effect'
import type { HttpRouter } from 'effect/http'

import type { TReplayBucket } from 'effect-session-replay/handler'
import type { middleware } from 'effect-session-replay/node'

export declare const user: { readonly id: string }
export declare const token: string
export declare const is_admin: (request: Request) => boolean
export declare const env: { readonly REPLAYS: TReplayBucket }
export declare const AppRoutes: Layer.Layer<never, never, HttpRouter.HttpRouter>
export declare const app: {
  readonly use: (handle: ReturnType<typeof middleware>) => void
  readonly fetch: (request: Request) => Promise<Response>
}
