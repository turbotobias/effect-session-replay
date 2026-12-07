import { Effect } from 'effect'
import { recording } from 'effect-session-replay'

import { user } from './given'

Effect.runFork(recording({ tags: { user: user.id } }))
