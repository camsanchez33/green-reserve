// SP-A (STAFF_POLICY_SPEC Part A). What a staff login may do, decided per person
// by the course owner on Team. ONE catalog: the
// server gates (requirePermission), the Settings screen and the staff UI all
// read it, so a label can never describe a different rule than the one enforced.
//
// Owners have every permission. Staff have exactly the keys on their row — or,
// for a row the owner has never set (permissionsSetAt null), the LEGACY preset:
// what staff could do before SP-A, minus the two powers that move money
// (weather cancel and waiving a fee). Client-safe: no Node or Prisma imports.

export type PermissionKey =
  | 'sheet.view' | 'sheet.checkin' | 'sheet.counter_payment' | 'sheet.walkin' | 'sheet.move' | 'sheet.no_show'
  | 'sheet.cancel' | 'sheet.waive_fee' | 'sheet.block' | 'sheet.edit_times' | 'sheet.delay_start'
  | 'sheet.weather_cancel' | 'sheet.golfer_contact' | 'sheet.message_golfers' | 'sheet.course_alert'
  | 'money.cancellations' | 'money.payments' | 'money.refund' | 'money.refund_rounds' | 'money.payouts'
  | 'members.view' | 'members.counter' | 'members.edit'
  | 'schedule.view' | 'schedule.edit'
  | 'analytics.view' | 'messages.use' | 'settings.edit'
  | 'shop.sell' | 'shop.discount' | 'shop.catalog' | 'shop.open' | 'shop.open_fix' | 'shop.close' | 'shop.return'
  | 'events.manage';

export interface PermissionDef {
  key: PermissionKey;
  group: 'Tee sheet' | 'Money' | 'Members' | 'Schedule' | 'Pro shop' | 'Events' | 'Course';
  label: string;
  /** One plain line under the toggle. */
  help: string;
  /** Keys this one needs; turning it on turns these on. */
  requires?: PermissionKey[];
  /** Shown as "Moves money" on the Settings screen. */
  movesMoney?: boolean;
  /** Always on for every staff login (they exist to run the sheet). */
  locked?: boolean;
}

