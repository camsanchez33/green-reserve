// COUNTER-MODE part 2: the pure rules of counter PINs and counter devices (lib/counter-pin, lib/counter-device).
// No database. Run: npx tsx scripts/counter-pin-test.ts
import { readFileSync } from 'fs';
import { isWeakPin, newPin, hashPin, pinMatches, lockMinutes, LOCK_MINUTES, PIN_TRIES_PER_LOCK, MAX_WRONG_24H, MAX_WRONG_LIFE, padState, counterLabel, countersFromSetup, counterStaffPermissions } from '../src/lib/counter-pin';
import { deviceDeadReason, canPairDevices, newDeviceToken, DEVICE_TTL_DAYS, DEVICE_IDLE_DAYS } from '../src/lib/counter-device';
import { hashToken } from '../src/lib/token-hash';
import { ALL_KEYS, PRESETS, normalizePermissions, withoutPermission, presetFor } from '../src/lib/staff-permissions';
import { applyAreaLevel, areaLevels } from '../src/lib/team-access';
import type { CountersAnswers } from '../src/lib/setup-counters';

let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const DAY = 86_400_000;

// ── weak PINs ──
for (const p of ['000000', '111111', '999999', '123456', '234567', '456789', '567890', '890123', '901234', '654321', '987654', '098765', '109876', '121212', '909090', '123123', '987987', '12345', '1234567', 'abcdef', '12 456', '']) ok(`weak: ${JSON.stringify(p)}`, isWeakPin(p));
for (const p of ['583920', '102938', '000001', '424242'.slice(0, 5) + '7', '135790', '112233']) ok(`not weak: ${p}`, !isWeakPin(p));

// ── newPin: crypto-random, 6 digits, never weak, spread ──
const src = readFileSync('src/lib/counter-pin.ts', 'utf8');
ok('PINs are drawn with crypto randomInt (not Math.random)', /import \{[^}]*randomInt[^}]*\} from 'crypto'/.test(src) && !/Math\.random/.test(src));
const draws = Array.from({ length: 20000 }, () => newPin());
ok('every PIN is exactly 6 digits', draws.every(p => /^\d{6}$/.test(p)));
ok('no drawn PIN is weak', draws.every(p => !isWeakPin(p)));
ok('PINs keep leading zeros (some start with 0)', draws.some(p => p.startsWith('0')));
const firstDigits = new Set(draws.map(p => p[0]));
ok('every first digit appears', firstDigits.size === 10);
ok('20,000 draws are nearly all different (birthday bound ~200 repeats)', new Set(draws).size > 19_500, new Set(draws).size);

// ── hashing ──
const pin = '583920';
const hA = hashPin('courseA', pin);
ok('hash is 64 hex chars (HMAC-SHA256)', /^[0-9a-f]{64}$/.test(hA));
ok('hash is not the PIN and does not contain it', hA !== pin && !hA.includes(pin));
ok('same course and PIN hash the same (so the unique index holds)', hashPin('courseA', pin) === hA);
ok('the same PIN at another course is another hash', hashPin('courseB', pin) !== hA);
ok('another PIN is another hash', hashPin('courseA', '583921') !== hA);
ok('the hash is keyed (not a bare SHA-256 of course and PIN)', hA !== hashToken(`courseA\n${pin}`));
ok('pinMatches: right PIN, right course', pinMatches('courseA', pin, hA));
ok('pinMatches: wrong PIN', !pinMatches('courseA', '583921', hA));
ok('pinMatches: right PIN, other course', !pinMatches('courseB', pin, hA));
ok('pinMatches: malformed PIN never matches', !pinMatches('courseA', ' 583920', hA) && !pinMatches('courseA', '58392', hA) && !pinMatches('courseA', '', hA));
ok('pinMatches: no stored hash, or a short one', !pinMatches('courseA', pin, null) && !pinMatches('courseA', pin, '') && !pinMatches('courseA', pin, 'ab'));
ok('the comparison is timingSafeEqual', /timingSafeEqual\(want, got\)/.test(src));

