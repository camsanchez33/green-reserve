// COUNTER-MODE part 4b (Cam 2026-12-08: "One drawer per counter"). Each counter that takes cash has its own register:
// opened with its own starting cash, sold into, counted and closed out on its own, with its own over/short. A drawer is
// named by a string on every row that belongs to one (RegisterOpen, RegisterClose, ShopSale, ShopSaleRefund,
// MoneyMove `drawer`):
//   ''           the course's own register: every email login (owner, staff), and every course without counters.
//                Every row from before 4b is this one.
//   <Counter id> that counter's drawer, used by its counter sessions (a PIN on its tablet) only.
// The drawer always comes from the SESSION (its counter, resolved and checked on every request by lib/session), never
// from a request. A card-only counter (Counter.takesCash off) has no drawer: it never needs one open to take a card on
// the reader or a pay link, and every cash path refuses at it (lib/takes-cash cashRefused with its drawer).
// Course reports (Revenue, the ledger, statements, payouts) never filter by drawer: they sum every drawer.
// Cam 2026-12-08 ("Pick a counter's drawer"): at a course with counters there is no separate course register for an
// email login (owner, manager, staff): to take cash it picks which counter's drawer it is at. The pick is remembered in
// this browser for the course's day (the httpOnly cookie DRAWER_COOKIE: "<day>.<counterId>", set only by
// POST /api/operator/register-drawer) and checked on every request (registerFor): a live counter of THIS course that
// takes cash, picked today; anything else is no pick. Without a pick the drawer is PICK_DRAWER: cash, opening and
// closing out refuse ("Pick the counter…"); a card on the reader or a pay link needs no drawer. A course without counters
// keeps the course register ('') exactly as before; '' rows from before stay in every course figure.
// Final review (Build 2026-12-09): all of the email-login side above (the pick, the course register that can't reopen,
// the wider read gates, the per-counter assistant view, voids only from the picked drawer) happens only while counter
// mode is ON (lib/counter-mode, the one switch) and the course is in it (courseInCounterMode: a live counter, or a
// counter drawer still to close out). With it off, an email login works exactly as before counter mode: course register
// '' for everything, whatever counters the course has set up on Team.
import { cookies } from 'next/headers';
import { prisma } from './prisma';
import { todayIn } from './course-time';
import { PICK_DRAWER } from './takes-cash';
import { requireRegisterOpen, registerOpenFor } from './register-open';
import { can, requirePermission, type ResolvedSession } from './session';
import { counterModeOn } from './counter-mode';
import { counterDrawersNeedingCloseOut } from './drawer-state';

export { PICK_DRAWER };
export const DRAWER_COOKIE = 'gr_drawer';

export type RegisterAt = {
  /** '' = the course's own register; else the Counter id. */
  drawer: string;
  /** false = a card-only counter: no drawer to open or count, and no cash. */
  takesCash: boolean;
};

export const COURSE_REGISTER: RegisterAt = { drawer: '', takesCash: true };

/**
 * The register a COUNTER session works at (its counter's); for an email login use registerFor.
 * Fourth final review (2026-12-09): only while counter mode is on (lib/counter-mode). With it off, a tablet paired before
 * the switch existed (parts 3 and 4a are live) works at the course's one register, exactly as part 4a did, so it and
 * the owner's email login count the same drawer.
 */
export function registerAt(session: Pick<ResolvedSession, 'counter'>): RegisterAt {
  const c = session.counter;
  return c && counterModeOn() ? { drawer: c.counterId, takesCash: c.takesCash } : COURSE_REGISTER;
}

/**
 * COUNTER-MODE part 4b (Cam 2026-12-08, "Yes, cash for its own sales"): may this session take cash for a shop sale
 * (items only, never a round)? The counter-payment power (Mark paid at the counter) as before, or a staff PIN at a
 * counter that takes cash and shows the Register (shop) with Sell: its own shop or snack sales into its own drawer.
 * Payment for rounds stays sheet.counter_payment, which a counter-staff PIN has only where the counter shows the tee sheet.
 */
export function mayTakeShopCash(session: Pick<ResolvedSession, 'isStaff' | 'permissions' | 'counter'>): boolean {
  if (can(session, 'sheet.counter_payment')) return true;
  const c = session.counter;
  return !!c && c.takesCash && c.tabs.includes('shop') && can(session, 'shop.sell');
}

/** The route's refusal when it may not (the counter-payment power's own 403), else null. */
export function requireShopCash(session: ResolvedSession) {
  return mayTakeShopCash(session) ? null : requirePermission(session, 'sheet.counter_payment');
}

export type DrawerChoice = { counters: { id: string; name: string }[]; current: { id: string; name: string } | null };
/** Second review (2026-12-08): the course's own register, offered while it still has a session to count. */
export const COURSE_REGISTER_NAME = 'Course register';

