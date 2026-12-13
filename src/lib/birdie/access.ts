// COURSE-READY (Cam 2026-11-29): what the dashboard assistant can read for THIS login, in one place. Pure (no
// database), so the route, the widget's header line and the tests read the same list.
//
// Each area is the dashboard page's own permission key: a login that can't open the page gets nothing of it from the
// assistant — the route leaves the tool out and the tool refuses again (lib/birdie/tools READ_TOOL_NEEDS). Money is
// Revenue (money.payments), Payouts (money.payouts), Cancellations (money.cancellations) and Pro shop → Close out
// (shop.close), exactly as the Revenue page's tabs and the shop's Close out tab are gated.
import type { PermissionKey } from '../staff-permissions';

export type AccessArea = { key: string; label: string; needs: PermissionKey; money: boolean };

export const ACCESS_AREAS: AccessArea[] = [
  { key: 'sheet', label: 'Tee sheet and bookings', needs: 'sheet.view', money: false },
  { key: 'schedule', label: 'Schedule and rates', needs: 'schedule.view', money: false },
  { key: 'analytics', label: 'Analytics', needs: 'analytics.view', money: false },
  { key: 'payments', label: 'Payments and who owes', needs: 'money.payments', money: true },
  { key: 'payouts', label: 'Payouts', needs: 'money.payouts', money: true },
  { key: 'cancellations', label: 'Cancellations and fees', needs: 'money.cancellations', money: true },
  { key: 'drawer', label: 'Cash drawer and register', needs: 'shop.close', money: true },
];

/** The exact words for a money question this login can't see (Cam's mockup review 2026-11-29). */
export const NO_MONEY_REPLY = "Money isn't part of your access, so I can't see it. Your manager or the owner can, on Revenue.";

export type Can = (key: PermissionKey) => boolean;

/** CASH-OFF-WORDS (Cam 2026-12-11): a course that doesn't take cash has no drawer, so the area is never named there. */
const areasFor = (takesCash: boolean) => (takesCash ? ACCESS_AREAS : ACCESS_AREAS.filter(a => a.key !== 'drawer'));

/** Every area with whether this login reads it; "Other courses" is never read. */
export function readsFor(can: Can, takesCash = true): { key: string; label: string; on: boolean }[] {
  return [...areasFor(takesCash).map(a => ({ key: a.key, label: a.label, on: can(a.needs) })), { key: 'other', label: 'Other courses', on: false }];
}

export const seesAnyMoney = (can: Can, takesCash = true) => areasFor(takesCash).some(a => a.money && can(a.needs));

const SHORT: Record<string, string> = {
  sheet: 'the tee sheet', schedule: 'the schedule', analytics: 'analytics', payments: 'payments', payouts: 'payouts',
  cancellations: 'cancellations', drawer: 'the cash drawer',
};
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** The header line: "Reads the tee sheet, payments and the cash drawer for Pine Links." (+ the no-money sentence). */
export function readsLine(can: Can, courseName: string, takesCash = true): string {
  const on = areasFor(takesCash).filter(a => can(a.needs)).map(a => SHORT[a.key]);
  const head = on.length ? `Reads ${list(on)} for ${courseName}.` : `Reads ${courseName}'s settings and notes.`;
  return seesAnyMoney(can, takesCash) ? head : `${head} Money isn't part of your access.`;
}

/** The first message: what to ask about, in this login's own areas. */
export function greetingFor(can: Can, takesCash = true): string {
  const parts = [can('sheet.view') && "today's sheet", can('money.payments') && 'payments', takesCash && can('shop.close') && 'the cash drawer'].filter((x): x is string => !!x);
  return parts.length ? `Hi. Ask about ${list(parts)}, or how to do anything on your dashboard.` : 'Hi. Ask how to do anything on your dashboard, or what your course is set to.';
}

/** Suggestions that follow access: never a money question for a login without money. */
export function chipsFor(can: Can, takesCash = true): string[] {
  const all: [boolean, string][] = [
    [can('sheet.view'), 'Who still has to check in?'],
    [takesCash && can('shop.close'), 'Was the drawer over or short yesterday?'],
    [can('money.payments'), 'Who still owes today?'],
    [can('analytics.view'), 'How did last week go?'],
    [can('schedule.view'), 'How do I change my weekend rate?'],
    [true, 'How do I block a tee time?'],
  ];
  return all.filter(([on]) => on).map(([, q]) => q).slice(0, 4);
}

/** The volatile facts line about this login: which areas it reads. Goes AFTER the cache breakpoint. */
export function accessFacts(can: Can, isStaff: boolean, takesCash = true): string {
  const r = readsFor(can, takesCash).filter(a => a.key !== 'other');
  return `This login: ${isStaff ? 'staff' : 'course owner'}. Reads: ${r.filter(a => a.on).map(a => a.label).join('; ') || 'nothing live'}. Not this login's access: ${r.filter(a => !a.on).map(a => a.label).join('; ') || 'none'}. Money this login can see: ${seesAnyMoney(can, takesCash) ? 'only the areas it reads above' : 'none'}.`;
}
