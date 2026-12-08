// COUNTER-MODE part 4a: the register at a counter tablet, on the existing register code (lib/register-open,
// lib/register-close); nothing here opens, counts or moves money itself.
//   - Count the register at the first PIN of the day (the counter mockup's "Count the register" pop-up): on a counter
//     that takes cash, at a course that takes cash (TAKES-CASH-1), while today's register has not been opened at all,
//     a session that may open it (shop.open) is asked to open it before anything else: the existing open flow
//     (OpenRegister → POST /api/operator/register-open, its lock and its "what was left" check). A card-only counter
//     never is. Today's register is still the course's one register (RegisterOpen / RegisterClose are per course and
//     day): registers per counter are a later part.
//   - Close for the day: the existing close-out (RegisterClose, shop.close), then Lock; the pad then says "Closed for
//     today" while today's register stays closed out.
import { can, type ResolvedSession } from './session';
import { registerOpenFor } from './register-open';
import { cashRefused, CASH_OFF } from './takes-cash';

async function cashCounter(courseId: string, counterTakesCash: boolean): Promise<boolean> {
  return counterTakesCash && (await cashRefused(courseId)) !== CASH_OFF;
}

/** Must this counter session open today's register before it sells? */
export async function counterMustOpen(s: Pick<ResolvedSession, 'courseId' | 'isStaff' | 'permissions' | 'counter'>): Promise<boolean> {
  if (!s.counter || !can(s, 'shop.open') || !(await cashCounter(s.courseId, s.counter.takesCash))) return false;
  const v = await registerOpenFor(s.courseId);
  return v.ok && v.value.status === 'not_open';
}

/** Has today's register been closed out (and not reopened) at this cash counter's course? For the pad's "Closed for today". */
export async function counterClosedToday(courseId: string, counterTakesCash: boolean): Promise<boolean> {
  if (!(await cashCounter(courseId, counterTakesCash))) return false;
  const v = await registerOpenFor(courseId);
  return v.ok && v.value.status === 'closed';
}
