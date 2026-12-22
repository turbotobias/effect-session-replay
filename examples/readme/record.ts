import { record } from 'effect-session-replay'

import { user } from './given'

record({ tags: { user: user.id } })
