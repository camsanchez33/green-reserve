// OUTREACH-LOCK (Cam 2026-12-02): contact with courses is off by default; while off, nothing emails a course that has
// not engaged with us — sendOutreachEmail(), the call-booked email and the Inquiries page's own emails; only the owner
// turns it on, typing ALLOW, with a fresh second factor each time; turning it off needs neither; each change writes one
// audit row in the same transaction; the table is company side (kept by the launch wipe). Resend is stubbed: every
// email is captured, none leaves. Needs a database. Run: npx tsx scripts/outreach-lock-db-test.ts
import { NextRequest } from 'next/server';

// The postal address must be set so the only thing that can stop an outreach send is the lock (set before lib/email loads).
process.env.OUTREACH_POSTAL_ADDRESS = '1 Test Way, Testville, NY 10000';
process.env.RESEND_API_KEY = 're_test_not_a_real_key';
type Sent = { to: string; subject: string };
const sent: Sent[] = [];
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('resend').Resend = class { emails = { send: async (o: Sent) => { sent.push(o); return { data: { id: 'stub' }, error: null }; } }; };
// next/headers only works inside a real request: the route reads this jar instead.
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

import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
let failed = 0;
const check = (label: string, ok: boolean, detail?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); if (!ok) failed++; };
const TAG = 'outreachlocktest';
const INQ = { contactTitle: '', phone: '+19195550153', address: '', zipCode: '', courseType: '', lookingFor: [] as string[], city: 'Testville', state: 'NY', firstName: 'Sam', lastName: 'Reed', contactName: 'Sam Reed' };

