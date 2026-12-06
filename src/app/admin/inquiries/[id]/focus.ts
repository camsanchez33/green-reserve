// RETIRE-OLD-INQUIRY (Cam 2026-12-06): every inquiry opens the one page, and every address the old record answered
// still works. The old record read these from its address: `tab` and `q` (the old board's tab and search, for its Back
// link; `tab` could also name one of its own tabs: lead, sheet, notes, activity), `reply=1` (the new-question alert
// email and the board's Reply step: open the reply box) and `call=1` (the course page and the board's Set up call:
// open the call). The one page takes the address without them and goes to the part of the page that does that job.
// Pure.

export type PageFocus = 'reply' | 'call' | 'sheet' | 'notes' | 'activity';
export const OLD_PARAMS = ['tab', 'q', 'reply', 'call'] as const;

/** Where the one page goes for an old address, or null. */
export function pageFocus(q: { get(k: string): string | null }): PageFocus | null {
  if (q.get('reply') === '1') return 'reply';
  if (q.get('call') === '1') return 'call';
  const tab = q.get('tab');
  return tab === 'sheet' || tab === 'notes' || tab === 'activity' ? tab : null;
}

/** The address carries something only the old record read: replace it with the plain one. */
export const hasOldParams = (q: { get(k: string): string | null }) => OLD_PARAMS.some(k => q.get(k) !== null);

/** The section each focus scrolls to (its aria-label on the one page), first that exists. */
export const FOCUS_SECTIONS: Record<PageFocus, string[]> = {
  reply: ['Write to them', 'Follow-up email', 'Brief'],
  call: ['Call guide', 'Book a call', 'Book the next call', 'Timeline'],
  sheet: ['Sheet answers', 'Old setup', 'Brief'],
  notes: ['Notes'],
  activity: ['Timeline'],
};
