'use client';

// Onboarding v2, PR 6: the admin tracker from the approved mockup (lanes/dashboard/onboarding-mockup.html, "Cam's
// admin tracker"), shown on the Setup tab instead of the four checks, Going live and the build findings when the
// course has a v2 setup. Setup link (each person, sent / opened / used, Send again); Setup ("x of 7 · next: …",
// each step Done / Waiting / To do, Email them a reminder on the current step); Counters and devices.
// Go live needs admin approval (Cam 2026-12-03): once the owner presses We're ready to go live, the Go live row reads
// "Ready to go live since <day>" and a Courses-area manager gets Set live — the course page's own Set live
// (course-detail PATCH through toggleActive, step-up and all), whose refusal shows in the page's banner.
import { StatusDot } from '@/components/ui/StatusDot';
import { Card } from '@/components/ui/Card';
import { useAdminSession } from '@/lib/admin-session-context';
import { MANAGER_PLUS } from '@/lib/admin-roles';
import { setupSummary, stepRows, linkRows, reminderBlocked, waitingOn, COUNTER_MODE } from '@/app/admin/setup-v2';
import type { SetupV2State } from './useSetupV2';
import { useCourse } from './context';

const linkBtn = 'text-xs font-medium text-pine hover:underline disabled:opacity-50 disabled:no-underline';
const head = 'flex items-center justify-between gap-3 px-5 py-3';
const row = 'flex items-center gap-3 px-5 py-3';

export function SetupV2Tracker({ v2 }: { v2: SetupV2State }) {
  const { c, detail, toggleActive, liveToggleBusy } = useCourse();
  const admin = useAdminSession();
  const canAct = MANAGER_PLUS.includes(admin.role);
  // Set live is the course-detail PATCH: Courses area and manager or above, as the route checks.
  const canSetLive = canAct && admin.areas.includes('courses');
  const d = v2.data;
  if (!d) return null;
  const owner = c.operator ? { name: c.operator.name, email: c.operator.email } : null;
  const links = linkRows(d.links, owner, detail.staff);
  const steps = stepRows(d, c.operator?.name);
  const blocked = reminderBlocked(d.setup.lastReminderAt);
  // Nothing to remind them of while Stripe reviews their details.
  const onOwner = waitingOn(d.progress, c.operator?.name) !== 'Stripe';
  const msg = (where: 'link' | 'remind') => v2.msg?.where === where
    ? <p className={'px-5 py-2.5 text-xs ' + (v2.msg.ok ? 'text-ok' : 'text-bad')} role={v2.msg.ok ? 'status' : 'alert'}>{v2.msg.text}</p> : null;

  return (
    <div className="space-y-5">
      <Card className="divide-y divide-line-soft">
        <div className={head}><h2 className="text-[15px] font-semibold text-ink">Setup link</h2></div>
        {links.map(l => (
          <div key={l.key} className={row}>
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-medium text-ink truncate">{l.name} · {l.role}</span>
              {l.email && <span className="block text-xs text-ink-muted truncate">{l.email}</span>}
            </span>
            <StatusDot status={l.tone} label={l.text} />
            {canAct && (
              <button type="button" className={linkBtn} disabled={!!v2.resendBusy} onClick={() => v2.resend(l.staffId)}>
                {v2.resendBusy === l.key ? 'Sending…' : 'Send again'}
              </button>
            )}
          </div>
        ))}
        {msg('link')}
      </Card>

      <Card className="divide-y divide-line-soft">
        <div className={head}>
          <h2 className="text-[15px] font-semibold text-ink">Setup</h2>
          <span className="text-xs text-ink-muted">{setupSummary(d)}</span>
        </div>
        {steps.map(st => (
          <div key={st.key} className={row}>
            <span className="flex-1 min-w-0">
              <span className="block text-sm text-ink">{st.label}</span>
              {st.note && <span className="block text-xs text-ink-muted">{st.note}</span>}
            </span>
            {st.current && canAct && onOwner && !d.setup.readyAt && blocked && <span className="text-xs text-ink-muted">{blocked}</span>}
            {st.current && canAct && onOwner && !d.setup.readyAt && (
              <button type="button" className={linkBtn} disabled={v2.remindBusy || !!blocked} title={blocked ?? undefined} onClick={v2.remind}>
                {v2.remindBusy ? 'Sending…' : 'Email them a reminder'}
              </button>
            )}
            {st.key === 'live' && !d.live && d.setup.readyAt && canSetLive && (
              <button type="button" className={linkBtn} disabled={liveToggleBusy}
                onClick={async () => {
                  if (!confirm(`Set "${c.name}" live? Golfers will be able to book immediately.`)) return;
                  await toggleActive(true);
                  await v2.reload();
                }}>
                {liveToggleBusy ? 'Working…' : 'Set live'}
              </button>
            )}
            <StatusDot status={st.tone} label={st.word} />
          </div>
        ))}
        {msg('remind')}
      </Card>

      <Card className="divide-y divide-line-soft">
        <div className={head}><h2 className="text-[15px] font-semibold text-ink">Counters and devices</h2></div>
        <div className={row}><span className="text-sm text-ink-muted">{COUNTER_MODE}. The owner can answer steps 4 to 6 now; they show Done above once answered.</span></div>
      </Card>
    </div>
  );
}
