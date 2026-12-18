// LAUNCH-BONUS (Cam 2026-12-18: only he takes a place): the admin contract-plans route's gates, through the real route.
// The claim action is owner-only (second factor) with step-up; a manager, a forged employee cookie, a signed-out caller
// and a stale step-up claim nothing; the overview lists live one-year courses waiting, and drops one once claimed.
// Needs Postgres with no launch-bonus claims. Run: npx tsx scripts/contract-plans-admin-claim-db-test.ts
import { NextRequest } from 'next/server';
let jar: Record<string, string> = {};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextHeaders = require('next/headers');
nextHeaders.headers = async () => new Headers({ 'user-agent': 'test-browser' });
nextHeaders.cookies = async () => ({
  get: (n: string) => (jar[n] ? { name: n, value: jar[n] } : undefined),
  getAll: () => Object.entries(jar).map(([name, value]) => ({ name, value })),
  has: (n: string) => n in jar, set: () => {},
});
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextServer = require('next/server');
nextServer.after = () => {};
import { prisma } from '../src/lib/prisma';
import { signAdminToken } from '../src/lib/admin-session';
import { signOwnerToken } from '../src/lib/owner-session';

const TAG = 'cpclaimtest';
let failed = 0;
const check = (label: string, ok: boolean, detail?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` — ${JSON.stringify(detail)}`}`); if (!ok) failed++; };
async function cleanup() {
  await prisma.ownerSession.deleteMany({ where: { admin: { email: { startsWith: TAG } } } }).catch(() => {});
  await prisma.launchBonusClaim.deleteMany({ where: { course: { slug: { startsWith: TAG } } } });
  await prisma.adminAuditLog.deleteMany({ where: { admin: { email: { startsWith: TAG } } } }).catch(() => {});
  await prisma.course.deleteMany({ where: { slug: { startsWith: TAG } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: TAG } } });
}
async function course(n: string, extra: Record<string, unknown> = {}) {
  const op = await prisma.courseOperator.create({ data: { name: `Op ${n}`, email: `${TAG}-${n}@test.local`, password: 'x' } });
  return prisma.course.create({ data: { name: `RV ${n}`, slug: `${TAG}-${n}`, operatorId: op.id, firstWentLiveAt: new Date(), active: true, liveStatus: 'live', ...extra } as never });
}
const post = (b: unknown) => new NextRequest('http://localhost/api/admin/contract-plans', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
const get = () => new NextRequest('http://localhost/api/admin/contract-plans');
const json = async (r: Response) => ({ status: r.status, body: await r.json().catch(() => ({})) as Record<string, unknown> });

async function main() {
  await cleanup();
  if (await prisma.launchBonusClaim.count()) throw new Error('needs an empty LaunchBonusClaim table');
  const { POST, GET } = await import('../src/app/api/admin/contract-plans/route');
  const mgr = await prisma.adminUser.create({ data: { name: `${TAG} mgr`, email: `${TAG}-mgr@test.local`, passwordHash: 'x', role: 'manager', active: true, areas: ['courses'], areasSetAt: new Date() } });
  const own = await prisma.adminUser.create({ data: { name: `${TAG} owner`, email: `${TAG}-own@test.local`, passwordHash: 'x', role: 'owner', active: true } });
  const asManager = async () => { jar = { admin_session: await signAdminToken({ adminId: mgr.id, email: mgr.email, name: mgr.name, role: 'manager', mfa: true, sv: 0 }) }; };
  const asOwner = async (stepUp: boolean) => {
    const s = await prisma.ownerSession.create({ data: { adminId: own.id, method: 'totp', expiresAt: new Date(Date.now() + 3600_000), stepUpAt: stepUp ? new Date() : new Date(Date.now() - 3600_000) } });
    jar = { gr_owner: await signOwnerToken(s.id, own.id, s.expiresAt) };
  };
  // An employee token that claims role owner + mfa (forged claims on a manager row): role comes from the row.
  const asFakeOwner = async () => { jar = { admin_session: await signAdminToken({ adminId: mgr.id, email: mgr.email, name: mgr.name, role: 'owner', mfa: true, sv: 0 }) }; };

  const a = await course('a', { contractPlan: 'one_year', contractStartedAt: new Date() });
  const claims = (id: string) => prisma.launchBonusClaim.count({ where: { courseId: id } });

  await asManager();
  const m1 = await json(await POST(post({ action: 'claim', courseId: a.id })));
  check('manager: claim is 403, nothing claimed', m1.status === 403 && (await claims(a.id)) === 0, m1);
  const m2 = await json(await POST(post({ action: 'set', courseId: a.id, plan: 'one_year' })));
  check('manager: set one_year is 403, nothing claimed', m2.status === 403 && (await claims(a.id)) === 0, m2);
  const b = await course('b');
  const m3 = await json(await POST(post({ action: 'set', courseId: b.id, plan: 'trial' })));
  check('manager: set trial is 200, no claim', m3.status === 200 && (await claims(b.id)) === 0, m3);
  // Cam 2026-12-18: term dates are the course's own day. The plan card opens on the course's today, and a picked day
  // is stored as that date at 00:00 UTC.
  // A zone whose date differs from UTC's right now (one of the two always does), so a UTC "today" can't pass.
  const { todayIn } = await import('../src/lib/course-time');
  const utcDay = new Date().toISOString().slice(0, 10);
  const zone = todayIn('Pacific/Honolulu') !== utcDay ? 'Pacific/Honolulu' : 'Pacific/Kiritimati';
  await prisma.course.update({ where: { id: b.id }, data: { timezone: zone } });
  const gb = await json(await GET(new NextRequest(`http://localhost/api/admin/contract-plans?courseId=${b.id}`)));
  const shown = (gb.body.course as { today?: string })?.today;
  check('the plan card opens on the course’s own today', shown === todayIn(zone) && shown !== utcDay, { zone, shown, utcDay });
  const m3d = await json(await POST(post({ action: 'set', courseId: b.id, plan: 'trial', startedAt: '2026-12-01' })));
  const bd = await prisma.course.findUnique({ where: { id: b.id } });
  check('a picked start is stored as that calendar day', m3d.status === 200 && bd?.contractStartedAt?.toISOString() === '2026-12-01T00:00:00.000Z' && bd.trialEndsAt?.toISOString() === '2026-12-31T00:00:00.000Z', { m3d, start: bd?.contractStartedAt });
  await asFakeOwner();
  const f1 = await json(await POST(post({ action: 'claim', courseId: a.id })));
  check('employee cookie claiming owner role: claim 403', f1.status === 403 && (await claims(a.id)) === 0, f1);
  const f2 = await json(await POST(post({ action: 'set', courseId: a.id, plan: 'one_year' })));
  check('employee cookie claiming owner role: set one_year 403', f2.status === 403 && (await claims(a.id)) === 0, f2);
  jar = {};
  const n1 = await json(await POST(post({ action: 'claim', courseId: a.id })));
  check('signed out: claim 401', n1.status === 401 && (await claims(a.id)) === 0, n1);

  await asOwner(false);
  const o1 = await json(await POST(post({ action: 'claim', courseId: a.id })));
  check('owner, stale step-up: claim 403 step_up, nothing claimed', o1.status === 403 && o1.body.code === 'step_up' && (await claims(a.id)) === 0, o1);
  const o2 = await json(await POST(post({ action: 'set', courseId: a.id, plan: 'one_year' })));
  check('owner, stale step-up: set one_year 403 step_up', o2.status === 403 && o2.body.code === 'step_up' && (await claims(a.id)) === 0, o2);

  // Overview: waiting list
  const t = await course('test', { isTest: true, contractPlan: 'one_year' });
  const arch = await course('arch', { archivedAt: new Date(), contractPlan: 'one_year' });
  const off = await course('off', { active: false, liveStatus: 'draft', contractPlan: 'one_year' });
  const mtm = await course('mtm', { contractPlan: 'month_to_month' });
  await asManager();
  const g1 = await json(await GET(get()));
  const ids = ((g1.body.waiting as { id: string }[]) ?? []).map(w => w.id);
  check('overview waiting: lists the live one-year course only', ids.includes(a.id) && ![t.id, arch.id, off.id, mtm.id, b.id].some(x => ids.includes(x)), g1.body.waiting);
  const early = await course('early', { contractPlan: 'one_year', contractStartedAt: new Date('2026-01-02T12:00:00Z') });
  const late = await course('late', { contractPlan: 'one_year', contractStartedAt: new Date('2026-01-01T00:00:00Z'), bonusChoiceUntil: new Date('2026-01-31T00:00:00Z'), oneYearChosenAt: new Date('2026-02-01T00:00:00Z') });
  const g0 = await json(await GET(get()));
  const w0 = (g0.body.waiting as { id: string; since: string }[]) ?? [];
  check('overview waiting: leaves out a course that chose one year too late', !w0.some(w => w.id === late.id) && w0.some(w => w.id === early.id), w0);
  check('overview waiting: earliest one-year start first, with its date', w0[0]?.id === early.id && w0[0].since === '2026-01-02T12:00:00.000Z' && w0.findIndex(w => w.id === a.id) > 0, w0);
  await prisma.course.update({ where: { id: early.id }, data: { contractPlan: '' } });
  const m4 = await json(await POST(post({ action: 'set', courseId: a.id, plan: 'month_to_month' })));
  check('manager: taking a course off one year is 403', m4.status === 403 && (await prisma.course.findUnique({ where: { id: a.id } }))?.contractPlan === 'one_year', m4);

  await asOwner(true);
  const o3 = await json(await POST(post({ action: 'claim', courseId: a.id })));
  check('owner with step-up: claim takes the first place', o3.status === 200 && (o3.body.bonus as { claimed?: boolean; tier?: string })?.claimed === true && (await claims(a.id)) === 1, o3);
  const g2 = await json(await GET(get()));
  check('overview waiting: gone once claimed', !((g2.body.waiting as { id: string }[]) ?? []).some(w => w.id === a.id), g2.body.waiting);
  const o4 = await json(await POST(post({ action: 'claim', courseId: t.id })));
  const o5 = await json(await POST(post({ action: 'claim', courseId: arch.id })));
  const o6 = await json(await POST(post({ action: 'claim', courseId: off.id })));
  const o7 = await json(await POST(post({ action: 'claim', courseId: mtm.id })));
  check('owner claim refuses test / archived / offline / not one-year', [o4, o5, o6, o7].every(r => (r.body.bonus as { claimed?: boolean })?.claimed === false) && (await prisma.launchBonusClaim.count({ where: { courseId: { in: [t.id, arch.id, off.id, mtm.id] } } })) === 0, [o4.body, o5.body, o6.body, o7.body]);
  const o8 = await json(await POST(post({ action: 'set', courseId: b.id, plan: 'one_year' })));
  check('owner recording one year on a live course takes no place (it waits for the claim)', o8.status === 200 && (o8.body.bonus as { why?: string })?.why === 'needs_owner' && (await claims(b.id)) === 0, o8);
  const audit = await prisma.adminAuditLog.findMany({ where: { action: 'launch_bonus_claim', courseId: a.id } }).catch(e => String(e));
  check('claim audited', Array.isArray(audit) && audit.length === 1, audit);

  await prisma.ownerSession.deleteMany({ where: { adminId: own.id } });
  await cleanup();
  console.log(failed ? `\n${failed} FAILED` : '\ncontract-plans-admin-claim: all passed');
  process.exitCode = failed ? 1 : 0;
}
main().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exitCode = 1; }).finally(() => prisma.$disconnect());
