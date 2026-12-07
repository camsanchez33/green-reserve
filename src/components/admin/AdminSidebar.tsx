'use client';
import { SUPPORT_PLUS, MANAGER_PLUS, VIEWER_PLUS, OWNER_ONLY } from '@/lib/admin-roles';
import Link from 'next/link';
import { useEffect, useRef, useState, useCallback } from 'react';
import { usePathname } from 'next/navigation';
import g from '@/app/admin/admin-glass.module.css';
import CommandPalette from '@/components/admin/CommandPalette';
import { useAdminSession } from '@/lib/admin-session-context';
import type { AdminArea } from '@/lib/admin-areas';
import {
  LayoutGrid, MapPin, Inbox, Calendar, Users, DollarSign, Receipt, LineChart, BarChart2,
  MessageSquare, Megaphone, Activity, Settings, UserCheck, Target, ClipboardList, Lock, FileText, LogOut, MoreHorizontal, ChevronRight,
} from 'lucide-react';

// UI-STYLE (Cam 2026-11-26): one monochrome line icon per menu item, the same set and size as the course dashboard's.
const IC = 'w-4 h-4';
const ICONS: Record<AdminNavKey, React.ReactNode> = {
  overview: <LayoutGrid className={IC}/>, courses: <MapPin className={IC}/>, pipeline: <Inbox className={IC}/>,
  bookings: <Calendar className={IC}/>, golfers: <Users className={IC}/>, revenue: <DollarSign className={IC}/>, expenses: <Receipt className={IC}/>,
  finance: <LineChart className={IC}/>, business: <BarChart2 className={IC}/>, support: <MessageSquare className={IC}/>, announcements: <Megaphone className={IC}/>,
  system: <Activity className={IC}/>, profile: <Settings className={IC}/>, employees: <UserCheck className={IC}/>, goals: <Target className={IC}/>,
  audit: <ClipboardList className={IC}/>, security: <Lock className={IC}/>, company: <FileText className={IC}/>,
  problems: <Activity className={IC}/>, groups: <MapPin className={IC}/>, messages: <MessageSquare className={IC}/>,
  agent: <MessageSquare className={IC}/>,
};

// SHELL-SPEED (Cam 2026-11-30): a page change used to mount a fresh rail that asked for the badges again, and with the
// route's loading outline (app/admin/loading.tsx) it mounts twice per tap. One read is shared for a short while; the
// badges are hints, and every page still loads its own data.
const BADGES_KEEP_MS = 20_000;
// Which menu groups are open, per browser (Cam 2026-12-05).
const NAV_OPEN_KEY = 'gr-admin-nav-open';
// Every page mounts its own rail, so the open groups are kept here once read: a page change paints them as they were,
// never closed for a frame. Only the browser ever sets it (storage is read after mount), so the server never shares it.
let navOpen: Record<string, boolean> | null = null;
type Badges = { pendingInquiries?: number; unansweredChats?: number; openProblems?: number } | null;
let badgesRead: { at: number; p: Promise<Badges> } | null = null;
function readBadges(): Promise<Badges> {
  if (badgesRead && (badgesRead.at === 0 || Date.now() - badgesRead.at < BADGES_KEEP_MS)) return badgesRead.p;
  const entry = { at: 0, p: Promise.resolve<Badges>(null) };
  entry.p = fetch('/api/admin/nav-badges')
    .then(r => (r.ok ? r.json() as Promise<Badges> : null))
    .catch(() => null)
    .then(d => { if (d) entry.at = Date.now(); else if (badgesRead === entry) badgesRead = null; return d; });
  badgesRead = entry;
  return entry.p;
}

// Pipeline (Cam 2026-12-05): Inquiries and Onboarding are one list, /admin/inquiries; every inquiry, call and onboarding
// page lights 'pipeline' (the old 'outreach' and 'inquiries' keys are gone).
export type AdminNavKey = 'overview' | 'bookings' | 'problems' | 'goals' | 'pipeline' | 'courses' | 'groups' | 'employees' | 'announcements' | 'messages' | 'profile' | 'revenue' | 'expenses' | 'finance' | 'support' | 'business' | 'golfers' | 'system' | 'company' | 'audit' | 'security' | 'agent';

