'use client';
// SHELL-SPEED (Cam 2026-11-30, approved mockup; "everything that would be on the page is like a gray silhouette"):
// each dashboard page's loading state is a grey silhouette of the WHOLE page — title, date bar, Filter and search,
// buttons, number tiles, cards, table headers and rows, side panels — each at the size and place the real element
// takes (measured from the built pages at 1440px), so nothing moves when the real content arrives. What doesn't
// depend on data (a static heading, the sidebar with the tapped tab lit) renders for real.
//
// Two uses, one shape: the page shows the BODY silhouette under whatever it can already draw while its data loads,
// and the route's loading state (src/app/dashboard/loading.tsx, the moment between a tap and the page's code
// arriving) shows the same title and body in the same wrapper.
import { usePathname } from 'next/navigation';
import { Card } from '@/components/ui/Card';
import { SkLine, Skeleton } from '@/components/ui/Skeleton';
import { shellPathKey } from '@/components/dashboard/shell-paths';

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
type W = number | string;

/** One line of text that hasn't arrived: a line box `h` tall holding a bar about the text's height. */
export function Slot({ h, w, bar, className = '' }: { h: number; w: W; bar?: number; className?: string }) {
  return <div aria-hidden="true" className={`flex items-center ${className}`} style={{ height: h }}><SkLine w={w} h={bar ?? Math.max(8, Math.round(h * 0.62))} /></div>;
}
/** A box of its own (a button, a field, a picture) at its real size. */
function Box({ w, h, round, className = '' }: { w: W; h: number; round?: boolean; className?: string }) {
  return <SkLine w={w} h={h} round={round} className={`shrink-0 ${className}`} />;
}
/** A card holding rows of `rowH`, with an optional heading line box. */
function SkListCard({ rows, rowH = 52, head = 44, className = '', dot }: { rows: number; rowH?: number; head?: number; className?: string; dot?: boolean }) {
  return (
    <Card className={className}>
      {head > 0 && <div className="px-4 flex items-center" style={{ height: head }}><SkLine w={150} h={14} /></div>}
      {range(rows).map(i => (
        <div key={i} className={`px-4 flex items-center gap-3 ${i || head ? 'border-t border-line' : ''}`} style={{ height: rowH }}>
          {dot && <SkLine w={8} h={8} round />}
          <div className="flex-1 min-w-0 flex flex-col gap-1.5"><SkLine w={`${40 + ((i * 17) % 25)}%`} h={13} />{rowH >= 50 && <SkLine w="28%" h={10} />}</div>
          <SkLine w={64} h={12} />
        </div>
      ))}
    </Card>
  );
}
/** Sliding tabs: the real widths of the words. */
function SkTabs({ widths, h = 41 }: { widths: number[]; h?: number }) {
  return <div aria-hidden="true" className="flex items-center gap-1 border-b border-line" style={{ height: h }}>{widths.map((w, i) => <div key={i} className="px-4 flex items-center" style={{ width: w }}><SkLine w="100%" h={14} /></div>)}</div>;
}

/* ── Tee sheet ── */

/** The day strip: Players, On the course, Checked in, and (money.payments) Paid and Not paid yet. 86px cards. */
export function TeeSheetStatsSkeleton({ n = 3 }: { n?: number }) {
  return (<>
    {/* Phones: the one slim day strip (three numbers), so nothing jumps when it lands. */}
    <Card aria-hidden="true" className="md:hidden mb-3 px-3 py-2.5"><Slot h={18} w="30%" bar={12} /><Slot h={22} w="20%" bar={17} /></Card>
    <div aria-hidden="true" className={`grid gap-3 grid-cols-2 sm:grid-cols-3 ${n >= 5 ? 'lg:grid-cols-5' : n === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} ui-stats mb-4 max-md:hidden`}>
      {range(n).map(i => (
        <Card key={i} className="px-4 py-3"><Slot h={19} w="45%" bar={12} /><Slot h={25} w="40%" bar={20} /><Slot h={18} w="60%" bar={11} /></Card>
      ))}
    </div>
  </>);
}

