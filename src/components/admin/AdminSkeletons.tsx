'use client';
// SHELL-SPEED (Cam 2026-11-30, approved mockup; "everything that would be on the page is like a gray silhouette"):
// the admin's loading states are a grey silhouette of the whole page in its dark glass — title, Filter, stat cards,
// chart, table headers and rows, the record panel beside the list — each at the size and place the real element
// takes (measured from the built pages at 1440px), so nothing moves when the real content arrives. Static headings
// and the rail (with the tapped page lit) render for real.
//
// The page shows its BODY silhouette under its real title and Filter while its read is out; the route's loading
// state (src/app/admin/loading.tsx) shows the rail, the title, the Filter and the same body.
import { usePathname } from 'next/navigation';
import g from '@/app/admin/admin-glass.module.css';
import cs from '@/app/admin/courses/courses.module.css';
import AdminSidebar, { type AdminNavKey } from '@/components/admin/AdminSidebar';
import { SkLine, Skeleton } from '@/components/ui/Skeleton';
import { isAdminAuthPath } from '@/lib/admin-session-context';

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
type W = number | string;

/** A line box `h` tall holding a bar about the text's height. */
function Slot({ h, w, bar, className = '' }: { h: number; w: W; bar?: number; className?: string }) {
  return <div aria-hidden="true" className={`flex items-center ${className}`} style={{ height: h }}><SkLine w={w} h={bar ?? Math.max(8, Math.round(h * 0.62))} /></div>;
}

/** The stat cards in one row (the admin's .kpis, 119px). */
export function AdminKpisSkeleton({ n = 4 }: { n?: number }) {
  return (
    <div className={g.kpis} aria-hidden="true">
      {range(n).map(i => (
        <div key={i} className={`${g.glass} ${g.kpi}`}><Slot h={20} w="55%" bar={12} /><Slot h={35} w="40%" bar={30} /><Slot h={18} w="70%" bar={11} /></div>
      ))}
    </div>
  );
}

/** A table: the header row (43px) and its rows. Column widths as fractions. */
function Table({ cols, rows, rowH }: { cols: number[]; rows: number; rowH: number }) {
  const tpl = cols.map(c => `minmax(0,${c}fr)`).join(' ');
  return (
    <div aria-hidden="true">
      <div className="grid items-center gap-[28px] px-[14px] border-b border-line" style={{ gridTemplateColumns: tpl, height: 43 }}>{cols.map((_, c) => <SkLine key={c} w={c ? '70%' : '55%'} h={10} />)}</div>
      {range(rows).map(r => (
        <div key={r} className={`grid items-center gap-[28px] px-[14px] ${r ? 'border-t border-line' : ''}`} style={{ gridTemplateColumns: tpl, height: rowH }}>
          {cols.map((_, c) => <SkLine key={c} w={c ? `${55 + ((r + c) * 11) % 35}%` : '60%'} h={12} />)}
        </div>
      ))}
    </div>
  );
}

/** The record panel beside a list (a booking, a course, a golfer): head, a callout, then label/value sections. */
export function AdminRecordSkeleton({ label = 'Loading', className = '', id }: { label?: string; className?: string; id?: string }) {
  const sec = (rows: number) => (
    <div className="flex flex-col gap-3 pt-4 border-t border-line">
      <SkLine w={80} h={13} />
      {range(rows).map(i => <div key={i} className="grid grid-cols-[150px_minmax(0,1fr)] gap-3"><SkLine w="70%" h={12} /><SkLine w={`${50 + (i * 13) % 40}%`} h={12} /></div>)}
    </div>
  );
  return (
    <Skeleton id={id} label={label} className={`${g.glass} p-5 flex flex-col gap-4 ${className}`}>
      <div aria-hidden="true" className="flex items-start justify-between" style={{ height: 48 }}><span className="flex flex-col gap-2"><SkLine w={160} h={24} /><SkLine w={130} h={12} /></span><SkLine w={80} h={32} /></div>
      <div aria-hidden="true" className="flex flex-col gap-2 border-l-[3px] border-line pl-3.5" style={{ height: 53 }}><SkLine w="70%" h={18} /><SkLine w="80%" h={12} /></div>
      <div aria-hidden="true" className="flex flex-col gap-4">{sec(7)}{sec(4)}{sec(1)}</div>
    </Skeleton>
  );
}

