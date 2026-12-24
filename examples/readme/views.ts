import { viewer } from 'effect-session-replay/viewer'

viewer(document.querySelector<HTMLElement>('#replays')!, {
  goals: ['paid'], // what each source is measured by
  funnel: ['/pricing', 'signed-up', 'paid'], // a page's path, or a step your pages say
})
