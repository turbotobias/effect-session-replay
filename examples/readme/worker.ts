import { env } from 'cloudflare:workers'
import { handler } from 'effect-session-replay/handler'

import { app, is_admin } from './given'

const replay = handler({ bucket: env.REPLAYS, watch: is_admin })

export default {
  fetch: async (request: Request) => (await replay(request)) ?? app.fetch(request),
}