/**
 * The keys that take cash somewhere (or open and close a drawer): a login holding any of them may pick its drawer and
 * read the register card that shows the pick (second review 2026-12-08: a login with only Mark paid at the counter, or
 * only Add members and take dues, takes cash too).
 */
export const DRAWER_KEYS = ['sheet.counter_payment', 'members.counter', 'shop.sell', 'shop.open', 'shop.close'] as const;
export function mayPickDrawer(session: Pick<ResolvedSession, 'isStaff' | 'permissions'>): boolean {
  return DRAWER_KEYS.some(k => can(session, k));
}

/**
 * Final review (2026-12-09): is this course in counter mode? Only with the switch on (lib/counter-mode), and only when it
 * has a live counter, or a counter drawer still to close out (so an email login never silently falls back to the course
 * register while cash sits in a counter's drawer).
 */
export async function courseInCounterMode(courseId: string): Promise<boolean> {
  if (!counterModeOn()) return false;
  if (await prisma.counter.findFirst({ where: { courseId, archivedAt: null }, select: { id: true } })) return true;
  return (await counterDrawersNeedingCloseOut(courseId)).length > 0;
}

/**
 * A counter tablet works at its own counter while counter mode is on; an email login is in counter mode when its course
 * is. Fourth final review (2026-12-09): with the switch off a tablet paired before it works as in part 4a (not in it).
 */
export async function inCounterMode(session: Pick<ResolvedSession, 'courseId' | 'counter'>): Promise<boolean> {
  if (session.counter) return counterModeOn();
  return courseInCounterMode(session.courseId);
}

/**
 * Part 4b: an email login's drawer choice at a course in counter mode (null = a counter session, counter mode off, or
 * a course not in it: no choice, the course register as before).
 */
export async function drawerChoice(session: Pick<ResolvedSession, 'courseId' | 'counter'>): Promise<DrawerChoice | null> {
  if (session.counter || !counterModeOn()) return null;
  const [course, counters] = await Promise.all([
    prisma.course.findUnique({ where: { id: session.courseId }, select: { timezone: true } }),
    prisma.counter.findMany({ where: { courseId: session.courseId, archivedAt: null }, select: { id: true, name: true, takesCash: true }, orderBy: { createdAt: 'asc' } }),
  ]);
  if (!course) return null;
  // No live counter: the course register, unless a counter's drawer still waits to be closed out (never silently '').
  if (!counters.length && !(await counterDrawersNeedingCloseOut(session.courseId)).length) return null;
  let raw = '';
  try { raw = (await cookies()).get(DRAWER_COOKIE)?.value ?? ''; } catch { raw = ''; }
  const dot = raw.indexOf('.');
  const day = dot > 0 ? raw.slice(0, dot) : '', id = dot > 0 ? raw.slice(dot + 1) : '';
  const cash = counters.filter(c => c.takesCash).map(c => ({ id: c.id, name: c.name }));
  // Second review (2026-12-08): a course register opened before the counters came (or any of its days never closed
  // out) stays offered until it is closed out, so it is never stranded; after that it isn't.
  const reg = await registerOpenFor(session.courseId, undefined, '');
  const choices = reg.ok && (reg.value.status === 'open' || reg.value.notClosed) ? [{ id: '', name: COURSE_REGISTER_NAME }, ...cash] : cash;
  const current = dot > 0 && day === todayIn(course.timezone) ? choices.find(c => c.id === id) ?? null : null;
  return { counters: choices, current };
}

/**
 * The register this session works at, checked now: a counter session's own counter; an email login at a course in
 * counter mode, the counter it picked today (else PICK_DRAWER: no cash until it picks); else the course's own ('').
 */
export async function registerFor(session: Pick<ResolvedSession, 'courseId' | 'counter'>): Promise<RegisterAt> {
  if (session.counter) return registerAt(session);
  const choice = await drawerChoice(session);
  if (!choice) return COURSE_REGISTER;
  return choice.current ? { drawer: choice.current.id, takesCash: true } : { drawer: PICK_DRAWER, takesCash: false }; // id '' = the course register
}

/**
 * Part 4b (final review 2026-12-08): event and statement cash taken at a counter's drawer needs that drawer open, as
 * every other cash path does. The course's own register ('') keeps DRAWER-1's "event cash is not gated yet (Cam to
 * decide)"; no pick is refused by the lib that records the cash. Null = go ahead, else why not.
 */
export async function counterDrawerClosed(session: Pick<ResolvedSession, 'courseId' | 'counter'>, what: 'payments' | 'refunds' = 'payments'): Promise<string | null> {
  const at = await registerFor(session);
  if (!at.drawer || at.drawer === PICK_DRAWER) return null;
  return requireRegisterOpen(session.courseId, what, at);
}
