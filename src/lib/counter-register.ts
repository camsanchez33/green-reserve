// COUNTER-MODE part 4a: the register at a counter tablet, on the existing register code (lib/register-open,
// lib/register-close); nothing here opens, counts or moves money itself.
//   - Count the register at the first PIN of the day (the counter mockup's "Count the register" pop-up): on a counter
//     that takes cash, at a course that takes cash (TAKES-CASH-1), while today's register has not been opened at all,
//     a session that may open it (shop.open) is asked to open it before anything else: the existing open flow
//     (OpenRegister → POST /api/operator/register-open, its lock and its "what was left" check). A card-only counter
//     never is.
//   - Close for the day: the existing close-out (RegisterClose, shop.close), then Lock; the pad then says "Closed for
//     today" while today's register stays closed out.
// Part 4b (Cam 2026-12-08, "One drawer per counter"): the register is THIS counter's own drawer (lib/register-drawer),
// not the course's: each cash counter opens, counts and closes out on its own.
import { can, type ResolvedSession } from './session';
import { registerOpenFor } from './register-open';
import { cashRefused, CASH_OFF } from './takes-cash';
import { counterModeOn } from './counter-mode';

// Fourth final review (2026-12-09): with counter mode off (lib/counter-mode) a tablet's register is the course's one
// register (''), exactly as part 4a; the counter's own drawer only once counter mode is on.
const drawerOf = (counterId: string) => (counterModeOn() ? counterId : '');

async function cashCounter(courseId: string, counterTakesCash: boolean): Promise<boolean> {
  return counterTakesCash && (await cashRefused(courseId)) !== CASH_OFF;
}

/** Must this counter session open its counter's register today before it sells? */
export async function counterMustOpen(s: Pick<ResolvedSession, 'courseId' | 'isStaff' | 'permissions' | 'counter'>): Promise<boolean> {
  if (!s.counter || !can(s, 'shop.open') || !(await cashCounter(s.courseId, s.counter.takesCash))) return false;
  const v = await registerOpenFor(s.courseId, undefined, drawerOf(s.counter.counterId));
  return v.ok && v.value.status === 'not_open';
}

/** Has this cash counter's register been closed out today (and not reopened)? For the pad's "Closed for today". */
export async function counterClosedToday(courseId: string, counter: { id: string; takesCash: boolean }): Promise<boolean> {
  if (!(await cashCounter(courseId, counter.takesCash))) return false;
  const v = await registerOpenFor(courseId, undefined, drawerOf(counter.id));
  return v.ok && v.value.status === 'closed';
}