// ── lockout numbers ──
ok('5 tries per lock', PIN_TRIES_PER_LOCK === 5);
ok('locks escalate 15, 30, 60, 120, 240 minutes', JSON.stringify(LOCK_MINUTES) === '[15,30,60,120,240]' && lockMinutes(0) === 15 && lockMinutes(4) === 240);
ok('after the fifth lock there is none: the device is removed', lockMinutes(5) === null && lockMinutes(9) === null);
ok('removal at 30 wrong in 24 hours, or 150 over a pairing', MAX_WRONG_24H === 30 && MAX_WRONG_LIFE === 150);
{
  const T = new Date('2027-01-01T12:00:00Z');
  const at = (minAgo: number) => new Date(T.getTime() - minAgo * 60_000);
  const n = (k: number, minAgo = 1) => Array.from({ length: k }, () => at(minAgo));
  ok('padState: none wrong, 5 tries left', padState([], T).count === 0 && padState([], T).triesLeft === 5 && !padState([], T).lockedUntil);
  ok('padState: 4 wrong, 1 try left, not locked', padState(n(4), T).triesLeft === 1 && !padState(n(4), T).lockedUntil);
  const five = padState(n(5, 1), T);
  ok('padState: 5 wrong a minute ago, locked 15 minutes from the last', five.lockedUntil?.getTime() === at(1).getTime() + 15 * 60_000 && five.lockMinutes === 15);
  ok('padState: 5 wrong 15 minutes ago, open', padState(n(5, 15), T).lockedUntil === null);
  ok('padState: 10, 15, 20, 25 wrong lock 30, 60, 120, 240 minutes', [10, 15, 20, 25].map(k => padState(n(k), T).lockMinutes).join() === '30,60,120,240');
  ok('padState: 6 wrong (the last lock passed) is open, 4 tries left', !padState(n(6), T).lockedUntil && padState(n(6), T).triesLeft === 4);
  ok('padState: 30 wrong in 24 hours removes', padState(n(30), T).remove && !padState(n(29), T).remove);
  ok('padState: wrong PINs older than 24 hours do not count', padState(n(30, 24 * 60), T).count === 0);
  ok('padState: 150 over the pairing removes, even with none today', padState([], T, 150).remove && !padState([], T, 149).remove);
}

// ── device life ──
const t0 = new Date('2027-01-01T12:00:00Z');
const dev = (o: Partial<{ revokedAt: Date | null; expiresAt: Date; lastUsedAt: Date; counterArchivedAt: Date | null }> = {}) => ({ revokedAt: null, expiresAt: new Date(t0.getTime() + DEVICE_TTL_DAYS * DAY), lastUsedAt: t0, counterArchivedAt: null, ...o });
ok('90 days absolute, 14 days unused', DEVICE_TTL_DAYS === 90 && DEVICE_IDLE_DAYS === 14);
ok('a fresh device works', deviceDeadReason(dev(), t0) === null);
ok('13 days 23 hours unused still works', deviceDeadReason(dev(), new Date(t0.getTime() + 14 * DAY - 3_600_000)) === null);
ok('14 days unused is dead', deviceDeadReason(dev(), new Date(t0.getTime() + 14 * DAY)) === 'unused');
ok('used yesterday but 90 days after pairing is dead (absolute)', deviceDeadReason(dev({ lastUsedAt: new Date(t0.getTime() + 89 * DAY) }), new Date(t0.getTime() + 90 * DAY)) === 'expired');
ok('removed is dead at once', deviceDeadReason(dev({ revokedAt: t0 }), t0) === 'revoked');
ok('its counter archived is dead', deviceDeadReason(dev({ counterArchivedAt: t0 }), t0) === 'counter_archived');

const tok = newDeviceToken();
ok('device token: 32 random bytes, base64url', /^[A-Za-z0-9_-]{43}$/.test(tok) && newDeviceToken() !== tok);

