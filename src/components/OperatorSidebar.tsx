'use client';
import { useRouter, usePathname } from 'next/navigation';
import Image from 'next/image';
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Calendar, BarChart2, Clock, Users, Settings, LogOut, XCircle,
  Flag, DollarSign, MessageSquare, ShoppingBag, Home, UserCheck, AlertTriangle, ExternalLink,
} from 'lucide-react';
import { useDashboardAccess, type IdleLimits } from '@/lib/use-dashboard-access';
import AnnouncementBanner from '@/components/AnnouncementBanner';
// CADDIE (Cam 2026-12-07): the corner assistant. It renders the current assistant (BirdieWidget) unchanged until CADDIE_AGENT_ID is set.
import CaddieWidget from '@/components/caddie/CaddieWidget';
import { confirmLeave } from '@/lib/unsaved-guard';
import AgreementNotice from '@/components/dashboard/AgreementNotice';
import { recordTabVisit } from '@/lib/dashboard-visits';
import { Toaster, toast } from '@/components/dashboard/Toast';
import OperatorSearch from '@/components/dashboard/OperatorSearch';
import InstallApp from '@/components/pwa/InstallApp';
import { sharedRead, clearSharedReads } from '@/components/dashboard/shared-reads';
import { ShellContext, useShellRefresh } from '@/components/dashboard/shell-context';
import { shellPathKey } from '@/components/dashboard/shell-paths';
import { Scrim } from '@/components/ui/Scrim';
import { DeviceNameStep } from '@/components/dashboard/DeviceNameStep';
import { CounterOpenGate } from '@/components/dashboard/counter/CounterOpenGate';
import dynamic from 'next/dynamic';
import { Modal } from '@/components/ui/Modal';
// COUNTER-MODE part 4b: the close-out for a cash counter without the Register tab (loaded on use; it imports lockCounter
// from this file, so it is never a static import here).
const RegisterClose = dynamic(() => import('@/components/dashboard/RegisterClose').then(m => m.RegisterClose), { ssr: false });

/** COUNTER-MODE part 3: the Lock button's padlock (the mockup's), the rail icons' size and stroke. */
const LockIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>;

export type OperatorNavKey =
  | 'home' | 'teesheet' | 'analytics' | 'money' | 'events'
  | 'schedule' | 'members' | 'settings' | 'messages' | 'shop' | 'team';

interface CourseIdentity {
  id?: string; name: string; type: string; brandColor: string; establishedYear?: number | null;
  slug?: string; logoUrl?: string;
}
interface MyCourse { id: string; name: string; slug: string; active: boolean; liveStatus: string; }


// Cam 2026-10-19: switching tabs flashed the bar pine for a moment — every page
// mounts its own sidebar, which started on the default colour until the course
// loaded. The last identity is kept for the tab's lifetime (module) and across a
// reload (sessionStorage), and is cleared when the course is switched.
const IDENTITY_KEY = 'gr:op-identity';
let cachedIdentity: CourseIdentity | null = null;
function readIdentity(): CourseIdentity | null {
  if (cachedIdentity) return cachedIdentity;
  try { const raw = sessionStorage.getItem(IDENTITY_KEY); if (raw) cachedIdentity = JSON.parse(raw) as CourseIdentity; } catch { /* storage unavailable */ }
  return cachedIdentity;
}
function saveIdentity(i: CourseIdentity | null) {
  cachedIdentity = i;
  try { if (i) sessionStorage.setItem(IDENTITY_KEY, JSON.stringify(i)); else sessionStorage.removeItem(IDENTITY_KEY); } catch { /* storage unavailable */ }
}

/** Up to two letters for a course with no logo: "Pine Hollow Golf Club" → "PH". */
function initials(name: string): string {
  const words = name.split(/\s+/).filter(w => /^[A-Za-z0-9]/.test(w) && !/^(the|golf|club|course|country|cc|gc|of|and|&)$/i.test(w));
  return (words.slice(0, 2).map(w => w[0]).join('') || name.slice(0, 2)).toUpperCase();
}