/** The rows of times: an hour label, then times (time, price, four seats; some open). 35px rows. */
export function TeeSheetRowsSkeleton({ hours = 4 }: { hours?: number; rows?: number }) {
  return (
    <Skeleton label="Loading tee times" className="flex flex-col">
      {range(hours).map(hr => (
        <div key={hr} className="flex flex-col">
          <Slot h={28} w={34} bar={10} className="pt-2" />
          {range(3).map(r => (
            <div key={r} className="grid grid-cols-[52px_44px_repeat(4,minmax(0,1fr))] items-center gap-1.5" style={{ height: 35 }}>
              <SkLine w={34} h={14} /><SkLine w={26} h={11} />
              {range(4).map(c => <SkLine key={c} h={30} className={c >= 1 + ((hr + r) % 4) ? 'opacity-40' : ''} />)}
            </div>
          ))}
        </div>
      ))}
    </Skeleton>
  );
}

/** The sheet's card: its toolbar (day stepper, Grid/List/Calendar, search, icons, + Time), the legend line, the rows. */
export function TeeSheetCardSkeleton() {
  return (
    <Card className="overflow-hidden">
      <div aria-hidden="true" className="flex items-center gap-x-4 px-4 border-b border-line" style={{ height: 61 }}>
        <Box w={16} h={16} /><Box w={120} h={18} /><Box w={16} h={16} />
        <span className="flex-1" />
        {[34, 30, 60].map((w, i) => <Box key={i} w={w} h={14} className="mx-2" />)}
        <Box w={224} h={34} className="max-md:hidden" />
        {range(4).map(i => <Box key={i} w={18} h={18} className="max-md:hidden" />)}
        <Box w={46} h={16} />
      </div>
      <div aria-hidden="true" className="flex items-center gap-3 px-4 border-b border-line" style={{ height: 37 }}>
        <SkLine w={80} h={12} /><span className="flex-1" /><SkLine w={300} h={12} className="max-md:hidden" />
      </div>
      <div className="p-3 sm:p-4"><TeeSheetRowsSkeleton /></div>
    </Card>
  );
}

/* ── Home ── */

/** Home below its title: the three strips, the four numbers, then the by-hour board beside Action needed. */
export function HomeBodySkeleton() {
  const block = (h: number, title = 140) => (
    <Card className="px-5 py-4 flex flex-col gap-3" style={{ height: h }}><Slot h={24} w={title} bar={16} /><SkLine h="100%" className="flex-1" /></Card>
  );
  const side = (h: number, rows: number) => (
    <Card className="px-5 py-4 flex flex-col gap-2.5" style={{ height: h }}>
      <div className="flex items-center justify-between"><Slot h={24} w={130} bar={16} /><SkLine w={56} h={12} /></div>
      {range(rows).map(i => <SkLine key={i} w={`${70 - i * 12}%`} h={12} />)}
    </Card>
  );
  return (
    <Skeleton label="Loading today" className="flex flex-col gap-4">
      <div aria-hidden="true" className="grid gap-3 sm:grid-cols-3">{range(3).map(i => <Card key={i} className="px-4 flex items-center gap-2" style={{ height: 45 }}><SkLine w={64} h={13} /><SkLine w="45%" h={13} /></Card>)}</div>
      <div aria-hidden="true" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {range(4).map(i => <Card key={i} className="p-4 flex flex-col gap-1.5"><Slot h={20} w="55%" bar={12} /><Slot h={35} w="40%" bar={30} /><Slot h={20} w="60%" bar={12} /></Card>)}
      </div>
      <div aria-hidden="true" className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(290px,1fr)] items-start">
        <div className="flex flex-col gap-4 min-w-0">{block(283, 130)}{block(248, 110)}{block(292, 110)}</div>
        <div className="flex flex-col gap-4 min-w-0">{side(128, 2)}{side(89, 1)}{side(172, 3)}{side(89, 1)}</div>
      </div>
    </Skeleton>
  );
}