export const PERMISSIONS: PermissionDef[] = [
  { key: 'sheet.view', group: 'Tee sheet', label: 'See the tee sheet', help: 'Every staff login can see the day’s tee times.', locked: true },
  { key: 'sheet.checkin', group: 'Tee sheet', label: 'Check groups in', help: 'Check in a group and take a card payment at check-in.' },
  { key: 'sheet.counter_payment', group: 'Tee sheet', label: 'Mark paid at the counter', help: 'Record a round, or event money, paid in cash or another way.' },
  { key: 'sheet.walkin', group: 'Tee sheet', label: 'Add walk-ins and phone bookings', help: 'Book an open time for someone at the counter or on the phone.' },
  { key: 'sheet.move', group: 'Tee sheet', label: 'Move a group to another time', help: 'Move a booking to another open time. The golfer is emailed; the price stays unless you choose the new time’s rate.' },
  { key: 'sheet.no_show', group: 'Tee sheet', label: 'Mark no-shows', help: 'Mark a group that never arrived, or undo it with “Undo no-show”.' },
  { key: 'sheet.cancel', group: 'Tee sheet', label: 'Cancel a booking', help: 'Cancel one booking. Your late-cancellation rule still applies.' },
  { key: 'sheet.waive_fee', group: 'Tee sheet', label: 'Waive the late fee', help: 'Cancel without the late fee — refunds a hold already taken.', requires: ['sheet.cancel'], movesMoney: true },
  { key: 'sheet.block', group: 'Tee sheet', label: 'Block and open times', help: 'Block a tee time so nobody can book it, or open it again.' },
  { key: 'sheet.edit_times', group: 'Tee sheet', label: 'Add and delete tee times', help: 'Add an extra time or remove an empty one.' },
  { key: 'sheet.delay_start', group: 'Tee sheet', label: 'Weather: delay the start', help: 'Frost delay — move early groups into later open times and email them.' },
  { key: 'sheet.weather_cancel', group: 'Tee sheet', label: 'Weather: cancel times', help: 'Cancel every booking in a window or the whole day, with no fee, and email golfers.', requires: ['sheet.cancel'], movesMoney: true },
  { key: 'sheet.message_golfers', group: 'Tee sheet', label: 'Message the day’s golfers', help: 'Email (and text, when set up) everyone booked on a day or a window of it — a frost delay, cart path only.' },
  // R-AUTH-005 (Cam 2026-10-26): the alert is public text on the booking page — its own permission.
  { key: 'sheet.course_alert', group: 'Tee sheet', label: 'Post the course alert', help: 'The short notice at the top of your booking page, like “Cart path only today”.' },
  { key: 'sheet.golfer_contact', group: 'Tee sheet', label: 'See golfer email and phone', help: 'Shows contact details on the sheet and in bookings.' },
  { key: 'money.cancellations', group: 'Money', label: 'See cancellations', help: 'The list of cancelled bookings and any fees kept.' },
  { key: 'money.payments', group: 'Money', label: 'See payments', help: 'What was charged, per booking and in total.' },
  // R-AUTH-007: the two places staff can refund — event payments and pro shop sales (rounds are refunded by cancelling or "still coming").
  { key: 'money.refund', group: 'Money', label: 'Issue refunds', help: 'Refund event payments and pro shop sales, and credit member accounts.', requires: ['money.payments'], movesMoney: true },
  // Revamp 3 (Cam 2026-10-29: "New staff permission"): refunding a paid round — off by default, given per person.
  { key: 'money.refund_rounds', group: 'Money', label: 'Refund rounds', help: 'Refund part or all of a round paid by card — your share, never GreenReserve’s fee. A reason is required.', requires: ['money.payments'], movesMoney: true },
  // 'Charge a fee by hand' (money.charge_fee) was removed (Cam 2026-10-26): no screen charges a fee by hand, so the
  // switch did nothing. A stored key is dropped by normalizePermissions. It comes back only with that feature.
  { key: 'money.payouts', group: 'Money', label: 'See payouts', help: 'What Stripe has paid out to the course.' },
  { key: 'members.view', group: 'Members', label: 'See members', help: 'The member list and who is paid up.' },
  // COUNTER-STAFF-PERMS (Cam 2026-12-08): the narrow members power a counter-staff PIN gets at a counter showing
  // Members — add a member on a membership and take their dues at its listed price (card, card reader, or cash in the
  // open register). Never prices, status, "Runs until", a typed amount or a check: those stay Manage members.
  // Manage members includes it (requires), so every login that could already do this still can.
  { key: 'members.counter', group: 'Members', label: 'Add members and take dues', help: 'Add a member to a membership and take their dues at its listed price — card, card reader, or cash in the open register.', requires: ['members.view'] },
  { key: 'members.edit', group: 'Members', label: 'Manage members', help: 'Add and edit members and send dues reminders.', requires: ['members.view', 'members.counter'] },
  { key: 'schedule.view', group: 'Schedule', label: 'See the schedule', help: 'Schedules, intervals, rates and blocked days.' },
  { key: 'schedule.edit', group: 'Schedule', label: 'Edit the schedule', help: 'Change schedules and rates, block whole days, rebuild the sheet.', requires: ['schedule.view'] },
  // POS-1a (Cam 2026-10-08): pro-shop items charged with the round.
  { key: 'shop.sell', group: 'Pro shop', label: 'Sell from the pro shop', help: 'Add shop items to a group’s round, and ring up walk-up sales paid in cash or by a pay link.' },
  // POS-3 (Cam 2026-10-24): money off a walk-up sale — Manager has it, Front desk doesn't.
  { key: 'shop.discount', group: 'Pro shop', label: 'Give discounts', help: 'Take money off a walk-up sale (an amount or a percent), with a note saying why.', requires: ['shop.sell'], movesMoney: true },
  // POS-3 R4 (Cam 2026-10-24): count the drawer at the end of the day — Manager and Front desk.
  // POS-7 (Cam 2026-11-09: "any staff member at the register … they can allow to set permissions for it"): open
  // the register with the day's starting cash (Front desk has it); change it once locked is given person by person.
  { key: 'shop.open', group: 'Pro shop', label: 'Open the register', help: 'Enter the day’s starting cash. It locks once confirmed.', requires: ['shop.sell'] },
  { key: 'shop.open_fix', group: 'Pro shop', label: 'Change the starting cash', help: 'Correct the day’s starting cash after it’s locked, with a reason. The first amount stays on record. Also lets them close out a day nobody opened.', requires: ['shop.open'] },
  { key: 'shop.close', group: 'Pro shop', label: 'Close out the register', help: 'See the day’s cash and card totals, count the drawer and record any over or short.', requires: ['shop.sell'] },
  // Launch walk (Cam 2026-10-31): the counter takes items back without the wider refund power — Front desk has it.
  { key: 'shop.return', group: 'Pro shop', label: 'Return items', help: 'Take items back from a pro shop sale and give their money back the way it was paid. Refunding a typed amount needs Issue refunds.', requires: ['shop.sell'], movesMoney: true },
  { key: 'shop.catalog', group: 'Pro shop', label: 'Edit the shop catalog', help: 'Add items and change prices on Pro shop → Stock, record deliveries and set reorder points.', requires: ['settings.edit'] },
  // W2-9 (Cam 2026-10-22): owner + staff given it; Manager has it, Front desk doesn't.
  { key: 'events.manage', group: 'Events', label: 'Run events', help: 'Set up outings and tournaments, hold their tee times, keep the checklist and the player list.' },
  { key: 'analytics.view', group: 'Course', label: 'See analytics', help: 'Revenue, utilization, no-shows and customers.' },
  { key: 'messages.use', group: 'Course', label: 'Message GreenReserve', help: 'Send and read messages with the GreenReserve team.' },
  { key: 'settings.edit', group: 'Course', label: 'Edit course settings', help: 'Course details, booking rules and facilities. Never staff, Stripe, the agreement or the cancellation policy.' },
];

