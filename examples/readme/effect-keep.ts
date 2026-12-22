import { Layer } from 'effect'
import { HttpRouter } from 'effect/http'
import { routes } from 'effect-session-replay/handler'

import { AppRoutes, env, is_admin } from './given'

const ReplayRoutes = routes({
  bucket: env.REPLAYS, // R2, folder_bucket(dir), or your own
  watch: is_admin, // (request) => boolean: who may play visits
})

HttpRouter.serve(Layer.mergeAll(AppRoutes, ReplayRoutes))
