'use client';
// Onboarding v2, PR 5: step 2 of the setup frame, "Set up your course", on the REAL pages (Cam: "use the pages we
// already built"), each in its setup mode — never a copy:
//   Course basics              = Settings → Your course: Name and location, Facilities (CourseArea setup="basics")
//   Rates and tee times        = the Schedule editor without Promotions, Demand pricing or member and resident rows
//                                (ScheduleEditor setup), and under it the Range balls section (RangeBuckets setup)
//   Cancellations and no-shows = Settings → Payments' four policy cards, What golfers see (describePolicy()) first
//                                (PaymentsArea setup)
//   Logo and photos            = Settings → Your course → Booking Page (CourseArea setup="look")
//   Memberships and events     = the two switches (POST /api/operator/setup extras)
// Every row keeps its own popup and its own save; the frame stamps the page done after a save succeeds.
import { useState } from 'react';
import { type Ctx } from '@/components/dashboard/settings/ui';
import { CourseArea } from '@/components/dashboard/settings/CourseArea';
import { PaymentsArea } from '@/components/dashboard/settings/PaymentsArea';
import ScheduleEditor from '@/components/dashboard/schedule/ScheduleEditor';
import { Card } from '@/components/ui/Card';
import { SetupSwitch } from './SetupSwitch';
import { RangeBallsSetup } from './RangeBallsSetup';
import type { CoursePageId } from './setup-pages';

const SIDE: [string, string][] = [['identity', 'Name and location'], ['facilities', 'Facilities']];

/** Course basics: the two groups, with the section list down the side on a wide screen (as Settings has it). */
function Basics({ ctx }: { ctx: Ctx }) {
  const [cur, setCur] = useState('identity');
  const go = (id: string) => { setCur(id); document.getElementById('g-' + id)?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
  return (
    <div className="grid gap-6 min-[900px]:grid-cols-[190px_minmax(0,1fr)] items-start">
      <nav aria-label="Sections" className="hidden min-[900px]:flex flex-col sticky top-16">
        {SIDE.map(([id, label]) => (
          <button key={id} type="button" onClick={() => go(id)} aria-current={cur === id ? 'true' : undefined}
            className={'min-h-[40px] px-3 py-2 text-left text-[13px] border-l-2 ' + (cur === id ? 'text-ink font-semibold op-well border-ink' : 'text-ink-soft border-transparent hover:text-ink')}>{label}</button>
        ))}
      </nav>
      <div className="flex flex-col gap-3.5 min-w-0"><CourseArea ctx={ctx} setup="basics" /></div>
    </div>
  );
}

/** Memberships and events: two switches. Each answer saves straight away (the server stamps the page). */
function Extras({ mem, ev, onChange, canEdit, busy }: { mem: boolean; ev: boolean; onChange: (mem: boolean, ev: boolean) => void; canEdit: boolean; busy: boolean }) {
  const row = (id: string, label: string, note: string, on: boolean, flip: (v: boolean) => void, top: boolean) => (
    <div className={'grid grid-cols-[minmax(0,1fr)_auto] gap-4 items-center px-3 py-[11px] text-[13.5px] ' + (top ? '' : 'border-t border-line')}>
      <span className="min-w-0"><span id={id} className="block font-medium text-ink">{label}</span><small className="block mt-0.5 text-[12.5px] leading-snug text-ink-soft">{note}</small></span>
      <SetupSwitch on={on} onChange={flip} labelledBy={id} disabled={!canEdit || busy} />
    </div>
  );
  return (
    <Card className="max-w-[720px] py-1.5">
      {row('sw-mem', 'Do you have memberships or residents?', 'You set them up in the Memberships tab.', mem, v => onChange(v, ev), true)}
      {row('sw-ev', 'Do you run events?', 'You set them up in the Events tab.', ev, v => onChange(mem, v), false)}
    </Card>
  );
}

export function CoursePage({ page, ctx, extras, onSaved, onSettingsSaved, onScheduleDirty }: {
  page: CoursePageId; ctx: Ctx;
  extras: { mem: boolean; ev: boolean; onChange: (mem: boolean, ev: boolean) => void; busy: boolean };
  /** Course fields saved outside ctx.save (Range balls): the frame merges them into its copy of the course. */
  onSettingsSaved: (fields: Record<string, unknown>) => void;
  /** A save on this page went through: the frame stamps page_done. */
  onSaved: () => void;
  onScheduleDirty: (dirty: boolean) => void;
}) {
  if (page === 'basics') return <Basics ctx={ctx} />;
  if (page === 'rates') return (
    <>
      <ScheduleEditor setup={{ onSaved, onDirty: onScheduleDirty }} />
      <RangeBallsSetup onSaved={onSettingsSaved} />
    </>
  );
  if (page === 'cancel') return <div className="flex flex-col gap-3.5 max-w-[780px]"><PaymentsArea ctx={ctx} setup /></div>;
  // Logo and photos takes the frame's full width: its cards sit beside the booking page preview.
  if (page === 'look') return <div className="flex flex-col gap-3.5"><CourseArea ctx={ctx} setup="look" /></div>;
  return <Extras mem={extras.mem} ev={extras.ev} onChange={extras.onChange} canEdit={ctx.canEdit} busy={extras.busy} />;
}