// SHELL-SPEED (Cam 2026-11-30): rendered ONCE by the dashboard layout (components/dashboard/DashboardShell), so it
// stays mounted between pages: its reads happen once per page load, not once per tap. `active` comes from the path;
// a page that wants "Course alert" to do something in place registers it with useCourseAlertClick (shell-context).
export default function OperatorSidebar({ active: activeProp, onAlertClick }: {
  active?: OperatorNavKey;
  onAlertClick?: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const shell = useContext(ShellContext);
  const pathActive = shellPathKey(pathname)?.nav ?? 'teesheet';
  // The tab tapped lights at once (Cam's "it feels like you clicked it"), before the next page arrives; it hands
  // back to the path as soon as the path changes, or after a while if the navigation never lands.
  const [tapped, setTapped] = useState<OperatorNavKey | null>(null);
  useEffect(() => { setTapped(null); }, [pathname]);
  useEffect(() => { if (!tapped) return; const t = setTimeout(() => setTapped(null), 10_000); return () => clearTimeout(t); }, [tapped]);
  const active: OperatorNavKey = tapped ?? activeProp ?? pathActive;
  const [unreadMessages, setUnreadMessages] = useState(0);
  // The module cache is empty on a full page load, so the server and the first
  // client render agree (no hydration mismatch); the layout effect then applies
  // the stored colour before the browser paints.
  const [identity, setIdentity] = useState<CourseIdentity>(() => cachedIdentity || { name: '', type: 'public', brandColor: '#173B2A', establishedYear: null });
  useLayoutEffect(() => { if (!cachedIdentity) { const i = readIdentity(); if (i) setIdentity(i); } }, []);
  const [myCourses, setMyCourses] = useState<MyCourse[]>([]);
  const [switchingCourse, setSwitchingCourse] = useState(false);
  // SP-A: what this login may open — per person, set by the course owner.
  const access = useDashboardAccess();
  const isStaff = access.isStaff;
  // COUNTER-MODE part 3: a counter tablet's PIN session. Its rail shows only what that PIN opens (a counter-staff PIN:
  // the counter's own tabs), its foot has Course alert and Lock (never Sign out), and the ribbon names the counter.
  const counter = access.counter;
  // #794: an email login on a paired counter tablet locks after the same idle time (lib/paired-login).
  useCounterIdle(counter ?? access.tabletLogin, counter ? 'unlocked' : 'signedIn');

  // Every dashboard page renders this sidebar with its tab as `active` — the
  // one place we can credit a tab visit for the Getting Started checklist's
  // "look around your dashboard" step without touching every page.
  const visited = activeProp ?? pathActive;
  useEffect(() => { recordTabVisit(visited); }, [visited]);

  // A login without Messages never asks for its count (it was a 403 on every page).
  const seesMessages = access.loaded && access.can('messages.use');
  // SHELL-SPEED: the sidebar no longer remounts on every tap, so the two things a page changes are read again when
  // you leave that page: the unread count after Support, the course's name, colour and logo after Settings.
  // (Review fix) Since it stays mounted, it re-reads on the shell's refresh signal (DashboardShell): everything when
  // the window comes back or a minute has passed, plus the unread count after Support and the course's name, colour
  // and logo after Settings. Re-reads are fresh, never an answer from before. A course switched in another tab shows.
  const [unreadTick, setUnreadTick] = useState(0);
  const [courseTick, setCourseTick] = useState(0);
  useShellRefresh(({ all, left }) => {
    if (all || left?.startsWith('/dashboard/support')) setUnreadTick(n => n + 1);
    if (all || left?.startsWith('/dashboard/settings')) setCourseTick(n => n + 1);
  });
  useEffect(() => {
    if (!seesMessages) return;
    let live = true;
    fetch('/api/operator/messages?unreadCount=1', { cache: 'no-store' })
      .then(r => r.ok ? r.json() : { count: 0 })
      .then(d => { if (live) setUnreadMessages(d.count ?? 0); })
      .catch(() => {});
    return () => { live = false; };
  }, [seesMessages, unreadTick]);
  useEffect(() => {
    let live = true;
    // The first read is shared with the page reading the same course at the same moment (the tee sheet, Revenue).
    sharedRead<{ id: string; name?: string; type?: string; brandColor?: string; establishedYear?: number | null; slug?: string; logoUrl?: string }>('/api/operator/courses', { fresh: courseTick > 0 })
      .then(({ data: c }) => {
        if (!live || !c) return;
        const next = { id: c.id, name: c.name || '', type: c.type || 'public', brandColor: c.brandColor || '#173B2A', establishedYear: c.establishedYear ?? null, slug: c.slug || '', logoUrl: c.logoUrl || '' };
        saveIdentity(next); setIdentity(next);
      });
    // Only ever returns >1 row for multi-course operators — staff and
    // single-course operators get back a one-item (or empty) list and the
    // switcher stays hidden, same as today.
    sharedRead<{ courses?: MyCourse[] }>('/api/operator/my-courses', { fresh: courseTick > 0 })
      .then(({ data: d }) => { if (live && d?.courses) setMyCourses(d.courses); });
    return () => { live = false; };
  }, [courseTick]);

  // DEVICE-NAMES (Cam 2026-12-07): this computer's or tablet's name, after the course name in the ribbon, and the
  // one-time "Name this device" step on its first sign-in. Read once per page load (switching course reloads the page,
  // and a device is one course's). A failed read shows nothing and asks nothing: the name never blocks the dashboard.
  const [device, setDevice] = useState<{ name: string; needsName: boolean; suggestion: string; counter: boolean } | null>(null);
  const [renamingDevice, setRenamingDevice] = useState(false);
  useEffect(() => {
    let live = true;
    fetch('/api/operator/devices/current', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!live || !d || typeof d.name !== 'string') return;
        setDevice({ name: d.name, needsName: d.needsName === true, suggestion: typeof d.suggestion === 'string' ? d.suggestion : '', counter: d.counter === true });
      })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  const deviceDone = (n: string) => { setRenamingDevice(false); setDevice(d => (d ? { ...d, name: n || d.name, needsName: false } : d)); };
  // A counter tablet's name is its counter's (set where it was paired), so it is not renamed from here.
  // It fills the ribbon's device slot, span.op-band-device (#677; globals.css styles it, small and muted, and hides it empty).
  const deviceLabel = counter ? counter.name : device?.name ? (
    device.counter ? device.name : (
      <button type="button" onClick={() => setRenamingDevice(true)} title="Rename this device" className="max-w-full truncate hover:underline underline-offset-[3px]">{device.name}</button>
    )
  ) : null;

  async function switchCourse(courseId: string) {
    if (switchingCourse || courseId === identity.id) return;
    setSwitchingCourse(true);
    try {
      const r = await fetch('/api/operator/active-course', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ courseId }),
      });
      // SD-10: this reloaded whether or not the switch happened — you landed
      // back on the same course with no explanation.
      if (!r.ok) { const d = await r.json().catch(() => ({})); toast(d.error || 'Could not switch course.'); setSwitchingCourse(false); return; }
      saveIdentity(null); // the next course has its own colour
      clearSharedReads(); // nothing read for this course is shown for the next
      window.location.href = '/dashboard';
    } catch {
      toast('Network error — could not switch course.'); setSwitchingCourse(false);
    }
  }

  async function lock() { await lockCounter('button'); }

  async function logout() {
    try {
      const r = await fetch('/api/auth/logout', { method: 'POST' });
      if (!r.ok) { toast('Sign-out did not go through — try again.'); return; }
      saveIdentity(null);
      clearSharedReads();
      window.location.assign('/dashboard/login');
    } catch { toast('Network error — you are still signed in.'); }
  }

  const { brandColor, name, type, establishedYear, slug } = identity;
  const moneyOnlyCancellations = isStaff && !access.can('money.payments') && !access.can('money.payouts');
  const typeLabel = type === 'semi-private' ? 'Semi-private' : type === 'municipal' ? 'Municipal' : type === 'resort' ? 'Resort' : 'Public course';
  const meta = [establishedYear ? `Est. ${establishedYear}` : null, typeLabel].filter(Boolean).join(' · ');

  const navItems: { key: OperatorNavKey; label: string; href: string; icon: React.ReactNode; soon?: boolean }[] = [
    // DASH-C (Cam 2026-10-22): Home — today at a glance — comes first.
    { key: 'home',          label: 'Home',         href: '/dashboard/home',          icon: <Home className="w-4 h-4"/> },
    { key: 'teesheet',      label: 'Tee sheet',    href: '/dashboard',               icon: <Calendar className="w-4 h-4"/> },
    { key: 'analytics',     label: 'Analytics',    href: '/dashboard/analytics', icon: <BarChart2 className="w-4 h-4"/> },
    // W2-9 (Cam 2026-10-22): the Tournaments and Outings placeholders became one Events tab.
    { key: 'events',        label: 'Events',       href: '/dashboard/events',        icon: <Flag className="w-4 h-4"/> },
    { key: 'schedule',      label: 'Schedule',     href: '/dashboard/schedules',     icon: <Clock className="w-4 h-4"/> },
    { key: 'members',       label: 'Memberships',  href: '/dashboard/members',       icon: <Users className="w-4 h-4"/> },
    // SD-8: Payments + Cancellations + Payouts are one page. A login that can
    // only see cancellations gets the item named for what it shows.
    { key: 'money',         label: moneyOnlyCancellations ? 'Cancellations' : 'Revenue',
      href: moneyOnlyCancellations ? '/dashboard/money?tab=cancellations' : '/dashboard/money',
      icon: moneyOnlyCancellations ? <XCircle className="w-4 h-4"/> : <DollarSign className="w-4 h-4"/> },
    // POS-2 (Cam 2026-10-19): ring up walk-up sales — cash or a pay link.
    { key: 'shop',          label: 'Pro shop',     href: '/dashboard/shop',          icon: <ShoppingBag className="w-4 h-4"/> },
    { key: 'settings',      label: 'Settings',     href: '/dashboard/settings',      icon: <Settings className="w-4 h-4"/> },
    // TEAM-1 (Cam 2026-11-17): staff and roles, the owner's alone — its own page. NAV-TRIM (Cam 2026-12-05): under Course, after Settings.
    { key: 'team',          label: 'Team',         href: '/dashboard/team',          icon: <UserCheck className="w-4 h-4"/> },
    // SUPPORT-1 (Cam 2026-11-12) / NAV-TRIM (Cam 2026-12-05): Support (/dashboard/support) is "Help", pinned at the foot of
    // the rail with its unread count (not in a group); on a phone, last under More.
    { key: 'messages',      label: 'Help',         href: '/dashboard/support',       icon: <MessageSquare className="w-4 h-4"/> },
  ];

  // SP-A: each item shows when the login may open it (owners: always). The
  // routes refuse the rest; this keeps doors that would 403 off the rail.
  // A counter-staff PIN also sees only its counter's tabs (a manager's or the owner's PIN: everything it may open).
  const visible = (k: OperatorNavKey) => (counter?.pin === 'staff' && !counter.tabs.includes(k) ? false : !isStaff || ({
    home: access.can('sheet.view'),
    teesheet: true,
    analytics: access.can('analytics.view'),
    events: access.can('events.manage'),
    schedule: access.can('schedule.view'),
    members: access.can('members.view'),
    money: access.can('money.cancellations') || access.can('money.payments') || access.can('money.payouts'),
    messages: access.can('messages.use'),
    shop: access.can('shop.sell'),
    settings: access.can('settings.edit'),
    team: false, // who works here is never a staff decision
  } as Record<string, boolean>)[k] !== false);

  // SD-2: what fits in a thumb row. Revamp 3 dead end 26 (Cam 2026-10-29): everything
  // else — Home, Members, Events, Analytics, Settings — is one tap away under More,
  // so no page is out of reach on a phone.
  const mobileKeys: OperatorNavKey[] = (['teesheet', 'shop', 'money'] as OperatorNavKey[]).filter(visible);
  const mobileItems = navItems.filter(n => mobileKeys.includes(n.key) && !n.soon);
  const moreItems = navItems.filter(n => !mobileKeys.includes(n.key) && !n.soon && visible(n.key));
  const [moreOpen, setMoreOpen] = useState(false);
  // Part 4b (final review 2026-12-08): a cash counter whose PIN closes out its drawer but has no Register tab (a tee-sheet
  // or members desk) closes out from the rail's foot.
  const [closeOut, setCloseOut] = useState(false);
  const railCloseOut = !!counter && counter.takesCash && access.takesCash && access.can('shop.close') && !visible('shop'); // CASH-OFF-WORDS: no drawer to close when the course doesn't take cash
  useEffect(() => { setMoreOpen(false); }, [pathname]);

  // A tap: ask the unsaved-changes guard first, then light the tab and go.
  function go(key: OperatorNavKey, href: string) {
    if (!confirmLeave()) return;
    if (key !== (activeProp ?? pathActive)) setTapped(key);
    router.push(href);
  }
  // SHELL-SPEED: the pages' code is fetched while the browser is idle after the first load, so a tap only waits for
  // the page's own data. (Production only; Next skips prefetching in dev.)
  const prefetchKey = navItems.filter(n => !n.soon && visible(n.key)).map(n => n.href).join(' ');
  useEffect(() => {
    if (!access.loaded) return;
    const hrefs = prefetchKey.split(' ').filter(Boolean);
    const run = () => { for (const h of hrefs) { try { router.prefetch(h); } catch { /* a hint only */ } } };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    const t = setTimeout(() => { if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 3000 }); else run(); }, 1200);
    return () => clearTimeout(t);
  }, [access.loaded, prefetchKey, router]);
  // DASH-D (Cam 2026-11-01, "grouped"): the day's work first, then the business, then the course.
  // NAV-TRIM (Cam 2026-12-05): Team moves next to Settings under Course; Help (Support) is pinned at the foot.
  const railGroups: { label: string; keys: OperatorNavKey[] }[] = [
    { label: 'Today', keys: ['home', 'teesheet', 'shop'] },
    { label: 'Business', keys: ['money', 'members', 'events', 'schedule', 'analytics'] },
    { label: 'Course', keys: ['settings', 'team'] },
  ];
  const PINNED: OperatorNavKey[] = ['messages'];
  const help = navItems.find(n => n.key === 'messages' && visible(n.key));
  // A tab no group names still shows (in Business) — a new tab is never dropped from the rail. Pinned tabs sit at the foot.
  const grouped = new Set([...railGroups.flatMap(g => g.keys), ...PINNED]);
  railGroups[1].keys.push(...navItems.map(n => n.key).filter(k => !grouped.has(k)));

  // Cam 2026-12-07: the full course name shows in the ribbon. The name stays fixed at the left edge (above the rail);
  // its measured width is handed to the band as --op-name-w so the search box starts after it (globals.css .op-band).
  const bandId = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = bandId.current; const band = el?.parentElement;
    if (!el || !band || typeof ResizeObserver === 'undefined') return;
    const set = () => band.style.setProperty('--op-name-w', el.offsetWidth + 'px');
    set();
    const ro = new ResizeObserver(set); ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <>
    <AnnouncementBanner />
    {/* BIRDIE_AI_SPEC B1: renders nothing until /api/birdie/chat says it is on. */}
    <CaddieWidget />
    <AgreementNotice />
    <Toaster />
    {device?.needsName && <DeviceNameStep suggestion={device.suggestion} onDone={deviceDone} />}
    {/* COUNTER-MODE part 4a: a cash counter's first PIN of the day opens the register before anything else. */}
    {counter && <CounterOpenGate counter={counter} canOpen={access.can('shop.open')} onLock={lock} />}
    {renamingDevice && device?.name && <DeviceNameStep suggestion={device.suggestion} current={device.name} onDone={deviceDone} />}
    {/* UI-STYLE (Cam 2026-11-26): no search in the sidebar. On a computer the golfer search sits in a header band at the top
        of EVERY dashboard page, in the sidebar's own colour (globals.css .op-band). It is in the page's flow above <main>, so
        it stays put while the page scrolls. On a phone the search stays in the More menu. */}
    <div className="op-band hidden md:flex shrink-0 items-center px-6 print:hidden">
      {/* UI-KIT-4 (Cam 2026-11-26, the v4 ribbon): the course's logo and name sit on the left of the 48px ribbon. */}
      <div className="op-band-id" title={meta} ref={bandId}>
        {identity.logoUrl ? (
          <Image src={identity.logoUrl} unoptimized alt="" width={24} height={24} className="w-6 h-6 rounded-md object-contain shrink-0" />
        ) : (
          <span aria-hidden="true" className="w-6 h-6 rounded-md shrink-0 flex items-center justify-center text-white text-[10px] font-bold" style={{ backgroundColor: brandColor }}>{initials(name)}</span>
        )}
        <span>{name || 'Your course'}</span>
      </div>
      <span className="op-band-device">{deviceLabel}</span>
      <div className="w-[min(420px,100%)]"><OperatorSearch /></div>
    </div>

    {/* SD-2: below md the 224px rail is gone. A slim strip carries identity,
        the course switcher and sign-out; the tabs live in a bottom bar. */}
    <header className="md:hidden bg-white border-b border-line px-4 py-2.5 flex items-center gap-3">
      <div className="flex-1 min-w-0">
        <div className="font-serif text-[14px] text-ink leading-snug truncate">{name || 'GreenReserve'}</div>
        {name && <div className="text-[11.5px] text-ink-muted truncate">{meta}</div>}
        {counter ? <div className="max-w-full truncate text-[11.5px] text-ink-muted">{counter.name}</div> : device?.name && !device.counter && (
          <button type="button" onClick={() => setRenamingDevice(true)} className="block max-w-full truncate text-[11.5px] text-ink-muted">{device.name}</button>
        )}
        <div className="flex items-center gap-1.5 text-[11.5px] text-ink-muted mt-1 whitespace-nowrap">Powered by <span role="img" aria-label="GreenReserve" className="gr-wm" /></div>
      </div>
      {myCourses.length > 1 && (
        <select
          value={identity.id || ''}
          onChange={e => switchCourse(e.target.value)}
          disabled={switchingCourse}
          aria-label="Switch course"
          className="max-w-[40%] bg-paper border border-line rounded-md px-2 py-2 text-[12px] text-ink-soft disabled:opacity-50"
        >
          {myCourses.map(c => (
            <option key={c.id} value={c.id}>{c.name}{c.active && c.liveStatus === 'live' ? '' : ' (draft)'}</option>
          ))}
        </select>
      )}
      {counter ? (
        <button onClick={lock} aria-label="Lock" className="shrink-0 w-11 h-11 -mr-2 flex items-center justify-center rounded-md text-ink-soft hover:text-ink transition-colors">
          <LockIcon />
        </button>
      ) : (
        <button onClick={logout} aria-label="Sign out" className="shrink-0 w-11 h-11 -mr-2 flex items-center justify-center rounded-md text-ink-soft hover:text-bad transition-colors">
          <LogOut className="w-4 h-4"/>
        </button>
      )}
    </header>

    <nav aria-label="Dashboard" className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-line flex pb-[env(safe-area-inset-bottom)]">
      {mobileItems.map(item => {
        const isActive = active === item.key;
        return (
          <button
            key={item.key}
            onClick={() => go(item.key, item.href)}
            onPointerDown={() => router.prefetch(item.href)}
            className={'flex-1 min-h-[56px] flex flex-col items-center justify-center gap-1 text-[10.5px] transition-colors relative ' + (isActive ? 'text-ink font-semibold' : 'text-ink-muted font-medium')}
            aria-current={isActive ? 'page' : undefined}
          >
            {isActive && <span aria-hidden="true" className="absolute top-0 inset-x-[30%] h-[2px] rounded-full" style={{ backgroundColor: brandColor }} />}
            {item.icon}
            <span className="leading-none">{item.label}</span>
          </button>
        );
      })}
      {/* Always there on a phone: it carries the golfer search even when every tab fits the bar. */}
      {(
        <button onClick={() => setMoreOpen(o => !o)} aria-expanded={moreOpen} aria-controls="op-more"
          className={'relative flex-1 min-h-[56px] flex flex-col items-center justify-center gap-1 text-[10.5px] ' + (moreItems.some(i => i.key === active) ? 'text-ink font-semibold' : 'text-ink-muted font-medium')}>
          <span aria-hidden="true" className="h-4 leading-4 text-[15px] tracking-[0.1em]">•••</span>
          <span className="leading-none">More</span>
          {/* Help's (Support's) unread count rides on More, where Help lives on a phone. */}
          {unreadMessages > 0 && moreItems.some(i => i.key === 'messages') && (
            <span className="absolute top-1.5 right-[calc(50%-18px)] w-2 h-2 rounded-full bg-ok" aria-label={`${unreadMessages} unread on Help`} />
          )}
        </button>
      )}
    </nav>
    {/* FOCUS-1: the phone's More sheet dims the page under it; a tap on the dim closes it, and the tab bar (z-30) stays
        above the scrim, so More still closes it too. */}
    {moreOpen && <Scrim z={29} className="md:hidden" onDismiss={() => setMoreOpen(false)} />}
    {moreOpen && (
      <div id="op-more" className="md:hidden fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom))] z-30 bg-white border-t border-line shadow-card">
        {/* Members audit 22: golfer search on a phone or tablet too (it lived only in the desktop rail);
            here rather than in the top strip, so the tee sheet doesn't start further down. */}
        <div className="px-4 py-3 border-b border-line-soft"><OperatorSearch dropUp onPicked={() => setMoreOpen(false)} /></div>
        {moreItems.map(item => (
          <button key={item.key} onClick={() => { setMoreOpen(false); go(item.key, item.href); }} onPointerDown={() => router.prefetch(item.href)}
            aria-current={active === item.key ? 'page' : undefined}
            className={'w-full flex items-center justify-between gap-3 text-left px-5 py-3.5 text-[14px] border-b border-line-soft text-ink ' + (active === item.key ? 'font-semibold' : '')}>
            <span>{item.label}</span>
            {item.key === 'messages' && unreadMessages > 0 && (
              <span className="text-[12px] font-semibold text-warn tabular-nums" aria-label={`${unreadMessages} unread`}>{unreadMessages > 99 ? '99+' : unreadMessages}</span>
            )}
          </button>
        ))}
        {/* PWA install (Cam 2026-11-24): shown only when this browser can install. */}
        <InstallApp buttonClassName="w-full text-left px-5 py-3.5 text-[14px] border-b border-line-soft text-ink" textClassName="px-5 py-3 text-[13px] text-ink-muted border-b border-line-soft" />
      </div>
    )}

    {/* DASH-C (Cam 2026-10-22, "very nice" on the course dashboard mockups,
        replacing CLUB-3's colour bar): on desktop a white 232px menu down the
        left, like the admin's ADMIN-C rail — the course's logo and name on top,
        the tabs, then the course switcher, Course alert, the booking page and
        sign-out at the foot. The course's colour marks the active tab. Pages
        keep their own wrappers; .op-look in globals.css makes room for the
        rail. Below md the strip and bottom bar above are unchanged. */}
    <aside className="op-rail hidden md:flex fixed inset-y-0 left-0 z-30 w-[var(--op-rail-w)] flex-col gap-4 bg-rail border-r border-rail-line px-3 pt-3 pb-4 overflow-y-auto">
      {/* UI-STYLE (Cam 2026-11-26): small group labels, even spacing, one monochrome line icon per item (all 16px), and the
          current page marked by a lighter fill, a left bar and bold text (globals.css .op-rail .op-tab). */}
      <nav aria-label="Dashboard" className="flex flex-col gap-[18px] text-[14px]">
        {railGroups.map(g => {
          const items = navItems.filter(n => !n.soon && visible(n.key) && g.keys.includes(n.key)).sort((x, y) => g.keys.indexOf(x.key) - g.keys.indexOf(y.key));
          if (!items.length) return null;
          return (
            <div key={g.label || 'end'} className="flex flex-col gap-px">
              {g.label && <div className="px-2.5 pb-1.5 text-[11.5px] font-semibold text-ink-muted">{g.label}</div>}
              {items.map(item => {
                const isActive = active === item.key;
                return (
                  <button
                    key={item.key}
                    onClick={() => go(item.key, item.href)}
                    onPointerEnter={() => router.prefetch(item.href)}
                    aria-current={isActive ? 'page' : undefined}
                    className={'op-tab flex items-center gap-2.5 text-left px-2.5 py-[7px] min-h-[40px] rounded-lg ' + (isActive ? 'text-ink font-semibold' : 'text-ink-soft font-medium')}
                  >
                    <span aria-hidden="true" className="op-ic shrink-0 flex">{item.icon}</span>
                    <span className="flex-1">{item.label}</span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </nav>
      <div className="mt-auto flex flex-col gap-px border-t border-rail-line pt-3 text-[13.5px]">
        {myCourses.length > 1 && (
          <select
            value={identity.id || ''}
            onChange={e => switchCourse(e.target.value)}
            disabled={switchingCourse}
            aria-label="Switch course"
            className="mb-2 w-full bg-paper border border-line rounded-md px-2 py-1.5 text-[12.5px] text-ink-soft disabled:opacity-50"
          >
            {myCourses.map(c => (
              <option key={c.id} value={c.id}>{c.name}{c.active && c.liveStatus === 'live' ? '' : ' (draft)'}</option>
            ))}
          </select>
        )}
        {/* NAV-TRIM (Cam 2026-12-05): Help is Support (/dashboard/support), pinned at the foot with its unread count, under the
            course switcher so Help, Course alert, the booking page and Sign out read as one block. Its own nav landmark, so
            aria-current="page" on it still means the current page in a navigation. */}
        {help && (
          <nav aria-label="Help" className="flex flex-col">
            <button onClick={() => go(help.key, help.href)} onPointerEnter={() => router.prefetch(help.href)} aria-current={active === help.key ? 'page' : undefined}
              className={'op-tab flex items-center gap-2.5 text-left px-2.5 py-[7px] min-h-[40px] rounded-lg ' + (active === help.key ? 'text-ink font-semibold' : 'text-ink-soft font-medium')}>
              <span aria-hidden="true" className="op-ic shrink-0 flex">{help.icon}</span>
              <span className="flex-1">{help.label}</span>
              {unreadMessages > 0 && (
                <span className="text-[12px] font-semibold text-warn tabular-nums" aria-label={`${unreadMessages} unread`}>{unreadMessages > 99 ? '99+' : unreadMessages}</span>
              )}
            </button>
          </nav>
        )}
        {/* SD-8b: Settings passes no onAlertClick, so this navigates (guarded). */}
        {visible('teesheet') && access.can('sheet.course_alert') && <button onClick={() => { const inPlace = onAlertClick ?? shell?.alert.current; if (inPlace) { inPlace(); return; } go('teesheet', '/dashboard'); }}
          className="op-tab flex items-center gap-2.5 text-left px-2.5 py-[7px] min-h-[40px] rounded-lg text-ink-soft font-medium"><span aria-hidden="true" className="op-ic shrink-0 flex"><AlertTriangle className="w-4 h-4"/></span>Course alert</button>}
        {slug && !counter && (
          <a href={'/courses/' + slug} target="_blank" rel="noopener" className="op-tab flex items-center gap-2.5 px-2.5 py-[7px] min-h-[40px] rounded-lg text-ink-soft font-medium"><span aria-hidden="true" className="op-ic shrink-0 flex"><ExternalLink className="w-4 h-4"/></span>Your booking page<span className="sr-only"> (opens in a new tab)</span></a>
        )}
        {railCloseOut && (
          <button onClick={() => setCloseOut(true)} className="op-tab flex items-center gap-2.5 text-left px-2.5 py-[7px] min-h-[40px] rounded-lg text-ink-soft font-medium"><span aria-hidden="true" className="op-ic shrink-0 flex"><ShoppingBag className="w-4 h-4"/></span>Close out</button>
        )}
        {closeOut && <Modal title="Close out the register" onClose={() => setCloseOut(false)} size="lg"><RegisterClose page /></Modal>}
        {counter ? (
          <button onClick={lock} className="op-tab flex items-center gap-2.5 text-left px-2.5 py-[7px] min-h-[40px] rounded-lg text-ink-soft font-medium"><span aria-hidden="true" className="op-ic shrink-0 flex"><LockIcon /></span>Lock</button>
        ) : (
          <>
            <button onClick={logout} className="op-tab flex items-center gap-2.5 text-left px-2.5 py-[7px] min-h-[40px] rounded-lg text-ink-soft font-medium"><span aria-hidden="true" className="op-ic shrink-0 flex"><LogOut className="w-4 h-4"/></span>Sign out</button>
            <InstallApp buttonClassName="op-tab flex items-center gap-2.5 text-left px-2.5 py-[7px] min-h-[40px] rounded-lg text-ink-soft font-medium" textClassName="px-2.5 py-2 text-[12px] leading-snug text-ink-muted" />
          </>
        )}
        {/* LOGO-2 (Cam 2026-10-20): "Powered by" and the GreenReserve lockup stay with the course's name. */}
        {/* CHARCOAL-1 (Cam 2026-11-12, the approved Home): "Powered by GreenReserve", GreenReserve in our green. */}
        <span className="flex items-center gap-1.5 px-2.5 pt-2 text-[12px] text-ink-muted whitespace-nowrap">Powered by <span role="img" aria-label="GreenReserve" className="gr-wm" /></span>
      </div>
    </aside>
    </>
  );
}

/**
 * COUNTER-MODE part 3: Lock (the button, or the idle timer). The server ends the session (lib/counter-session) and
 * clears its cookie; whatever the answer, this tablet goes back to its PIN pad, which locks again on arrival if this
 * request never got through. Nothing read for the person who just locked is kept.
 */
// Part 4a: 'closed' is "Lock this counter" after Close for the day; the pad then says "Closed for today".
export async function lockCounter(reason: 'button' | 'idle' | 'closed') {
  try { await fetch('/api/counter/lock', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) }); } catch { /* the PIN pad locks again */ }
  saveIdentity(null);
  clearSharedReads();
  window.location.assign(reason === 'closed' ? '/dashboard/counter?closed=1' : '/dashboard/counter');
}

/**
 * COUNTER-MODE part 3 (Cam: "the tablet locks after 7 minutes idle"): while a counter session is open, a touch, a key
 * or a scroll counts as use; the page tells the server at most every `activityEveryMs` (the only thing that moves the
 * server's own idle limit), and locks itself after `idleMs` without use. Every 30 seconds it also asks whether the
 * session still stands (removed device, PIN reset, a newer PIN on this tablet) and goes to the PIN pad if not.
 * #794: the same for an email login on a paired counter tablet (`live` 'signedIn': the pad's answer for that login);
 * its idle lock ends the login (POST /api/counter/lock) and lands on the PIN pad.
 */
function useCounterIdle(limits: IdleLimits | null, live: 'unlocked' | 'signedIn') {
  const idleMs = limits?.idleMs ?? 0;
  const everyMs = limits?.activityEveryMs ?? 0;
  useEffect(() => {
    if (!idleMs) return;
    let last = Date.now();
    let lastPing = 0;
    let gone = false;
    const toPad = () => { if (gone) return; gone = true; saveIdentity(null); clearSharedReads(); window.location.assign('/dashboard/counter'); };
    const ping = () => {
      lastPing = Date.now();
      fetch('/api/counter/activity', { method: 'POST' }).then(r => { if (r.status === 401) toPad(); }).catch(() => {});
    };
    const used = () => { last = Date.now(); if (last - lastPing >= everyMs) ping(); };
    // Only real input renews the session: a page opening is NOT use (final review 2026-12-08: an automatic reload,
    // which a page or the browser can do on its own, renewed it and kept an untouched tablet unlocked up to 12 hours).
    // A reload after the server's idle limit leaves this page on a dead session; the 30-second check below, or the
    // first touch (its ping gets 401), takes it to the PIN pad. Programmatic scrolling fires no wheel or touch event.
    const kinds = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    for (const k of kinds) window.addEventListener(k, used, { passive: true, capture: true });
    const idle = setInterval(() => { if (!gone && Date.now() - last >= idleMs) { gone = true; lockCounter('idle'); } }, 5_000);
    const check = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      fetch('/api/counter/pad', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).then(d => { if (d && d[live] !== true) toPad(); }).catch(() => {});
    }, 30_000);
    return () => { for (const k of kinds) window.removeEventListener(k, used, { capture: true }); clearInterval(idle); clearInterval(check); };
  }, [idleMs, everyMs, live]);
}
