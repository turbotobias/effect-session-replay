import { viewer } from 'effect-session-replay/viewer'

import { token } from './given'

viewer(document.querySelector<HTMLElement>('#replays')!, {
  headers: { authorization: `Bearer ${token}` }, // what watch() reads
})
