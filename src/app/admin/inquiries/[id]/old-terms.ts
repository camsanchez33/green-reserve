// RETIRE-OLD-INQUIRY (Cam 2026-12-06): the sentences behind OldSetup.tsx's labels, as path-terms.ts does for the rest of
// the one page. Pure.

export const O = {
  // The go-live line (the real gate: Stripe and the agreement, nothing else blocks a course of the old setup)
  nothingBlocking: 'Nothing is blocking. Set it live when you’re ready.',
  blocking: (labels: string[]) => `Can’t go live yet. Still needed: ${labels.join(' · ')}.`,
  checkWhy: { agreement: 'The owner accepts the Operator Agreement in their dashboard.', stripe: 'The owner connects Stripe in their dashboard.', reader: 'Request a reader on the course’s Setup tab, then plug it in.' } as Record<'agreement' | 'stripe' | 'reader', string>,
  reminded: (missing: 'agreement' | 'stripe') => (missing === 'stripe' ? 'Reminder sent to connect Stripe.' : 'Reminder sent to accept the agreement.'),
  // The Old setup card
  inStage: (label: string, days: number) => `${label} · ${days} ${days === 1 ? 'day' : 'days'} in this stage`,
  sheetNone: 'Not sent',
  sheetIn: 'Came back',
  sheetOut: (sent: string) => `Sent ${sent}, not back yet`,
  sheetBack: (sent: string | null, back: string) => (sent ? `Sent ${sent}, back ${back}` : `Back ${back}`),
  approved: (on: string | null) => (on ? `Approved by the course on ${on}` : 'Approved by the course'),
  changesAsked: (labels: string[]) => `Changes asked for: ${labels.join(', ') || 'see below'}`,
  previewSent: (on: string) => `Preview sent ${on}, no answer yet`,
  noPreview: 'No preview sent',
  noDetail: 'No detail given',
  detailNeedsRole: 'What they wrote shows for support and up.',
  footBuilt: 'Built from the old setup sheet, before the seven-step setup. Set live checks the agreement and Stripe, as for every course.',
  footNoCourse: 'The old setup sheet. The next step is the new setup: create the course and send the setup link.',
  lookFailed: (status: number) => `Couldn’t open the page (${status}). Try again.`,
  accessBody: (email: string | null) => `Emails ${email ?? 'the owner'} a single-use “Set your password” link (good for 7 days) to their dashboard. If they already sign in, they get a note that their page is in the dashboard and their sign-in is not touched.`,
  accessSent: (to: string, already: boolean) => (already ? `They already sign in, so ${to} got a note that their page is in the dashboard.` : `Set-your-password email sent to ${to}.`),
  // Sheet answers
  sheetNotBack: 'The sheet went out and hasn’t come back.',
  sheetEmpty: 'The sheet came back with nothing filled in.',
  sheetWhole: 'Everything a course needs is there',
  sheetGaps: (n: number) => `${n} ${n === 1 ? 'answer' : 'answers'} to check`,
  thin: (labels: string[]) => `Too short to use: ${labels.join(', ')}.`,
  builtInto: 'These answers were built into a course. The configured layout (nines, products, tee sets) lives on the course’s Setup tab.',
  scorecard: (n: number) => `Scorecard ${n}`,
  scorecardNote: 'The course sent its scorecard instead of typing the tee sets.',
  photo: (n: number) => `Photo ${n}`,
} as const;