/* ── Revenue ── */

/** The inside of Revenue's Today card (313px with its padding): two figures, the by-hour line, its legend. */
export function MoneyTodayLines() {
  return (
    <span aria-hidden="true" className="flex flex-col gap-2 h-[277px]">
      <span className="flex gap-10"><span className="flex flex-col"><Slot h={20} w={80} bar={12} /><Slot h={30} w={56} bar={24} /></span><span className="flex flex-col"><Slot h={20} w={220} bar={12} /><Slot h={30} w={56} bar={24} /></span></span>
      <SkLine h="100%" className="flex-1" />
      <Slot h={18} w={200} bar={11} />
    </span>
  );
}

/** Revenue's chart card (321px): the figure and the By day / Day of week / Time of day switch, the plot, the days. */
export function MoneyChartSkeleton() {
  return (
    <Skeleton label="Loading revenue">
      <Card className="!rounded-[16px] px-5 py-[18px]" style={{ height: 321 }}>
        <div className="flex items-start justify-between mb-4" style={{ height: 57 }}>
          <span className="flex flex-col"><Slot h={20} w={60} bar={12} /><Slot h={32} w={64} bar={26} /></span>
          <Box w={262} h={30} />
        </div>
        <SkLine h={190} className="ml-11" style={{ width: 'calc(100% - 44px)' }} />
        <Slot h={23} w="90%" bar={10} className="ml-11" />
      </Card>
    </Skeleton>
  );
}

/** What was sold beside How it was paid (287px). */
export function MoneySoldPaidSkeleton() {
  const half = (border: boolean) => (
    <div className={`px-5 py-4 flex flex-col gap-3 ${border ? 'border-t lg:border-t-0 lg:border-l border-line' : ''}`}>
      <Slot h={26} w={130} bar={17} />
      {range(5).map(i => <div key={i} className="flex justify-between"><SkLine w={`${45 - i * 4}%`} h={12} /><SkLine w={56} h={12} /></div>)}
    </div>
  );
  return <Card aria-hidden="true" className="!rounded-[16px] grid lg:grid-cols-2" style={{ minHeight: 287 }}>{half(false)}{half(true)}</Card>;
}

/** Revenue's tab area (the Payments list): the period line, then the day's payments. */
export function MoneyTabSkeleton() {
  return (
    <Skeleton label="Loading" className="flex flex-col gap-3.5">
      <div aria-hidden="true" className="flex items-center gap-2.5" style={{ height: 38 }}><SkLine w={150} h={14} /><SkLine w={90} h={12} /><span className="flex-1" /><Box w={34} h={34} /></div>
      <SkListCard rows={6} rowH={56} head={46} />
    </Skeleton>
  );
}

/** Revenue below its title, before this login's access is known. */
export function MoneyBodySkeleton() {
  return (
    <Skeleton label="Loading revenue" className="flex flex-col gap-4">
      <div aria-hidden="true" className="grid gap-4 items-stretch lg:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]">
        <Card className="!rounded-[16px] px-5 py-[18px]"><MoneyTodayLines /></Card>
        <Card className="!rounded-[16px] px-5 py-[18px] flex flex-col gap-2" style={{ height: 313 }}><Slot h={20} w={90} bar={12} /><Slot h={24} w={130} bar={16} /><span className="flex-1" /><Slot h={20} w={80} bar={12} /></Card>
      </div>
      <div aria-hidden="true" className="flex items-center gap-3" style={{ height: 40 }}><Box w={253} h={40} /><Box w={34} h={34} /><SkLine w={137} h={14} /></div>
      <MoneyChartSkeleton />
      <MoneySoldPaidSkeleton />
      <div aria-hidden="true" className="flex items-center" style={{ height: 34 }}><SkLine w={147} h={16} /></div>
      <Card aria-hidden="true" className="!rounded-[16px] px-4 flex items-center" style={{ height: 52 }}><SkLine w={220} h={13} /></Card>
      <SkTabs widths={[103, 82, 90, 127]} />
      <MoneyTabSkeleton />
    </Skeleton>
  );
}

