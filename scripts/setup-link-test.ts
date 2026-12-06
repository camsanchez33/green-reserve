// Onboarding v2 PR 2 (Build 2026-12-03): the setup link's pure parts — the token, its hash, the URL, and why a
// stored link is refused (expiry, revocation, use, a recipient who left); goLive()'s two real-data checks
// (a bookable schedule, a whole saved cancellation policy); the setup emails' wording.
// Pure: no database. Run: npx tsx scripts/setup-link-test.ts
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { newSetupToken, setupLinkUrl, looksLikeSetupToken, linkRefusal, SETUP_LINK_FAILED, type LinkRow, type RecipientFacts } from '../src/lib/setup-link';
import { hashToken, tokenMatches } from '../src/lib/token-hash';
import { isBookableSchedule, isSavedCancelPolicy } from '../src/lib/course-golive';
import { setupLinkEmail, setupReminderEmail, courseReadyToGoLiveAdminEmail } from '../src/lib/email-staff';

let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };

// ---------- The token ----------
const tokens = Array.from({ length: 200 }, newSetupToken);
ok('a token is 32 random bytes as base64url (43 characters)', tokens.every(t => /^[A-Za-z0-9_-]{43}$/.test(t) && Buffer.from(t, 'base64url').length === 32), tokens[0].length);
ok('…never the same twice', new Set(tokens).size === tokens.length);
ok('…and is recognised as one', tokens.every(looksLikeSetupToken));
ok('anything else is not a token', ![undefined, null, 42, '', 'short', 'a'.repeat(44), 'a'.repeat(42) + '=', `${'a'.repeat(42)}/`].some(looksLikeSetupToken));
const t = tokens[0];
const h = hashToken(t);
ok('only a SHA-256 is stored: 64 hex characters, not the token', /^[0-9a-f]{64}$/.test(h) && !h.includes(t));
ok('…and the token matches its hash, nothing else does', tokenMatches(t, h) && !tokenMatches(tokens[1], h));
process.env.NEXT_PUBLIC_URL = 'https://greenreserve.app';
ok('the URL opens /setup with the token as t', setupLinkUrl(t) === `https://greenreserve.app/setup?t=${t}`, setupLinkUrl(t));

// ---------- Why a link is refused ----------
const now = new Date('2026-12-03T12:00:00Z');
const later = new Date(now.getTime() + 86_400_000);
const ownerLink: LinkRow = { courseId: 'c1', operatorId: 'op1', staffId: null, email: 'Owner@Course.test', usedAt: null, revokedAt: null, expiresAt: later };
const staffLink: LinkRow = { ...ownerLink, operatorId: null, staffId: 'st1', email: 'mgr@course.test' };
const facts: RecipientFacts = {
  course: { id: 'c1', operatorId: 'op1', archivedAt: null },
  operator: { id: 'op1', email: 'owner@course.test' },
  staff: { id: 'st1', courseId: 'c1', email: 'mgr@course.test', active: true, removedAt: null, disabledAt: null },
};
ok('a fresh owner link works (email compared without case)', linkRefusal(ownerLink, facts, now) === null);
ok('a fresh manager link works', linkRefusal(staffLink, facts, now) === null);
ok('no such link', linkRefusal(null, facts, now) === 'missing');
ok('used', linkRefusal({ ...ownerLink, usedAt: now }, facts, now) === 'used');
ok('revoked', linkRefusal({ ...ownerLink, revokedAt: now }, facts, now) === 'revoked');
ok('expired at the exact moment', linkRefusal({ ...ownerLink, expiresAt: now }, facts, now) === 'expired');
ok('a course archived since', linkRefusal(ownerLink, { ...facts, course: { ...facts.course!, archivedAt: now } }, now) === 'course gone');
ok('the course is gone', linkRefusal(ownerLink, { ...facts, course: null }, now) === 'course gone');
ok('the owner login is gone', linkRefusal(ownerLink, { ...facts, operator: null }, now) === 'recipient gone');
ok('the course has another owner now', linkRefusal(ownerLink, { ...facts, course: { ...facts.course!, operatorId: 'op2' } }, now) === 'wrong course');
ok('the owner’s email changed since it was sent', linkRefusal(ownerLink, { ...facts, operator: { id: 'op1', email: 'new@course.test' } }, now) === 'email changed');
ok('a manager removed', linkRefusal(staffLink, { ...facts, staff: { ...facts.staff!, removedAt: now, active: false } }, now) === 'recipient off');
ok('a manager turned off', linkRefusal(staffLink, { ...facts, staff: { ...facts.staff!, active: false, disabledAt: now } }, now) === 'recipient off');
ok('a manager at another course', linkRefusal(staffLink, { ...facts, staff: { ...facts.staff!, courseId: 'c2' } }, now) === 'wrong course');
ok('a link to nobody', linkRefusal({ ...ownerLink, operatorId: null }, facts, now) === 'recipient gone');
ok('the one answer names no reason', !/expired|used|revoked|exist|account|email/i.test(SETUP_LINK_FAILED), SETUP_LINK_FAILED);