// ── who may pair ──
const owner = { isStaff: false, operatorId: 'op1', permissions: ALL_KEYS };
const keysOf = (k: string) => PRESETS.find(p => p.key === k)!.keys;
ok('the owner may pair devices', canPairDevices(owner));
ok('a Manager-preset staff login may NOT (Cam 2026-12-07: owner only)', !canPairDevices({ isStaff: true, operatorId: null }));
ok('…not even a staff login holding every key', !canPairDevices({ isStaff: true, operatorId: 'op1' }));
ok('a non-staff session with no owner id may not', !canPairDevices({ isStaff: false, operatorId: null }));
const devSrc = readFileSync('src/lib/counter-device.ts', 'utf8');
ok('pairing reads no permission key (no manager rule left)', !/\.permissions\b|permissions\s*:/.test(devSrc) && !/DEVICE_PAIR_KEY/.test(devSrc));

// ── counter-staff PIN permissions (Cam 2026-12-07) ──
const fd = keysOf('front_desk');
const proKeys = counterStaffPermissions(['teesheet', 'shop', 'members']);
const snackKeys = counterStaffPermissions(['shop']);
ok('counter staff get only Front desk keys, plus the members keys for a Members tab (Cam 2026-12-08)', proKeys.every(k => fd.includes(k) || k === 'members.view' || k === 'members.counter'));
ok('a Members tab: see members, add them and take dues at the listed price (members.counter)', proKeys.includes('members.view') && proKeys.includes('members.counter'));
ok('…never Manage members (prices, status, end dates, any amount, a check, residents) (Cam 2026-12-08: "Add + take dues")', !proKeys.includes('members.edit') && !counterStaffPermissions(['teesheet', 'shop', 'members', 'events']).includes('members.edit'));
ok('an Events tab: run events; without it, none', counterStaffPermissions(['events']).join() === 'events.manage' && !proKeys.includes('events.manage'));
ok('no Members tab, no members keys', !snackKeys.some(k => k.startsWith('members.')));
ok('members and events bring no refund, credit or other Money key (dues at the listed price are members.counter)', counterStaffPermissions(['members', 'events']).every(k => !k.startsWith('money.')));
ok('no refunds, no returns (a manager PIN approves those), no discounts, no Revenue or Support keys', ['money.refund', 'money.refund_rounds', 'shop.return', 'shop.discount', 'money.cancellations', 'messages.use'].every(k => !proKeys.includes(k as never)));
ok('no cancelling (cancelling a paid round refunds it) and no no-shows (still coming refunds)', !proKeys.includes('sheet.cancel') && !proKeys.includes('sheet.no_show') && !proKeys.includes('sheet.waive_fee') && !proKeys.includes('sheet.weather_cancel'));
ok('a pro shop with the tee sheet: tee sheet and register keys', proKeys.includes('sheet.checkin') && proKeys.includes('shop.sell') && proKeys.includes('shop.close'));
ok('a snack bar (Register only): no tee sheet keys at all', snackKeys.length > 0 && snackKeys.every(k => k.startsWith('shop.')));
ok('no tabs, no keys', counterStaffPermissions([]).length === 0);
// COUNTER-MODE part 4b (final review 2026-12-08): a cash counter's PIN with any cash key opens and closes out its drawer.
ok('a cash tee-sheet-only counter opens and closes out its drawer; a card-only one doesn\'t get that from the tee sheet', counterStaffPermissions(['teesheet'], true).includes('shop.open') && counterStaffPermissions(['teesheet'], true).includes('shop.close') && !counterStaffPermissions(['teesheet'], false).includes('shop.open'));
ok('a cash members-only counter too (dues cash)', counterStaffPermissions(['members'], true).includes('shop.close'));
ok('the Register tab never brings the counter-payment power (round payments)', !counterStaffPermissions(['shop'], true).includes('sheet.counter_payment') && !counterStaffPermissions(['shop', 'members', 'events'], true).includes('sheet.counter_payment'));
ok('an events-only counter (no cash key) gets no drawer', !counterStaffPermissions(['events'], true).includes('shop.open'));

