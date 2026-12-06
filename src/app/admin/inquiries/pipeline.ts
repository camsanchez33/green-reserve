// Pipeline (Cam 2026-12-05): the list's rows, built from what the existing routes return. Pure (no React, no server
// imports), so scripts/admin-pipeline-test.ts pins it.
//   Talking          GET /api/admin/outreach (status 'lead', by derived stage) and GET /api/admin/course-path?list=open
//                    rows before yes (New, Call booked, Follow-up);
//   Setting up       course-path?list=open rows that said yes (no course yet), GET /api/admin/course-setup?list=1 rows
//                    not live and not ready, and the old setup's rows (GET /api/admin/onboarding);
//   Ready to go live course-setup?list=1 rows with readyAt (the route sends it only while nothing blocks and not live,
//                    lib/setup-index, the same rule as course-golive).
// The old setup's rows follow Onboarding's own rule (onboarding/page.tsx): with v2 on, only a course not in a v2 setup,
// or an inquiry mid-way through the old sheet; with v2 off, all of them. When the probe or the v2 list can't be read,
// they are left out (they would double up or land in the wrong stage) and the page says the list is short.
import { OLD_SHEET_STATUSES } from '@/lib/course-path';
import { isReadyToGoLive, indexWaiting, type SetupListRow, type SetupProbe } from '../setup-v2';
import { courseHref } from '../onboarding/setup-page';
import { OPEN_GROUPS, openNext, openWho, type OpenRow } from './open-list';
import { dueLabel, dateLabel } from './dates';
import type { Stage } from './pipeline-terms';

export type OutreachRow = { id: string; courseName: string; town: string; kind: string; stage: string; last: string; next: { key: string; label: string; dueAt: string; due: boolean }; snoozedUntil: string | null; source: string | null; booksToday: string };
export type Outreach = { stages: { key: string; label: string; hint: string; rows: OutreachRow[] }[]; dueToday: number; saidYesThisMonth: number; notNow: { id: string; courseName: string; town: string; recheckAt: string | null }[] };
/** A row of GET /api/admin/onboarding (the old setup's list), only what Pipeline reads. */
export type OldRow = { key: string; inquiryId: string | null; courseId: string | null; name: string; town: string; isTest: boolean; status: string | null; stage: string; next: string; overdue: boolean };

/** One line of the list. `hot`: needs doing now (green); `late`: overdue (red). */
export type PRow = { key: string; stage: Stage; name: string; town: string; href: string; mid: string; right: string; hot: boolean; late: boolean; test: boolean; rank: number; at: number };

/** What the routes answered. null = that read failed (or, for `setup`, could not be read). */
export type PipelineInput = { outreach: Outreach; open: OpenRow[] | null; probe: SetupProbe; setup: SetupListRow[] | null; old: OldRow[] | null };

/** How far along a course in talks is: the furthest first. */
const TALK_RANK: Record<string, number> = { followup: 0, call: 1, replied: 2, contacted: 3, lead: 4, target: 5 };

/** The v2 setups to list: only when the probe says on and the list was read. */
export const setupsShown = (i: Pick<PipelineInput, 'probe' | 'setup'>): SetupListRow[] => (i.probe === 'on' && i.setup ? i.setup : []);

/** The old setup's rows, by Onboarding's rule; none when it can't be applied safely. */
export function oldRowsShown(i: Pick<PipelineInput, 'probe' | 'setup' | 'old'>): OldRow[] {
  if (!i.old || i.probe === 'unknown') return [];
  if (i.probe === 'off') return i.old;
  if (!i.setup) return [];
  const v2Ids = new Set(i.setup.map(r => r.courseId));
  return i.old.filter(r => (r.courseId ? !v2Ids.has(r.courseId) : OLD_SHEET_STATUSES.includes(r.status ?? '')));
}

/** Which parts of the list may be short because a read failed. */
export function missingParts(i: PipelineInput): { talking: boolean; setup: boolean } {
  return { talking: !i.open, setup: !i.open || i.probe === 'unknown' || (i.probe === 'on' && !i.setup) || !i.old };
}

export function pipelineRows(i: PipelineInput, now = new Date()): PRow[] {
  const out: PRow[] = [];
  const seen = new Set<string>();
  for (const st of i.outreach.stages) for (const r of st.rows) {
    seen.add(r.id);
    out.push({
      key: `o:${r.id}`, stage: 'talking', name: r.courseName, town: r.town, href: `/admin/inquiries/${r.id}`,
      mid: [st.label, r.last || 'Not contacted yet'].join(' · '),
      right: r.snoozedUntil ? `Snoozed until ${dateLabel(r.snoozedUntil)}` : `${r.next.label} · ${dueLabel(r.next.dueAt, now)}`,
      hot: r.next.due && !r.snoozedUntil, late: false, test: false, rank: TALK_RANK[st.key] ?? 6, at: Date.parse(r.next.dueAt) || 0,
    });
  }
  const openLabel = (k: OpenRow['stage']) => OPEN_GROUPS.find(gr => gr.key === k)?.label ?? '';
  for (const r of i.open ?? []) {
    seen.add(r.id);
    out.push({
      key: `p:${r.id}`, stage: r.stage === 'yes' ? 'setup' : 'talking', name: r.courseName, town: r.town, href: `/admin/inquiries/${r.id}`,
      mid: [openLabel(r.stage), openWho(r)].join(' · '), right: openNext(r), hot: r.stage === 'yes' || r.callDue, late: false, test: false,
      rank: r.stage === 'yes' ? 0 : TALK_RANK[r.stage] ?? 6, at: Date.parse(r.createdAt) || 0,
    });
  }
  for (const r of setupsShown(i)) {
    if (r.live) continue; // live: on Golf courses
    const ready = isReadyToGoLive(r);
    const waiting = indexWaiting(r);
    out.push({
      key: `s:${r.courseId}`, stage: ready ? 'ready' : 'setup', name: r.courseName, town: '', href: courseHref(r.courseId),
      mid: ready ? `${r.done} of ${r.total} steps · ready since ${dateLabel(r.readyAt!)}` : [`${r.done} of ${r.total} steps`, waiting ? `waiting on ${waiting}` : ''].filter(Boolean).join(' · '),
      right: ready ? 'Set live' : r.nextStep ?? 'None', hot: ready, late: false, test: false, rank: 1, at: Date.parse(r.startedAt) || 0,
    });
  }
  for (const r of oldRowsShown(i)) {
    if (r.inquiryId && seen.has(r.inquiryId)) continue;
    out.push({
      key: `x:${r.key}`, stage: 'setup', name: r.name, town: r.town,
      // It opens the one page like every course (RETIRE-OLD-INQUIRY); a course built by hand the old way has only Onboarding's old list.
      href: r.inquiryId ? `/admin/inquiries/${r.inquiryId}` : '/admin/onboarding',
      mid: `${r.stage} · old setup`, right: r.next, hot: false, late: r.overdue, test: r.isTest, rank: 2, at: 0,
    });
  }
  return out.sort((a, b) => a.rank - b.rank || a.at - b.at);
}

/** Pipeline at one stage (none: the whole list). */
export const pipelineHref = (stage?: Stage | null) => (stage ? `/admin/inquiries?stage=${stage}` : '/admin/inquiries');
