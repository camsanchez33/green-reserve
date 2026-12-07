// SETUP-ANSWERS (Cam 2026-12-07): the sentences of the rows that open and of the Set live review. Pure.
export const A = {
  needsRole: 'What the course entered shows for support and up with the Courses area.',
  failed: 'That didn’t load.',
  look: 'See their booking page',
  lookNote: 'Opens their page as golfers will see it. It works before the course is live and only from this link.',
  lookFailed: (status: number) => `The page couldn’t be opened (${status}).`,
  // Set live review
  title: (name: string) => `Review before ${name} goes live`,
  lead: 'Nothing is sent and nothing changes until you press the button at the bottom.',
  emailHead: (who: string) => `The email ${who} gets`,
  tour: 'With the map of the dashboard',
  short: 'The short one: they already have dashboard access',
  welcomed: 'No email will go. They were welcomed when the course first went live.',
  noOwner: 'No email will go. This course has no owner login.',
  liveHead: 'What goes live',
  previewFailed: 'The review didn’t load, so nothing can be set live from here yet.',
  confirm: (email: boolean) => (email ? 'Set live and send' : 'Set live'),
} as const;
