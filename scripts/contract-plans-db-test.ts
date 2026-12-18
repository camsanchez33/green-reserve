// CONTRACT-PLANS and LAUNCH-BONUS (2026-12-17), against a database: the first one-year course claims the $10,000
// slot, the next nine the $6,000 slots, the eleventh none; a test course never claims; a course claims at most once;
// twelve courses signing at the same instant still fill exactly 1 + 9 distinct slots; the database itself refuses a
// second live claim on a slot or a slot out of range; a released $6,000 slot goes to the next one-year course, a released $10,000 one never; a trial ends
// after 30 days and the cron moves it to month-to-month; a trial converted by hand is left alone; FOOD-1 items keep
// their section through an edit.
// Needs a database. Run: npx tsx scripts/contract-plans-db-test.ts
import { prisma } from '../src/lib/prisma';
import { deleteTestCourse } from '../src/lib/data-reset';
import { claimOnGoLive } from '../src/lib/contract-plans';
import { setContractPlan, bonusSlots, endTrials, releaseLaunchBonus, claimLaunchBonus, oneYearOn, termDay, bonusWindowOk, HoldsBonusError, PlanChangedError } from '../src/lib/contract-plans';
import { createItems, updateItem } from '../src/lib/shop-catalog';

const TAG = 'contractdbtest';
let failed = 0;
const check = (label: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  if (!ok) failed++;
};