/* ── Analytics ── */

/** Analytics below its header: the head figures (293px), the seven tabs (Overview first), the tab's figures. */
export function AnalyticsBodySkeleton() {
  return (
    <Skeleton label="Loading analytics" className="flex flex-col gap-4">
      {/* The head is flat (no cards): four figures over a rule, the period's chart, its legend line. */}
      <div aria-hidden="true" className="flex flex-col" style={{ height: 293 }}>
        <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-line" style={{ height: 77 }}>{range(4).map(i => <div key={i} className={`py-1.5 ${i ? 'lg:pl-[18px] lg:border-l border-line' : ''}`}><Slot h={22} w="40%" bar={12} /><Slot h={36} w="25%" bar={26} /></div>)}</div>
        <SkLine h={148} className="mt-3.5" />
        <Slot h={22} w="100%" bar={10} className="mt-1" />
        <Slot h={30} w={400} bar={11} />
      </div>
      <SkTabs widths={[104, 110, 100, 92, 112, 98, 96]} h={45} />
      <div aria-hidden="true" className="flex flex-col gap-7 pt-1">
        <div className="grid grid-cols-2 border-b border-line pb-3">{range(2).map(i => <div key={i}><Slot h={20} w="35%" bar={12} /><Slot h={30} w="15%" bar={22} /></div>)}</div>
        <div><Slot h={30} w={240} bar={20} /><Slot h={20} w={200} bar={12} /></div>
        <div className="flex flex-col"><Slot h={30} w={260} bar={20} />{range(4).map(i => <div key={i} className="border-t border-line"><Slot h={38} w={`${60 + i * 8}%`} bar={12} /></div>)}</div>
      </div>
    </Skeleton>
  );
}

/* ── Memberships ── */

/** Memberships below its title: the three numbers (75px), the two lists, Residents and the pricing switches. */
export function MembersBodySkeleton() {
  return (
    <Skeleton label="Loading memberships" className="flex flex-col gap-4">
      <div aria-hidden="true" className="grid gap-4 grid-cols-1 sm:grid-cols-3">{range(3).map(i => <Card key={i} className="px-4 py-3.5" style={{ height: 75 }}><Slot h={20} w="55%" bar={12} /><Slot h={28} w="25%" bar={22} /></Card>)}</div>
      <div aria-hidden="true" className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)] items-start">
        <div className="flex flex-col gap-4 min-w-0"><SkListCard rows={2} dot /><SkListCard rows={1} dot /></div>
        <SkListCard rows={3} rowH={44} />
      </div>
      <SkListCard rows={1} rowH={76} head={76} />
      <SkListCard rows={2} rowH={62} head={62} />
    </Skeleton>
  );
}

/* ── Events ── */

/** Events: the heading row, then Coming up beside the side panel. */
export function EventsBodySkeleton() {
  return (
    <Skeleton label="Loading your events" className="flex flex-col gap-4">
      <div aria-hidden="true" className="flex items-center gap-3" style={{ height: 35 }}><Slot h={35} w={110} bar={28} /><span className="flex-1" /><Box w={110} h={38} /></div>
      <div aria-hidden="true" className="grid lg:grid-cols-[minmax(0,1fr)_280px] gap-[22px] items-start mt-1">
        <SkListCard rows={3} dot />
        <SkListCard rows={2} rowH={44} />
      </div>
    </Skeleton>
  );
}