export default function AdminSidebar({ active: activeProp, pendingInquiries = 0 }: {
  active: AdminNavKey;
  pendingInquiries?: number;
}) {
  // SHELL-SPEED: the item tapped lights at once, before the next page arrives (cleared when the path changes).
  const [tapped, setTapped] = useState<AdminNavKey | null>(null);
  const active = tapped ?? activeProp;
  const tap = (key: AdminNavKey) => (e: React.MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // a new tab stays here
    if (key !== activeProp) setTapped(key);
  };
  // Course support: chats not answered (the course wrote last), not unread messages — a chat read but not answered
  // is still owed a reply.
  const [unanswered, setUnanswered] = useState(0);
  // ADMIN-C: open problems (BRAIN-2a) for the alerts bell.
  const [problems, setProblems] = useState(0);
  // MP-8a: the inquiries badge self-fetches. It used to render only when the
  // Overview passed the prop, so leaving the Overview made pending inquiries
  // vanish from the nav.
  const [pending, setPending] = useState(pendingInquiries);
  useEffect(() => { setPending(pendingInquiries); }, [pendingInquiries]);
  // MP-11a: role comes from the layout's one session read. The rail used to
  // fetch it again, with a 'could not confirm your access level' state for when
  // that second fetch failed. There is no second fetch to fail now.
  const { role, name, areas } = useAdminSession();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);

  // MP-8a: ONE fetch for all three badges (was two, and none for inquiries).
  // A page that passes a live prop (Overview passes pending) keeps its
  // fresher number — the fetch only fills what was 0.
  useEffect(() => {
    if (!SUPPORT_PLUS.includes(role)) return; // would be zeros anyway
    let cancelled = false;
    readBadges()
      .then(d => {
        if (cancelled || !d) return;
        if (pendingInquiries === 0) setPending(Number(d.pendingInquiries) || 0);
        setUnanswered(Number(d.unansweredChats) || 0);
        setProblems(Number(d.openProblems) || 0);
      })
      // The badges are hints, not the work: a failed fetch leaves them at 0 and every page still loads its own data.
      .catch(() => {});
    return () => { cancelled = true; };
  }, [role, pendingInquiries]);

  const openPalette = useCallback(() => window.dispatchEvent(new CustomEvent('open-cmd-palette')), []);

  // MP-2d B4: no try/catch and no res.ok check. If the request rejected, the
  // function threw before router.push and the user stayed on the page with no
  // error — clicking Sign out on a shared machine and reasonably believing it
  // worked. Navigate regardless once we know the outcome; only a thrown request
  // leaves them here, and then they are told.
  async function signOut() {
    if (signingOut) return;
    setSigningOut(true); setSignOutError(false);
    try {
      // MP-2e: fetch does not reject on 5xx, so a proxy 502 fell through to the
      // redirect and the user landed on the login screen with a live session
      // cookie — the strongest possible "you are signed out" signal, while they
      // were not. Only navigate once the server confirms it cleared the cookie.
      const r = await fetch('/api/admin/logout', { method: 'POST' });
      if (!r.ok) { setSignOutError(true); return; }
      // The owner signs back in at the owner's door (OWNER-DOOR-IN-APP), never the employee one that refuses them.
      window.location.assign(role === 'owner' ? '/admin/cam' : '/admin/login');
    } catch {
      setSignOutError(true);
    } finally {
      setSigningOut(false);
    }
  }

  // ADMIN-REDO (Cam 2026-11-11, ADMIN_REDO_SPEC.md "Navigation"), tightened (Cam 2026-12-05, "full cleanup", then
  // "keep every page as its own page"): Workspace stays open; Money, Support and Company are groups whose label
  // opens and closes them, so the menu is no longer a long scroll. Every page keeps its own link. My profile moved to
  // the account menu at the foot. `minRole` + `area` mirror each page's API gate (MP-2c, AW-11); the routes are the control.
  type NavItem = { key: AdminNavKey | null; label: string; href?: string; minRole?: string[]; sub?: boolean; area?: AdminArea };
  type NavGroup = { label: string; items: NavItem[]; fold?: true; icon?: React.ReactNode };

  const allGroups: NavGroup[] = [
    { label: 'Workspace', items: [
      { key: 'overview', label: 'Overview', href: '/admin' },
      // Pipeline (Cam 2026-12-05): one list from first contact to ready to go live — Inquiries and Onboarding merged.
      // /admin/onboarding keeps working (out of the menu, it lights Pipeline). Course groups is parked (Cam 2026-11-18).
      { key: 'pipeline', label: 'Pipeline', href: '/admin/inquiries', minRole: VIEWER_PLUS, area: 'pipeline' },
      { key: 'courses', label: 'Golf courses', href: '/admin/courses', minRole: VIEWER_PLUS, area: 'courses' },
      { key: 'bookings', label: 'Bookings', href: '/admin/bookings', minRole: SUPPORT_PLUS, area: 'money' },
      // Golfers (Cam approved the mockup 2026-11-17; was dropped 2026-11-12): every golfer, their bookings, resends only.
      { key: 'golfers', label: 'Golfers', href: '/admin/golfers', minRole: SUPPORT_PLUS, area: 'golfers' },
    ] },
    { label: 'Money', fold: true, icon: <DollarSign className={IC}/>, items: [
      // Revenue (Cam 2026-11-12, approved): no badge — failed charges and golfer disputes are the course's, not this page's.
      { key: 'revenue', label: 'Revenue', href: '/admin/revenue', minRole: SUPPORT_PLUS, area: 'money' },
      { key: 'expenses', label: 'Expenses', href: '/admin/expenses', minRole: OWNER_ONLY },
      { key: 'finance', label: 'Financial analytics', href: '/admin/finance', minRole: OWNER_ONLY },
    ] },
    { label: 'Support', fold: true, icon: <MessageSquare className={IC}/>, items: [
      // Course support (Cam 2026-11-12, ADMIN_REDO_SPEC "Admin Course support"): every course's support chats. It replaces
      // Messages; the hourly check's problems moved to Overview's Needs attention (/admin/problems redirects there).
      { key: 'support', label: 'Course support', href: '/admin/support', minRole: SUPPORT_PLUS, area: 'messages' },
      { key: 'announcements', label: 'Announcements', href: '/admin/announcements', minRole: SUPPORT_PLUS, area: 'messages' },
    ] },
    { label: 'Company', fold: true, icon: <UserCheck className={IC}/>, items: [
      { key: 'system', label: 'Platform activity', href: '/admin/system', minRole: MANAGER_PLUS, area: 'company' },
      { key: 'business', label: 'Business analytics', href: '/admin/business', minRole: MANAGER_PLUS, area: 'courses' },
      { key: 'employees', label: 'Team', href: '/admin/employees', minRole: MANAGER_PLUS, area: 'company' },
      { key: 'goals', label: 'Goals', href: '/admin/goals', minRole: SUPPORT_PLUS, area: 'company' },
      { key: 'audit', label: 'Audit', href: '/admin/audit', minRole: OWNER_ONLY },
      { key: 'security', label: 'Security', href: '/admin/security', minRole: OWNER_ONLY },
      { key: 'company', label: 'Company docs', href: '/admin/company-documents', minRole: OWNER_ONLY },
      // SUPPORT-AGENT (Cam 2026-12-07): the Console support agent, owner only and read-only (its routes refuse everyone else).
      { key: 'agent', label: 'Support agent', href: '/admin/support-agent', minRole: OWNER_ONLY },
    ] },
  ];
  // My profile is open to every login, so it sits outside the gate tables' pattern (admin-nav-test): the account menu.
  const PROFILE: NavItem = { label: 'My profile', key: 'profile', href: '/admin/profile' };

  // AW-11: the role says how much; the person's areas say where. Both must allow it (the routes check both too).
  const canSee = (minRole?: string[], area?: AdminArea) => (!minRole || minRole.includes(role)) && (!area || areas.includes(area));
  const groups = allGroups.map(grp => ({ ...grp, items: grp.items.filter(i => !i.href || canSee(i.minRole, i.area)) }))
    .filter(grp => grp.items.some(i => i.href));

  const count = (n: number, bad: boolean, title: string) => n > 0 ? (
    <span className={`${g.count} ${bad ? g.countBad : ''}`} title={title}>{n > 99 ? '99+' : n}</span>
  ) : undefined;
  const badges: Partial<Record<AdminNavKey, React.ReactNode>> = {
    problems: count(problems, true, `${problems} open problem${problems === 1 ? '' : 's'}`),
    pipeline: count(pending, false, `${pending} new inquir${pending === 1 ? 'y' : 'ies'}`),
    support: count(unanswered, false, `${unanswered} not answered`),
  };
  // A closed group shows the sum of its pages' counts on its label (Support: chats not answered).
  const groupCount = (grp: NavGroup) => {
    const n = grp.items.reduce((sum, i) => sum + (i.key === 'support' ? unanswered : i.key === 'pipeline' ? pending : 0), 0);
    return count(n, false, `${n} waiting in ${grp.label}`);
  };

  // Open groups, remembered per browser. Storage is read once, after the first mount (the server has none, so the first
  // paint matches it); later rails start from the cache.
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => navOpen ?? {});
  useEffect(() => {
    if (navOpen) return;
    let saved: Record<string, boolean> = {};
    try {
      const v = JSON.parse(window.localStorage.getItem(NAV_OPEN_KEY) || '{}');
      if (v && typeof v === 'object') saved = v as Record<string, boolean>;
    } catch { /* private window or blocked storage: every group starts closed */ }
    navOpen = saved;
    setOpenGroups(saved);
  }, []);
  // The group holding the current page is always open on arrival; closing it lasts until the page changes (`shut`).
  // Every other group opens or closes as the person left it.
  const [shut, setShut] = useState<string | null>(null);
  const holds = (grp: NavGroup) => grp.items.some(i => i.key === active);
  const isOpen = (grp: NavGroup) => !grp.fold || (holds(grp) ? shut !== grp.label : !!openGroups[grp.label]);
  const toggle = (grp: NavGroup) => {
    if (holds(grp)) { setShut(cur => (cur === grp.label ? null : grp.label)); return; }
    setOpenGroups(cur => {
      const next = { ...cur, [grp.label]: !cur[grp.label] };
      navOpen = next;
      try { window.localStorage.setItem(NAV_OPEN_KEY, JSON.stringify(next)); } catch { /* not remembered; still toggles */ }
      return next;
    });
  };
  const [acctOpen, setAcctOpen] = useState(false);
  const acctRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!acctOpen) return;
    const away = (e: MouseEvent) => { if (!acctRef.current?.contains(e.target as Node)) setAcctOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAcctOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [acctOpen]);

  // Phone: the rail slides in from the Menu button and closes on navigation.
  const [railOpen, setRailOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => { setRailOpen(false); setTapped(null); setShut(null); setAcctOpen(false); }, [pathname]);
  useEffect(() => { if (!tapped) return; const t = setTimeout(() => setTapped(null), 10_000); return () => clearTimeout(t); }, [tapped]);


  // Cam 2026-11-11: no Quick actions button and no systems line — broken systems are rows in the Overview's Needs attention.
  const seesProblems = canSee(SUPPORT_PLUS, 'problems');

  return (
    <>
    <CommandPalette/>
    <aside className={`${g.rail} ${railOpen ? g.railOpen : ''}`} aria-label="Admin menu">
      <Link href="/admin" className={g.brand} aria-label="GreenReserve admin overview">
        {/* LOGO-2: the short mark (the golfer, cream on a pine square), never a drawn stand-in. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/mark.svg" alt="" width={34} height={34} className={g.mark} />
        <span><b>GreenReserve</b><small>Headquarters</small></span>
      </Link>

      <nav aria-label="Admin" className={g.nav}>
        {groups.map(grp => {
          const open = isOpen(grp);
          const id = `admin-nav-${grp.label.toLowerCase()}`;
          return (
            <div key={grp.label} className={`${g.grp} ${grp.fold ? g.grpFold : ''}`}>
              {grp.fold ? (
                <button type="button" className={`${g.item} ${g.fold} ${!open && holds(grp) ? g.on : ''}`} aria-expanded={open} aria-controls={id} onClick={() => toggle(grp)}>
                  <span aria-hidden="true" className={g.ic}>{grp.icon}</span><span className={g.lbl}>{grp.label}</span>
                  {!open && groupCount(grp)}
                  <span aria-hidden="true" className={`${g.chev} ${open ? g.chevOpen : ''}`}><ChevronRight className={IC}/></span>
                </button>
              ) : <div className={g.grpLabel}>{grp.label}</div>}
              {open && (
                <div id={id} className={g.grp}>
                  {grp.items.map(item => item.href && item.key ? (
                    // MP-8a: a real link — middle-click opens a tab and the nav works before hydration.
                    <Link key={item.key} href={item.href} aria-current={active === item.key ? 'page' : undefined} onClick={tap(item.key)}
                      className={`${g.item} ${grp.fold ? g.sub : ''} ${active === item.key ? g.on : ''}`}>
                      <span aria-hidden="true" className={g.ic}>{ICONS[item.key]}</span><span className={g.lbl}>{item.label}</span>{badges[item.key]}
                    </Link>
                  ) : (
                    <span key={item.label} className={g.soon} title="This page isn't built yet">{item.label}<em>Soon</em></span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* The account menu (Cam 2026-12-05): who is signed in opens My profile and Sign out. */}
      <div className={g.foot} ref={acctRef}>
        {acctOpen && (
          <div className={g.acctMenu} role="group" aria-label="Your account">
            {PROFILE.href && PROFILE.key && (
              <Link href={PROFILE.href} aria-current={active === PROFILE.key ? 'page' : undefined} onClick={tap(PROFILE.key)} className={`${g.item} ${active === PROFILE.key ? g.on : ''}`}>
                <span aria-hidden="true" className={g.ic}>{ICONS[PROFILE.key]}</span><span className={g.lbl}>{PROFILE.label}</span>
              </Link>
            )}
            <button type="button" onClick={signOut} disabled={signingOut} className={`${g.item} ${g.acctBtn}`}>
              <span aria-hidden="true" className={g.ic}><LogOut className={IC}/></span><span className={g.lbl}>{signingOut ? 'Signing out…' : 'Sign out'}</span>
            </button>
          </div>
        )}
        <button type="button" className={`${g.item} ${g.acct} ${active === 'profile' && !acctOpen ? g.on : ''}`} aria-expanded={acctOpen} aria-haspopup="true" onClick={() => setAcctOpen(o => !o)}>
          <span className={g.lbl}><span className={g.acctName}>{name || 'Signed in'}</span><span className={g.who}>{role}</span></span>
          <span aria-hidden="true" className={`${g.chev} ${acctOpen ? g.chevUp : ''}`}><ChevronRight className={IC}/></span>
        </button>
        {signOutError && (
          <p role="alert" className={g.err}>Sign-out failed — you are still signed in. Check your connection and try again.</p>
        )}
      </div>
    </aside>

    {/* UI-STYLE (Cam 2026-11-26, the mockup's "On a phone"): below 900px a bottom tab bar replaces the ☰ menu —
        Overview, Courses, Bookings and Golfers (each only where this login may open it), and More, which opens the full
        menu above. Same pages, same gates; nothing new. */}
    <nav className={g.tabbar} aria-label="Admin sections">
      {(['overview', 'courses', 'bookings', 'golfers'] as AdminNavKey[]).map(k => {
        const item = groups.flatMap(grp => grp.items).find(i => i.key === k && i.href);
        if (!item?.href) return null;
        return (
          <Link key={k} href={item.href} aria-current={active === k ? 'page' : undefined} className={g.tab} onClick={tap(k)}>
            <span aria-hidden="true" className={g.ic}>{ICONS[k]}</span>{k === 'courses' ? 'Courses' : item.label}
          </Link>
        );
      })}
      <button type="button" className={g.tab} aria-expanded={railOpen} aria-current={!['overview', 'courses', 'bookings', 'golfers'].includes(active) ? 'page' : undefined}
        onClick={() => setRailOpen(o => !o)}>
        <span aria-hidden="true" className={g.ic}><MoreHorizontal className={IC}/></span>More
      </button>
    </nav>

    <div className={g.top}>
      <button type="button" className={`${g.ibtn} ${g.menuBtn}`} aria-label="Menu" aria-expanded={railOpen} onClick={() => setRailOpen(o => !o)}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
      </button>
      {/* Platform activity mockup (Cam 2026-11-15): the search sits beside the bell, 34px tall; click or Ctrl K opens the palette. */}
      <span className={g.status} aria-hidden="true" />
      <button type="button" onClick={openPalette} className={`ui-search ${g.search} ${g.glass}`} aria-label="Search courses, golfers and payments, or ask anything" title="Search (Ctrl K)">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
        <kbd aria-hidden="true">Ctrl K</kbd>
      </button>
      {seesProblems && (
        <Link href="/admin" className={g.ibtn} aria-label={problems > 0 ? `Alerts: ${problems} open` : 'Alerts: none open'}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21a2 2 0 0 0 4 0" /></svg>
          {problems > 0 && <b aria-hidden="true">{problems > 99 ? '99+' : problems}</b>}
        </Link>
      )}
    </div>
    </>
  );
}
