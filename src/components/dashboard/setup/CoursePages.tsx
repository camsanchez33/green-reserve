'use client';
// Onboarding v2, PR 5: step 2 of the setup frame, "Set up your course", on the REAL pages (Cam: "use the pages we
// already built"), each in its setup mode — never a copy:
//   Course basics              = setup-only rows (BasicsPage): Name and location, Holes and tees, Driving range
//                                (Facilities is not asked in setup: Cam 2026-12-07)
//   Rates and tee times        = the Schedule editor without Promotions, Demand pricing or member and resident rows
//                                (ScheduleEditor setup). Range balls are not here any more (AMENITIES-2, Cam 2026-12-07:
//                                "it says range balls here and then overlaps with the amenities"): the range buckets
//                                sit under Course basics → Amenities → Driving range.
//   Cancellations and no-shows = setup-only rows (CancelPage), What golfers see (describePolicy()) first
//   Logo and photos            = setup-only rows (LookPage) beside the booking page preview, saving through Settings'
//                                own uploads, photo grid, look picker and settings route (Cam 2026-12-12)
//   Memberships and events     = the two switches (POST /api/operator/setup extras)
// Basics, Cancellations, Logo and Memberships are rows on the page (SetupRows); Rates keeps the real component. Each saves as it goes; the frame stamps the page done after a save succeeds.
import { type Ctx } from '@/components/dashboard/settings/ui';
import ScheduleEditor from '@/components/dashboard/schedule/ScheduleEditor';
import { BasicsPage } from './BasicsPage';
import { CancelPage } from './CancelPage';
import { LookPage } from './LookPage';
import { SetupCard, QRow, RowSwitch } from './SetupRows';
import type { CoursePageId } from './setup-pages';

/** Memberships and events: two labelled rows. Each answer saves straight away (the server stamps the page). */
function Extras({ mem, ev, onChange, canEdit, busy }: { mem: boolean; ev: boolean; onChange: (mem: boolean, ev: boolean) => void; canEdit: boolean; busy: boolean }) {
  return (
    <div className="flex flex-col gap-4">
      <SetupCard title="Memberships and events">
        <QRow label="Do you have memberships or residents?" help="You set them up in the Memberships tab.">
          <RowSwitch label="Do you have memberships or residents?" on={mem} onChange={v => onChange(v, ev)} disabled={!canEdit || busy} />
        </QRow>
        <QRow label="Do you run events?" help="You set them up in the Events tab.">
          <RowSwitch label="Do you run events?" on={ev} onChange={v => onChange(mem, v)} disabled={!canEdit || busy} />
        </QRow>
      </SetupCard>
    </div>
  );
}

export function CoursePage({ page, ctx, extras, onSaved, onScheduleDirty }: {
  page: CoursePageId; ctx: Ctx;
  extras: { mem: boolean; ev: boolean; onChange: (mem: boolean, ev: boolean) => void; busy: boolean };
  /** A save on this page went through: the frame stamps page_done. */
  onSaved: () => void;
  onScheduleDirty: (dirty: boolean) => void;
}) {
  if (page === 'basics') return <BasicsPage ctx={ctx} />;
  if (page === 'rates') return <ScheduleEditor setup={{ onSaved, onDirty: onScheduleDirty }} />;
  if (page === 'cancel') return <CancelPage ctx={ctx} />;
  // Logo and photos takes the frame's full width: its cards sit beside the booking page preview.
  if (page === 'look') return <LookPage ctx={ctx} />;
  return <Extras mem={extras.mem} ev={extras.ev} onChange={extras.onChange} canEdit={ctx.canEdit} busy={extras.busy} />;
}