/** One event's page: back link, title, numbers, roster. */
export function EventDetailSkeleton() {
  return (
    <Skeleton label="Loading the event" className="flex flex-col gap-4">
      <SkLine w={70} h={13} /><Slot h={35} w={300} bar={28} />
      <div aria-hidden="true" className="grid gap-3 grid-cols-2 lg:grid-cols-4">{range(4).map(i => <Card key={i} className="px-4 py-3"><Slot h={19} w="45%" bar={12} /><Slot h={25} w="40%" bar={20} /><Slot h={18} w="60%" bar={11} /></Card>)}</div>
      <SkListCard rows={5} />
    </Skeleton>
  );
}

/* ── Schedule ── */

/** Schedule's tab card (Bookable rounds): its heading row and one row per round. */
export function ScheduleBodySkeleton() {
  return (
    <Skeleton label="Loading your schedule">
      <Card aria-hidden="true" className="px-1.5 pt-1.5 pb-2.5">
        <div className="flex items-center justify-between px-3" style={{ height: 61 }}><span className="flex flex-col gap-2"><SkLine w={150} h={16} /><SkLine w={260} h={12} /></span><Box w={28} h={28} /></div>
        {range(2).map(i => (
          <div key={i} className="grid grid-cols-[minmax(0,220px)_minmax(0,1fr)_34px] items-center gap-4 px-3 border-t border-line" style={{ height: 72 }}>
            <span className="flex flex-col gap-2"><SkLine w="70%" h={14} /><SkLine w="45%" h={11} /></span><SkLine h={14} /><Box w={20} h={20} />
          </div>
        ))}
      </Card>
    </Skeleton>
  );
}

/* ── Settings ── */

/** Settings home: the four area cards (72px rows). */
export function SettingsHomeSkeleton() {
  return (
    <Skeleton label="Loading settings">
      <Card aria-hidden="true" className="max-w-[780px] w-full py-1">
        {range(4).map(i => (
          <div key={i} className={`grid grid-cols-[minmax(0,1fr)_20px] gap-3.5 items-center px-4 py-4 min-h-[72px] ${i ? 'border-t border-line' : ''}`}>
            <div className="flex flex-col gap-2"><SkLine w={140} h={15} /><SkLine w="60%" h={12} /></div>
            <SkLine w={10} h={14} />
          </div>
        ))}
      </Card>
    </Skeleton>
  );
}

/** A settings area: the section list beside its groups of rows. */
export function SettingsAreaSkeleton() {
  return (
    <Skeleton label="Loading settings" className="grid gap-4 md:gap-7 md:grid-cols-[190px_minmax(0,780px)] items-start">
      <div aria-hidden="true" className="hidden md:flex flex-col gap-1">{range(6).map(i => <Slot key={i} h={34} w={`${60 + ((i * 19) % 35)}%`} bar={12} />)}</div>
      <div className="flex flex-col gap-4 min-w-0"><SkListCard rows={3} /><SkListCard rows={4} /></div>
    </Skeleton>
  );
}

/* ── Pro shop ── */

/** The register's item tiles. */
export function ShopTilesSkeleton() {
  return (
    <Skeleton label="Loading your shop" className="flex flex-col gap-4">
      <div aria-hidden="true" className="flex items-center gap-2">{range(4).map(i => <Box key={i} w={80} h={32} />)}</div>
      <div aria-hidden="true" className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
        {range(10).map(i => <div key={i} className="flex flex-col gap-2"><SkLine h={92} /><SkLine w="70%" h={12} /><SkLine w="35%" h={12} /></div>)}
      </div>
    </Skeleton>
  );
}

/** Pro shop under its title and tabs, before the register's state is known: the register bar (97px). */
export function ShopBodySkeleton() {
  return (
    <Skeleton label="Loading your shop" className="mt-5">
      <Card aria-hidden="true" className="px-4 py-4 flex items-center gap-4" style={{ height: 97 }}>
        <span className="flex-1 flex flex-col gap-2"><SkLine w={160} h={16} /><SkLine w="45%" h={12} /></span><Box w={150} h={40} />
      </Card>
    </Skeleton>
  );
}

/* ── Team ── */