export const ALL_KEYS = PERMISSIONS.map(p => p.key);
const VALID = new Set<string>(ALL_KEYS);
const DEF = new Map(PERMISSIONS.map(p => [p.key, p]));

export type PresetKey = 'starter' | 'front_desk' | 'manager';

export const PRESETS: { key: PresetKey; label: string; help: string; keys: PermissionKey[] }[] = [
  { key: 'starter', label: 'Starter', help: 'Sees the sheet, checks groups in, marks no-shows.',
    keys: ['sheet.view', 'sheet.checkin', 'sheet.no_show', 'messages.use'] },
  { key: 'front_desk', label: 'Front desk', help: 'Runs the counter: payments, walk-ins, cancellations, blocking, shop items.',
    keys: ['sheet.view', 'sheet.checkin', 'sheet.no_show', 'messages.use', 'sheet.counter_payment', 'sheet.walkin', 'sheet.move', 'sheet.cancel', 'sheet.block', 'sheet.golfer_contact', 'sheet.message_golfers', 'sheet.course_alert', 'money.cancellations', 'shop.sell', 'shop.open', 'shop.close', 'shop.return'] },
  // Cam 2026-10-29: "Refund rounds" is in no preset — the owner gives it person by person.
  { key: 'manager', label: 'Manager', help: 'Everything a staff login can be given, but refunding rounds.', keys: ALL_KEYS.filter(k => k !== 'money.refund_rounds') },
];

/** Staff created before SP-A: today's powers minus weather cancel and waiving a fee. */
export const LEGACY_KEYS: PermissionKey[] = [
  'sheet.view', 'sheet.checkin', 'sheet.counter_payment', 'sheet.walkin', 'sheet.move', 'sheet.no_show', 'sheet.cancel',
  'sheet.block', 'sheet.edit_times', 'sheet.delay_start', 'sheet.golfer_contact', 'money.cancellations', 'messages.use',
  'sheet.course_alert', // every staff login could post it before it had a key
];

/**
 * Clean a requested set: drop unknown keys, always include locked keys, and add
 * every prerequisite (so `sheet.weather_cancel` brings `sheet.cancel`). Sorted
 * in catalog order so a stored row reads the same way every time.
 */
export function normalizePermissions(keys: readonly string[]): PermissionKey[] {
  const out = new Set<PermissionKey>(PERMISSIONS.filter(p => p.locked).map(p => p.key));
  const add = (k: PermissionKey) => {
    if (out.has(k) && !DEF.get(k)?.locked) return;
    out.add(k);
    for (const r of DEF.get(k)?.requires ?? []) add(r);
  };
  for (const k of keys) if (VALID.has(k)) add(k as PermissionKey);
  return ALL_KEYS.filter(k => out.has(k));
}

/** Turning a key OFF also turns off everything that requires it. */
export function withoutPermission(keys: readonly PermissionKey[], off: PermissionKey): PermissionKey[] {
  const removed = new Set<PermissionKey>([off]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const p of PERMISSIONS) {
      if (!removed.has(p.key) && p.requires?.some(r => removed.has(r))) { removed.add(p.key); grew = true; }
    }
  }
  return normalizePermissions(keys.filter(k => !removed.has(k) || DEF.get(k)?.locked));
}

/** Which preset a set matches exactly, else "custom". */
export function presetFor(keys: readonly PermissionKey[]): PresetKey | 'custom' {
  const s = normalizePermissions(keys).join(',');
  return PRESETS.find(p => normalizePermissions(p.keys).join(',') === s)?.key ?? 'custom';
}

/** The effective keys for a staff row. */
export function resolveStaffPermissions(row: { permissions: string[]; permissionsSetAt: Date | string | null }): PermissionKey[] {
  return row.permissionsSetAt ? normalizePermissions(row.permissions) : normalizePermissions(LEGACY_KEYS);
}

export function labelFor(key: PermissionKey): string {
  return DEF.get(key)?.label ?? key;
}

/** The 403 message a staff login sees when a permission is missing. */
export function deniedMessage(key: PermissionKey): string {
  return `Your login can’t do this — ask the course owner to turn on “${labelFor(key)}” for you on Team.`;
}
