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

  await clean();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await clean().catch(() => {}); process.exit(1); });