/** The list beside the record (Bookings, Golf courses): `.split` = list 1.3fr, record 1fr. */
function SplitSkeleton({ cols, rows, rowH, label }: { cols: number[]; rows: number; rowH: number; label: string }) {
  return (
    <Skeleton label={label} className={cs.split}>
      <section className={`${g.glass} ${cs.dir}`}><Table cols={cols} rows={rows} rowH={rowH} /></section>
      <AdminRecordSkeleton className={cs.prof} />
    </Skeleton>
  );
}

export function BookingsSkeleton() {
  return <SplitSkeleton label="Loading bookings" cols={[1, 1.2, 1.6, 1.1, 0.8, 0.8, 1]} rows={11} rowH={63} />;
}

export function CoursesSkeleton() {
  return <SplitSkeleton label="Loading courses" cols={[2.2, 1, 1.2, 1]} rows={4} rowH={60} />;
}

/** Overview: the numbers, the service-fee chart with its Day/Week/Month/Quarter/Year switch, the two lists. */
export function OverviewSkeleton() {
  const list = (rows: number) => (
    <section className={`${g.glass} ${g.list}`} aria-hidden="true">
      <div className="px-[18px] pb-2.5" style={{ height: 34 }}><SkLine w={150} h={20} /></div>
      {range(rows).map(i => <div key={i} className="px-[18px] py-[11px] border-t border-line flex flex-col gap-2"><SkLine w={`${55 + i * 9}%`} h={13} /><SkLine w="40%" h={11} /></div>)}
    </section>
  );
  return (
    <Skeleton label="Loading the overview" className="flex flex-col gap-4">
      <AdminKpisSkeleton n={4} />
      <section className={`${g.glass} ${g.chart}`} aria-hidden="true">
        <div className={g.chead} style={{ height: 51 }}>
          <span className="flex flex-col gap-2"><SkLine w={200} h={12} /><SkLine w={90} h={28} /></span>
          <SkLine w={190} h={12} />
          <SkLine w={364} h={40} className="ml-auto" />
        </div>
        <SkLine h={260} />
      </section>
      <div className={g.two}>{list(3)}{list(3)}</div>
    </Skeleton>
  );
}

