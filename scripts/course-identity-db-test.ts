// COURSE-IDENTITY + GO-LIVE-ADDRESS (Cam 2026-12-07: "shouldnt be waiting on green reserve and i cant even change it
// from where i am"), through the real route handlers on a real database:
//  1. The owner edits the name, full address, time zone and phone directly (PATCH /api/operator/settings); bad
//     input is refused in plain words; every change is recorded with its old and new value (CourseSettingChange) and
//     shows in the admin course feed's Changes.
//  2. A staff login can't change the name or address (403), but a form that sends them back unchanged still saves.
//  3. The booking link follows the name only while the course has never gone live; after, it never changes.
//  4. Admin (manager+, Courses area) edits the same fields (PATCH /api/admin/course-settings), time zone included,
//     with the same checks; support can't; the admin audit log keeps the change.
//  5. Course basics' page_done needs the full address, and the address the owner just saved completes it.
//  6. Address and sales tax (Build's ruling 2026-12-07, awaiting Cam): a live or taxed course keeps a full address;
//     with sales tax on, a new state or ZIP needs the owner's confirm for that very address (409 without it).
//  7. Admin: a name sent back unchanged never moves the booking link; a course that is live now (active) keeps its
//     link even without the first-live stamp.
//  8. AMENITIES-2: adding a range bucket sets Course.rangeBallsFree in the same write (never a bucket at $0).
// Run: npx tsx scripts/course-identity-db-test.ts
import { NextRequest } from 'next/server';

let jar: Record<string, string> = {};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextHeaders = require('next/headers');
nextHeaders.headers = async () => new Headers({ 'user-agent': 'test-browser' });
nextHeaders.cookies = async () => ({
  get: (n: string) => (jar[n] ? { name: n, value: jar[n] } : undefined),
  getAll: () => Object.entries(jar).map(([name, value]) => ({ name, value })),
  has: (n: string) => n in jar,
  set: () => {},
});
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextServer = require('next/server');
nextServer.after = (task: unknown) => { Promise.resolve(typeof task === 'function' ? (task as () => unknown)() : task).catch(() => {}); };

import { prisma } from '../src/lib/prisma';
import { signToken, signStaffToken } from '../src/lib/auth';
import { signAdminToken } from '../src/lib/admin-session';
import { currentVersion, DOCUMENT_DIR, listVersions, type AgreementDocument } from '../src/lib/agreements';
import { publishAgreementVersion } from '../src/lib/agreement-publish';
import { ALL_KEYS } from '../src/lib/staff-permissions';
import { buildCourseFeed } from '../src/lib/course-timeline';
import { setupV2Switch } from '../src/lib/onboarding-switch';
import { PATCH as opPATCH } from '../src/app/api/operator/settings/route';
import { PATCH as adminPATCH } from '../src/app/api/admin/course-settings/route';
import { POST as setupPOST } from '../src/app/api/operator/setup/route';
import { POST as bucketPOST, PATCH as bucketPATCH } from '../src/app/api/operator/range-buckets/route';
import { PATCH as itemPATCH, DELETE as itemDELETE } from '../src/app/api/operator/shop-items/route';
import { GET as checkoutOptionsGET } from '../src/app/api/operator/checkout-options/route';
import { setTaxOn } from '../src/lib/sales-tax';
import { checkAddressChange, slugForRename, taxAddressKey, TAX_ADDRESS_NOTICE } from '../src/lib/course-identity';

const TAG = 'courseident';
const MAIL = (n: string) => `${TAG}+${n}@t.local`;
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const req = (url: string, method: string, body: unknown) => new NextRequest(url, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'user-agent': 'test-browser' } });
const opPatch = async (b: unknown) => { const r = await opPATCH(req('http://localhost/api/operator/settings', 'PATCH', b)); return { status: r.status, body: await r.json() }; };
const adPatch = async (b: unknown) => { const r = await adminPATCH(req('http://localhost/api/admin/course-settings', 'PATCH', b)); return { status: r.status, body: await r.json() }; };

async function clean() {
  // Renames move slugs off the tag, so the test's courses are found by their owner.
  const courses = await prisma.course.findMany({ where: { OR: [{ slug: { startsWith: TAG } }, { operator: { email: { startsWith: TAG } } }] }, select: { id: true } });
  const ids = courses.map(c => c.id);
  await prisma.courseSettingChange.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.adminAuditLog.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.agreementAcceptance.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseSetup.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.shopItem.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: TAG } } });
}