/** Team: (the tabs and Invite) then each role's card with its people (44px rows). */
export function TeamBodySkeleton({ tabs }: { tabs?: boolean }) {
  const role = (n: number) => (
    <Card className="pt-1 pb-1.5">
      <div className="flex items-center gap-2.5 px-3.5" style={{ height: 37 }}><SkLine w={90} h={14} /><SkLine w={60} h={11} /></div>
      {range(n).map(i => <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 px-3.5 border-t border-line" style={{ height: 44 }}><SkLine w={`${30 + i * 8}%`} h={13} /><SkLine w={90} h={11} /></div>)}
    </Card>
  );
  return (
    <Skeleton label="Loading your team" className="flex flex-col gap-4">
      {tabs && <div aria-hidden="true" className="flex items-center gap-3" style={{ height: 41 }}><SkTabs widths={[70, 71]} /><span className="flex-1" /><Box w={88} h={40} round /></div>}
      <div aria-hidden="true" className="flex flex-col gap-4">{role(1)}{role(1)}{role(3)}</div>
    </Skeleton>
  );
}

/* ── A golfer's record ── */

export function GolferBodySkeleton() {
  return (
    <Skeleton label="Loading the golfer" className="flex flex-col gap-6">
      <div aria-hidden="true"><Slot h={32} w={240} bar={28} /><Slot h={21} w={320} bar={12} className="mt-2.5" /></div>
      <div aria-hidden="true" className="grid gap-3 grid-cols-2 lg:grid-cols-4">{range(4).map(i => <Card key={i} className="px-4 py-3"><Slot h={19} w="45%" bar={12} /><Slot h={25} w="40%" bar={20} /><Slot h={18} w="60%" bar={11} /></Card>)}</div>
      <SkListCard rows={5} />
    </Skeleton>
  );
}

/* ── Support ── */

/** The open chats (inside the real "Open chats" card). */
export function SupportListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <Skeleton label="Loading your chats">
      {range(rows).map(i => (
        <div key={i} aria-hidden="true" className={`grid grid-cols-[10px_minmax(0,1fr)_auto] items-center gap-2.5 px-2.5 py-3 ${i ? 'border-t border-line' : ''}`}>
          <SkLine w={6} h={6} round />
          <div className="flex flex-col gap-1.5"><SkLine w="55%" h={13} /><SkLine w="75%" h={11} /></div>
          <SkLine w={64} h={11} />
        </div>
      ))}
    </Skeleton>
  );
}

/** A chat's messages. */
export function SupportChatSkeleton() {
  return (
    <Skeleton label="Loading this chat" className="flex flex-col gap-3.5 py-1">
      {range(3).map(i => <div key={i} aria-hidden="true" className={`w-[60%] ${i % 2 ? 'self-end' : 'self-start'}`}><SkLine h={i === 1 ? 44 : 64} /></div>)}
    </Skeleton>
  );
}

/** A line of text that hasn't arrived ("As of 9:41 AM"). */
export function SkText({ w = 90, h = 12 }: { w?: number; h?: number }) {
  return <SkLine w={w} h={h} />;
}

/* ── The route's loading state: the page's wrapper, its title and its whole-page silhouette ── */

const MAIN = 'flex-1 md:overflow-y-auto pb-24 md:pb-0';
const H1 = 'font-serif text-[30px] sm:text-[34px] font-semibold leading-none text-ink';