async function cleanup() {
  await prisma.launchBonusClaim.deleteMany({ where: { course: { slug: { startsWith: TAG } } } });
  await prisma.shopItem.deleteMany({ where: { course: { slug: { startsWith: TAG } } } });
  await prisma.course.deleteMany({ where: { slug: { startsWith: TAG } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

/** Cam 2026-12-18: a plan change never claims; the claim is his separate step (claimLaunchBonus). */
async function planAndClaim(id: string, change: Parameters<typeof setContractPlan>[1], by: string) {
  const r = await setContractPlan(id, change, by);
  return r && change.plan === 'one_year' ? { ...r, bonus: await claimLaunchBonus(id, by) } : r;
}

async function course(n: string, isTest = false, live = true) {
  const op = await prisma.courseOperator.create({ data: { name: `Op ${n}`, email: `${TAG}-${n}@test.local`, password: 'x' } });
  return prisma.course.create({ data: { name: `Contract ${n}`, slug: `${TAG}-${n}`, operatorId: op.id, isTest, ...(live ? { firstWentLiveAt: new Date(), active: true, liveStatus: 'live' } : {}) } });
}

async function main() {
  await cleanup();
  if (await prisma.launchBonusClaim.count()) throw new Error('This test needs an empty LaunchBonusClaim table (use a scratch database).');

  // ── A test course never claims ──
  const t = await course('test', true);
  const rt = await planAndClaim(t.id, { plan: 'one_year' }, 'tester');
  check('a test course on one-year claims no bonus', rt?.bonus?.claimed === false && rt.bonus.why === 'test_course', rt);

  // ── First, then nine, then none ──
  const a = await course('a');
  const ra = await planAndClaim(a.id, { plan: 'one_year', startedAt: new Date('2027-01-15T12:00:00Z') }, 'tester');
  check('the first one-year course claims the $10,000 first slot', ra?.bonus?.claimed === true && ra.bonus.tier === 'first' && ra.bonus.amountCents === 1_000_000, ra);
  const ac = await prisma.course.findUnique({ where: { id: a.id } });
  check('one-year: plan, start and end (the day before the anniversary) recorded', ac?.contractPlan === 'one_year' && ac.contractEndsAt?.toISOString().slice(0, 10) === '2028-01-14' && ac.trialEndsAt === null, ac);
  const again = await planAndClaim(a.id, { plan: 'one_year' }, 'tester');
  check('the same course again: no second claim', again?.bonus?.claimed === false && again.bonus.why === 'already_claimed', again);

  // Review of #786: a course holding a live slot can't leave one-year (month-to-month has no bonus).
  let held = false;
  try { await setContractPlan(a.id, { plan: 'month_to_month' }, 'tester'); } catch (e) { held = e instanceof HoldsBonusError; }
  check('a one-year course holding a slot cannot move to month-to-month', held && (await prisma.course.findUnique({ where: { id: a.id } }))?.contractPlan === 'one_year');
  held = false;
  try { await setContractPlan(a.id, { plan: 'trial' }, 'tester'); } catch (e) { held = e instanceof HoldsBonusError; }
  check('… nor to a trial', held);

  // Twelve more at the same instant: exactly nine get the $6,000 slots, in distinct slots, the rest none.
  const many = await Promise.all(Array.from({ length: 12 }, (_, i) => course(`m${i}`)));
  const results = await Promise.all(many.map(c => planAndClaim(c.id, { plan: 'one_year' }, 'tester')));
  const won = results.filter(r => r?.bonus?.claimed);
  const slots = new Set(won.map(r => (r!.bonus as { slot: number }).slot));
  check('twelve at once: exactly nine claim', won.length === 9, results.map(r => r?.bonus));
  check('… each a $6,000 "next" slot, slots 1 to 9, none shared', won.every(r => (r!.bonus as { tier: string; amountCents: number }).tier === 'next' && (r!.bonus as { amountCents: number }).amountCents === 600_000) && slots.size === 9 && [...slots].every(s => s >= 1 && s <= 9), [...slots]);
  check('… the other three are told none are left', results.filter(r => r?.bonus?.claimed === false && r.bonus.why === 'none_left').length === 3);
  const v = await bonusSlots();
  check('slots view: first 0 of 1 left, next 0 of 9 left', v.tiers.find(x => x.tier === 'first')?.remaining === 0 && v.tiers.find(x => x.tier === 'next')?.remaining === 0, v.tiers);
  check('every course whose plan was set still shows one-year', (await prisma.course.count({ where: { slug: { startsWith: `${TAG}-m` }, contractPlan: 'one_year' } })) === 12);

  // ── The database holds the cap whatever writes the row ──
  const x = await course('x');
  let refused = false;
  try { await prisma.launchBonusClaim.create({ data: { courseId: x.id, tier: 'next', slot: 3, amountCents: 600_000 } }); } catch { refused = true; }
  check('the database refuses a second live claim on a taken slot', refused);
  refused = false;
  try { await prisma.launchBonusClaim.create({ data: { courseId: x.id, tier: 'next', slot: 10, amountCents: 600_000 } }); } catch { refused = true; }
  check('the database refuses a slot past the cap', refused);
  refused = false;
  try { await prisma.launchBonusClaim.create({ data: { courseId: x.id, tier: 'first', slot: 2, amountCents: 1_000_000 } }); } catch { refused = true; }
  check('the database refuses a second "first" slot', refused);

  // ── A released slot goes to the next one-year course; the released course keeps its record ──
  const claimB = await prisma.launchBonusClaim.findFirst({ where: { tier: 'next', releasedAt: null }, orderBy: { slot: 'asc' } });
  check('release frees a slot', !!claimB && (await releaseLaunchBonus(claimB.id, 'owner', 'ended early')));
  check('releasing twice does nothing', !!claimB && !(await releaseLaunchBonus(claimB.id, 'owner', 'again')));
  const rx = await planAndClaim(x.id, { plan: 'one_year' }, 'tester');
  check('the next one-year course takes the freed slot', rx?.bonus?.claimed === true && (rx.bonus as { slot: number }).slot === claimB?.slot, rx);
  const rel = await claimLaunchBonus(claimB!.courseId, 'tester');
  check('the released course does not claim again', rel.claimed === false && rel.why === 'already_claimed', rel);
  const moved = await setContractPlan(claimB!.courseId, { plan: 'month_to_month' }, 'tester');
  check('once its slot is freed, the course can move to month-to-month', moved?.plan === 'month_to_month');

  // ── Trials ──
  const tr = await course('trial');
  const start = new Date('2026-12-01T00:00:00Z');
  await setContractPlan(tr.id, { plan: 'trial', startedAt: start }, 'tester');
  const trc = await prisma.course.findUnique({ where: { id: tr.id } });
  check('trial: ends 30 days after it starts, no bonus', trc?.contractPlan === 'trial' && trc.trialEndsAt?.toISOString() === '2026-12-31T00:00:00.000Z' && !(await prisma.launchBonusClaim.findUnique({ where: { courseId: tr.id } })), trc);
  check('a term day is the course’s own calendar day', termDay('America/New_York', new Date('2026-12-02T02:00:00Z')).toISOString() === '2026-12-01T00:00:00.000Z'
    && termDay('America/Los_Angeles', new Date('2026-12-02T07:30:00Z')).toISOString() === '2026-12-01T00:00:00.000Z' && termDay('America/New_York', new Date('2026-12-02T15:00:00Z')).toISOString() === '2026-12-02T00:00:00.000Z');
  const conv = await course('convert');
  await setContractPlan(conv.id, { plan: 'trial', startedAt: start }, 'tester');
  await setContractPlan(conv.id, { plan: 'month_to_month', startedAt: new Date('2026-12-20T12:00:00Z') }, 'tester');
  const before = await endTrials(new Date('2026-12-30T12:00:00Z'));
  check('the cron leaves a trial that has not ended', before.moved === 0 && (await prisma.course.findUnique({ where: { id: tr.id } }))?.contractPlan === 'trial');
  // Cam 2026-12-18: term dates are the course's own day. 10 PM Dec 30 in New York is Dec 31 in UTC: not ended there yet.
  const nyEve = await endTrials(new Date('2026-12-31T03:00:00Z'));
  check('a trial ends on the course’s own day, not UTC’s', nyEve.moved === 0 && (await prisma.course.findUnique({ where: { id: tr.id } }))?.contractPlan === 'trial');
  const after = await endTrials(new Date('2027-01-01T00:00:00Z'));
  const trd = await prisma.course.findUnique({ where: { id: tr.id } });
  check('an ended trial moves to month-to-month, starting the day the trial ended', after.moved === 1 && trd?.contractPlan === 'month_to_month' && trd.contractStartedAt?.toISOString() === '2026-12-31T00:00:00.000Z' && trd.trialEndsAt === null, { after, trd });
  const cv = await prisma.course.findUnique({ where: { id: conv.id } });
  check('a trial converted by hand is left as chosen', cv?.contractPlan === 'month_to_month' && cv.contractStartedAt?.toISOString() === '2026-12-20T12:00:00.000Z', cv);
  check('oneYearOn: a Feb 29 start ends Feb 28 the next year', oneYearOn(new Date('2028-02-29T12:00:00Z')).toISOString().slice(0, 10) === '2029-02-28');

  // ── FOOD-1: an item's section ──
  const shop = await course('shop');
  const made = await createItems(shop.id, [{ name: 'Hot dog', priceCents: 450, taxCategory: 'food', section: 'snack_bar' }, { name: 'Glove', priceCents: 1800 }, { name: 'Odd', priceCents: 100, section: 'kitchen' }]);
  const rows = made.ok ? await prisma.shopItem.findMany({ where: { id: { in: made.ids } }, orderBy: { name: 'asc' } }) : [];
  check('a new item keeps the section it was given; none or an unknown one is the pro shop', rows.map(r => `${r.name}:${r.section}`).join() === 'Glove:pro_shop,Hot dog:snack_bar,Odd:pro_shop', rows.map(r => `${r.name}:${r.section}`));
  const dog = rows.find(r => r.name === 'Hot dog')!;
  await updateItem(shop.id, dog.id, { name: 'Hot dog', category: '', priceCents: 500 });
  check('an edit that does not name the section keeps it', (await prisma.shopItem.findUnique({ where: { id: dog.id } }))?.section === 'snack_bar');
  await updateItem(shop.id, dog.id, { name: 'Hot dog', category: '', priceCents: 500, section: 'pro_shop' });
  check('an edit can move it', (await prisma.shopItem.findUnique({ where: { id: dog.id } }))?.section === 'pro_shop');

  // ── Re-review of #786: one-year and month-to-month saved on the same course at the same instant ──
  await cleanup();
  let bad = 0;
  for (let i = 0; i < 20; i++) {
    const r = await course(`race${i}`);
    await Promise.allSettled([planAndClaim(r.id, { plan: 'one_year' }, 'tester'), setContractPlan(r.id, { plan: i % 2 ? 'trial' : 'month_to_month' }, 'tester')]);
    const rc = await prisma.course.findUnique({ where: { id: r.id }, select: { contractPlan: true } });
    const live = await prisma.launchBonusClaim.count({ where: { courseId: r.id, releasedAt: null } });
    if (rc?.contractPlan !== 'one_year' && live > 0) bad++;
    await prisma.launchBonusClaim.deleteMany({ where: { courseId: r.id } });
  }
  check('a one-year save racing a move off one-year never leaves a non-one-year course holding a slot (20 tries)', bad === 0, { bad });
  // A freed bonus record still blocks deleting the course (RESTRICT, and deleteTestCourse says so).
  const fr = await course('freed');
  await planAndClaim(fr.id, { plan: 'one_year' }, 'tester');
  const frc = await prisma.launchBonusClaim.findFirst({ where: { courseId: fr.id } });
  await releaseLaunchBonus(frc!.id, 'tester', 'test');
  await prisma.course.update({ where: { id: fr.id }, data: { isTest: true } });
  const del = await deleteTestCourse(fr.id, `Contract freed`, 'tester');
  check('a test course with a freed bonus record is not deleted (409), record kept', !del.ok && del.status === 409 && !!(await prisma.course.findUnique({ where: { id: fr.id } })) && !!(await prisma.launchBonusClaim.findUnique({ where: { id: frc!.id } })), del);
  let fkRestrict = false;
  try { await prisma.course.delete({ where: { id: fr.id } }); } catch { fkRestrict = true; }
  check('the claim foreign key refuses a raw course delete (RESTRICT)', fkRestrict);
  await prisma.launchBonusClaim.deleteMany({ where: { courseId: fr.id } });
  // Cam 2026-12-17: the $10,000 slot is one-time; freed, it is not offered again and the next course gets $6,000.
  const f1 = await course('first1');
  const rf1 = await planAndClaim(f1.id, { plan: 'one_year' }, 'tester');
  const f1c = await prisma.launchBonusClaim.findFirst({ where: { courseId: f1.id } });
  await releaseLaunchBonus(f1c!.id, 'tester', 'test');
  const f2 = await course('first2');
  const rf2 = await planAndClaim(f2.id, { plan: 'one_year' }, 'tester');
  const vf = await bonusSlots();
  check('a freed $10,000 slot is never offered again: the next course gets $6,000', rf1?.bonus?.claimed === true && rf1.bonus.tier === 'first' && rf2?.bonus?.claimed === true && rf2.bonus.tier === 'next' && vf.tiers.find(x => x.tier === 'first')?.remaining === 0, { rf1: rf1?.bonus, rf2: rf2?.bonus, tiers: vf.tiers });
  let once = false;
  try { await prisma.launchBonusClaim.create({ data: { courseId: (await course('first3')).id, tier: 'first', slot: 1, amountCents: 1_000_000 } }); } catch { once = true; }
  check('the database refuses a second $10,000 row even after the first was freed', once);
  await prisma.launchBonusClaim.deleteMany({ where: { courseId: { in: [f1.id, f2.id] } } });
  // Cam 2026-12-17/18: a slot is never taken by signing; only once live, by Cam.
  const pre = await course('prelive', false, false);
  const rp = await planAndClaim(pre.id, { plan: 'one_year' }, 'tester');
  check('a course not yet live on one year claims nothing yet', rp?.bonus?.claimed === false && rp.bonus.why === 'not_live' && (await prisma.launchBonusClaim.count({ where: { courseId: pre.id } })) === 0, rp);
  await prisma.course.update({ where: { id: pre.id }, data: { firstWentLiveAt: new Date(), active: true, liveStatus: 'live' } });
  const goLiveAt = new Date(Date.now() + 3 * 86_400_000);
  await prisma.course.update({ where: { id: pre.id }, data: { firstWentLiveAt: goLiveAt } });
  const byManager = await claimOnGoLive(pre.id, 'tester', true);
  const preAfter = await prisma.course.findUniqueOrThrow({ where: { id: pre.id } });
  check('Set live claims nothing (the place waits for Cam)', byManager?.bonus.claimed === false && byManager.bonus.why === 'needs_owner' && (await prisma.launchBonusClaim.count({ where: { courseId: pre.id } })) === 0, byManager);
  const goDay = termDay(preAfter.timezone, goLiveAt);
  check('the one-year term starts the course’s own day it first went live', byManager?.termStartedAt === goDay.toISOString() && preAfter.contractStartedAt?.getTime() === goDay.getTime() && preAfter.contractEndsAt?.getTime() === oneYearOn(goDay).getTime(), preAfter);
  const gl = await claimOnGoLive(pre.id, 'tester', false);
  const cl = await claimLaunchBonus(pre.id, 'Cam');
  check('Cam’s claim takes its slot, and a later Set live doesn’t move the term', cl.claimed === true && gl?.termStartedAt === null && (await prisma.launchBonusClaim.count({ where: { courseId: pre.id, releasedAt: null } })) === 1, gl);
  check('going live again claims nothing more', (await claimOnGoLive(pre.id, 'tester', false))?.bonus.claimed === false && (await prisma.launchBonusClaim.count({ where: { courseId: pre.id } })) === 1);
  // Review of #796: a term that is already running never moves (not a first launch, or the course held a place).
  const runStart = new Date('2026-06-01T12:00:00Z');
  const run = await course('running', false, false);
  await prisma.course.update({ where: { id: run.id }, data: { contractPlan: 'one_year', contractStartedAt: runStart, contractEndsAt: oneYearOn(runStart), firstWentLiveAt: new Date(), active: true, liveStatus: 'live' } });
  const notFirst = await claimOnGoLive(run.id, 'tester', false);
  const runAfter = await prisma.course.findUniqueOrThrow({ where: { id: run.id } });
  check('not a first launch: the running term keeps its dates', notFirst?.termStartedAt === null && runAfter.contractStartedAt?.getTime() === runStart.getTime(), { notFirst, start: runAfter.contractStartedAt });
  await claimLaunchBonus(run.id, 'Cam');
  const heldRun = await claimOnGoLive(run.id, 'tester', true);
  check('a course that holds a place never has its term moved', heldRun?.termStartedAt === null && (await prisma.course.findUniqueOrThrow({ where: { id: run.id } })).contractStartedAt?.getTime() === runStart.getTime(), heldRun);
  await prisma.launchBonusClaim.deleteMany({ where: { courseId: run.id } });
  await prisma.launchBonusClaim.deleteMany({ where: { courseId: pre.id } });
  // Re-review of #796: live now, not ever live. A course taken offline claims nothing until it is live again.
  const off = await course('offline', false, false);
  await prisma.course.update({ where: { id: off.id }, data: { firstWentLiveAt: new Date(), active: false, liveStatus: 'draft' } });
  const ro = await planAndClaim(off.id, { plan: 'one_year' }, 'tester');
  check('a course that was live once but is offline now claims nothing', ro?.bonus?.claimed === false && ro.bonus.why === 'not_live' && (await prisma.launchBonusClaim.count({ where: { courseId: off.id } })) === 0, ro);
  const legacy = await course('legacy', false, false);
  await prisma.course.update({ where: { id: legacy.id }, data: { active: true, liveStatus: 'live' } });
  const rl = await planAndClaim(legacy.id, { plan: 'one_year' }, 'tester');
  check('a course live now with no firstWentLiveAt claims', rl?.bonus?.claimed === true, rl);
  await prisma.launchBonusClaim.deleteMany({ where: { courseId: legacy.id } });
  await prisma.course.update({ where: { id: legacy.id }, data: { contractPlan: '' } });
  await prisma.launchBonusClaim.deleteMany({ where: { courseId: pre.id } });
  // Cam 2026-12-18: only he takes a place; a plan change leaves it waiting.
  const wait = await course('waits');
  const rw = await setContractPlan(wait.id, { plan: 'one_year' }, 'tester');
  check('a live course put on one year by anyone but Cam waits (needs_owner)', rw?.bonus?.claimed === false && rw.bonus.why === 'needs_owner' && (await prisma.launchBonusClaim.count({ where: { courseId: wait.id } })) === 0, rw);
  const cw = await claimLaunchBonus(wait.id, 'Cam');
  check('Cam’s claim then takes the place', cw.claimed === true, cw);
  await prisma.launchBonusClaim.deleteMany({ where: { courseId: wait.id } });
  // Review of #796: a change decided on a stale plan (from) is refused under the lock, so a manager who read
  // "trial" can't take a course off one year that the owner just put on it.
  const racer = await course('racer');
  await prisma.course.update({ where: { id: racer.id }, data: { contractPlan: 'one_year' } });
  const stale = await setContractPlan(racer.id, { plan: 'month_to_month', from: 'trial' }, 'tester').then(() => 'saved', e => e instanceof PlanChangedError ? 'refused' : String(e));
  check('a stale plan change is refused and the course stays on one year', stale === 'refused' && (await prisma.course.findUnique({ where: { id: racer.id } }))?.contractPlan === 'one_year', stale);
  const fresh = await setContractPlan(racer.id, { plan: 'month_to_month', from: 'one_year' }, 'tester');
  check('the same change with the plan it read goes through', fresh?.plan === 'month_to_month' && (await prisma.course.findUnique({ where: { id: racer.id } }))?.contractPlan === 'month_to_month', fresh);
  // Cam 2026-12-18: the bonus choice window. A trial may choose one year up to and including its end day; a course that
  // started month-to-month has 30 days; later never qualifies. One year first has no window. The choice day is the
  // course's own today when it is recorded, whatever start date is given.
  const todayDay = termDay('America/New_York', new Date());
  const daysAgo = (n: number) => new Date(todayDay.getTime() - n * 86_400_000);
  const w1 = await course('window-trial');
  await setContractPlan(w1.id, { plan: 'trial', startedAt: daysAgo(30) }, 'tester');
  const w1c = await prisma.course.findUniqueOrThrow({ where: { id: w1.id } });
  check('a trial’s last day to choose is its end day', w1c.bonusChoiceUntil?.getTime() === todayDay.getTime() && w1c.trialEndsAt?.getTime() === todayDay.getTime(), w1c.bonusChoiceUntil);
  await setContractPlan(w1.id, { plan: 'one_year', startedAt: new Date(todayDay.getTime() + 40 * 86_400_000) }, 'tester');
  const w1k = await claimLaunchBonus(w1.id, 'Cam');
  check('one year chosen on the trial’s end day qualifies, even with a later start recorded', w1k.claimed === true && (await prisma.course.findUniqueOrThrow({ where: { id: w1.id } })).oneYearChosenAt?.getTime() === todayDay.getTime(), w1k);
  await prisma.launchBonusClaim.deleteMany({ where: { courseId: w1.id } });
  const w2 = await course('window-late');
  await setContractPlan(w2.id, { plan: 'trial', startedAt: daysAgo(31) }, 'tester');
  await endTrials(new Date());
  const w2r = await setContractPlan(w2.id, { plan: 'one_year', startedAt: daysAgo(40) }, 'tester');
  const w2k = await claimLaunchBonus(w2.id, 'Cam');
  check('one year chosen the day after the trial ended never qualifies, even back-dated', w2r?.bonus?.claimed === false && w2r.bonus.why === 'chosen_late' && w2k.claimed === false && w2k.why === 'chosen_late', { w2r, w2k });
  const w3 = await course('window-m2m');
  await setContractPlan(w3.id, { plan: 'month_to_month', startedAt: daysAgo(30) }, 'tester');
  const w3c = await prisma.course.findUniqueOrThrow({ where: { id: w3.id } });
  check('month-to-month from the start has 30 days to choose', w3c.bonusChoiceUntil?.getTime() === todayDay.getTime()
    && bonusWindowOk(w3c, new Date(todayDay.getTime() + 20 * 3600_000)) && !bonusWindowOk(w3c, new Date(todayDay.getTime() + 40 * 3600_000)), w3c.bonusChoiceUntil);
  await setContractPlan(w3.id, { plan: 'one_year' }, 'tester');
  check('one year on the 30th day qualifies', (await claimLaunchBonus(w3.id, 'Cam')).claimed === true);
  await prisma.launchBonusClaim.deleteMany({ where: { courseId: w3.id } });
  const w4 = await course('window-none');
  await setContractPlan(w4.id, { plan: 'one_year' }, 'tester');
  check('one year first has no window', (await prisma.course.findUniqueOrThrow({ where: { id: w4.id } })).bonusChoiceUntil === null);
  await setContractPlan(w4.id, { plan: 'month_to_month' }, 'tester');
  const w4c = await prisma.course.findUniqueOrThrow({ where: { id: w4.id } });
  check('one year first, moved to month-to-month later, gets 30 days from then', w4c.bonusChoiceUntil !== null && w4c.contractStartedAt !== null && w4c.bonusChoiceUntil.getTime() === w4c.contractStartedAt.getTime() + 30 * 86_400_000, w4c.bonusChoiceUntil);
  // A trial re-recorded with a new start moves its last day with it; a move to month-to-month keeps the trial's.
  const w5 = await course('window-rerecord');
  await setContractPlan(w5.id, { plan: 'trial', startedAt: new Date('2026-12-01T00:00:00Z') }, 'tester');
  await setContractPlan(w5.id, { plan: 'trial', startedAt: new Date('2026-12-20T00:00:00Z') }, 'tester');
  const w5c = await prisma.course.findUniqueOrThrow({ where: { id: w5.id } });
  check('a re-recorded trial’s last day follows its new end day', w5c.bonusChoiceUntil?.getTime() === w5c.trialEndsAt?.getTime() && w5c.trialEndsAt?.toISOString() === '2027-01-19T00:00:00.000Z', w5c);
  await setContractPlan(w5.id, { plan: 'month_to_month', startedAt: new Date('2026-12-25T00:00:00Z') }, 'tester');
  check('a trial moved early to month-to-month keeps the trial’s last day', (await prisma.course.findUniqueOrThrow({ where: { id: w5.id } })).bonusChoiceUntil?.toISOString() === '2027-01-19T00:00:00.000Z');
  // Review of #796: a new trial recorded after the window shut never reopens it, however often it is saved.
  const w8 = await course('window-retrial');
  await setContractPlan(w8.id, { plan: 'trial', startedAt: daysAgo(40) }, 'tester');
  await endTrials(new Date());
  await setContractPlan(w8.id, { plan: 'trial' }, 'tester');
  await setContractPlan(w8.id, { plan: 'trial' }, 'tester');
  const w8c = await prisma.course.findUniqueOrThrow({ where: { id: w8.id } });
  check('a trial saved twice after the window shut keeps it shut', w8c.bonusChoiceUntil?.getTime() === daysAgo(10).getTime() && !bonusWindowOk(w8c), w8c.bonusChoiceUntil);
  // Nor does back-dating a trial onto the old last day and then saving a fresh one.
  const w9 = await course('window-backdate');
  await setContractPlan(w9.id, { plan: 'trial', startedAt: daysAgo(40) }, 'tester');
  await endTrials(new Date());
  await setContractPlan(w9.id, { plan: 'trial', startedAt: daysAgo(40) }, 'tester');
  await setContractPlan(w9.id, { plan: 'trial' }, 'tester');
  const w9c = await prisma.course.findUniqueOrThrow({ where: { id: w9.id } });
  check('a back-dated trial then a fresh one keeps a shut window shut', w9c.bonusChoiceUntil?.getTime() === daysAgo(10).getTime() && !bonusWindowOk(w9c), w9c.bonusChoiceUntil);
  // Review of #796: a plan recorded before bonusChoiceUntil existed reads its window from the plan, and the trials cron
  // stamps it when the trial ends.
  const w6 = await course('window-legacy');
  await prisma.course.update({ where: { id: w6.id }, data: { contractPlan: 'trial', contractStartedAt: daysAgo(31), trialEndsAt: daysAgo(1), bonusChoiceUntil: null } });
  check('a legacy trial past its end day is shut', !bonusWindowOk(await prisma.course.findUniqueOrThrow({ where: { id: w6.id } })));
  await endTrials(new Date());
  const w6c = await prisma.course.findUniqueOrThrow({ where: { id: w6.id } });
  check('the trials cron stamps a legacy trial’s last day', w6c.contractPlan === 'month_to_month' && w6c.bonusChoiceUntil?.getTime() === daysAgo(1).getTime(), w6c);
  await setContractPlan(w6.id, { plan: 'one_year' }, 'tester');
  check('a legacy trial choosing one year after its end day never qualifies', (await claimLaunchBonus(w6.id, 'Cam')).claimed === false);
  const w7 = await course('window-legacy-m2m');
  await prisma.course.update({ where: { id: w7.id }, data: { contractPlan: 'month_to_month', contractStartedAt: daysAgo(31), bonusChoiceUntil: null } });
  check('a legacy month-to-month past 30 days is shut', !bonusWindowOk(await prisma.course.findUniqueOrThrow({ where: { id: w7.id } })));
  const lone = await course('lone');
  check('claimLaunchBonus refuses a course that is not on one-year', (await claimLaunchBonus(lone.id, 'tester')).claimed === false);

  await cleanup();
  console.log(failed ? `\n${failed} FAILED` : '\ncontract-plans: all passed');
  process.exitCode = failed ? 1 : 0;
}

main().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exitCode = 1; }).finally(() => prisma.$disconnect());