// ── members.counter in the catalog (COUNTER-STAFF-PERMS, Cam 2026-12-08) ──
ok('members.counter is a real key that needs See members; Manage members brings it, so no login that had Manage members loses anything', normalizePermissions(['members.counter']).join() === 'sheet.view,members.view,members.counter' && normalizePermissions(['members.edit']).includes('members.counter'));
ok('…turning it off turns off Manage members too', !withoutPermission(normalizePermissions(['members.edit']), 'members.counter').includes('members.edit'));
ok('…the Manager preset still matches a stored manager row, and Front desk does not gain it', presetFor(keysOf('manager').filter(k => k !== 'members.counter')) === 'manager' && !keysOf('front_desk').includes('members.counter'));
ok('…Members & events: Full includes it, View drops it again', applyAreaLevel(['members.view', 'members.counter', 'members.edit'], 'members', 'view')!.every(k => k !== 'members.counter' && k !== 'members.edit') && areaLevels(normalizePermissions(['members.view', 'members.edit', 'events.manage'])).members === 'full');

// ── the counter's idle renewal (final review 2026-12-08) ──
{
  // #794: the idle hook moved from the rail to components/dashboard/TabletIdle (mounted on every gated page).
  const side = readFileSync('src/components/dashboard/TabletIdle.tsx', 'utf8');
  const fn = side.slice(side.indexOf('function useCounterIdle'));
  const body = fn.slice(0, fn.indexOf('\n}\n'));
  ok('idle: only real input (touch, key, wheel, pointer) renews the session — a page opening or reloading does not', body.length > 200 && (body.match(/\bping\(\)/g) ?? []).length === 1 && /const used = \(\) => \{[^}]*ping\(\)/.test(body) && /'pointerdown', 'keydown', 'wheel', 'touchstart'/.test(body) && !/['"](load|focus|visibilitychange|pageshow)['"]/.test(body));
}

// ── setup answers → counters ──
const base: CountersAnswers = { runs: 'both', proShopRegisters: 2, snackBarRegisters: 1, payments: 'cash_card', floatCents: 20000, closeOut: 'safe', closeOutOther: '' };
const c1 = countersFromSetup(base, { hasMemberships: true, runsEvents: false });
ok('one counter per register, named', JSON.stringify(c1.map(c => c.name)) === '["Pro shop 1","Pro shop 2","Snack bar"]', c1);
ok('pro shop tabs: tee sheet, register, memberships (said yes), no events', JSON.stringify(c1[0].tabs) === '["teesheet","shop","members"]');
ok('snack bar: register only', JSON.stringify(c1[2].tabs) === '["shop"]');
ok('cash and the overnight amount carry over', c1.every(c => c.takesCash && c.overnightCashCents === 20000));
const c2 = countersFromSetup({ ...base, runs: 'pro_shop', proShopRegisters: 1, snackBarRegisters: 0, payments: 'card_only', floatCents: null, closeOut: null }, { hasMemberships: false, runsEvents: true });
ok('one pro shop register, card only: "Pro shop", no cash, events tab', c2.length === 1 && c2[0].name === 'Pro shop' && !c2[0].takesCash && c2[0].overnightCashCents === 0 && JSON.stringify(c2[0].tabs) === '["teesheet","shop","events"]', c2);
ok('neither, or never answered: no counters', countersFromSetup({ ...base, runs: 'neither' }, { hasMemberships: null, runsEvents: null }).length === 0 && countersFromSetup(null, { hasMemberships: null, runsEvents: null }).length === 0);

// ── actor label ──
ok('a counter person acts as counter:<id>', counterLabel('ck123') === 'counter:ck123');

// ── nothing secret is logged ──
for (const f of ['src/lib/counter-pin.ts', 'src/lib/counter-device.ts']) {
  const s = readFileSync(f, 'utf8');
  ok(`${f}: no console logging`, !/console\.(log|info|warn|error)/.test(s));
  const details = [...s.matchAll(/detail: `([^`]*)`/g)].map(m => m[1]).concat([...s.matchAll(/detail: '([^']*)'/g)].map(m => m[1]));
  ok(`${f}: every securityEvent detail names only ids (no pin, hash or token)`, details.length > 0 && details.every(d => !/\$\{[^}]*(pin|Pin|token|Token|hash|Hash)[^}]*\}/.test(d)), details);
}

console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);