/** The silhouette for whichever dashboard page is opening, inside the layout's shell (the sidebar stays). */
export function DashboardRouteSkeleton() {
  const key = shellPathKey(usePathname());
  if (!key) return null; // sign-in, onboarding and the other pages without the sidebar
  switch (key.page) {
    case 'home': return (
      <main className={MAIN}><div className="op-home px-4 sm:px-6 py-5 flex flex-col gap-4 max-w-[1320px]">
        <Slot h={35} w={293} bar={28} />
        <Slot h={20} w={110} bar={12} className="-mt-2" />
        <HomeBodySkeleton />
      </div></main>
    );
    case 'money': return <main className={MAIN}><div className="px-4 sm:px-6 py-5 flex flex-col gap-4"><div className="flex items-center gap-3" style={{ height: 39 }}><h1 className={`mt-1 mr-auto ${H1}`}>Revenue</h1></div><MoneyBodySkeleton /></div></main>;
    case 'analytics': return (
      <main className={MAIN}><div className="px-4 sm:px-6 py-5 flex flex-col gap-4 min-w-0">
        <div className="flex flex-wrap items-end gap-x-4" style={{ height: 39 }}><h1 className={`mt-1 ${H1}`}>Analytics</h1><Slot h={20} w={95} bar={12} className="mr-auto mb-0.5" /><Box w={70} h={34} /></div>
        <AnalyticsBodySkeleton />
      </div></main>
    );
    case 'members': return <main className={MAIN}><div className="px-4 sm:px-6 py-5 flex flex-col gap-4 max-w-[1320px]"><h1 className="font-serif text-[30px] sm:text-[34px] leading-none text-ink mt-1">Memberships</h1><MembersBodySkeleton /></div></main>;
    case 'events': return <main className="flex-1 md:overflow-y-auto pb-24 md:pb-8"><div className="px-4 sm:px-6 lg:px-8 py-6 max-w-[1320px] flex flex-col gap-4"><EventsBodySkeleton /></div></main>;
    case 'schedules': return (
      <main className={MAIN}><div className="px-4 sm:px-10 py-7 flex flex-col gap-4 min-w-0">
        <h1 className="font-serif text-[34px] leading-none text-ink">Schedule</h1>
        <div aria-hidden="true" className="flex items-center gap-1" style={{ height: 41 }}>{[143, 142, 109, 136, 111].map((w, i) => <div key={i} className="px-4" style={{ width: w }}><SkLine w="100%" h={14} /></div>)}</div>
        <ScheduleBodySkeleton />
      </div></main>
    );
    case 'settings': return <main className={MAIN}><div className="px-4 sm:px-6 py-5 flex flex-col gap-4 min-w-0"><div className="w-full max-w-[780px] flex items-center justify-between"><h1 className={H1}>Settings</h1><Box w={34} h={34} /></div><SettingsHomeSkeleton /></div></main>;
    case 'shop': return (
      <main className="flex-1 md:overflow-y-auto pb-24 md:pb-8"><div className="px-4 sm:px-8 py-6">
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3"><h1 className={H1}>Pro shop</h1><SkTabs widths={[96, 72, 70, 94]} /></div>
        <ShopBodySkeleton />
      </div></main>
    );
    case 'team': return <main className={MAIN}><div className="px-4 sm:px-6 py-5 flex flex-col gap-4 max-w-[860px] w-full min-w-0"><h1 className="font-serif text-[30px] sm:text-[34px] leading-none text-ink mt-1">Team</h1><TeamBodySkeleton tabs /></div></main>;
    case 'golfer': return <main className={MAIN}><div className="px-4 sm:px-10 py-7 flex flex-col gap-6 max-w-4xl"><GolferBodySkeleton /></div></main>;
    case 'support': return (
      <main className="flex-1 px-4 sm:px-8 py-6 pb-24 md:pb-8"><h1 className={H1}>Help</h1>
        <Card className="mt-5 p-4"><div className="flex items-center gap-3 mb-1" style={{ height: 36 }}><h2 className="text-[15px] font-semibold text-ink mr-auto">Open chats</h2><Box w={36} h={36} /></div><SupportListSkeleton /></Card>
      </main>
    );
    default: return (
      <main className={MAIN}>
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 py-6">
          <Slot h={35} w={293} bar={30} className="mb-4" />
          <TeeSheetStatsSkeleton n={5} />
          <TeeSheetCardSkeleton />
        </div>
      </main>
    );
  }
}
