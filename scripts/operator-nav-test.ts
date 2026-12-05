// The operator dashboard's desktop menu (DASH-C, Cam 2026-10-22 — replaced
// CLUB-3's colour bar) must show every tab and never push a page sideways:
// a fixed white rail down the left, the pages making room for it, and every
// full-width fixed bar starting after it. Reads the sources.
// Run: npx tsx scripts/operator-nav-test.ts
import { readFileSync } from 'fs';

const src = readFileSync('src/components/OperatorSidebar.tsx', 'utf8');
const css = readFileSync('src/app/globals.css', 'utf8');
const layout = readFileSync('src/app/dashboard/layout.tsx', 'utf8');
const schedules = readFileSync('src/components/dashboard/schedule/ScheduleEditor.tsx', 'utf8');
let failed = 0;
const check = (label: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) failed++; };

const railStart = src.indexOf('<aside className="op-rail');
const rail = railStart >= 0 ? src.slice(railStart, src.indexOf('</aside>', railStart)) : '';
check('the desktop menu is a rail down the left', /hidden md:flex fixed inset-y-0 left-0/.test(rail) && /w-\[var\(--op-rail-w\)\]/.test(rail));
// DASH-D: the rail is grouped (Today / Business / Settings), still drawn from the one navItems list,
// and a tab no group names falls into Business — never dropped.
check('the rail lists every visible tab (one list, grouped, none dropped)', /navItems\.filter\(n => !n\.soon && visible\(n\.key\) && g\.keys\.includes\(n\.key\)\)/.test(rail) && src.includes("railGroups[1].keys.push(...navItems.map(n => n.key).filter(k => !grouped.has(k)));"));
check('a tall menu scrolls inside the rail, never sideways', /overflow-y-auto/.test(rail) && !/overflow-x-auto/.test(rail));
check('the rail keeps the course switcher, Course alert, the booking page and sign-out',
  /aria-label="Switch course"/.test(rail) && /Course alert/.test(rail) && /\/courses\/' \+ slug/.test(rail) && /onClick=\{logout\}/.test(rail));
// UI-STYLE (Cam 2026-11-26, approved; replaces TYPE-3's no-icon rail): one monochrome line icon per item, hidden from screen readers.
check('one line icon per menu item, hidden from screen readers (UI-STYLE)', /<span aria-hidden="true" className="op-ic shrink-0 flex">\{item\.icon\}<\/span>/.test(rail));
check('pages make room for the rail only where it renders', /\.op-look:has\(\.op-rail\)\s*\{\s*padding-left:\s*var\(--op-rail-w\)/.test(css) && /min-width:\s*768px/.test(css));
check('the dashboard layout wraps pages in .op-look', /op-look/.test(layout));
// SCHEDULE-3: the save bar is a slim pill inside the page (sticky, never fixed), above the phone tab bar.
check('the Schedule save pill sits in the page, after the rail, above the phone tab bar', /sticky bottom-20 md:bottom-3\.5/.test(schedules) && !/fixed bottom-16/.test(schedules));
check('below md the bottom tab bar is unchanged', /md:hidden fixed bottom-0 inset-x-0 z-30/.test(src));
// NAV-TRIM (Cam 2026-12-05): three groups; Team sits after Settings under Course (its own page, its own link);
// Support is "Help", pinned at the rail's foot with its unread count, never in a group; on a phone it stays under More.
check('Business is Revenue, Memberships, Events, Schedule, Analytics', src.includes("{ label: 'Business', keys: ['money', 'members', 'events', 'schedule', 'analytics'] },"));
check('Course is Settings then Team, and Team keeps /dashboard/team', src.includes("{ label: 'Course', keys: ['settings', 'team'] },") && src.includes("{ key: 'team',          label: 'Team',         href: '/dashboard/team',"));
check('Help links /dashboard/support and is pinned, not grouped', src.includes("{ key: 'messages',      label: 'Help',         href: '/dashboard/support',") && src.includes("const PINNED: OperatorNavKey[] = ['messages'];") && src.includes('...PINNED]'));
// Help shows only to a login that may open Support (the same visible() check every rail item uses; the route refuses the rest).
check('Help keeps the visibility check (messages.use for staff)', src.includes("const help = navItems.find(n => n.key === 'messages' && visible(n.key));") && src.includes("messages: access.can('messages.use'),"));
const foot = rail.slice(rail.indexOf('<div className="mt-auto'));
const helpAt = foot.indexOf('{help && (');
check('Help sits at the rail foot after the course switcher and before Course alert, with its unread count', helpAt >= 0 && foot.indexOf('aria-label="Switch course"') < helpAt && helpAt < foot.indexOf('>Course alert</button>') && /unreadMessages > 0 &&[\s\S]*?99\+/.test(foot.slice(helpAt)));
check('Help is inside its own nav landmark, so aria-current="page" sits in a navigation', /\{help && \(\s*<nav aria-label="Help"[^>]*>\s*<button [^\n]*aria-current=\{active === help\.key \? 'page' : undefined\}[\s\S]*?<\/button>\s*<\/nav>/.test(foot));
check('Help lives under More on a phone, with its unread dot on More', src.includes("(['teesheet', 'shop', 'money'] as OperatorNavKey[])") && src.includes('unread on Help'));
console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