(async () => {
  await clean();
  for (const d of Object.keys(DOCUMENT_DIR) as AgreementDocument[]) for (const v of listVersions(d)) { try { await publishAgreementVersion(d, v); } catch { /* a draft waiting on counsel */ } }
  setupV2Switch.isOn = () => true;

  const owner = await prisma.courseOperator.create({ data: { name: 'Pat Owner', email: MAIL('owner'), password: 'x' } });
  const course = await prisma.course.create({ data: { name: 'Mahwah Course', slug: `${TAG}-mahwah-course`, city: 'Mahwah', state: 'New Jersey', operatorId: owner.id, setup: { create: {} } } });
  // A course a few slugs over already holds the name the owner will pick: the new slug must not collide.
  const other = await prisma.course.create({ data: { name: 'Taken', slug: `${TAG}-pine-hollow`, operatorId: owner.id } });
  for (const d of Object.keys(DOCUMENT_DIR) as AgreementDocument[]) {
    await prisma.agreementAcceptance.create({ data: { courseId: course.id, document: d, version: currentVersion(d), textHash: 'x', signerName: 'Pat', signerTitle: 'Owner', signerEmail: MAIL('sig') } });
  }
  const staff = await prisma.courseStaff.create({ data: { courseId: course.id, email: MAIL('mgr'), password: 'x', name: 'Mo Manager', preset: 'manager', permissions: ALL_KEYS.filter(k => k !== 'money.refund_rounds'), permissionsSetAt: new Date() } });
  const asOwner = async () => { jar = { gr_operator: await signToken({ operatorId: owner.id, email: owner.email, sv: 0 }) }; };
  const asStaff = async () => { jar = { gr_operator: await signStaffToken({ staffId: staff.id, courseId: course.id, email: staff.email, sv: 0 }) }; };

  // ---------- 5 (first half). Course basics needs the full address ----------
  await asOwner();
  const early = await setupPOST(req('http://localhost/api/operator/setup', 'POST', { action: 'page_done', page: 'basics' }));
  ok('page_done basics without a street and ZIP → 409 "Add the course’s name and full address first."', early.status === 409 && (await early.json()).error === 'Add the course’s name and full address first.');

  // ---------- 1. the owner edits directly ----------
  const badZip = await opPatch({ address: '1 Fairway Dr', city: 'Mahwah', state: 'NJ', zipCode: '7430' });
  ok('a ZIP that isn’t 5 digits → 400 in plain words, nothing saved', badZip.status === 400 && /ZIP/.test(badZip.body.error) && (await prisma.course.findUniqueOrThrow({ where: { id: course.id } })).address === '', badZip.body);
  ok('a state not on the list → 400', (await opPatch({ state: 'Jersey' })).status === 400);
  ok('a blank name → 400', (await opPatch({ name: '  ' })).status === 400);
  const addr = await opPatch({ address: ' 1  Fairway Dr ', city: 'Mahwah', state: 'nj', zipCode: '07430' });
  const saved = await prisma.course.findUniqueOrThrow({ where: { id: course.id } });
  ok('the owner saves a full address: 200, trimmed, state upper case', addr.status === 200 && saved.address === '1 Fairway Dr' && saved.state === 'NJ' && saved.zipCode === '07430', { status: addr.status, body: addr.body.error, saved: [saved.address, saved.state, saved.zipCode] });
  const rows = await prisma.courseSettingChange.findMany({ where: { courseId: course.id }, orderBy: { field: 'asc' } });
  ok('every changed field is recorded with its old and new value, by the owner', rows.map(r => `${r.field}:${r.before}>${r.after}`).join('|') === 'address:>1 Fairway Dr|state:New Jersey>NJ|zipCode:>07430' && rows.every(r => r.actorType === 'operator' && r.actorId === owner.id && r.actorName === 'Pat Owner'), rows.map(r => `${r.field}:${r.before}>${r.after}`));
  const tz = await opPatch({ timezone: 'America/Chicago', phone: '201-555-0100' });
  ok('time zone and phone save directly too, and are recorded', tz.status === 200 && (await prisma.courseSettingChange.count({ where: { courseId: course.id, field: { in: ['timezone', 'phone'] } } })) === 2);

  // ---------- 5 (second half) ----------
  const basics = await setupPOST(req('http://localhost/api/operator/setup', 'POST', { action: 'page_done', page: 'basics' }));
  ok('…and now Course basics is done', basics.status === 200 && !!(await prisma.courseSetup.findUniqueOrThrow({ where: { courseId: course.id } })).basicsDoneAt);

  // ---------- 3. the booking link follows the name only before first go-live ----------
  const rn = await opPatch({ name: 'Pine Hollow' });
  const afterRename = await prisma.course.findUniqueOrThrow({ where: { id: course.id } });
  ok('never live: a rename moves the booking link with it (and never onto a slug another course holds)', rn.status === 200 && afterRename.name === 'Pine Hollow' && afterRename.slug === 'pine-hollow', afterRename.slug);
  ok('…the link change is recorded too', (await prisma.courseSettingChange.count({ where: { courseId: course.id, field: 'slug', after: 'pine-hollow' } })) === 1);
  await prisma.course.update({ where: { id: other.id }, data: { slug: 'oak-ridge' } });
  const clash = await opPatch({ name: 'Oak Ridge' });
  const afterClash = await prisma.course.findUniqueOrThrow({ where: { id: course.id } });
  ok('a name whose slug is taken gets the slug with a short suffix', clash.status === 200 && /^oak-ridge-[0-9a-f]{6}$/.test(afterClash.slug), afterClash.slug);
  await prisma.course.update({ where: { id: course.id }, data: { firstWentLiveAt: new Date() } });
  const live = await opPatch({ name: 'Mahwah Golf Club' });
  const afterLive = await prisma.course.findUniqueOrThrow({ where: { id: course.id } });
  ok('once it has been live, a rename keeps the booking link', live.status === 200 && afterLive.name === 'Mahwah Golf Club' && afterLive.slug === afterClash.slug, afterLive.slug);

  // ---------- 2. staff ----------
  await asStaff();
  const st = await opPatch({ name: 'Staff Name' });
  ok('a staff login can’t change the name (403)', st.status === 403 && (await prisma.course.findUniqueOrThrow({ where: { id: course.id } })).name === 'Mahwah Golf Club');
  ok('…nor the address', (await opPatch({ zipCode: '07401' })).status === 403);
  const back = await opPatch({ name: 'Mahwah Golf Club', address: '1 Fairway Dr', city: 'Mahwah', state: 'NJ', zipCode: '07430', phone: '201-555-0199' });
  ok('a staff form that sends them back unchanged still saves its own change', back.status === 200 && (await prisma.course.findUniqueOrThrow({ where: { id: course.id } })).phone === '201-555-0199', back.body);

  // ---------- 1 (feed) ----------
  const feed = await buildCourseFeed(course.id, { groups: ['changes'], money: false });
  const titles = feed?.items.map(i => i.title) ?? [];
  ok('admin sees the course’s own changes in the course feed, old → new', titles.includes('Course name changed by the course') && titles.includes('ZIP code changed by the course') && titles.includes('Booking link changed by the course') && !!feed?.items.find(i => i.title === 'Course name changed by the course' && i.detail === '“Oak Ridge” → “Mahwah Golf Club”'), titles);

  // ---------- 4. admin ----------
  const mgr = await prisma.adminUser.create({ data: { email: MAIL('admin'), name: 'Mia Manager', passwordHash: 'x', role: 'manager' } });
  const sup = await prisma.adminUser.create({ data: { email: MAIL('support'), name: 'Sam Support', passwordHash: 'x', role: 'support' } });
  jar = { admin_session: await signAdminToken({ adminId: mgr.id, email: mgr.email, name: mgr.name, role: 'manager', mfa: true, sv: 0 } as never) };
  const ad = await adPatch({ courseId: course.id, name: 'Mahwah GC', address: '2 Fairway Dr', city: 'Mahwah', state: 'NJ', zipCode: '07430-1234', timezone: 'America/New_York', phone: '201-555-0123' });
  const adSaved = await prisma.course.findUniqueOrThrow({ where: { id: course.id } });
  ok('admin (manager) edits name, address, time zone and phone', ad.status === 200 && adSaved.name === 'Mahwah GC' && adSaved.address === '2 Fairway Dr' && adSaved.zipCode === '07430-1234' && adSaved.timezone === 'America/New_York' && adSaved.phone === '201-555-0123', ad.body);
  ok('…the booking link stays (the course has been live)', adSaved.slug === afterClash.slug);
  ok('…and the admin audit log keeps it', (await prisma.adminAuditLog.count({ where: { courseId: course.id, action: 'course_settings' } })) >= 1);
  ok('admin: a bad ZIP → 400', (await adPatch({ courseId: course.id, zipCode: 'abc' })).status === 400);
  ok('admin: a time zone not on the list → 400', (await adPatch({ courseId: course.id, timezone: 'Mars/Base' })).status === 400);
  ok('admin: a whole form sent back with an older long state still saves (unchanged values aren’t re-checked)', await (async () => {
    await prisma.course.update({ where: { id: course.id }, data: { state: 'New Jersey' } });
    const r = await adPatch({ courseId: course.id, state: 'New Jersey', name: 'Mahwah GC', phone: '201-555-0124' });
    return r.status === 200;
  })());
  jar = { admin_session: await signAdminToken({ adminId: sup.id, email: sup.email, name: sup.name, role: 'support', mfa: true, sv: 0 } as never) };
  ok('admin support can’t edit (403)', (await adPatch({ courseId: course.id, name: 'Nope' })).status === 403);

  // ---------- 7. the booking link: unchanged name, and a course that is live now ----------
  jar = { admin_session: await signAdminToken({ adminId: mgr.id, email: mgr.email, name: mgr.name, role: 'manager', mfa: true, sv: 0 } as never) };
  const slugOf = async (id: string) => (await prisma.course.findUniqueOrThrow({ where: { id } })).slug;
  const same = await adPatch({ courseId: other.id, name: 'Taken', phone: '201-555-0150' });
  ok('admin: the same name sent back with another change leaves the booking link alone (never live)', same.status === 200 && (await slugOf(other.id)) === 'oak-ridge', await slugOf(other.id));
  const moved = await adPatch({ courseId: other.id, name: 'Birch Run' });
  ok('admin: a real rename before first live moves it', moved.status === 200 && (await slugOf(other.id)) === 'birch-run', await slugOf(other.id));
  await prisma.course.update({ where: { id: other.id }, data: { active: true, firstWentLiveAt: null, address: '9 Birch Rd', city: 'Mahwah', state: 'NJ', zipCode: '07430' } });
  const liveNow = await adPatch({ courseId: other.id, name: 'Cedar Point' });
  ok('admin: a course that is live now keeps its link on a rename, even with no first-live stamp', liveNow.status === 200 && (await slugOf(other.id)) === 'birch-run', await slugOf(other.id));
  ok('slugForRename: active → null; never live and not active → the new slug', slugForRename({ slug: 'a', firstWentLiveAt: null, active: true }, 'B', false, 'abc123') === null && slugForRename({ slug: 'a', firstWentLiveAt: null, active: false }, 'B', false, 'abc123') === 'b' && slugForRename({ slug: 'a', firstWentLiveAt: new Date(), active: false }, 'B', false, 'abc123') === null);

  // ---------- 6. address and sales tax ----------
  const rowOf = (id: string) => prisma.course.findUniqueOrThrow({ where: { id } });
  ok('admin: a course that is live now can’t have its street cleared (400)', await (async () => { const r = await adPatch({ courseId: other.id, address: '' }); return r.status === 400 && /full address/.test(r.body.error) && (await rowOf(other.id)).address === '9 Birch Rd'; })());
  await prisma.course.update({ where: { id: other.id }, data: { active: false } });
  ok('…a course that has never been live, with no sales tax, still can (setup asks again)', await (async () => { const r = await adPatch({ courseId: other.id, address: '' }); return r.status === 200 && (await rowOf(other.id)).address === ''; })());
  await prisma.course.update({ where: { id: other.id }, data: { shopTaxOn: true } });
  ok('…but not once sales tax is on: a change that leaves the address incomplete → 400', await (async () => { const r = await adPatch({ courseId: other.id, city: 'Ramsey' }); return r.status === 400 && /Sales tax/.test(r.body.error) && (await rowOf(other.id)).city === 'Mahwah'; })());
  ok('…and other settings still save on a course whose older address is incomplete', (await adPatch({ courseId: other.id, phone: '201-555-0160', address: '', city: 'Mahwah' })).status === 200);

  await prisma.course.update({ where: { id: course.id }, data: { state: 'NJ', zipCode: '07430', shopTaxOn: false } });
  await asOwner();
  const blank = await opPatch({ city: '' });
  ok('owner: a course that has been live can’t blank its city (400, nothing saved)', blank.status === 400 && /full address/.test(blank.body.error) && (await rowOf(course.id)).city === 'Mahwah', blank.body);
  ok('owner: with sales tax off, a new ZIP on a live course saves with no confirm', (await opPatch({ zipCode: '07431' })).status === 200 && (await rowOf(course.id)).zipCode === '07431');
  await prisma.course.update({ where: { id: course.id }, data: { shopTaxOn: true } });
  const noFlag = await opPatch({ zipCode: '07401' });
  ok('sales tax on, new ZIP, no confirm → 409 with the sentence, nothing saved', noFlag.status === 409 && noFlag.body.error === 'Sales tax at your register will use the new address. If it’s in a state you haven’t registered in, set that up under Payments → Sales tax.' && noFlag.body.error === TAX_ADDRESS_NOTICE && noFlag.body.confirm === 'taxAddress' && (await rowOf(course.id)).zipCode === '07431', noFlag.body);
  ok('…a confirm for a different address doesn’t pass (409)', (await opPatch({ zipCode: '07401', confirmTaxAddress: taxAddressKey('NJ', '07431') })).status === 409 && (await opPatch({ zipCode: '07401', confirmTaxAddress: true })).status === 409);
  const yes = await opPatch({ zipCode: '07401', confirmTaxAddress: taxAddressKey('NJ', '07401') });
  ok('…confirmed for that very address → saved, and recorded', yes.status === 200 && (await rowOf(course.id)).zipCode === '07401' && (await prisma.courseSettingChange.count({ where: { courseId: course.id, field: 'zipCode', after: '07401' } })) === 1, yes.body);
  ok('sales tax on: a new state needs the confirm too', (await opPatch({ state: 'NY' })).status === 409 && (await rowOf(course.id)).state === 'NJ');
  ok('sales tax on: a new street alone needs no confirm', (await opPatch({ address: '3 Fairway Dr' })).status === 200 && (await rowOf(course.id)).address === '3 Fairway Dr');
  ok('sales tax on: the whole address sent back unchanged with another change saves', (await opPatch({ address: '3 Fairway Dr', city: 'Mahwah', state: 'NJ', zipCode: '07401', phone: '201-555-0170' })).status === 200);
  ok('sales tax on: clearing the ZIP → 400', await (async () => { const r = await opPatch({ zipCode: '', confirmTaxAddress: taxAddressKey('NJ', '') }); return r.status === 400 && /Sales tax/.test(r.body.error) && (await rowOf(course.id)).zipCode === '07401'; })());
  jar = { admin_session: await signAdminToken({ adminId: mgr.id, email: mgr.email, name: mgr.name, role: 'manager', mfa: true, sv: 0 } as never) };
  const adNo = await adPatch({ courseId: course.id, state: 'NY', zipCode: '10001' });
  ok('admin: the same rule (409 with the sentence, nothing saved)', adNo.status === 409 && adNo.body.error === TAX_ADDRESS_NOTICE && adNo.body.confirm === 'taxAddress' && (await rowOf(course.id)).state === 'NJ', adNo.body);
  const adYes = await adPatch({ courseId: course.id, state: 'NY', zipCode: '10001', confirmTaxAddress: taxAddressKey('ny', '10001') });
  ok('admin: confirmed → saved', adYes.status === 200 && (await rowOf(course.id)).state === 'NY' && (await rowOf(course.id)).zipCode === '10001', adYes.body);
  const facts = { address: '1 A St', city: 'B', state: 'NJ', zipCode: '07430', active: false, firstWentLiveAt: null, shopTaxOn: false };
  ok('checkAddressChange: no address field changed → never refused, whatever the course', checkAddressChange({ ...facts, address: '', active: true, shopTaxOn: true }, { name: 'X' }, undefined).ok);
  ok('checkAddressChange: not live, no tax → anything goes', checkAddressChange(facts, { address: '', zipCode: '' }, undefined).ok);

  // ---------- 8. a range bucket and the range-balls flag, one write ----------
  await asOwner();
  ok('before any bucket, the flag is its default (true)', (await rowOf(course.id)).rangeBallsFree === true);
  const made = (await bucketPOST(req('http://localhost/api/operator/range-buckets', 'POST', { name: 'Small', balls: 30, priceCents: 500 })))!;
  const bucket = (await made.json()).bucket as { id: string };
  ok('adding the first bucket sets rangeBallsFree false in the same request', made.status === 200 && (await rowOf(course.id)).rangeBallsFree === false);
  const stop = (await bucketPATCH(req('http://localhost/api/operator/range-buckets', 'PATCH', { id: bucket.id, active: false })))!;
  ok('stopping the only bucket → none on sale → true', stop.status === 200 && (await rowOf(course.id)).rangeBallsFree === true);
  const again = (await bucketPATCH(req('http://localhost/api/operator/range-buckets', 'PATCH', { id: bucket.id, active: true })))!;
  ok('selling it again → false, in that request', again.status === 200 && (await rowOf(course.id)).rangeBallsFree === false);

  // ---------- 8 (catalog path). every writer of a bucket's `active` moves the flag; no client value sets it ----------
  await prisma.course.update({ where: { id: course.id }, data: { hasDrivingRange: true } });
  const listed = async () => { const r = (await checkoutOptionsGET())!; return ((await r.json()).range ?? []) as { id: string; priceCents: number }[]; };
  const item = (b: unknown) => itemPATCH(req('http://localhost/api/operator/shop-items', 'PATCH', b));
  ok('check-in lists the bucket at its list price', JSON.stringify((await listed()).map(b => b.priceCents)) === '[500]', await listed());
  await bucketPATCH(req('http://localhost/api/operator/range-buckets', 'PATCH', { id: bucket.id, active: false }));
  ok('hidden in Amenities: not listed, flag true', (await listed()).length === 0 && (await rowOf(course.id)).rangeBallsFree === true);
  const shown = (await item({ id: bucket.id, active: true }))!;
  ok('shown again from the pro-shop catalog (PATCH /api/operator/shop-items): the flag follows in that write', shown.status === 200 && (await rowOf(course.id)).rangeBallsFree === false, shown.status);
  ok('…and check-in prices it at the list price, never $0', JSON.stringify((await listed()).map(b => b.priceCents)) === '[500]', await listed());
  await item({ id: bucket.id, active: false });
  ok('hidden from the catalog → flag true', (await rowOf(course.id)).rangeBallsFree === true);
  const full = (await item({ id: bucket.id, name: 'Small', category: 'Range', priceCents: 600, active: true }))!;
  ok('a full catalog edit that shows it again → flag false, listed at the new price', full.status === 200 && (await rowOf(course.id)).rangeBallsFree === false && JSON.stringify((await listed()).map(b => b.priceCents)) === '[600]', { status: full.status, listed: await listed() });
  const del = (await itemDELETE(req('http://localhost/api/operator/shop-items', 'DELETE', { id: bucket.id })))!;
  ok('deleting a bucket from the catalog hides it → flag true', del.status === 200 && (await del.json()).hidden === true && (await rowOf(course.id)).rangeBallsFree === true);
  await item({ id: bucket.id, active: true });
  const sent = await opPatch({ rangeBallsFree: true, phone: '201-555-0180' });
  ok('the settings route ignores rangeBallsFree from a client (the rest of the save goes through)', sent.status === 200 && (await rowOf(course.id)).rangeBallsFree === false && (await rowOf(course.id)).phone === '201-555-0180', sent.body);
  ok('…a listed bucket still rings up at its price', JSON.stringify((await listed()).map(b => b.priceCents)) === '[600]');
  jar = { admin_session: await signAdminToken({ adminId: mgr.id, email: mgr.email, name: mgr.name, role: 'manager', mfa: true, sv: 0 } as never) };
  ok('admin’s settings route ignores it too', (await adPatch({ courseId: course.id, rangeBallsFree: true, phone: '201-555-0181' })).status === 200 && (await rowOf(course.id)).rangeBallsFree === false);

  // ---------- 6 (switch). sales tax can't be turned on with part of the address missing ----------
  await prisma.course.update({ where: { id: other.id }, data: { shopTaxOn: false, address: '', city: 'Mahwah', state: 'NJ', zipCode: '07430' } });
  const on = await setTaxOn(other.id, true);
  ok('setTaxOn(true) with no street → refused in plain words, still off', !on.ok && /address is incomplete/.test(on.error) && (await rowOf(other.id)).shopTaxOn === false, on);
  ok('setTaxOn(false) is never refused', (await setTaxOn(other.id, false)).ok);

  await clean();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await clean().catch(() => {}); process.exit(1); });
