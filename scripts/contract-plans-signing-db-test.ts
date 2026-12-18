// #795 (Cam 2026-12-17): courses pick their own contract plan. Against a real database, through the real routes:
//   - while the plans agreement is not current, signing works as before and no plan is asked or recorded;
//   - once live, signing the operator agreement needs a plan; trial, one-year (its bonus place waits for Cam) and month-to-month;
//   - the owner route: a trial moves to one-year or month-to-month, month-to-month to one-year, never off one-year;
//     staff refused; a course with no plan is sent to the signing step.
//   npx tsx scripts/contract-plans-signing-db-test.ts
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
nextServer.after = () => {};

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prisma } from '../src/lib/prisma';
import { signToken } from '../src/lib/auth';
import { ownerMayChoose } from '../src/lib/contract-plan-terms';
let claimLaunchBonus: Lib['claimLaunchBonus'];

// The agreements are read from <cwd>/legal/documents. This test runs from a scratch copy in which v2027-01-01 is
// published (no draft marker), as it will be after Cam's approval, so the plans are live the real way.
const REPO = process.cwd();
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'cps795-'));
fs.cpSync(path.join(REPO, 'legal'), path.join(SCRATCH, 'legal'), { recursive: true });
const oaFile = path.join(SCRATCH, 'legal/documents/operator-agreement/2027-01-01.md');
fs.writeFileSync(oaFile, fs.readFileSync(oaFile, 'utf8').replace('draft: true', 'counselWaived: 2026-12-18 by test'));
process.chdir(SCRATCH);
type Lib = typeof import('../src/lib/contract-plans');
let contractPlansLive: Lib['contractPlansLive'], setContractPlansLiveForTests: Lib['setContractPlansLiveForTests'];
let signableDocuments: typeof import('../src/lib/agreements')['signableDocuments'];
// The sign route pulls in the PDF renderer (courtesy copies, sent after the response); this test never renders one.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Mod = require('module');
const realLoad = Mod._load;
const stub: unknown = new Proxy(function () { return stub; }, { get: (_t, k) => (k === '__esModule' ? false : stub), apply: () => stub });
Mod._load = function (id: string, ...rest: unknown[]) { return id.startsWith('@react-pdf/') ? stub : realLoad.call(this, id, ...rest); };
type Route = (req?: NextRequest) => Promise<Response>;
let signGET: Route, signPOST: Route, planGET: Route, planPOST: Route;

let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`PASS  ${name}`);
  else { failed++; console.log(`FAIL  ${name}`, detail === undefined ? '' : JSON.stringify(detail)); }
}
const TAG = 'cps795';

async function cleanup() {
  const cs = await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } });
  const ids = cs.map(c => c.id);
  await prisma.agreementAcceptance.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.launchBonusClaim.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

async function owner(n: string) {
  const op = await prisma.courseOperator.create({ data: { name: `Owner ${n}`, email: `${TAG}-${n}@test.local`, password: 'x' } });
  const course = await prisma.course.create({ data: { name: `Signing ${n}`, slug: `${TAG}-${n}`, operatorId: op.id } });
  return { op, course, login: async () => { jar = { gr_operator: await signToken({ operatorId: op.id, email: op.email, sv: 0 }) }; } };
}