// ---------- goLive's real-data checks ----------
const sch = { active: true, daysOfWeek: [0, 6], startTime: '07:00', endTime: '17:30', intervalMinutes: 10, greenFeeWeekdayCents: 4000, greenFeeWeekendCents: 0, productId: null, product: null };
ok('a schedule on, with days, a window and a price, is bookable', isBookableSchedule(sch));
ok('…not when paused', !isBookableSchedule({ ...sch, active: false }));
ok('…not with no days', !isBookableSchedule({ ...sch, daysOfWeek: [] }));
ok('…not with no price', !isBookableSchedule({ ...sch, greenFeeWeekdayCents: 0 }));
ok('…not with the window backwards or garbled', !isBookableSchedule({ ...sch, startTime: '18:00' }) && !isBookableSchedule({ ...sch, endTime: '5pm' }));
ok('…not with no interval', !isBookableSchedule({ ...sch, intervalMinutes: 0 }));
ok('…not for a round that is switched off', !isBookableSchedule({ ...sch, productId: 'p', product: { active: false } }) && isBookableSchedule({ ...sch, productId: 'p', product: { active: true } }));
const pol = { cancellationHours: 24, lateCancellationFeeCents: 1000, lateFeeBasis: 'booking', lateFeeTiming: 'hold_at_cutoff', noShowFeeCents: 0, noShowFeeBasis: 'booking', autoNoShowMinutes: null, checkInWindowHours: 3 };
ok('a whole policy is a saved one', isSavedCancelPolicy(pol));
ok('…not with an unknown fee timing or basis', !isSavedCancelPolicy({ ...pol, lateFeeTiming: 'whenever' }) && !isSavedCancelPolicy({ ...pol, noShowFeeBasis: '' }));
ok('…not past the longest window Settings allows, or negative', !isSavedCancelPolicy({ ...pol, cancellationHours: 24 * 15 }) && !isSavedCancelPolicy({ ...pol, lateCancellationFeeCents: -1 }));
ok('…not with a broken auto no-show', !isSavedCancelPolicy({ ...pol, autoNoShowMinutes: 0 }) && isSavedCancelPolicy({ ...pol, autoNoShowMinutes: 30 }));

// ---------- The emails ----------
const e = setupLinkEmail({ courseName: 'Pine Hollow', setupUrl: 'https://greenreserve.app/setup?t=TOKEN', linkDays: 7 });
ok('setup email: subject and one button "Set up <course>"', e.subject === 'Set up Pine Hollow on GreenReserve' && e.html.includes('Set up Pine Hollow') && e.html.includes('setup?t=TOKEN'), e.subject);
ok('…a plain-text version with the link', e.text.includes('Set up Pine Hollow') && e.text.includes('https://greenreserve.app/setup?t=TOKEN') && e.text.includes('7 days'));
const r = setupReminderEmail({ courseName: 'Pine Hollow', nextStep: 'Get paid', url: 'https://greenreserve.app/dashboard/setup', linkDays: null, reminderNumber: 1, done: 2, total: 7 });
ok('reminder: names the step, one button, no expiry line without a link', r.subject === 'Pine Hollow: next, Get paid' && r.text.includes('Next for Pine Hollow: Get paid.') && !r.text.includes('expires'), r.text);
const a = courseReadyToGoLiveAdminEmail({ courseName: 'Pine Hollow', courseId: 'c1', ownerName: 'Jo Park' });
ok('admin alert: ready to go live, who pressed it and the course link', a.subject === 'Pine Hollow is ready to go live' && a.text.includes("Jo Park finished their setup and pressed We're ready to go live") && a.text.includes('/admin/courses/c1'), a.text);

// ---------- The switch is never flipped by code ----------
// setupV2Switch exists only so tests can turn v2 on for themselves; nothing in src may assign it.
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(join(d, e.name)) : /\.(ts|tsx|js|mjs)$/.test(e.name) ? [join(d, e.name)] : []);
const assigns = walk('src').filter(f => f !== join('src', 'lib', 'onboarding-switch.ts')).filter(f => {
  const src = readFileSync(f, 'utf8');
  return /setupV2Switch\s*(\.\s*isOn|\[[^\]]*\])\s*=(?!=)/.test(src) || /Object\.(assign|defineProperty)\(\s*setupV2Switch/.test(src) || /SETUP_V2_ON\s*=\s*true/.test(src);
});
ok('nothing in src (outside the switch file) assigns setupV2Switch or sets SETUP_V2_ON', assigns.length === 0, assigns);
const sw = readFileSync('src/lib/onboarding-switch.ts', 'utf8');
ok('…and the switch is one plain constant read by setupV2Switch (on since Cam 2026-12-03)', /export const SETUP_V2_ON = (true|false);/.test(sw) && sw.includes('{ isOn: () => SETUP_V2_ON }'));

if (failed) { console.error(`setup-link: ${failed} failed`); process.exit(1); }
console.log('setup-link: all passed');
