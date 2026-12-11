// Onboarding v2, go-live approval (Cam 2026-12-03): askToGoLive's stamp carries its conditions in the write, so a
// Set live or an archive landing between its read and its write leaves no request and sends no email; archiving a
// ready course clears the request, and a restored course can ask again.
// Run: npx tsx scripts/golive-approval-race-db-test.ts (needs DATABASE_URL; CI runs it against a throwaway Postgres)
type Sent = { to: string; subject: string };
const sent: Sent[] = [];
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('resend').Resend = class { emails = { send: async (o: Sent) => { sent.push(o); return { data: { id: 'stub' }, error: null }; } }; };
import { prisma } from '../src/lib/prisma';
import { setCounterModeForTests } from '../src/lib/counter-mode';
// COUNTER-ON (2026-12-11): written for counter mode off (steps 4-6 as answers); pinned off for this run.
setCounterModeForTests(false);
import { goLive, askToGoLive } from '../src/lib/course-golive';
import { archivePair, restorePair } from '../src/lib/lifecycle';
import { currentVersion } from '../src/lib/agreements';
import { ownerSetupView } from '../src/lib/setup-owner';

let failed = 0;
const ok = (name: string, cond: boolean, detail?: unknown) => { if (cond) console.log(`PASS  ${name}`); else { failed++; console.log(`FAIL  ${name}`, detail ?? ''); } };

const TAG = `garace${Date.now().toString(36)}`;
const SCHEDULE = { tierName: 'standard', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTime: '07:00', endTime: '17:00', intervalMinutes: 10, greenFeeWeekdayCents: 4000, greenFeeWeekendCents: 5000 };

// Runs `hook` once, right after askToGoLive's state read (the only Course read selecting name, archivedAt and firstWentLiveAt).
let hook: null | (() => Promise<void>) = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(prisma as any).$use(async (params: any, next: any) => {
  const r = await next(params);
  const sel = params.args?.select;
  if (hook && params.model === 'Course' && sel?.name && sel?.archivedAt && sel?.firstWentLiveAt) { const h = hook; hook = null; await h(); }
  return r;
});

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.courseSettingChange.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.agreementAcceptance.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTimeSchedule.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}
async function mk(slug: string, operatorId: string) {
  const c = await prisma.course.create({ data: { name: `${TAG} ${slug}`, slug: `${TAG}-${slug}`, address: '1 Main St', city: 'Town', state: 'VT', zipCode: '05001', operatorId, stripeAccountActive: true, setup: { create: { ratesDoneAt: new Date(), cancelDoneAt: new Date() } } } });
  await prisma.agreementAcceptance.create({ data: { courseId: c.id, document: 'operator_agreement', version: currentVersion('operator_agreement'), textHash: 'x', signerName: 'Jo', signerTitle: 'Owner', signerEmail: `${TAG}@t.local` } });
  await prisma.teeTimeSchedule.create({ data: { ...SCHEDULE, courseId: c.id } });
  return c;
}
const state = async (id: string) => {
  const c = await prisma.course.findUniqueOrThrow({ where: { id }, include: { setup: true } });
  return { active: c.active, archived: !!c.archivedAt, readyAt: c.setup?.readyAt ?? null, audit: await prisma.courseSettingChange.count({ where: { courseId: id, field: 'setup.readyToGoLive' } }) };
};
const alerts = () => sent.filter(m => /is ready to go live$/.test(m.subject)).length;

(async () => {
  await cleanup();
  const op = await prisma.courseOperator.create({ data: { name: 'Race Owner', email: `${TAG}+o@t.local`, password: 'x' } });
  const owner = { operatorId: op.id, name: 'Race Owner' };

  const a = await mk('a', op.id);
  hook = async () => { await goLive(a.id, { kind: 'admin', adminId: 'x', name: 'Admin' }); };
  sent.length = 0;
  const ra = await askToGoLive(a.id, owner);
  const sa = await state(a.id);
  ok('Set live between the read and the write: 409 already live, nothing stamped, no audit row, no email', !ra.ok && ra.status === 409 && ra.error === 'This course is already live.' && sa.active && sa.readyAt === null && sa.audit === 0 && alerts() === 0, { ra, sa, sent: sent.length });

  const b = await mk('b', op.id);
  hook = async () => { await archivePair(b.id, 'Admin'); };
  sent.length = 0;
  const rb = await askToGoLive(b.id, owner);
  const sb = await state(b.id);
  ok('archive between the read and the write: 409 archived, nothing stamped, no email', !rb.ok && rb.status === 409 && /archived/.test(rb.error) && sb.archived && sb.readyAt === null && sb.audit === 0 && alerts() === 0, { rb, sb });

  const c = await mk('c', op.id);
  sent.length = 0;
  const rc = await askToGoLive(c.id, owner);
  ok('control (no race): ok, stamped once, one alert', rc.ok && !!(await state(c.id)).readyAt && alerts() === 1, rc);
  const ar = await archivePair(c.id, 'Admin');
  ok('archiving a ready course clears the request', ar.ok && (await state(c.id)).readyAt === null, ar);
  await restorePair(c.id, 'Admin');
  const v = await ownerSetupView(c.id, { isOwner: true });
  ok('…restored: not waiting, and the owner can ask again', v?.waitingForApproval === false && v?.canPressGoLive === true, { w: v?.waitingForApproval, p: v?.canPressGoLive });

  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `golive-approval-race: ${failed} FAILED` : 'golive-approval-race: all passed');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