/** Revenue and Financial analytics: the figure cards, the chart panel, the three small panels and the table. */
export function RevenueSkeleton({ label = 'Loading revenue', cards = 3 }: { label?: string; cards?: number }) {
  const small = (
    <section className={`${g.glass} p-[18px] flex flex-col gap-3`} style={{ height: 89 }}><SkLine w={130} h={16} /><SkLine w="60%" h={12} /></section>
  );
  return (
    <Skeleton label={label} className="flex flex-col gap-4">
      <div aria-hidden="true" className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cards}, minmax(0,1fr))` }}>
        {range(cards).map(i => <div key={i} className={`${g.glass} p-4 flex flex-col gap-1`} style={{ height: 109 }}><Slot h={19} w="55%" bar={12} /><Slot h={30} w="40%" bar={24} /><Slot h={19} w="70%" bar={11} /></div>)}
      </div>
      <section aria-hidden="true" className={`${g.glass} p-[18px] flex flex-col gap-3`}>
        <div className="flex justify-between" style={{ height: 23 }}><SkLine w={150} h={16} /><SkLine w={178} h={12} /></div>
        <SkLine h={200} /><Slot h={17} w="100%" bar={10} /><Slot h={24} w={260} bar={13} />
      </section>
      <div aria-hidden="true" className="grid grid-cols-3 gap-4">{small}{small}{small}</div>
      <section aria-hidden="true" className={`${g.glass} p-[18px] flex flex-col gap-3`}>
        <div className="flex justify-between" style={{ height: 28 }}><SkLine w={90} h={16} /><SkLine w={28} h={28} /></div>
        <Table cols={[2, 1, 1, 1]} rows={3} rowH={40} />
      </section>
    </Skeleton>
  );
}

/** The list rows inside a card that is already drawn (Golfers: name, home course, rounds, last played). */
export function AdminRowsSkeleton({ rows = 10, cols = 4 }: { rows?: number; cols?: number }) {
  return <Skeleton label="Loading"><Table cols={[2.2, ...range(cols - 1).map(() => 1)]} rows={rows} rowH={52} /></Skeleton>;
}

/** Golfers' whole card: its heading, line, search and Filter, then the list. */
function GolfersCardSkeleton() {
  return (
    <section className={g.glass} aria-hidden="true">
      <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-line" style={{ height: 95 }}>
        <span className="flex flex-col gap-2.5 flex-1"><SkLine w={320} h={18} /><SkLine w="70%" h={12} /></span>
        <span className="flex items-center gap-2"><SkLine w={240} h={36} /><SkLine w={36} h={36} /></span>
      </div>
      <AdminRowsSkeleton rows={10} cols={5} />
    </section>
  );
}

/* ── The route's loading state ── */

const KEYS: Record<string, AdminNavKey> = {
  bookings: 'bookings', problems: 'problems', goals: 'goals', inquiries: 'pipeline', onboarding: 'pipeline', courses: 'courses',
  groups: 'groups', employees: 'employees', announcements: 'announcements', messages: 'support', profile: 'profile', revenue: 'revenue',
  expenses: 'expenses', finance: 'finance', support: 'support', business: 'business', golfers: 'golfers', system: 'system',
  'company-documents': 'company', audit: 'audit', activity: 'audit', security: 'security', 'support-agent': 'agent',
};
const TITLES: Partial<Record<AdminNavKey, string>> = {
  overview: 'Overview', bookings: 'Bookings', courses: 'Golf courses', golfers: 'Golfers', revenue: 'Revenue', finance: 'Financial analytics',
};
/** The Filter / period button, at its size. */
const FilterBox = ({ w }: { w: number }) => <SkLine w={w} h={38} />;

/** The admin page that is opening: its rail (lit at once), its title and the whole page's silhouette. */
export function AdminRouteSkeleton() {
  const path = (usePathname() || '/admin').replace(/\/+$/, '');
  if (isAdminAuthPath(path)) return null; // the sign-in pages: no rail
  const parts = path.split('/').slice(2);
  const key: AdminNavKey = parts.length ? (KEYS[parts[0]] ?? 'overview') : 'overview';
  const detail = parts.length > 1;
  const title = detail ? undefined : TITLES[key];
  const body = detail ? <AdminRecordSkeleton />
    : key === 'overview' ? <OverviewSkeleton />
    : key === 'bookings' ? <><FilterBox w={85} /><BookingsSkeleton /></>
    : key === 'courses' ? <><FilterBox w={85} /><CoursesSkeleton /></>
    : key === 'golfers' ? <Skeleton label="Loading golfers"><GolfersCardSkeleton /></Skeleton>
    : key === 'revenue' ? <><FilterBox w={122} /><RevenueSkeleton /></>
    : key === 'finance' ? <><FilterBox w={146} /><RevenueSkeleton label="Loading financial analytics" cards={4} /></>
    : <Skeleton label="Loading"><section className={g.glass} aria-hidden="true"><AdminRowsSkeleton rows={8} cols={4} /></section></Skeleton>;
  return (
    <>
      <AdminSidebar active={key} />
      <main className={g.main}>
        <div className={g.head}>{title ? <h1>{title}</h1> : <Slot h={32} w={220} bar={28} />}</div>
        {body}
      </main>
    </>
  );
}
