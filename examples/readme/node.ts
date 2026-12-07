import { folder_bucket, middleware } from 'effect-session-replay/node'

import { app, is_admin } from './given'

app.use(
  middleware({
    bucket: folder_bucket('.replays'),
    watch: is_admin,
  }),
)