const all = (v: boolean) => Object.fromEntries(signableDocuments().map(d => [d.document, v]));
const signBody = (extra: Record<string, unknown> = {}) => ({ legalName: 'Test Golf LLC', signerName: 'Pat Owner', signerTitle: 'Owner', accept: all(true), scrolledToEnd: all(true), authorityAttested: true, marketingOptOut: true, ...extra });
const post = (url: string, body: unknown) => new NextRequest(`http://localhost${url}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const json = async (r: Response) => ({ status: r.status, body: await r.json().catch(() => ({})) as Record<string, unknown> });

async function main() {
  ({ contractPlansLive, setContractPlansLiveForTests, claimLaunchBonus } = await import('../src/lib/contract-plans'));
  ({ signableDocuments } = await import('../src/lib/agreements'));
  ({ GET: signGET, POST: signPOST } = await import('../src/app/api/operator/sign/route') as unknown as { GET: Route; POST: Route });
  ({ GET: planGET, POST: planPOST } = await import('../src/app/api/operator/contract-plan/route') as unknown as { GET: Route; POST: Route });
  await cleanup();
  check('ownerMayChoose: trial → one year / month-to-month; month-to-month → one year; never off one year', ownerMayChoose('trial', 'one_year') && ownerMayChoose('trial', 'month_to_month') && !ownerMayChoose('trial', 'trial') && ownerMayChoose('month_to_month', 'one_year') && !ownerMayChoose('month_to_month', 'trial') && !ownerMayChoose('one_year', 'month_to_month') && !ownerMayChoose('one_year', 'trial') && ownerMayChoose('', 'trial'));
  check('with v2027-01-01 published, the plans are live and it is the operator agreement to sign', contractPlansLive() === true && signableDocuments().find(d => d.document === 'operator_agreement')?.version === '2027-01-01');
  setContractPlansLiveForTests(false);

  // ── Not live: signing as before ──
  const a = await owner('a'); await a.login();
  const ga = await json(await signGET(new NextRequest('http://localhost/api/operator/sign')));
  check('not live: the signing step asks no plan', ga.status === 200 && ga.body.planChoice === null, ga.body.planChoice);
  const sa = await json(await signPOST(post('/api/operator/sign', signBody())));
  check('not live: signing works with no plan and records none', sa.status === 200 && (await prisma.course.findUnique({ where: { id: a.course.id } }))?.contractPlan === '', sa);
  check('not live: the owner can’t choose here', (await planPOST(post('/api/operator/contract-plan', { plan: 'one_year' }))).status === 409);

  setContractPlansLiveForTests(null);
  // ── Live: a plan is required when signing ──
  const b = await owner('b'); await b.login();
  // Cam 2026-12-18: a plan with no picked date starts on the course's own day (a non-Eastern course, to tell them apart).
  // A zone whose date differs from New York's right now (one of the two always does), so an Eastern default can't pass.
  const { termDay } = await import('../src/lib/contract-plans');
  const signedFrom = new Date();
  const zone = termDay('Pacific/Honolulu', signedFrom).getTime() !== termDay('America/New_York', signedFrom).getTime() ? 'Pacific/Honolulu' : 'Pacific/Kiritimati';
  await prisma.course.update({ where: { id: b.course.id }, data: { timezone: zone } });
  const gb = await json(await signGET(new NextRequest('http://localhost/api/operator/sign')));
  check('live: the signing step asks for a plan', (gb.body.planChoice as { needed?: boolean } | null)?.needed === true, gb.body.planChoice);
  const nb = await json(await signPOST(post('/api/operator/sign', signBody())));
  check('live: signing without a plan is refused and nothing is signed', nb.status === 400 && (await prisma.agreementAcceptance.count({ where: { courseId: b.course.id } })) === 0, nb);
  const sb = await json(await signPOST(post('/api/operator/sign', signBody({ plan: 'trial' }))));
  const cb = await prisma.course.findUnique({ where: { id: b.course.id } });
  const dayAt = [termDay(zone, signedFrom).getTime(), termDay(zone, new Date()).getTime()];
  const eastern = termDay('America/New_York', signedFrom).getTime();
  check('live: signing with the trial records it from the course’s own day, ending 30 days on', sb.status === 200 && cb?.contractPlan === 'trial' && !!cb.contractStartedAt && dayAt.includes(cb.contractStartedAt.getTime()) && cb.contractStartedAt.getTime() !== eastern
    && cb.trialEndsAt?.getTime() === cb.contractStartedAt.getTime() + 30 * 86_400_000, { sb, plan: cb?.contractPlan, start: cb?.contractStartedAt, dayAt, zone });
  const pb = await json(await planGET());
  check('owner route: a trial is told its last day to choose one year for a bonus place', pb.body.bonusChoiceUntil === cb?.trialEndsAt?.toISOString() && typeof pb.body.nextBonusCents === 'number', pb.body);
  await prisma.course.update({ where: { id: b.course.id }, data: { bonusChoiceUntil: new Date('2026-01-01T00:00:00Z') } });
  const shut = await json(await planGET());
  check('owner route: past its last day, no bonus day and no figure', shut.body.bonusChoiceUntil === null && shut.body.nextBonusCents === null, shut.body);
  await prisma.course.update({ where: { id: b.course.id }, data: { bonusChoiceUntil: cb?.trialEndsAt ?? null } });
  // The window open but no place left for this course (it held one and gave it up): no day, no figure.
  const rel = await prisma.launchBonusClaim.create({ data: { courseId: b.course.id, tier: 'next', slot: 9, amountCents: 600000, claimedBy: 'test', releasedAt: new Date(), releasedBy: 'test', releaseNote: 'test' } });
  const held = await json(await planGET());
  check('owner route: a course that can’t get a place is never told a last day', held.body.bonusChoiceUntil === null && held.body.nextBonusCents === null, held.body);
  await prisma.launchBonusClaim.delete({ where: { id: rel.id } });
  check('owner route: a trial may choose one year or month-to-month', JSON.stringify(pb.body.canChoose) === '["one_year","month_to_month"]', pb.body);
  check('owner route: a trial can’t pick the trial again', (await planPOST(post('/api/operator/contract-plan', { plan: 'trial' }))).status === 409);
  const mb = await json(await planPOST(post('/api/operator/contract-plan', { plan: 'month_to_month' })));
  check('owner route: the trial moves to month-to-month', mb.status === 200 && (await prisma.course.findUnique({ where: { id: b.course.id } }))?.contractPlan === 'month_to_month', mb);
  const yb = await json(await planPOST(post('/api/operator/contract-plan', { plan: 'one_year' })));
  check('owner route: month-to-month moves to one year; not live yet, so no slot is claimed', yb.status === 200 && (yb.body.bonus as { why?: string } | null)?.why === 'not_live' && (await prisma.launchBonusClaim.count({ where: { courseId: b.course.id } })) === 0, yb);
  await prisma.course.update({ where: { id: b.course.id }, data: { firstWentLiveAt: new Date(), active: true, liveStatus: 'live' } });
  check('Cam claims the slot once it is live on one year', (await claimLaunchBonus(b.course.id, 'Cam')).claimed === true && (await prisma.launchBonusClaim.count({ where: { courseId: b.course.id, releasedAt: null } })) === 1);
  check('owner route: one year can’t be left by the owner', (await planPOST(post('/api/operator/contract-plan', { plan: 'month_to_month' }))).status === 409 && (await prisma.course.findUnique({ where: { id: b.course.id } }))?.contractPlan === 'one_year');

  // One year at signing, before go-live: recorded, the place waits.
  const c = await owner('c'); await c.login();
  const sc = await json(await signPOST(post('/api/operator/sign', signBody({ plan: 'one_year' }))));
  check('live: signing with one year records it; the slot waits for go-live', sc.status === 200 && (sc.body.bonus as { why?: string } | null)?.why === 'not_live' && (await prisma.course.findUnique({ where: { id: c.course.id } }))?.contractPlan === 'one_year' && (await prisma.launchBonusClaim.count({ where: { courseId: c.course.id } })) === 0, sc);
  const again = await json(await signPOST(post('/api/operator/sign', signBody({ plan: 'month_to_month' }))));
  check('signing again changes nothing (already signed, plan kept)', again.status === 200 && (await prisma.course.findUnique({ where: { id: c.course.id } }))?.contractPlan === 'one_year', again);

  // A test course, and a course that gave up its slot, can still choose one year (no bonus, no loop).
  const t = await owner('t'); await t.login();
  await prisma.course.update({ where: { id: t.course.id }, data: { isTest: true } });
  const gt = await json(await signGET(new NextRequest('http://localhost/api/operator/sign')));
  const st = await json(await signPOST(post('/api/operator/sign', signBody({ plan: 'trial' }))));
  const yt = await json(await planPOST(post('/api/operator/contract-plan', { plan: 'one_year' })));
  check('a test course is quoted no bonus and can choose one year, claiming nothing', (gt.body.planChoice as { nextBonusCents?: unknown } | null)?.nextBonusCents === null && st.status === 200 && yt.status === 200 && (await prisma.launchBonusClaim.count({ where: { courseId: t.course.id } })) === 0, { gt: gt.body.planChoice, st: st.status, yt });

  // A live course choosing one year itself never takes a place: it waits for Cam (Cam 2026-12-18).
  const q = await owner('q'); await q.login();
  await json(await signPOST(post('/api/operator/sign', signBody({ plan: 'trial' }))));
  await prisma.course.update({ where: { id: q.course.id }, data: { active: true, liveStatus: 'live', firstWentLiveAt: new Date() } });
  const yq = await json(await planPOST(post('/api/operator/contract-plan', { plan: 'one_year' })));
  check('a live course choosing one year is saved, and its place waits for Cam', yq.status === 200 && (yq.body.bonus as { why?: string } | null)?.why === 'needs_owner' && (await prisma.course.findUnique({ where: { id: q.course.id } }))?.contractPlan === 'one_year' && (await prisma.launchBonusClaim.count({ where: { courseId: q.course.id } })) === 0, yq);
  // Signing with one year while live: saved, nothing claimed.
  const lv = await owner('lv'); await lv.login();
  await prisma.course.update({ where: { id: lv.course.id }, data: { active: true, liveStatus: 'live', firstWentLiveAt: new Date() } });
  const slv = await json(await signPOST(post('/api/operator/sign', signBody({ plan: 'one_year' }))));
  check('signing one year while live saves the plan and claims nothing', slv.status === 200 && slv.body.planSaved === true && (slv.body.bonus as { why?: string } | null)?.why === 'needs_owner' && (await prisma.launchBonusClaim.count({ where: { courseId: lv.course.id } })) === 0, slv);


  // The older one-click accept (no signer name) never counts as signing the plans agreement.
  const k = await owner('k'); await k.login();
  await prisma.course.update({ where: { id: k.course.id }, data: { contractPlan: 'trial', trialEndsAt: new Date(Date.now() + 86_400_000) } });
  const oaDoc = signableDocuments().find(x => x.document === 'operator_agreement')!;
  await prisma.agreementAcceptance.create({ data: { courseId: k.course.id, document: 'operator_agreement', version: oaDoc.version, textHash: oaDoc.hash, signerName: '', signerTitle: '', signerEmail: 'k@test.local', ip: '127.0.0.1', userAgent: 't' } });
  const pk = await json(await planPOST(post('/api/operator/contract-plan', { plan: 'one_year' })));
  check('a one-click accept with no signer name can’t choose a plan', pk.status === 409 && (await prisma.course.findUnique({ where: { id: k.course.id } }))?.contractPlan === 'trial', pk);

  // The owner's change is recorded.
  check('owner changes are recorded in CourseSettingChange', (await prisma.courseSettingChange.count({ where: { courseId: b.course.id, field: 'contractPlan' } })) === 3);

  // A course that signed only the older agreement can't choose here (Publish starts its re-sign window).
  const e = await owner('e'); await e.login();
  await prisma.course.update({ where: { id: e.course.id }, data: { contractPlan: 'trial', trialEndsAt: new Date(Date.now() + 86_400_000) } });
  await prisma.agreementAcceptance.create({ data: { courseId: e.course.id, document: 'operator_agreement', version: '2026-12-01', textHash: 'x', signerName: 'Pat', signerTitle: 'Owner', signerEmail: 'e@test.local', ip: '127.0.0.1', userAgent: 't' } });
  const ge = await json(await planGET());
  const pe = await json(await planPOST(post('/api/operator/contract-plan', { plan: 'one_year' })));
  check('a course signed only on the older agreement gets no choices and can’t claim', JSON.stringify(ge.body.canChoose) === '[]' && pe.status === 409 && (await prisma.launchBonusClaim.count({ where: { courseId: e.course.id } })) === 0, { ge: ge.body.canChoose, pe });

  // An archived course never claims.
  const f = await owner('f'); await f.login();
  await prisma.course.update({ where: { id: f.course.id }, data: { archivedAt: new Date() } });
  const sf = await json(await signPOST(post('/api/operator/sign', signBody({ plan: 'one_year' }))));
  check('an archived course signs without a plan and claims nothing', sf.status === 200 && (await prisma.course.findUnique({ where: { id: f.course.id } }))?.contractPlan === '' && (await prisma.launchBonusClaim.count({ where: { courseId: f.course.id } })) === 0, sf);

  // A course with no plan is sent to the signing step; staff are refused.
  const d = await owner('d'); await d.login();
  check('owner route: a course with no plan is sent to sign', (await planPOST(post('/api/operator/contract-plan', { plan: 'one_year' }))).status === 409);
  check('owner route: an unknown plan is a 400', (await planPOST(post('/api/operator/contract-plan', { plan: 'forever' }))).status === 400);
  jar = {};
  check('owner route: signed out is a 401', (await planPOST(post('/api/operator/contract-plan', { plan: 'one_year' }))).status === 401);

  await cleanup();
  process.chdir(REPO);
  fs.rmSync(SCRATCH, { recursive: true, force: true });
  console.log(failed ? `\n${failed} FAILED` : '\ncontract-plans-signing: all passed');
  process.exitCode = failed ? 1 : 0;
}

main().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exitCode = 1; }).finally(() => prisma.$disconnect());