async function cleanup() {
  await prisma.courseInquiry.deleteMany({ where: { courseName: { startsWith: TAG } } });
  await prisma.course.deleteMany({ where: { slug: { startsWith: TAG } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  const admins = await prisma.adminUser.findMany({ where: { email: { startsWith: TAG } }, select: { id: true } });
  await prisma.adminAuditLog.deleteMany({ where: { adminId: { in: admins.map(a => a.id) } } });
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.outreachContactLock.deleteMany({});
}

async function main() {
  const { outreachLockState, setOutreachContact, validateLockChange, courseEngaged, OutreachLockedError, OUTREACH_LOCK_ID } = await import('../src/lib/outreach-lock');
  const { sendOutreachEmail } = await import('../src/lib/email');
  const { scheduleCall, sendPathEmail } = await import('../src/lib/course-path-server');
  const { KEPT_TABLES, WIPED_TABLES } = await import('../src/lib/data-reset');
  const { signAdminToken } = await import('../src/lib/admin-session');
  const { signOwnerToken } = await import('../src/lib/owner-session');
  const route = await import('../src/app/api/admin/outreach/contact-lock/route');

  await cleanup();
  const owner = await prisma.adminUser.create({ data: { email: `${TAG}+owner@t.local`, name: 'Lock Owner', passwordHash: 'x', role: 'owner', active: true } });
  const manager = await prisma.adminUser.create({ data: { email: `${TAG}+mgr@t.local`, name: 'Lock Manager', passwordHash: 'x', role: 'manager', active: true } });
  const actor = { adminId: owner.id, name: owner.name };
  const ADMIN = { id: manager.id, name: manager.name };

  check('OutreachContactLock is in KEPT_TABLES, not WIPED_TABLES', (KEPT_TABLES as readonly string[]).includes('OutreachContactLock') && !(WIPED_TABLES as readonly string[]).includes('OutreachContactLock'));

  // ── Off by default: sendOutreachEmail ──
  check('no row: contact is off', (await outreachLockState()).allowed === false);
  const mail = { to: 'gm@course.test', subject: 'Hello', paragraphs: ['Hi.'] };
  let err: unknown = null;
  try { await sendOutreachEmail(mail); } catch (e) { err = e; }
  check('off: sendOutreachEmail refuses with OutreachLockedError and nothing is sent', err instanceof OutreachLockedError && sent.length === 0, String(err));

  // ── Engagement ──
  const cold = await prisma.courseInquiry.create({ data: { ...INQ, status: 'lead', source: 'Cold outreach', email: 'gm@cold.test', courseName: `${TAG} Cold Pines` } });
  const formIn = await prisma.courseInquiry.create({ data: { ...INQ, email: 'gm@form.test', courseName: `${TAG} Form Oaks` } });
  const demo = await prisma.courseInquiry.create({ data: { ...INQ, source: 'Demo booking', email: 'gm@demo.test', courseName: `${TAG} Demo Hills` } });
  check('engaged: an inquiry form (no source) and a Cal.com booking came to us', (await courseEngaged(formIn.id)) && (await courseEngaged(demo.id)));
  check('engaged: a course we added (Cold outreach) has not', !(await courseEngaged(cold.id)));

  // ── Off: the Inquiries page's emails to a cold course ──
  const when = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const booked = await scheduleCall(cold.id, { scheduledAt: when, emailContact: true }, ADMIN.name);
  check('off: booking a call with a cold lead books it but sends no email, and says why', booked.ok && booked.emailSent === false && /Contact with courses is off/.test(String(booked.emailError)) && sent.length === 0, booked);
  // Moved along by hand (Talking) with no call: still cold.
  await prisma.courseInquiry.update({ where: { id: cold.id }, data: { status: 'in_review' } });
  const wrote = await sendPathEmail(cold.id, { subject: 'Following up', body: 'Hi Sam,' }, ADMIN);
  check('off: Write to them on a cold course moved to Talking by hand → 409, nothing sent or recorded', !wrote.ok && wrote.status === 409 && sent.length === 0 && (await prisma.pipelineEmail.count({ where: { inquiryId: cold.id } })) === 0, wrote);
  // A course that came to us is emailed whatever the lock says.
  const demoBooked = await scheduleCall(demo.id, { scheduledAt: when, emailContact: true }, ADMIN.name);
  check('off: a course that booked on Cal.com still gets its call email', demoBooked.ok && demoBooked.emailSent === true && sent.some(s => s.to === 'gm@demo.test'), demoBooked);
  // They replied: engaged.
  await prisma.outreachTouch.create({ data: { inquiryId: cold.id, at: new Date(), channel: 'email', direction: 'in' } });
  check('engaged: a reply from them counts', await courseEngaged(cold.id));
  const wrote2 = await sendPathEmail(cold.id, { subject: 'Following up', body: 'Hi Sam,' }, ADMIN);
  check('off: once they replied, Write to them goes', wrote2.ok && sent.some(s => s.to === 'gm@cold.test'), wrote2);

  // ── The body of a change ──
  check('validate: no allowed → error', 'error' in validateLockChange({}));
  check('validate: allowed as a string → error', 'error' in validateLockChange({ allowed: 'true' }));
  check('validate: on without ALLOW → error', 'error' in validateLockChange({ allowed: true }));
  check('validate: on with allow (lower case) → error', 'error' in validateLockChange({ allowed: true, confirm: 'allow' }));
  check('validate: on with ALLOW → ok', JSON.stringify(validateLockChange({ allowed: true, confirm: 'ALLOW' })) === '{"allowed":true}');
  check('validate: off needs no word', JSON.stringify(validateLockChange({ allowed: false })) === '{"allowed":false}');

  // ── The route ──
  const put = (body: unknown) => route.PUT(new NextRequest('http://localhost/api/admin/outreach/contact-lock', { method: 'PUT', body: JSON.stringify(body) }));
  jar = {};
  check('route: GET signed out → 401', (await route.GET()).status === 401);
  check('route: PUT signed out → 401', (await put({ allowed: false })).status === 401);
  jar = { admin_session: await signAdminToken({ adminId: manager.id, email: manager.email, name: manager.name, role: 'manager', mfa: true, sv: 0 }) };
  const mg = await route.GET();
  check('route: a manager can read the lock (pipeline area)', mg.status === 200 && ((await mg.json()) as { lock: { allowed: boolean } }).lock.allowed === false);
  check('route: a manager cannot turn it on → 403', (await put({ allowed: true, confirm: 'ALLOW' })).status === 403);
  check('route: a manager cannot turn it off either → 403', (await put({ allowed: false })).status === 403);
  // An employee door session claiming owner is not the owner (only gr_owner makes one).
  jar = { admin_session: await signAdminToken({ adminId: owner.id, email: owner.email, name: owner.name, role: 'owner', mfa: true, sv: 0 }) };
  check('route: the owner on the employee cookie is no session at all → 401', (await put({ allowed: false })).status === 401);
  const signedIn = new Date();
  const s = await prisma.ownerSession.create({ data: { adminId: owner.id, method: 'totp', createdAt: signedIn, stepUpAt: signedIn, expiresAt: new Date(Date.now() + 3600_000) } });
  jar = { gr_owner: await signOwnerToken(s.id, owner.id, s.expiresAt) };
  check('route: owner, on without ALLOW → 400', (await put({ allowed: true })).status === 400);
  const noFresh = await put({ allowed: true, confirm: 'ALLOW' });
  check('route: owner, on with ALLOW but no fresh confirm → 403 step_up, still off', noFresh.status === 403 && ((await noFresh.json()) as { code?: string }).code === 'step_up' && !(await outreachLockState()).allowed);
  await prisma.ownerSession.update({ where: { id: s.id }, data: { stepUpAt: new Date(), stepUpFresh: true } });
  const onRes = await put({ allowed: true, confirm: 'ALLOW' });
  check('route: owner, on with ALLOW and a fresh confirm → 200, on', onRes.status === 200 && ((await onRes.json()) as { lock: { allowed: boolean } }).lock.allowed === true);
  check('route: the confirm was used up', !(await prisma.ownerSession.findUniqueOrThrow({ where: { id: s.id } })).stepUpFresh);
  check('route: on again without a new confirm → 403 (every ON asks)', (await put({ allowed: true, confirm: 'ALLOW' })).status === 403);
  const offRes = await put({ allowed: false });
  check('route: owner, off with no confirm → 200, off', offRes.status === 200 && !(await outreachLockState()).allowed);
  const routeAudits = await prisma.adminAuditLog.count({ where: { adminId: owner.id, action: 'outreach_contact' } });
  check('route: two changes, two audit rows', routeAudits === 2, routeAudits);
  await prisma.adminAuditLog.deleteMany({ where: { adminId: owner.id } });
  await prisma.outreachContactLock.deleteMany({});

  // ── Off: the other ways a cold course could be emailed (manager session) ──
  jar = { admin_session: await signAdminToken({ adminId: manager.id, email: manager.email, name: manager.name, role: 'manager', mfa: true, sv: 0 }) };
  const inquiries = await import('../src/app/api/admin/inquiries/route');
  const post = (body: unknown) => inquiries.POST(new NextRequest('http://localhost/api/admin/inquiries', { method: 'POST', body: JSON.stringify(body) }), undefined as never);
  for (const src of ['Inbound form', 'Demo booking']) {
    check(`add a lead: source '${src}' (means it came to us) → 400`, (await post({ action: 'create_lead', courseName: `${TAG} Fake ${src}`, email: 'gm@fake.test', source: src })).status === 400);
  }
  const addedRes = await post({ action: 'create_lead', courseName: `${TAG} Added Glen`, email: 'gm@added.test', source: 'Referral', city: 'Glen', state: 'NY' });
  check('add a lead: a Referral is added, and it is cold', addedRes.status === 200 && !(await courseEngaged(((await addedRes.json()) as { id: string }).id)));
  // Said yes by hand, then Create course and send setup link: refused before anything is made.
  const yes = await prisma.courseInquiry.create({ data: { ...INQ, status: 'in_review', source: 'Cold outreach', email: 'gm@yes.test', courseName: `${TAG} Yes Links` } });
  const setup = await import('../src/app/api/admin/course-setup/route');
  const { setupV2Switch } = await import('../src/lib/onboarding-switch');
  if (setupV2Switch.isOn()) {
    const sres = await setup.POST(new NextRequest('http://localhost/api/admin/course-setup', { method: 'POST', body: JSON.stringify({ action: 'create_and_send', inquiryId: yes.id, courseName: 'Yes Links', city: 'Testville', state: 'NY', ownerName: 'Sam Reed', ownerEmail: 'gm@yes.test' }) }), undefined as never);
    check('setup link: a cold course Said yes by hand → 409, no course made, nothing sent', sres.status === 409 && !(await prisma.courseInquiry.findUniqueOrThrow({ where: { id: yes.id } })).builtCourseId && !sent.some(x => x.to === 'gm@yes.test'), { status: sres.status, body: await sres.clone().json().catch(() => null) });
  }
  // Declined after a hand move: no decline email to a course that never engaged.
  // The control: a course that came to us IS sent its decline, so the flag below really asks for one.
  const formNo = await prisma.courseInquiry.create({ data: { ...INQ, status: 'in_review', email: 'gm@formno.test', courseName: `${TAG} Form No` } });
  const fres = await post({ action: 'reject', id: formNo.id, sendEmail: true });
  check('decline (control): a course that came to us gets its decline email', fres.status === 200 && ((await fres.json()) as { emailSent?: boolean }).emailSent === true && sent.some(x => x.to === 'gm@formno.test'));
  const dres = await post({ action: 'reject', id: yes.id, sendEmail: true });
  const djson = (await dres.json().catch(() => ({}))) as { emailSent?: boolean; emailError?: string };
  check('decline: no email to a cold course moved along by hand, and it says why', dres.status === 200 && djson.emailSent === false && /Contact with courses is off/.test(String(djson.emailError)) && !sent.some(x => x.to === 'gm@yes.test'), { status: dres.status, djson });
  // The older Manual build route: refused before anything is made.
  const cc = await import('../src/app/api/admin/create-course/route');
  const ccold = await prisma.courseInquiry.create({ data: { ...INQ, status: 'lead', source: 'Cold outreach', email: 'gm@manual.test', courseName: `${TAG} Manual Dunes` } });
  const ccres = await cc.POST(new NextRequest('http://localhost/api/admin/create-course', { method: 'POST', body: JSON.stringify({ courseName: `${TAG} Manual Dunes`, contactName: 'Sam Reed', contactEmail: `${TAG}+manual@t.local`, contactPhone: '5550100', inquiryId: ccold.id }) }), undefined as never);
  const ccjson = (await ccres.clone().json().catch(() => ({}))) as { error?: string };
  check('manual build: a cold lead → 409 for the lock, no owner login made, nothing sent', ccres.status === 409 && /Contact with courses is off/.test(String(ccjson.error)) && !(await prisma.courseOperator.findUnique({ where: { email: `${TAG}+manual@t.local` } })) && !sent.some(x => x.to === `${TAG}+manual@t.local`), ccres.status);
  // Send dashboard access on a course built from a cold inquiry by hand (contact was on then, off now): 409.
  const op = await prisma.courseOperator.create({ data: { name: 'Sam Reed', email: `${TAG}+built@t.local`, password: 'x' } });
  const built = await prisma.course.create({ data: { name: `${TAG} Built Pines`, slug: `${TAG}-built`, operatorId: op.id, address: '1', city: 'Testville', state: 'NY', zipCode: '10000', holes: 9, timezone: 'America/New_York' } });
  const bInq = await prisma.courseInquiry.create({ data: { ...INQ, status: 'building', source: 'Cold outreach', email: `${TAG}+built@t.local`, courseName: `${TAG} Built Pines`, builtCourseId: built.id } });
  const ares = await post({ action: 'send_dashboard_access', id: bInq.id });
  const ajson = (await ares.json().catch(() => ({}))) as { error?: string };
  check('dashboard access: a course built from a cold inquiry → 409 for the lock, nothing sent', ares.status === 409 && /Contact with courses is off/.test(String(ajson.error)) && !sent.some(x => x.to === `${TAG}+built@t.local`), { status: ares.status, ajson });

  // ── On, audited (the lib) ──
  const on = await setOutreachContact(actor, true);
  check('on: changed, allowed, who and when', on.changed && on.state.allowed && on.state.changedBy === 'Lock Owner' && !!on.state.changedAt);
  const audits1 = await prisma.adminAuditLog.findMany({ where: { adminId: owner.id, action: 'outreach_contact' } });
  check('on: one audit row, before off and after on', audits1.length === 1 && (audits1[0].before as { allowed: boolean }).allowed === false && (audits1[0].after as { allowed: boolean }).allowed === true && audits1[0].targetId === OUTREACH_LOCK_ID, audits1);
  sent.length = 0;
  err = null;
  try { await sendOutreachEmail(mail); } catch (e) { err = e; }
  check('on: sendOutreachEmail goes through', err === null && sent.some(x => x.to === mail.to), String(err));
  const cold2 = await prisma.courseInquiry.create({ data: { ...INQ, status: 'lead', source: 'Referral', email: 'gm@cold2.test', courseName: `${TAG} Cold Ridge` } });
  const booked2 = await scheduleCall(cold2.id, { scheduledAt: when, emailContact: true }, ADMIN.name);
  check('on: booking a call with a cold lead sends its email', booked2.ok && booked2.emailSent === true, booked2);

  const again = await setOutreachContact(actor, true);
  check('on again: no change, no second audit row', !again.changed && (await prisma.adminAuditLog.count({ where: { adminId: owner.id, action: 'outreach_contact' } })) === 1);

  // ── Off, audited ──
  const off = await setOutreachContact(actor, false);
  check('off: changed and off', off.changed && !off.state.allowed);
  check('off: second audit row', (await prisma.adminAuditLog.count({ where: { adminId: owner.id, action: 'outreach_contact' } })) === 2);
  err = null;
  try { await sendOutreachEmail(mail); } catch (e) { err = e; }
  check('off again: refuses', err instanceof OutreachLockedError);

  // ── No change without its audit row: a failed audit write rolls the switch back ──
  let threw = false;
  try { await setOutreachContact({ adminId: 'no-such-admin', name: 'Ghost' }, true); } catch { threw = true; }
  check('audit fails (unknown admin): the change throws and contact stays off', threw && (await outreachLockState()).allowed === false);

  await cleanup();
}

main()
  .catch(e => { console.error(e); failed++; })
  .finally(async () => {
    await prisma.$disconnect();
    console.log(failed ? `\n${failed} FAILED` : '\nall passed');
    process.exit(failed ? 1 : 0);
  });
