// One page per course (Cam 2026-12-04): the Inquiries list's first groups — the courses that came to us (wrote in,
// booked a demo) or said yes and have no course yet, by where they are (GET /api/admin/course-path?list=open, lib/
// course-path-server openInquiries). The labels and the words on the right of each row. Pure.
import { dueLabel, dateLabel, whenLabel } from './shared';

export type OpenRow = { id: string; courseName: string; town: string; source: string | null; stage: 'lead' | 'call' | 'followup' | 'yes'; contact: string | null; createdAt: string; nextCallAt: string | null; callDue: boolean; followUpAt: string | null };

/** What needs doing first comes first. */
export const OPEN_GROUPS: { key: OpenRow['stage']; label: string; hint: string }[] = [
  { key: 'yes', label: 'Said yes', hint: 'Create the course and send the setup link' },
  { key: 'followup', label: 'Follow-up', hint: 'A call is logged: send the follow-up, book the next call' },
  { key: 'call', label: 'Call booked', hint: 'A call is on the calendar' },
  { key: 'lead', label: 'New', hint: 'Wrote in or booked a demo, no call yet' },
];

/** The right-hand words of a row: what is next for it. */
export function openNext(r: OpenRow): string {
  if (r.stage === 'yes') return 'Create the course';
  if (r.nextCallAt) return `Call ${whenLabel(r.nextCallAt)}`;
  if (r.stage === 'followup') return r.followUpAt ? `Follow up ${dueLabel(r.followUpAt)}` : 'Send the follow-up';
  return `In since ${dateLabel(r.createdAt)}`;
}
export const openWho = (r: OpenRow) => [r.contact, r.source].filter(Boolean).join(' · ') || 'Came to us';
