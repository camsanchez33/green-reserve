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
  tour: 'With where things are in the dashboard',
  short: 'The short one: they already have dashboard access',
  welcomed: 'No email will go. They were welcomed when the course first went live.',
  noOwner: 'No email will go. This course has no owner login.',
  pageHead: 'What golfers will see',
  pageNote: 'Their booking page, as it will look when it opens. Golfers can’t see it or book until then.',
  pageOpen: 'Open in a new tab',
  pageFailed: 'Their booking page didn’t load, so nothing can be set live from here yet.',
  opensHead: 'Booking page opens',
  opensLead: 'The dashboard opens now. Golfers can’t see the booking page or book until this time. The email says it.',
  opensLabel: (zone: string) => `Opens (${zone} time)`,
  opensPast: 'Choose a time that has not passed.',
  opensBad: 'Choose a date and time.',
  liveHead: 'What goes live',
  previewFailed: 'The review didn’t load, so nothing can be set live from here yet.',
  confirm: (email: boolean) => (email ? 'Set live and send' : 'Set live'),
} as const;

/** The look link as a path on this site (/preview/<id>?token=…), so the frame is always our own origin; null for
 *  anything else. */
export function previewPath(url: string): string | null {
  try {
    const u = new URL(url, 'http://x');
    return u.pathname.startsWith('/preview/') && u.searchParams.get('token') ? `${u.pathname}${u.search}` : null;
  } catch { return null; }
}
