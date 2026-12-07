import { record } from 'effect-session-replay'

import { user } from './given'

export const stop = record({ tags: { user: user.id } })
