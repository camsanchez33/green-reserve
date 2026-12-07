'use client';
// Onboarding v2: the setup frame's chrome, as the approved mockup draws it — the dashboard shell with the steps where
// the rail's tabs are. The 48px ribbon (course and "Setup"), the rail ("x of 7 done", its bar, the seven steps with
// the current step's pages under it, the look switch and Powered by at its foot) and, on a phone, the strip
// ("Step 2 of 7 · 1 done", All steps). The rail is an .op-rail, so the page wears the dashboard's two looks.
import Image from 'next/image';
import ThemeSwitch from '@/components/dashboard/ThemeSwitch';
import { SETUP_V2_STEPS } from '@/lib/setup-steps';
import { FRAME_PAGES, pageOf, type FramePage, type FramePageId } from './setup-pages';

export type RailStep = { state: 'done' | 'waiting' | 'todo' | 'later'; pagesDone: Partial<Record<FramePageId, boolean>>; pagesOpen?: Partial<Record<FramePageId, boolean>>; open?: boolean };

const Check = ({ size = 12 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
);

/** The course's logo, or its initials on its colour (as the dashboard ribbon). */
export function CourseMark({ name, logoUrl, colour }: { name: string; logoUrl?: string; colour?: string }) {
  if (logoUrl) return <Image src={logoUrl} unoptimized alt="" width={24} height={24} className="w-6 h-6 rounded-md object-contain shrink-0" />;
  const ini = name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || 'G';
  return <span aria-hidden="true" className="w-6 h-6 rounded-md shrink-0 flex items-center justify-center text-white text-[10px] font-bold" style={{ backgroundColor: colour || 'var(--op-brand)' }}>{ini}</span>;
}

/** The ribbon across the top (computer). */
export function SetupBand({ name, logoUrl, colour }: { name: string; logoUrl?: string; colour?: string }) {
  return (
    <div className="op-band hidden md:flex shrink-0 items-center px-6 print:hidden">
      <div className="op-band-id"><CourseMark name={name} logoUrl={logoUrl} colour={colour} /><span>{name}</span></div>
      <span className="ml-auto mr-[-8px] text-[13px] text-ink-muted whitespace-nowrap">Setup</span>
    </div>
  );
}

const Powered = () => <span className="flex items-center gap-1.5 px-2.5 pt-2 text-[12px] text-ink-muted whitespace-nowrap">Powered by <span role="img" aria-label="GreenReserve" className="gr-wm" /></span>;

/** The seven steps; the current one lists its pages under it. `onGo` is absent on the password page (nothing opens). */
export function StepList({ steps, current, onGo, pages = FRAME_PAGES }: { steps?: RailStep[]; current?: FramePageId; onGo?: (step: number, page?: FramePageId) => void; pages?: readonly FramePage[] }) {
  const cur = current ? pageOf(current) : null;
  return (
    <div className="flex flex-col gap-px">
      {SETUP_V2_STEPS.map((s, i) => {
        const st = steps?.[i];
        const done = st?.state === 'done';
        const on = cur?.stepIndex === i;
        const subs = pages.filter(p => p.stepIndex === i);
        // SETUP-ORDER (Cam 2026-12-07): a step not reached yet is listed, muted, and doesn't open.
        const locked = !!st && st.open === false;
        const Tag = onGo && !locked ? 'button' : 'div';
        return (
          <div key={s.key} className="flex flex-col gap-px">
            <Tag {...(onGo && !locked ? { type: 'button' as const, onClick: () => onGo(i) } : {})} aria-current={on ? 'step' : undefined} aria-disabled={locked || undefined}
              className={'op-tab flex items-center gap-2.5 w-full text-left px-2.5 py-[7px] min-h-[44px] md:min-h-[40px] rounded-lg text-[14px] font-medium '
                + (on ? 'bg-[var(--op-sel)] text-ink' : locked ? 'text-ink-muted cursor-default' : 'text-ink-soft')}>
              <span className={'w-5 h-5 rounded-full grid place-items-center shrink-0 text-[11px] font-semibold border-[1.5px] '
                + (done ? 'bg-ok border-ok text-page' : on ? 'border-ink text-ink' : 'border-ink-muted text-ink-muted')}>{done ? <Check /> : s.n}</span>
              <span className="min-w-0 flex-1">{s.label}</span>
              {st?.state === 'later' && <span className="text-[12px] font-normal text-ink-muted whitespace-nowrap">Optional</span>}
            </Tag>
            {on && onGo && subs.length > 1 && subs.map(p => st?.pagesOpen?.[p.id] === false
              ? <div key={p.id} aria-disabled="true" className="flex items-center gap-2 w-full pl-10 pr-2.5 min-h-[44px] md:min-h-[36px] text-[13.5px] text-ink-muted">
                  <span className="min-w-0 flex-1">{p.label}</span>
                </div>
              : <button key={p.id} type="button" onClick={() => onGo(i, p.id)} aria-current={p.id === current ? 'page' : undefined}
                  className={'flex items-center gap-2 w-full text-left pl-10 pr-2.5 min-h-[44px] md:min-h-[36px] rounded-lg text-[13.5px] hover:text-ink '
                    + (p.id === current ? 'text-ink font-semibold' : 'text-ink-soft')}>
                  <span className="min-w-0 flex-1">{p.label}</span>
                  {st?.pagesDone[p.id] && <span className="text-ok shrink-0"><Check size={13} /></span>}
                </button>)}
          </div>
        );
      })}
    </div>
  );
}

/** The rail (computer): progress, the steps, the look switch. `done` is absent on the password page. */
export function SetupRail({ done, total, steps, current, onGo, pages }: { done?: number; total: number; steps?: RailStep[]; current?: FramePageId; onGo?: (step: number, page?: FramePageId) => void; pages?: readonly FramePage[] }) {
  return (
    <aside className="op-rail hidden md:flex fixed inset-y-0 left-0 z-30 w-[var(--op-rail-w)] flex-col gap-4 bg-rail border-r border-rail-line px-3 pt-3 pb-4 overflow-y-auto">
      <nav aria-label="Setup steps" className="flex flex-col gap-4">
        {done != null && (
          <div className="px-2.5 pt-1">
            <b className="block text-[13px] font-semibold text-ink mb-2">{done} of {total} done</b>
            <div className="h-[3px] rounded-sm bg-line overflow-hidden"><i className="block h-full bg-[var(--op-focus)] transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${(done / total) * 100}%` }} /></div>
          </div>
        )}
        <StepList steps={steps} current={current} onGo={onGo} pages={pages} />
      </nav>
      <div className="mt-auto border-t border-line pt-3 flex flex-col">
        <div className="px-1"><ThemeSwitch /></div>
        <Powered />
      </div>
    </aside>
  );
}

/** The phone strip: which step, how many done, and All steps (the step list and the look switch). */
export function SetupStrip({ label, open, onToggle, children }: { label: React.ReactNode; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div className="md:hidden">
      <div className="flex items-center justify-between gap-3 bg-white border-b border-line px-4 py-1.5 text-[13.5px]">
        <span className="min-w-0">{label}</span>
        <button type="button" onClick={onToggle} aria-expanded={open} className={'min-h-[44px] px-1 text-[13px] font-semibold text-ink underline underline-offset-[3px] decoration-ink-muted'}>{open ? 'Close' : 'All steps'}</button>
      </div>
      {open && <div className="bg-white border-b border-line px-2 pt-1.5 pb-2.5">{children}<div className="px-1 pt-2"><ThemeSwitch /></div></div>}
    </div>
  );
}
