/**
 * Tenant isolation integration test.
 *
 * Asserts tenant boundaries across all auth surfaces. Failing cases are
 * real vulnerabilities — fix before shipping.
 *
 * Prerequisites:
 *   1. Dev server running: npm run dev
 *   2. DATABASE_URL set (or via .env.local)
 *
 * Run:
 *   npx dotenv -e .env.local -- npx tsx scripts/isolation-test.ts
 *
 * Exit 0 = all pass, exit 1 = failures.
 */

import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { signMemberSessionToken } from '../src/lib/member-session';
import { todayIn } from '../src/lib/course-time';

const BASE_URL = process.env.TEST_URL || 'http://localhost:3000';
const prisma = new PrismaClient();
const TS = 'isoltest';
const PASS = 'IsolTest#9876';

// ── HTTP helpers ──────────────────────────────────────────────────────────────

async function api(
  path: string,
  opts: { method?: string; body?: unknown; cookie?: string } = {}
): Promise<{ status: number; body: unknown; text: string }> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.cookie ? { Cookie: opts.cookie } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let body: unknown = text;
  try { body = JSON.parse(text); } catch { /* non-JSON body (e.g. empty 401) — keep raw text */ }
  return { status: res.status, body, text };
}

async function getCookie(res: Response): Promise<string> {
  return (res.headers.get('set-cookie') || '').split(';')[0];
}

// Operator login now always requires 2FA (SECURITY hardening) — the code is
// only ever delivered by email/SMS, which this script doesn't intercept. It
// completes the flow instead by overwriting the hashed code the login step
// just stored with one it knows, then verifying with that.
const OP_2FA_TEST_CODE = '424242';

async function loginOp(email: string, password: string): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const pendingCookie = await getCookie(res);
  if (!pendingCookie.startsWith('gr_2fa_pending=')) return pendingCookie; // login itself failed

  const operator = await prisma.courseOperator.findUnique({ where: { email } });
  if (!operator) return '';
  const codeHash = await bcrypt.hash(OP_2FA_TEST_CODE, 10);
  await prisma.courseOperator.update({
    where: { id: operator.id },
    data: { twoFactorCode: codeHash, twoFactorCodeExpiry: new Date(Date.now() + 10 * 60 * 1000), twoFactorAttempts: 0 },
  });

  const verifyRes = await fetch(`${BASE_URL}/api/auth/2fa/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: pendingCookie },
    body: JSON.stringify({ code: OP_2FA_TEST_CODE }),
  });
  return getCookie(verifyRes);
}

// Cam 2026-11-18: no GreenReserve golfer sign-in. The only golfer-side session is a course's member sign-in
// (gr_member), which the emailed member link sets; the script signs the same token the verify route would.
async function memberCookie(membershipId: string, courseId: string, email: string): Promise<string> {
  return `gr_member=${await signMemberSessionToken({ membershipId, courseId, email })}`;
}

async function loginAdmin(email: string, password: string): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  return getCookie(res);
}

// ── Fixtures ──────────────────────────────────────────────────────────────────

async function seed() {
  const hash = await bcrypt.hash(PASS, 10);
  const futureDate = new Date();
  futureDate.setDate(futureDate.getDate() + 60);
  const dateStr = futureDate.toISOString().split('T')[0];

  const [opA, opB] = await Promise.all([
    prisma.courseOperator.upsert({
      where: { email: `${TS}-opa@test.local` },
      create: { name: 'Isol Op A', email: `${TS}-opa@test.local`, password: hash },
      update: { password: hash },
    }),
    prisma.courseOperator.upsert({
      where: { email: `${TS}-opb@test.local` },
      create: { name: 'Isol Op B', email: `${TS}-opb@test.local`, password: hash },
      update: { password: hash },
    }),
  ]);

  const courseBase = { holes: 18, liveStatus: 'live', active: true, timezone: 'America/Los_Angeles', cancellationHours: 24 };
  const [courseA, courseB] = await Promise.all([
    prisma.course.upsert({
      where: { slug: `${TS}-course-a` },
      create: { name: 'Isol Course A', slug: `${TS}-course-a`, operatorId: opA.id, address: '1 A', city: 'A City', state: 'CA', zipCode: '90001', ...courseBase },
      update: { operatorId: opA.id },
    }),
    prisma.course.upsert({
      where: { slug: `${TS}-course-b` },
      create: { name: 'Isol Course B', slug: `${TS}-course-b`, operatorId: opB.id, address: '2 B', city: 'B City', state: 'CA', zipCode: '90002', ...courseBase },
      update: { operatorId: opB.id },
    }),
  ]);

  // phone is unique-when-set (schema-batch2) — leave it unset (null) here rather
  // than '' for both, which would collide on the second upsert.
  const [golferA, golferB] = await Promise.all([
    prisma.golferAccount.upsert({
      where: { email: `${TS}-golfera@test.local` },
      create: { email: `${TS}-golfera@test.local`, password: hash, firstName: 'GolferA', lastName: 'Test' },
      update: { password: hash },
    }),
    prisma.golferAccount.upsert({
      where: { email: `${TS}-golferb@test.local` },
      create: { email: `${TS}-golferb@test.local`, password: hash, firstName: 'GolferB', lastName: 'Test' },
      update: { password: hash },
    }),
  ]);

  await prisma.teeTime.deleteMany({ where: { courseId: courseA.id, date: dateStr, time: '09:00' } });
  const teeTimeA = await prisma.teeTime.create({
    data: { courseId: courseA.id, date: dateStr, time: '09:00', holes: 18, greenFeeCents: 5000, cartFeeCents: 2000, playersAvailable: 4, playersBooked: 0, status: 'available' },
  });

  // Booking for golfer A on course A — golfer B must not be able to cancel it
  const bookingA = await prisma.booking.create({
    data: {
      teeTimeId: teeTimeA.id, courseId: courseA.id, golferAccountId: golferA.id,
      golferName: 'GolferA Test', golferEmail: `${TS}-golfera@test.local`,
      players: 1, greenFeeTotal: 5000, cartFeeTotal: 0, accessFeeTotal: 150, totalAmount: 5150,
      status: 'confirmed', paymentStatus: 'no_payment_method', checkInToken: randomUUID(),
    },
  });

  // Booking on Course B — Op A must not be able to see it from their session
  await prisma.teeTime.deleteMany({ where: { courseId: courseB.id, date: dateStr, time: '09:00' } });
  const teeTimeB = await prisma.teeTime.create({
    data: { courseId: courseB.id, date: dateStr, time: '09:00', holes: 18, greenFeeCents: 6000, cartFeeCents: 2500, playersAvailable: 4, playersBooked: 1, status: 'available' },
  });
  const bookingB = await prisma.booking.create({
    data: {
      teeTimeId: teeTimeB.id, courseId: courseB.id, golferAccountId: golferB.id,
      golferName: 'GolferB Test', golferEmail: `${TS}-golferb@test.local`,
      players: 1, greenFeeTotal: 6000, cartFeeTotal: 0, accessFeeTotal: 150, totalAmount: 6150,
      status: 'confirmed', paymentStatus: 'no_payment_method', checkInToken: randomUUID(),
    },
  });

  // Admin viewer
  const adminViewer = await prisma.adminUser.upsert({
    where: { email: `${TS}-viewer@test.local` },
    create: { name: 'Isol Viewer', email: `${TS}-viewer@test.local`, passwordHash: hash, role: 'viewer', active: true },
    update: { passwordHash: hash, role: 'viewer', active: true },
  });

  // Admin owner — ADMIN AUTH BOUNDARY. Exists to prove the password-only door
  // rejects owners, and that an owner session without the mfa claim cannot
  // reach owner-only endpoints.
  const adminOwner = await prisma.adminUser.upsert({
    where: { email: `${TS}-owner@test.local` },
    create: { name: 'Isol Owner', email: `${TS}-owner@test.local`, passwordHash: hash, role: 'owner', active: true },
    update: { passwordHash: hash, role: 'owner', active: true, lockoutUntil: null, failedLoginAttempts: 0 },
  });

  // Golfer A is a member at Course A ONLY. Their member sign-in (gr_member) must never bleed into Course B.
  await prisma.courseMembership.deleteMany({ where: { golferId: golferA.id, courseId: courseA.id } });
  const membershipA = await prisma.courseMembership.create({
    data: { golferId: golferA.id, courseId: courseA.id, status: 'active', membershipType: 'Full Member' },
  });

  return { opA, opB, courseA, courseB, golferA, golferB, teeTimeA, teeTimeB, bookingA, bookingB, adminViewer, adminOwner, membershipA };
}

async function cleanup(data: Awaited<ReturnType<typeof seed>>) {
  const { courseA, courseB, golferA, golferB, teeTimeA, teeTimeB, bookingA, bookingB, opA, opB, adminViewer, adminOwner, membershipA } = data;
  await prisma.courseMembership.deleteMany({ where: { id: membershipA.id } });
  await prisma.booking.deleteMany({ where: { id: { in: [bookingA.id, bookingB.id] } } });
  await prisma.teeTime.deleteMany({ where: { id: { in: [teeTimeA.id, teeTimeB.id] } } });
  await prisma.course.deleteMany({ where: { id: { in: [courseA.id, courseB.id] } } });
  await prisma.golferAccount.deleteMany({ where: { id: { in: [golferA.id, golferB.id] } } });
  await prisma.courseOperator.deleteMany({ where: { id: { in: [opA.id, opB.id] } } });
  await prisma.adminUser.deleteMany({ where: { id: { in: [adminViewer.id, adminOwner.id] } } });
}

// ── Test runner ───────────────────────────────────────────────────────────────

type Result = { name: string; pass: boolean; got?: number; want?: number | number[]; note?: string };
const results: Result[] = [];

function check(name: string, condition: boolean, note?: string) {
  results.push({ name, pass: condition, note });
  console.log(`  ${condition ? '✅' : '❌'} ${name}${note ? ` — ${note}` : ''}`);
}

function checkStatus(name: string, got: number, want: number | number[]) {
  const pass = Array.isArray(want) ? want.includes(got) : got === want;
  const wantStr = Array.isArray(want) ? want.join(' or ') : String(want);
  results.push({ name, pass, got, want });
  console.log(`  ${pass ? '✅' : '❌'} ${name} → ${got} (want ${wantStr})`);
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  console.log('🔒 GreenReserve tenant isolation test');
  console.log(`   Target: ${BASE_URL}\n`);
  console.log('   Seeding fixtures...');

  const data = await seed();
  const { courseA, courseB, bookingA, bookingB, membershipA } = data;

  const cookieA = await loginOp(`${TS}-opa@test.local`, PASS);
  const cookieB = await loginOp(`${TS}-opb@test.local`, PASS);
  // Golfer A is a member at Course A only (seed); golfer B is a member nowhere and has no session at all.
  const memberCookieA = await memberCookie(membershipA.id, courseA.id, `${TS}-golfera@test.local`);
  const viewerCookie = await loginAdmin(`${TS}-viewer@test.local`, PASS);

  // An empty cookie turns every check below into a logged-out request, which
  // "passes" the deny cases for the wrong reason. Refuse to run that way.
  const logins = { cookieA, cookieB, memberCookieA, viewerCookie };
  const empty = Object.entries(logins).filter(([, c]) => !c.includes('=') || c.endsWith('='));
  if (empty.length) {
    console.error(`\n❌ Login failed for: ${empty.map(([k]) => k).join(', ')} — the test cannot prove isolation without real sessions.`);
    await cleanup(data);
    process.exit(1);
  }

  console.log('\n── Text pay link (PAY-1) ─────────────────────────────────────────');
  {
    const textIt = (cookie: string) => api('/api/operator/bookings', { method: 'PATCH', cookie, body: { id: bookingA.id, action: 'send_pay_link', via: 'sms' } });
    checkStatus('Op B cannot text a pay link for Course A\'s booking → 404', (await textIt(cookieB)).status, 404);
    // Launch walk (Cam 2026-10-31): the link opens on the round's day, so a round days ahead is refused…
    const early = await textIt(cookieA);
    checkStatus('Text pay link before the round\'s day → 409', early.status, 409);
    check('…saying it opens on the day of the round', /opens on the day of the round/.test(early.text));
    // …and the checks below run on a round today (the course's own date), put back after.
    const roundDate = (await prisma.teeTime.findUniqueOrThrow({ where: { id: bookingA.teeTimeId } })).date;
    await prisma.teeTime.update({ where: { id: bookingA.teeTimeId }, data: { date: todayIn('America/Los_Angeles') } });
    await prisma.booking.update({ where: { id: bookingA.id }, data: { golferPhone: '' } });
    checkStatus('Text pay link with no number on the booking → 409', (await textIt(cookieA)).status, 409);
    await prisma.booking.update({ where: { id: bookingA.id }, data: { golferPhone: '(555) 010-1234' } });
    const sent = await textIt(cookieA);
    // No Twilio credentials in test runs: the send must fail LOUDLY (502 with a
    // reason), never report success it didn't have.
    checkStatus('Text pay link without SMS set up says so → 502', sent.status, 502);
    await prisma.booking.update({ where: { id: bookingA.id }, data: { golferPhone: '' } });
    await prisma.teeTime.update({ where: { id: bookingA.teeTimeId }, data: { date: roundDate } });
  }

  console.log('\n── Retired golfer sign-in (Cam 2026-11-18) ───────────────────────');
  for (const path of ['/api/golfer/auth/otp/request', '/api/golfer/auth/otp/verify', '/api/golfer/auth/accept-invite']) {
    const r = await api(path, { method: 'POST', body: {} });
    checkStatus(`${path} is gone → 404`, r.status, 404);
  }
  for (const path of ['/api/golfer/auth/me', '/api/golfer/profile', '/api/golfer/memberships', `/api/courses/${courseA.slug}/account`]) {
    const r = await api(path, { cookie: memberCookieA });
    checkStatus(`${path} is gone → 404`, r.status, 404);
  }

  console.log('\n── Auth guard: no credentials ────────────────────────────────────');
  {
    const r = await api('/api/operator/bookings');
    checkStatus('Operator route without cookie → 401', r.status, 401);
  }
  {
    const r = await api(`/api/member/${courseA.slug}/session`);
    checkStatus('Member route without cookie → 401', r.status, 401);
  }
  {
    const r = await api('/api/admin/today');
    checkStatus('Admin route without cookie → 401', r.status, 401);
  }

  console.log('\n── Token replay attacks ──────────────────────────────────────────');
  {
    // Swap cookie name: member token presented to operator route
    const swapped = memberCookieA.replace('gr_member=', 'dashboard_session=');
    const r = await api('/api/operator/bookings', { cookie: swapped });
    checkStatus('Member token on operator route → 401', r.status, 401);
  }
  {
    // Swap cookie name: operator token presented to the member route
    const swapped = cookieA.replace('dashboard_session=', 'gr_member=');
    const r = await api(`/api/member/${courseA.slug}/session`, { cookie: swapped });
    checkStatus('Operator token on member route → 401', r.status, 401);
  }
  {
    const r = await api('/api/admin/today', { cookie: 'admin_session=tampered.invalid.token' });
    checkStatus('Tampered admin token → 401', r.status, 401);
  }

  console.log('\n── Operator cross-course data isolation ──────────────────────────');
  {
    // Op A's session is locked to course A — their GET /api/operator/bookings
    // must return course A bookings only (courseId derived from JWT, not request)
    const r = await api('/api/operator/bookings', { cookie: cookieA });
    const bodyStr = JSON.stringify(r.body);
    const hasBId = bodyStr.includes(courseB.id);
    const hasBBooking = bodyStr.includes(bookingB.id);
    checkStatus('Op A bookings endpoint returns 200', r.status, 200);
    check('Op A bookings response has no Course B ID', !hasBId, hasBId ? `LEAK: ${courseB.id}` : undefined);
    check('Op A bookings response has no Course B booking', !hasBBooking, hasBBooking ? `LEAK: ${bookingB.id}` : undefined);
  }
  {
    // Same for tee-times
    const r = await api('/api/operator/tee-times?date=2099-01-01', { cookie: cookieA });
    const bodyStr = JSON.stringify(r.body);
    check('Op A tee-times has no Course B ID', !bodyStr.includes(courseB.id));
  }

  console.log('\n── Course layout isolation (COURSE_LAYOUT L3) ─────────────────');
  {
    // Course B owns a nine and a product; Op A must never see either, and
    // must not be able to build a product out of B's nine.
    const nineB = await prisma.nine.create({ data: { courseId: courseB.id, name: `${TS}-NorthB`, par: 36 } });
    const productB = await prisma.courseProduct.create({ data: { courseId: courseB.id, label: `${TS}-B-combo`, holes: 18, nineIds: [nineB.id] } });
    try {
      const list = await api('/api/operator/course-products', { cookie: cookieA });
      const listStr = JSON.stringify(list.body);
      checkStatus('Op A course-products endpoint returns 200', list.status, 200);
      check('Op A course-products has no Course B product', !listStr.includes(productB.id), listStr.includes(productB.id) ? `LEAK: ${productB.id}` : undefined);
      check('Op A course-products has no Course B nine', !listStr.includes(nineB.id));
      const nines = await api('/api/operator/nines', { cookie: cookieA });
      check('Op A nines has no Course B nine', !JSON.stringify(nines.body).includes(nineB.id));
      const steal = await api('/api/operator/course-products', { method: 'POST', cookie: cookieA, body: { label: `${TS}-steal`, holes: 18, nineIds: [nineB.id] } });
      // The route filters nineIds to owned ones (a foreign nine is dropped, not
      // a 4xx) — the property that matters is asserted on the DB below.
      checkStatus('Op A product build with Course B\'s nine is handled', steal.status, [200, 201, 400, 403, 404, 422]);
      const leaked = await prisma.courseProduct.findFirst({ where: { courseId: courseA.id, label: `${TS}-steal` } });
      if (leaked) { check('Stolen-nine product on Course A carries no Course B nine', !leaked.nineIds.includes(nineB.id)); await prisma.courseProduct.delete({ where: { id: leaked.id } }); }
      const stolen = await prisma.courseProduct.findFirst({ where: { courseId: courseA.id, nineIds: { has: nineB.id } } });
      check('No Course A product references Course B\'s nine', !stolen);
      if (stolen) await prisma.courseProduct.delete({ where: { id: stolen.id } });
    } finally {
      await prisma.courseProduct.deleteMany({ where: { id: productB.id } });
      await prisma.nine.deleteMany({ where: { id: nineB.id } });
    }
  }

  console.log('\n── Golfer booking access is the emailed token only ───────────────');
  {
    // A member signed in at Course A, no token: cannot cancel anyone's booking — not even one at their own course.
    const r = await api('/api/bookings/cancel', { method: 'POST', cookie: memberCookieA, body: { bookingId: bookingA.id } });
    checkStatus('Member session without a token cannot cancel → 401', r.status, 401);
    const wrong = await api('/api/bookings/cancel', { method: 'POST', body: { bookingId: bookingA.id, token: 'wrong-token-xyz' } });
    checkStatus('Cancel with a wrong token → 403', wrong.status, 403);
  }
  {
    const rWrong = await api(`/api/checkin/${bookingA.id}?token=wrong-token-xyz`, { method: 'POST' });
    checkStatus('Check-in with wrong token → 401/403', rWrong.status, [401, 403, 404]);
  }
  {
    const r = await api(`/api/manage/${bookingA.id}`, { cookie: memberCookieA });
    checkStatus('Manage GET with a session but no token → 400', r.status, 400);
    const wrong = await api(`/api/manage/${bookingA.id}?token=wrong-token-xyz`);
    checkStatus('Manage GET with a wrong token → 404', wrong.status, 404);
    const theirs = (await prisma.booking.findUnique({ where: { id: bookingB.id }, select: { checkInToken: true } }))?.checkInToken;
    const cross = await api(`/api/manage/${bookingA.id}?token=${encodeURIComponent(theirs ?? '')}`);
    checkStatus('Manage GET with another booking\'s token → 404', cross.status, 404);
  }
  {
    const r = await api(`/api/manage/${bookingA.id}/change-players`, { method: 'POST', cookie: memberCookieA, body: { newPlayers: 3, termsAccepted: true } });
    checkStatus('change-players with a session but no token → 400', r.status, 400);
  }

  console.log('\n── Member sign-in stays on its own course ────────────────────────');
  {
    const r = await api(`/api/member/${courseA.slug}/session`, { cookie: memberCookieA });
    const body = r.body as { source?: string };
    checkStatus('Member A session on Course A → 200', r.status, 200);
    check('…from the member sign-in', body.source === 'member', body.source);
  }
  {
    const r = await api(`/api/member/${courseB.slug}/session`, { cookie: memberCookieA });
    checkStatus('Member A session on Course B → 401', r.status, 401);
  }
  {
    // The date must sit inside the member booking window (default 14 days) or the route answers 403 first.
    const dateStr = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    const rA = await api(`/api/member/${courseA.slug}/tee-times?date=${dateStr}`, { cookie: memberCookieA });
    checkStatus('Member A tee-times on Course A → 200', rA.status, 200);
    const rB = await api(`/api/member/${courseB.slug}/tee-times?date=${dateStr}`, { cookie: memberCookieA });
    checkStatus('Member A tee-times on Course B → 401', rB.status, 401);
  }

  console.log('\n── Admin viewer role gate ────────────────────────────────────────');
  {
    const r = await api(`/api/admin/transactions?courseId=${data.courseA.id}`, { cookie: viewerCookie });
    checkStatus('Viewer cannot access transactions (financial PII) → 403', r.status, 403);
  }
  {
    const r = await api(`/api/admin/course-members?courseId=${data.courseA.id}`, { cookie: viewerCookie });
    checkStatus('Viewer cannot access course-members (golfer PII) → 403', r.status, 403);
  }
  {
    // AW-4b: a viewer opens Today but sees nothing on it — no golfer names in
    // the queue, no fees on the course cards, no system health (each is gated
    // like its own page; the page points a viewer at Inquiries and Courses).
    const r = await api('/api/admin/today', { cookie: viewerCookie });
    checkStatus('Viewer can open Today → 200', r.status, 200);
    const b = r.body as { needs?: unknown; courses?: unknown; health?: unknown; today?: unknown; overview?: unknown; problems?: unknown; goals?: unknown };
    check('…without Needs you now, Courses or Platform health', b?.needs === null && b?.courses === null && b?.health === null);
    // ADMIN-C: nor the Home chart, the week's numbers, Problems or Goals.
    check('…nor today, the overview, Problems or Goals', b?.today === null && b?.overview === null && b?.problems === null && b?.goals === null);
  }
  {
    // ADMIN-REDO Overview: the same rule on its own route — a viewer sees no section at all.
    const r = await api('/api/admin/today/overview', { cookie: viewerCookie });
    checkStatus('Viewer can open the Overview → 200', r.status, 200);
    const o = r.body as Record<string, unknown>;
    check('…with every section empty (null)', ['coursesLive', 'revenue', 'feesMissed', 'expenses', 'onboarding', 'net', 'chart', 'activity', 'attention'].every(k => o?.[k] === null), JSON.stringify(o));
  }
  {
    // ADMIN-REDO Golf Courses: a viewer sees the list, but no fees, contact details, signer or admin notes.
    const r = await api(`/api/admin/courses/directory?id=${data.courseA.id}`, { cookie: viewerCookie });
    checkStatus('Viewer can open a course on Golf courses → 200', r.status, 200);
    const p = r.body as { money?: unknown; contact?: unknown; notes?: unknown; agreement?: { signer?: unknown; signerEmail?: unknown } | null };
    check('…with no money, contact details, notes or agreement signer', p?.money === null && p?.contact === null && p?.notes === null && (!p?.agreement || (p.agreement.signer === null && p.agreement.signerEmail === null)), JSON.stringify(p).slice(0, 300));
    // "Booked online": a part split off a group is not another booking (analytics.ts's rule).
    type DirRow = { id: string; bookings: number; onlinePct: number | null };
    const rowA = async () => ((await api('/api/admin/courses/directory', { cookie: viewerCookie })).body as { rows?: DirRow[] }).rows?.find(x => x.id === data.courseA.id);
    const base = { teeTimeId: data.teeTimeA.id, courseId: data.courseA.id, golferName: 'Isol Split', golferEmail: `${TS}-split@test.local`, players: 1, greenFeeTotal: 5000, cartFeeTotal: 0, accessFeeTotal: 0, totalAmount: 5000, status: 'confirmed', paymentStatus: 'manual' };
    const before = await rowA();
    const split = await prisma.booking.create({ data: { ...base, source: 'walk_in', splitFromId: data.bookingA.id, checkInToken: randomUUID() } });
    let walkIn: { id: string } | null = null;
    try {
      const r1 = await rowA();
      check('Golf courses: a split-off part is not another booking (Bookings 1, Booked online 100%)', before?.bookings === 1 && before?.onlinePct === 100 && r1?.bookings === 1 && r1?.onlinePct === 100, JSON.stringify({ before, r1 }));
      walkIn = await prisma.booking.create({ data: { ...base, source: 'walk_in', checkInToken: randomUUID() } });
      const r2 = await rowA();
      check('…a real walk-in counts: Bookings 2, Booked online 50%', r2?.bookings === 2 && r2?.onlinePct === 50, JSON.stringify(r2));
      const all = ((await api('/api/admin/courses/directory', { cookie: viewerCookie })).body as { rows?: DirRow[] }).rows ?? [];
      check('…and a course with no bookings this month shows no share (null, not 0%)', all.every(x => x.bookings > 0 || x.onlinePct === null), JSON.stringify(all.map(x => [x.bookings, x.onlinePct])));
    } finally {
      await prisma.booking.deleteMany({ where: { id: { in: [split.id, ...(walkIn ? [walkIn.id] : [])] } } });
    }
    // ONE HOME PER COURSE: a course still onboarding is on Onboarding, never on Golf courses.
    await prisma.course.update({ where: { id: data.courseA.id }, data: { active: false, liveStatus: 'draft', firstWentLiveAt: null, welcomeEmailSentAt: null } });
    let inq: { id: string } | null = null;
    try {
      type R = { id: string; status: string };
      const listed = async () => ((await api('/api/admin/courses/directory', { cookie: viewerCookie })).body as { rows?: R[] }).rows;
      type O = { key: string; courseId: string | null; inquiryId: string | null; stage: string };
      const onb = async () => ((await api('/api/admin/onboarding', { cookie: viewerCookie })).body as { rows?: O[] }).rows;
      const r0 = await listed();
      check('Golf courses leaves out a never-live course built by hand (no inquiry)', !!r0 && !r0.some(x => x.id === data.courseA.id), JSON.stringify(r0?.map(x => [x.id, x.status])));
      const o0 = await onb();
      check('…and Onboarding lists it, built by hand', !!o0?.some(x => x.key === `c:${data.courseA.id}` && x.inquiryId === null && x.stage === 'Built by hand'), JSON.stringify(o0));
      type St = { steps: { steps: { label: string; done: boolean }[] } };
      const ownerStep = (r?: O & Partial<St>) => r?.steps?.steps.find(x => x.label === 'Owner login set up')?.done;
      await prisma.courseOperator.update({ where: { email: `${TS}-opa@test.local` }, data: { emailVerified: true, lastLoginAt: null } });
      check('…its "Owner login set up" step waits for a first sign-in (not emailVerified, which create-course sets)', ownerStep((await onb())?.find(x => x.key === `c:${data.courseA.id}`) as O & St) === false);
      await prisma.courseOperator.update({ where: { email: `${TS}-opa@test.local` }, data: { lastLoginAt: new Date() } });
      check('…and is done once the owner has signed in', ownerStep((await onb())?.find(x => x.key === `c:${data.courseA.id}`) as O & St) === true);
      inq = await prisma.courseInquiry.create({ data: { contactName: 'Isol', contactTitle: 'GM', email: `${TS}-inq@test.local`, phone: '1', courseName: 'Isol Course A', address: '1', city: 'A City', state: 'CA', zipCode: '90000', courseType: 'public', status: 'building', builtCourseId: data.courseA.id } });
      const r1 = await listed();
      check('…a course onboarding from an inquiry is not on Golf courses either', !!r1 && !r1.some(x => x.id === data.courseA.id), JSON.stringify(r1?.map(x => [x.id, x.status])));
      const o1 = await onb();
      check('…Onboarding lists it once, through its inquiry', o1?.filter(x => x.courseId === data.courseA.id).length === 1 && !!o1.some(x => x.key === `i:${inq!.id}` && x.stage === 'Building'), JSON.stringify(o1));
      // Who sees what on the profile: a viewer gets no contact or notes and can't save a note.
      const pv = (await api(`/api/admin/onboarding?key=i:${inq.id}`, { cookie: viewerCookie })).body as { contact?: unknown; notes?: unknown; canNote?: boolean; canBookCall?: boolean; steps?: { total?: number } };
      await prisma.inquiryStatusEvent.create({ data: { inquiryId: inq.id, fromStatus: 'building', toStatus: 'building', trigger: 'admin', actorName: `Booking link sent to ${TS}-inq@test.local by Isol` } });
      const pvRaw = (await api(`/api/admin/onboarding?key=i:${inq.id}`, { cookie: viewerCookie })).text;
      check('Onboarding profile → viewer: the inquiry\'s email appears nowhere (history included)', !pvRaw.includes(`${TS}-inq@test.local`), pvRaw.slice(0, 300));
      check('Onboarding profile → viewer: no contact, notes, note field or Cal.com', pv?.contact === null && pv?.notes === null && pv?.canNote === false && pv?.canBookCall === false && pv?.steps?.total === 8, JSON.stringify(pv).slice(0, 300));
      const { signAdminToken } = await import('../src/lib/admin-session');
      const mgr = await prisma.adminUser.create({ data: { name: 'Isol Onboarding Manager', email: `${TS}-onbmgr@test.local`, passwordHash: 'x', role: 'manager', active: true } });
      try {
        const mc = `admin_session=${await signAdminToken({ adminId: mgr.id, email: mgr.email, name: mgr.name, role: 'manager', mfa: true })}`;
        const pa = (await api(`/api/admin/onboarding?key=i:${inq.id}`, { cookie: mc })).body as { contact?: { email?: string } | null; canNote?: boolean };
        check('…manager: contact and the note field', pa?.contact?.email === `${TS}-inq@test.local` && pa?.canNote === true, JSON.stringify(pa).slice(0, 300));
      } finally {
        await prisma.adminUser.delete({ where: { id: mgr.id } });
      }
    } finally {
      if (inq) await prisma.courseInquiry.delete({ where: { id: inq.id } });
      await prisma.course.update({ where: { id: data.courseA.id }, data: { active: data.courseA.active, liveStatus: data.courseA.liveStatus, firstWentLiveAt: data.courseA.firstWentLiveAt, welcomeEmailSentAt: data.courseA.welcomeEmailSentAt } });
    }
    check('…and lists it again once live', !!((await api('/api/admin/courses/directory', { cookie: viewerCookie })).body as { rows?: { id: string }[] }).rows?.some(x => x.id === data.courseA.id));
    check('…and Onboarding no longer does', !((await api('/api/admin/onboarding', { cookie: viewerCookie })).body as { rows?: { courseId: string | null }[] }).rows?.some(x => x.courseId === data.courseA.id));
  }
  {
    // ADMIN-REDO Bookings: a read-only record — Money area, support+; the golfer's contact needs Golfers too;
    // test courses never show (TEST-2); no write method exists.
    checkStatus('Viewer cannot open Bookings → 403', (await api('/api/admin/bookings', { cookie: viewerCookie })).status, 403);
    const { signAdminToken } = await import('../src/lib/admin-session');
    const bm = await prisma.adminUser.create({ data: { name: 'Isol Bookings', email: `${TS}-bookings@test.local`, passwordHash: 'x', role: 'support', active: true, areas: ['courses'], areasSetAt: new Date() } });
    try {
      const c = `admin_session=${await signAdminToken({ adminId: bm.id, email: bm.email, name: bm.name, role: 'support', mfa: true })}`;
      const r0 = await api('/api/admin/bookings', { cookie: c });
      check('Courses-only support → Bookings → 403 (area money)', r0.status === 403 && (r0.body as { area?: string })?.area === 'money', JSON.stringify(r0.body));
      await prisma.adminUser.update({ where: { id: bm.id }, data: { areas: ['money'] } });
      type L = { rows?: { id: string; number: string }[]; counts?: Record<string, number> };
      const r1 = (await api('/api/admin/bookings', { cookie: c })).body as L;
      // Booking.ref / Course.number (Build #380): the booking number is GR<course>-<n>.
      const refA = await prisma.booking.findUniqueOrThrow({ where: { id: data.bookingA.id }, select: { ref: true, course: { select: { number: true } } } });
      const labelA = `GR${refA.course.number}-${refA.ref}`;
      check('Money support → Bookings lists the booking with its GR number', !!r1?.rows?.some(r => r.id === data.bookingA.id && r.number === labelA), JSON.stringify(r1).slice(0, 300));
      const byRef = (await api(`/api/admin/bookings?q=${labelA}`, { cookie: c })).body as L;
      check('…Bookings finds it by its GR number', !!byRef?.rows?.some(r => r.id === data.bookingA.id), JSON.stringify(byRef?.rows?.map(r => r.number)));
      const srRef = (await api(`/api/admin/search?q=${labelA}`, { cookie: c })).body as { results?: { type: string; id: string; href: string }[] };
      check('…the top search finds it by GR number for a Money-only login and opens it on Bookings', !!srRef?.results?.some(r => r.href === `/admin/bookings?id=${data.bookingA.id}`), JSON.stringify(srRef).slice(0, 300));
      type SR = { results?: { type: string; id: string; href: string }[] };
      const sr = (await api(`/api/admin/search?q=%23${data.bookingA.id.slice(0, 8).toUpperCase()}`, { cookie: c })).body as SR;
      check('…the top search finds it by "#number" for a Money-only login and opens it on Bookings', !!sr?.results?.some(r => r.type === 'booking' && r.href === `/admin/bookings?id=${data.bookingA.id}`), JSON.stringify(sr).slice(0, 300));
      const sq = (await api('/api/admin/search?q=Isol', { cookie: c })).body as SR;
      check('…and offers "Bookings matching" for a name', !!sq?.results?.some(r => r.id === 'nav:bookings-q' && r.href === '/admin/bookings?q=Isol'), JSON.stringify(sq).slice(0, 300));
      const byEmail = (await api(`/api/admin/bookings?q=${encodeURIComponent(TS + '-golfera@test.local')}`, { cookie: c })).body as L;
      check('…Bookings finds a golfer by their whole email (support looks golfers up here)', !!byEmail?.rows?.some(r => r.id === data.bookingA.id), JSON.stringify(byEmail?.rows?.map(r => r.id)));
      const byPart = (await api(`/api/admin/bookings?q=${encodeURIComponent('@test.local')}`, { cookie: c })).body as L;
      const em = `${TS}-golfera@test.local`;
      for (const probe of ['%@test.local', '_' + em.slice(1), em.slice(0, 5) + '%']) {
        const w = (await api(`/api/admin/bookings?q=${encodeURIComponent(probe)}`, { cookie: c })).body as L;
        check(`…without Golfers the wildcard "${probe.replace(TS, 'TS')}" matches nothing`, !!w?.rows && !w.rows.some(r => r.id === data.bookingA.id), JSON.stringify(w?.rows?.map(r => r.id)));
      }
      check('…but without Golfers a part of an address matches nothing (no reading emails letter by letter)', !!byPart?.rows && !byPart.rows.some(r => r.id === data.bookingA.id), JSON.stringify(byPart?.rows?.map(r => r.id)));
      const p1 = (await api(`/api/admin/bookings?id=${data.bookingA.id}`, { cookie: c })).body as { contact?: unknown; pay?: { key?: string }; fee?: { key?: string } };
      check('…the card has where it stands and our fee, but no golfer contact without Golfers', p1?.contact === null && !!p1?.pay?.key && !!p1?.fee?.key, JSON.stringify(p1).slice(0, 300));
      await prisma.adminUser.update({ where: { id: bm.id }, data: { areas: ['money', 'golfers'] } });
      const p2 = (await api(`/api/admin/bookings?id=${data.bookingA.id}`, { cookie: c })).body as { contact?: { email?: string } | null };
      const byPart2 = (await api(`/api/admin/bookings?q=${encodeURIComponent(TS + '-golfera')}`, { cookie: c })).body as L;
      check('…with Golfers, part of an email finds it', !!byPart2?.rows?.some(r => r.id === data.bookingA.id), JSON.stringify(byPart2?.rows?.map(r => r.id)));
      check('…with Golfers, the golfer contact shows', !!p2?.contact?.email, JSON.stringify(p2?.contact));
      const byNum = (await api(`/api/admin/bookings?q=%23${data.bookingA.id.slice(0, 8).toUpperCase()}`, { cookie: c })).body as L;
      check('…a search by booking number finds it', !!byNum?.rows?.some(r => r.id === data.bookingA.id), JSON.stringify(byNum?.rows?.map(r => r.number)));
      for (const method of ['POST', 'PATCH', 'DELETE']) {
        const w = await api('/api/admin/bookings', { method, cookie: c, body: { id: data.bookingA.id, action: 'retry' } });
        check(`Bookings is read-only: ${method} → 405`, w.status === 405, String(w.status));
      }
      // TEST-2: a test course's bookings never show here.
      await prisma.course.update({ where: { id: data.courseB.id }, data: { isTest: true } });
      try {
        const r2 = (await api('/api/admin/bookings', { cookie: c })).body as L;
        check('…a test course\'s booking is not listed', !!r2?.rows && !r2.rows.some(r => r.id === data.bookingB.id), JSON.stringify(r2?.rows?.map(r => r.id)));
        // One record opened by its id is not a platform number (cross-surface consistency, 2026-11-30): the admin
        // course page links a test course's bookings here, so the card opens — the list and its counts never show it.
        checkStatus('…but its card opens by id (one record, not a platform number)', (await api(`/api/admin/bookings?id=${data.bookingB.id}`, { cookie: c })).status, 200);
        const cnt = (await api('/api/admin/bookings', { cookie: c })).body as { counts?: { all: number } };
        const realCount = await prisma.booking.count({ where: { course: { isTest: false } } });
        check('…and the counts still leave it out', cnt?.counts?.all === realCount, JSON.stringify({ counts: cnt?.counts, realCount }));
        await prisma.adminUser.update({ where: { id: bm.id }, data: { areas: ['money'] } });
        // The whole id: the 8-character number is shared by bookings made within ~36ms (Build is adding Booking.ref).
        const st = (await api(`/api/admin/search?q=${data.bookingB.id}`, { cookie: c })).body as { results?: { type: string; id: string; href: string }[] };
        const refB = await prisma.booking.findUniqueOrThrow({ where: { id: data.bookingB.id }, select: { ref: true, course: { select: { number: true } } } });
        const stRef = (await api(`/api/admin/search?q=GR${refB.course.number}-${refB.ref}`, { cookie: c })).body as { results?: { type: string; id: string; href: string }[] };
        check('…nor does a search by its GR number', !!stRef?.results && !stRef.results.some(r => r.href.includes(data.bookingB.id)), JSON.stringify(stRef).slice(0, 300));
        const byRefB = (await api(`/api/admin/bookings?q=GR${refB.course.number}-${refB.ref}`, { cookie: c })).body as L;
        check('…nor Bookings by its GR number', !!byRefB?.rows && !byRefB.rows.some(r => r.id === data.bookingB.id), JSON.stringify(byRefB?.rows?.map(r => r.id)));
        check('…and the top search gives a Money-only login no hit for it (no guest email link)', !!st?.results && !st.results.some(r => r.id === `booking:${data.bookingB.id}` || r.href.includes('guest=')), JSON.stringify(st).slice(0, 300));
      } finally {
        await prisma.course.update({ where: { id: data.courseB.id }, data: { isTest: false } });
      }
      check('…and is listed again as a real course (the check above is not vacuous)', !!((await api('/api/admin/bookings', { cookie: c })).body as L)?.rows?.some(r => r.id === data.bookingB.id));
    } finally {
      await prisma.adminUser.delete({ where: { id: bm.id } });
    }
  }
  {
    // BRAIN-2a: Problems name golfers and money — support+ only, reads and writes.
    // Money PR2b: the evidence pack is manager+, payouts to courses and the monthly Stripe match owner only.
    const ev = await api(`/api/admin/disputes/${data.bookingA.id}/evidence`, { cookie: viewerCookie });
    checkStatus('Viewer cannot download a dispute evidence pack → 403', ev.status, 403);
    const cp = await api('/api/admin/course-payouts', { cookie: viewerCookie });
    checkStatus('Viewer cannot read courses’ payouts → 403', cp.status, 403);
    const sm = await api('/api/admin/stripe-match', { cookie: viewerCookie });
    checkStatus('Viewer cannot read the monthly Stripe match → 403', sm.status, 403);
    const pr = await api('/api/admin/problems', { cookie: viewerCookie });
    checkStatus('Viewer cannot read Problems → 403', pr.status, 403);
  }
  {
    // AW-4b: Goals — support+ reads, only the owner writes.
    const r = await api('/api/admin/goals', { cookie: viewerCookie });
    checkStatus('Viewer cannot read Goals → 403', r.status, 403);
    const ar = await api('/api/admin/audit', { cookie: viewerCookie });
    checkStatus('Viewer cannot read the audit record → 403', ar.status, 403);
    const w = await api('/api/admin/goals', { method: 'POST', cookie: viewerCookie, body: { metric: 'courses_live', target: 1, dueDate: '2099-01-01' } });
    checkStatus('Viewer cannot add a goal → 403', w.status, 403);
    const { signAdminToken } = await import('../src/lib/admin-session');
    const mgr = `admin_session=${await signAdminToken({ adminId: data.adminViewer.id, email: data.adminViewer.email, name: data.adminViewer.name, role: 'manager', mfa: true })}`;
    const m = await api('/api/admin/goals', { method: 'POST', cookie: mgr, body: { metric: 'courses_live', target: 1, dueDate: '2099-01-01' } });
    checkStatus('A token claiming manager (a viewer in the database) cannot add a goal → 403', m.status, 403);
  }
  {
    // Problems are read-only now (Needs attention): support reads them; there is no PATCH to take, assign or snooze.
    const sup = await prisma.adminUser.create({ data: { name: 'Isol Support', email: `${TS}-support@test.local`, passwordHash: 'x', role: 'support', active: true } });
    const alert = await prisma.adminAlert.create({ data: { key: `isol-problem-${TS}`, kind: 'urgent', title: 'Isolation problem' } });
    try {
      const { signAdminToken } = await import('../src/lib/admin-session');
      const supCookie = `admin_session=${await signAdminToken({ adminId: sup.id, email: sup.email, name: sup.name, role: 'support', mfa: true })}`;
      const read = await api('/api/admin/problems', { cookie: supCookie });
      check('Support reads Problems, the open one listed', read.status === 200 && ((read.body as { open?: { id: string }[] })?.open ?? []).some(p => p.id === alert.id), JSON.stringify(read.body).slice(0, 200));
      const gone = await api('/api/admin/problems', { method: 'PATCH', cookie: supCookie, body: { id: alert.id, action: 'claim' } });
      checkStatus('There is no PATCH on Problems any more → 405', gone.status, 405);
      check('…and the problem is untouched', !(await prisma.adminAlert.findUnique({ where: { id: alert.id }, select: { ownerId: true } }))?.ownerId);
      // A support login (not manager) still can't take the evidence pack or owner money.
      checkStatus('Support cannot download a dispute evidence pack → 403', (await api(`/api/admin/disputes/${data.bookingA.id}/evidence`, { cookie: supCookie })).status, 403);
      checkStatus('Support cannot read courses’ payouts → 403', (await api('/api/admin/course-payouts', { cookie: supCookie })).status, 403);
      // ADMIN-REDO Revenue: support with Money opens it, but payouts, balances and the Stripe match stay the owner's.
      {
        const rv = await api('/api/admin/revenue?period=custom&from=2026-01-01&to=2026-01-31', { cookie: supCookie });
        checkStatus('Support with Money opens Revenue → 200', rv.status, 200);
        const b = rv.body as { isOwner?: boolean; reconciliation?: unknown; pnl?: { net?: unknown; expenses?: unknown; stripeProcessing?: unknown } };
        check('…without the owner’s lines (Books vs Stripe, net, expenses, Stripe fees)', b?.isOwner === false && b.reconciliation === undefined && b.pnl?.net === undefined && b.pnl?.expenses === undefined && b.pnl?.stripeProcessing === undefined, JSON.stringify(b).slice(0, 300));
        checkStatus('Support cannot read the Stripe balance or next payout → 403', (await api('/api/admin/platform-stripe?period=30d', { cookie: supCookie })).status, 403);
        checkStatus('Support cannot read the monthly Stripe match → 403', (await api('/api/admin/stripe-match', { cookie: supCookie })).status, 403);
        checkStatus('Support cannot read Expenses → 403', (await api('/api/admin/expenses', { cookie: supCookie })).status, 403);
      }
      await prisma.adminUser.update({ where: { id: sup.id }, data: { role: 'manager' } });
      const mgrCookie = `admin_session=${await signAdminToken({ adminId: sup.id, email: sup.email, name: sup.name, role: 'manager', mfa: true })}`;
      checkStatus('No pack for a booking without a dispute → 404', (await api(`/api/admin/disputes/${data.bookingA.id}/evidence`, { cookie: mgrCookie })).status, 404);
      const dispute = await prisma.paymentEvent.create({ data: { bookingId: data.bookingA.id, kind: 'dispute_opened', amountCents: 100, stripeId: `isol-dp-${TS}:open`, actor: 'stripe', detail: 'Dispute opened: test' } });
      try {
        const pack = await fetch(`${BASE_URL}/api/admin/disputes/${data.bookingA.id}/evidence`, { headers: { cookie: mgrCookie } });
        const packText = await pack.text();
        check('A manager downloads a disputed booking\'s evidence pack as a text file naming it', pack.status === 200 && (pack.headers.get('content-type') ?? '').startsWith('text/plain') && packText.includes(data.bookingA.id));
      } finally {
        await prisma.paymentEvent.delete({ where: { id: dispute.id } });
      }
    } finally {
      await prisma.adminAlert.delete({ where: { id: alert.id } });
      await prisma.adminAuditLog.deleteMany({ where: { adminId: sup.id } }).catch(() => {});
      await prisma.adminUser.delete({ where: { id: sup.id } });
    }
  }

  console.log('\n── Admin areas (AW-11: per-person access) ────────────────────────');
  {
    // A support login limited to Messages: every other area answers 403
    // (code 'area'), Home and the menu show nothing from them, search hides
    // them — and only the owner can change what someone can open.
    const { signAdminToken } = await import('../src/lib/admin-session');
    const { signOwnerToken } = await import('../src/lib/owner-session');
    const limited = await prisma.adminUser.create({ data: { name: 'Isol Messages Only', email: `${TS}-msgonly@test.local`, passwordHash: 'x', role: 'manager', active: true, areas: ['messages'], areasSetAt: new Date() } });
    try {
      const c = `admin_session=${await signAdminToken({ adminId: limited.id, email: limited.email, name: limited.name, role: 'manager', mfa: true })}`;
      for (const [path, label] of [['/api/admin/revenue', 'Money'], ['/api/admin/golfers?q=isol', 'Golfers'], ['/api/admin/problems', 'Problems'], ['/api/admin/course-feed?courseId=' + data.courseA.id, 'a course timeline'], ['/api/admin/goals', 'Goals'], ['/api/admin/courses/directory', 'Golf courses'], ['/api/admin/onboarding', 'Onboarding'], ['/api/admin/bookings', 'Bookings']] as const) {
        const r = await api(path, { cookie: c });
        check(`Messages-only manager → ${label} → 403 (area)`, r.status === 403 && (r.body as { code?: string })?.code === 'area', JSON.stringify({ status: r.status, body: r.body }));
      }
      checkStatus('Messages-only manager → Messages → 200', (await api('/api/admin/messages', { cookie: c })).status, 200);
      const nb = (await api('/api/admin/nav-badges', { cookie: c })).body as { moneyProblems?: number; openProblems?: number; pendingInquiries?: number };
      check('…the menu counts nothing outside Messages, and no Systems line', nb?.moneyProblems === 0 && nb?.openProblems === 0 && nb?.pendingInquiries === 0 && (nb as { systemsOk?: unknown }).systemsOk === null, JSON.stringify(nb));
      const t = (await api('/api/admin/today', { cookie: c })).body as Record<string, unknown>;
      check('…Home shows no section from another area, health included', t?.health === null && t?.today === null && t?.overview === null && t?.courses === null && t?.problems === null && t?.needs === null && t?.goals === null, JSON.stringify(t));
      const ov = (await api('/api/admin/today/overview', { cookie: c })).body as Record<string, unknown> & { attention?: { rows: { id: string }[] } | null };
      check('…the Overview shows no number, chart or activity outside Messages', ['coursesLive', 'revenue', 'feesMissed', 'expenses', 'onboarding', 'net', 'chart', 'activity'].every(k => ov?.[k] === null), JSON.stringify(ov));
      check('…and Needs attention carries no failed charge, problem or course to-do', !ov?.attention || ov.attention.rows.every(r => r.id.startsWith('q-msg-')), JSON.stringify(ov?.attention));
      const sr = (await api(`/api/admin/search?q=${encodeURIComponent('Isol')}`, { cookie: c })).body as { results?: { type: string; href: string }[] };
      check('…search finds no course, inquiry, golfer, teammate or Money page', !!sr?.results && !sr.results.some(x => ['course', 'inquiry', 'golfer', 'guest', 'booking', 'group', 'employee'].includes(x.type) || x.href === '/admin/revenue'), JSON.stringify(sr).slice(0, 300));

      // ADMIN-REDO review: a failed charge names money, so it reaches the Overview's Needs attention only with Money.
      await prisma.booking.update({ where: { id: bookingA.id }, data: { checkInFailReason: 'isolation: card declined' } });
      try {
        await prisma.adminUser.update({ where: { id: limited.id }, data: { areas: ['courses'] } });
        const oc1 = (await api('/api/admin/today/overview', { cookie: c })).body as Record<string, unknown> & { attention?: { rows: { id: string }[] } | null };
        check('Courses-only manager → Overview: no revenue, chart, net, expenses or fees missed', oc1?.revenue === null && oc1?.chart === null && oc1?.net === null && oc1?.expenses === null && oc1?.feesMissed === null, JSON.stringify(oc1));
        check('…and no failed charge in Needs attention', !!oc1?.attention && !oc1.attention.rows.some(r => r.id.startsWith('q-fc-')), JSON.stringify(oc1?.attention));
        // ADMIN-REDO page 2: the Golf Courses directory and a course's profile carry no money without Money.
        type Dir = { seesMoney?: boolean; rows?: { id: string; feesCents: number | null }[] };
        type Prof = { money?: unknown; contact?: { operatorEmail?: string | null } | null };
        const dc1 = (await api('/api/admin/courses/directory', { cookie: c })).body as Dir;
        check('Courses-only manager → Golf courses: listed, with no fee column', !!dc1?.rows?.some(r => r.id === data.courseA.id) && dc1.seesMoney === false && dc1.rows!.every(r => r.feesCents === null), JSON.stringify(dc1).slice(0, 300));
        const pc1 = (await api(`/api/admin/courses/directory?id=${data.courseA.id}`, { cookie: c })).body as Prof;
        check('…and the profile has no fees, fees missed, failed charges or Payments', pc1?.money === null && !!pc1?.contact, JSON.stringify(pc1).slice(0, 300));
        await prisma.adminUser.update({ where: { id: limited.id }, data: { areas: ['courses', 'money'] } });
        const oc2 = (await api('/api/admin/today/overview', { cookie: c })).body as { attention?: { rows: { id: string }[] } | null; expenses?: unknown; net?: unknown; feesMissed?: unknown };
        check('…a manager with Money sees fees missed, but expenses and net stay the owner\'s', oc2?.feesMissed != null && oc2?.expenses === null && oc2?.net === null, JSON.stringify(oc2));
        check('…with Money added, the failed charge shows (the check above is not vacuous)', !!oc2?.attention && oc2.attention.rows.some(r => r.id.startsWith('q-fc-')), JSON.stringify(oc2?.attention));
        const dc2 = (await api('/api/admin/courses/directory', { cookie: c })).body as { seesMoney?: boolean; rows?: { id: string; feesCents: number | null }[] };
        check('…with Money, Golf courses shows our fees', dc2?.seesMoney === true && !!dc2.rows?.some(r => r.id === data.courseA.id && typeof r.feesCents === 'number'), JSON.stringify(dc2).slice(0, 300));
        {
          // The directory's per-course fees are paidWindow's rule grouped — they must equal paidWindow for the course.
          const { paidWindow } = await import('../src/lib/admin-today');
          const { startOfPlatformMonth } = await import('../src/lib/admin-day');
          await prisma.booking.update({ where: { id: bookingA.id }, data: { paymentStatus: 'paid', roundPaymentIntentId: 'pi_isol_dir', paidAt: new Date(), accessFeeTotal: 150 } });
          // Fees are the ledger's GreenReserve part (lib/platform-fees): the paid round's charge, as recordMove writes it.
          const dirMove = await prisma.moneyMove.create({ data: { courseId: data.courseA.id, what: 'round', direction: 'in', method: 'card', account: 'course', amountCents: 5150, platformFeeCents: 150, stripeId: `pi_isol_dir_${Date.now()}`, bookingId: bookingA.id, at: new Date(Date.now() - 1_000) } });
          try {
            const pw = await paidWindow(startOfPlatformMonth(new Date()), new Date(Date.now() + 60_000), data.courseA.id);
            const dc3 = (await api('/api/admin/courses/directory', { cookie: c })).body as { rows?: { id: string; feesCents: number | null }[] };
            const rowA = dc3?.rows?.find(r => r.id === data.courseA.id);
            check('…and its fees equal paidWindow for the course (not vacuous: a $1.50 fee is paid)', pw.feesCents === 150 && rowA?.feesCents === pw.feesCents, JSON.stringify({ pw: pw.feesCents, row: rowA }));
          } finally {
            await prisma.booking.update({ where: { id: bookingA.id }, data: { paymentStatus: bookingA.paymentStatus, roundPaymentIntentId: bookingA.roundPaymentIntentId, paidAt: bookingA.paidAt, accessFeeTotal: bookingA.accessFeeTotal } });
            await prisma.moneyMove.delete({ where: { id: dirMove.id } });
          }
        }
        const pc2 = (await api(`/api/admin/courses/directory?id=${data.courseA.id}`, { cookie: c })).body as { money?: { failed?: { id: string }[] } | null };
        check('…and the profile shows Payments with the failed charge', !!pc2?.money?.failed?.some(f => f.id === bookingA.id), JSON.stringify(pc2?.money));
      } finally {
        await prisma.booking.update({ where: { id: bookingA.id }, data: { checkInFailReason: '' } });
        await prisma.adminUser.update({ where: { id: limited.id }, data: { areas: ['messages'] } });
      }
      // Only the owner changes someone's areas — with a fresh confirmation and a reason.
      const self = await api('/api/admin/employees', { method: 'PATCH', cookie: c, body: { id: limited.id, action: 'areas', areas: ['money'], reason: 'give me money' } });
      checkStatus('An employee cannot change areas → 403', self.status, 403);
      const live = await prisma.ownerSession.create({ data: { adminId: data.adminOwner.id, method: 'totp', expiresAt: new Date(Date.now() + 3600_000), stepUpAt: new Date() } });
      const oc = `gr_owner=${await signOwnerToken(live.id, data.adminOwner.id, live.expiresAt)}`;
      const noReason = await api('/api/admin/employees', { method: 'PATCH', cookie: oc, body: { id: limited.id, action: 'areas', areas: ['messages', 'money'] } });
      check('The owner must say why → 400 reason_required', noReason.status === 400 && (noReason.body as { code?: string })?.code === 'reason_required', JSON.stringify(noReason.body));
      const okay = await api('/api/admin/employees', { method: 'PATCH', cookie: oc, body: { id: limited.id, action: 'areas', areas: ['messages', 'money'], reason: 'covering the books this week' } });
      checkStatus('The owner adds Money → 200', okay.status, 200);
      checkStatus('…and it applies at once: Money → 200', (await api('/api/admin/revenue', { cookie: c })).status, 200);
      await prisma.ownerSession.delete({ where: { id: live.id } });
    } finally {
      await prisma.adminUser.delete({ where: { id: limited.id } });
    }
  }

  console.log('\n── M10 / MONEY-VIEW-1: fees and failed charges only with the Money area ──');
  {
    // Cam 2026-11-26: GreenReserve's fees and failed charges are visible only to a login with the Money area. Every
    // admin place that showed them, checked twice: a manager with every other area sees none of it, and the same
    // login with Money added sees each one (so no check below is vacuous).
    const { signAdminToken } = await import('../src/lib/admin-session');
    const { runAskTool } = await import('../src/lib/admin-ask');
    const NO_MONEY = ['pipeline', 'courses', 'golfers', 'messages', 'problems', 'company'];
    const m10 = await prisma.adminUser.create({ data: { name: 'Isol No Money', email: `${TS}-nomoney@test.local`, passwordHash: 'x', role: 'manager', active: true, areas: NO_MONEY, areasSetAt: new Date() } });
    // The hourly check's own key for a declined card at this course (lib/admin-checks), so the course timeline finds it too.
    await prisma.adminAlert.deleteMany({ where: { key: `failed:${data.courseA.id}` } });
    const alert = await prisma.adminAlert.create({ data: { key: `failed:${data.courseA.id}`, kind: 'urgent', title: 'Card declined at check-in — Isol', detail: '1 round, $51.50 not collected.', href: `/admin/courses/${data.courseA.id}`, courseId: data.courseA.id } });
    await prisma.booking.update({ where: { id: bookingA.id }, data: { checkInFailReason: 'isolation: card declined' } });
    const declined = await prisma.paymentEvent.create({ data: { bookingId: bookingA.id, kind: 'charge_failed', amountCents: 5150, stripeId: `isol-m10-${TS}:cf`, actor: 'system', detail: 'isolation: card declined' } });
    const feeGoal = await prisma.adminGoal.create({ data: { metric: 'fees', target: 100_00, dueAt: new Date(Date.now() + 30 * 86_400_000), createdBy: 'isolation' } });
    try {
      const c = `admin_session=${await signAdminToken({ adminId: m10.id, email: m10.email, name: m10.name, role: 'manager', mfa: true })}`;
      type Detail = { money?: unknown; revenue30d?: { gross: unknown; platform: unknown; greenFees: unknown }; relationship?: { earnedCents: unknown; paidRounds: unknown } };
      type TodayBody = { courses?: { id: string; feesThisMonth: unknown; fees7d: unknown; rows: { id: string }[] }[] | null; problems?: { id: string }[] | null };
      type Probs = { open?: { id: string }[] };
      type Msg = { context?: { openItems?: { failedCharges?: unknown } } };
      type AskRows = { courses?: Record<string, unknown>[] };
      const look = async () => {
        const detail = (await api(`/api/admin/course-detail?courseId=${data.courseA.id}`, { cookie: c })).body as Detail;
        const today = (await api('/api/admin/today', { cookie: c })).body as TodayBody;
        const list = (await api('/api/admin/courses', { cookie: c })).body as { id: string; revenue30d: unknown }[];
        const csv = await (await fetch(`${BASE_URL}/api/admin/courses?format=csv`, { headers: { cookie: c } })).text();
        const probs = (await api('/api/admin/problems', { cookie: c })).body as Probs;
        const msg = (await api(`/api/admin/messages?courseId=${data.courseA.id}`, { cookie: c })).body as Msg;
        const areas = (await prisma.adminUser.findUnique({ where: { id: m10.id }, select: { areas: true } }))!.areas;
        const ask = JSON.parse((await runAskTool('bookings_by_course', {}, 'manager', areas)).content) as AskRows;
        const header = csv.split(String.fromCharCode(13, 10))[0].split(',');
        const feeCol = header.indexOf('"fees 30d"');
        const csvRows = csv.split(String.fromCharCode(13, 10)).slice(1).filter(Boolean);
        const feed = (await api(`/api/admin/course-feed?courseId=${data.courseA.id}`, { cookie: c })).body as { items?: { id: string }[] };
        const goals = (await api('/api/admin/goals', { cookie: c })).body as { goals?: { id: string }[] };
        const badges = (await api('/api/admin/nav-badges', { cookie: c })).body as { openProblems?: number };
        const ov = (await api('/api/admin/today/overview', { cookie: c })).body as { attention?: { rows: { id: string }[] } | null };
        const gq = encodeURIComponent(`${TS}-golfera`);
        const gList = (await api(`/api/admin/golfers?list=1&q=${gq}`, { cookie: c })).body as { seesMoney?: boolean; golfers?: { id: string | null; tone: string }[] };
        const gFailed = await api(`/api/admin/golfers?list=1&filter=failed&q=${gq}`, { cookie: c });
        const gRec = (await api(`/api/admin/golfers?id=${data.golferA.id}`, { cookie: c })).body as { golfer?: { trust: { failedCharges: unknown }; bookings: { id: string; checkInFailReason: string; events: { kind: string }[] }[] } };
        return { feed, goals, badges, ov, gList, gFailed, gRec, gLine: gList?.golfers?.find(x => x.id === data.golferA.id), gBooking: gRec?.golfer?.bookings.find(x => x.id === bookingA.id), detail, today, list, csvFees: csvRows.map(r => r.split('","')[feeCol]?.replace(/"/g, '')), probs, msg, ask, todayA: today?.courses?.find(x => x.id === data.courseA.id) };
      };

      const a = await look();
      check('No Money → course page: no money block, fees or gross', a.detail?.money === null && a.detail?.revenue30d?.platform === null && a.detail?.revenue30d?.gross === null && typeof a.detail?.revenue30d?.greenFees === 'number', JSON.stringify({ money: a.detail?.money, r: a.detail?.revenue30d }));
      check('…and no fees earned all time', a.detail?.relationship?.earnedCents === null && a.detail?.relationship?.paidRounds === null, JSON.stringify(a.detail?.relationship && { e: a.detail.relationship.earnedCents, p: a.detail.relationship.paidRounds }));
      check('No Money → Home courses: listed, with no fees and no failed-charge row', !!a.todayA && a.todayA.feesThisMonth === null && a.todayA.fees7d === null && !a.todayA.rows.some(r => r.id.startsWith('fc-')), JSON.stringify(a.todayA));
      check('No Money → Home problems: no declined card', !!a.today?.problems && !a.today.problems.some(p => p.id === alert.id), JSON.stringify(a.today?.problems));
      check('No Money → Courses list: no fees on any row', Array.isArray(a.list) && a.list.length > 0 && a.list.every(r => r.revenue30d === null), JSON.stringify(a.list?.map(r => r.revenue30d)));
      check('No Money → Courses CSV: the fees column is empty', a.csvFees.length > 0 && a.csvFees.every(v => v === ''), JSON.stringify(a.csvFees.slice(0, 5)));
      check('No Money → Problems: no declined card', !!a.probs?.open && !a.probs.open.some(p => p.id === alert.id), JSON.stringify(a.probs?.open?.map(p => p.id)));
      check('No Money → Messages context: no failed-charge count', a.msg?.context?.openItems?.failedCharges === null, JSON.stringify(a.msg?.context?.openItems));
      check('No Money → Ask: bookings by course carry no fees', !!a.ask?.courses?.length && a.ask.courses.every(r => !('feesCollected' in r)), JSON.stringify(a.ask?.courses?.slice(0, 2)));

      const feedIds = (x: typeof a) => x.feed?.items?.map(i => i.id) ?? [];
      check('No Money → course timeline: no declined charge and no declined-card problem', !!a.feed?.items && !feedIds(a).includes(`pe-${declined.id}`) && !feedIds(a).includes(`al-${alert.id}`), JSON.stringify(feedIds(a).slice(0, 20)));
      check('No Money → Goals: no fees goal', !!a.goals?.goals && !a.goals.goals.some(g => g.id === feeGoal.id), JSON.stringify(a.goals));
      check('No Money → Overview Needs attention: no declined-card problem', !!a.ov?.attention && !a.ov.attention.rows.some(r => r.id === `p-${alert.id}`), JSON.stringify(a.ov?.attention?.rows.map(r => r.id)));
      check('No Money → Golfers list: the golfer is listed, not red, and the list says no Money', a.gList?.seesMoney === false && !!a.gLine && a.gLine.tone !== 'bad', JSON.stringify(a.gList));
      check('No Money → Golfers "Failed charges" filter → 403 (area)', a.gFailed.status === 403 && (a.gFailed.body as { code?: string })?.code === 'area', JSON.stringify(a.gFailed));
      check('No Money → golfer record: no failed-charge count, decline reason or declined event', a.gRec?.golfer?.trust.failedCharges === null && a.gBooking?.checkInFailReason === '' && !a.gBooking?.events.some(e => e.kind === 'charge_failed'), JSON.stringify({ t: a.gRec?.golfer?.trust, b: a.gBooking }));

      await prisma.adminUser.update({ where: { id: m10.id }, data: { areas: [...NO_MONEY, 'money'] } });
      const b = await look();
      check('With Money → course timeline: the declined charge and the declined-card problem', feedIds(b).includes(`pe-${declined.id}`) && feedIds(b).includes(`al-${alert.id}`), JSON.stringify(feedIds(b).slice(0, 20)));
      check('With Money → Goals: the fees goal', !!b.goals?.goals?.some(g => g.id === feeGoal.id));
      check('With Money → the rail counts the declined-card problem (badge = list)', typeof a.badges?.openProblems === 'number' && b.badges?.openProblems === a.badges.openProblems + 1, JSON.stringify({ a: a.badges, b: b.badges }));
      check('With Money → Overview Needs attention: the declined-card problem', !!b.ov?.attention?.rows.some(r => r.id === `p-${alert.id}`));
      check('With Money → Golfers list: the golfer is red', b.gList?.seesMoney === true && b.gLine?.tone === 'bad', JSON.stringify(b.gLine));
      check('With Money → Golfers "Failed charges" filter lists them', b.gFailed.status === 200 && !!(b.gFailed.body as { golfers?: { id: string | null }[] })?.golfers?.some(x => x.id === data.golferA.id), JSON.stringify(b.gFailed.body));
      check('With Money → golfer record: the failed charge, its reason and event', b.gRec?.golfer?.trust.failedCharges === 1 && b.gBooking?.checkInFailReason === 'isolation: card declined' && !!b.gBooking?.events.some(e => e.kind === 'charge_failed'), JSON.stringify({ t: b.gRec?.golfer?.trust, b: b.gBooking }));
      const failedIds = (b.detail?.money as { failedCharges?: { bookingId: string }[] } | null)?.failedCharges?.map(f => f.bookingId) ?? [];
      check('With Money → course page: fees, gross and the failed charge', typeof b.detail?.revenue30d?.platform === 'number' && typeof b.detail?.revenue30d?.gross === 'number' && failedIds.includes(bookingA.id), JSON.stringify({ r: b.detail?.revenue30d, failedIds }));
      check('…and fees earned all time', typeof b.detail?.relationship?.earnedCents === 'number' && typeof b.detail?.relationship?.paidRounds === 'number');
      check('With Money → Home courses: fees and the failed-charge row', !!b.todayA && typeof b.todayA.feesThisMonth === 'number' && typeof b.todayA.fees7d === 'number' && b.todayA.rows.some(r => r.id === `fc-${data.courseA.id}`), JSON.stringify(b.todayA));
      check('With Money → Home problems: the declined card', !!b.today?.problems?.some(p => p.id === alert.id));
      check('With Money → Courses list: fees on every row', Array.isArray(b.list) && b.list.every(r => typeof r.revenue30d === 'number'), JSON.stringify(b.list?.map(r => r.revenue30d)));
      check('With Money → Courses CSV: the fees column is filled', b.csvFees.length > 0 && b.csvFees.every(v => /^\d+\.\d{2}$/.test(v ?? '')), JSON.stringify(b.csvFees.slice(0, 5)));
      check('With Money → Problems: the declined card', !!b.probs?.open?.some(p => p.id === alert.id));
      check('With Money → Messages context: the failed-charge count', typeof b.msg?.context?.openItems?.failedCharges === 'number' && (b.msg.context.openItems.failedCharges as number) >= 1, JSON.stringify(b.msg?.context?.openItems));
      check('With Money → Ask: bookings by course carry fees', !!b.ask?.courses?.length && b.ask.courses.every(r => typeof r.feesCollected === 'number'), JSON.stringify(b.ask?.courses?.slice(0, 2)));
    } finally {
      await prisma.booking.update({ where: { id: bookingA.id }, data: { checkInFailReason: '' } });
      await prisma.adminAlert.delete({ where: { id: alert.id } }).catch(() => {});
      await prisma.paymentEvent.delete({ where: { id: declined.id } }).catch(() => {});
      await prisma.adminGoal.delete({ where: { id: feeGoal.id } }).catch(() => {});
      await prisma.adminAuditLog.deleteMany({ where: { adminId: m10.id } }).catch(() => {});
      await prisma.adminUser.delete({ where: { id: m10.id } });
    }
  }

  console.log('\n── Pipeline: inquiries CSV and expected launch (BOOKING-REF PR) ──');
  {
    const { signAdminToken } = await import('../src/lib/admin-session');
    const mk = (role: string) => prisma.adminUser.create({ data: { name: `Isol Pipe ${role}`, email: `${TS}-pipe-${role}@test.local`, passwordHash: 'x', role, active: true } });
    const [viewer, sup, mgr] = [await mk('viewer'), await mk('support'), await mk('manager')];
    const inq = await prisma.courseInquiry.create({ data: { contactName: 'Isol Pipe', contactTitle: 'GM', email: `${TS}-pipe@test.local`, phone: '1', courseName: 'Isol Pipe Course', address: '1', city: 'P', state: 'CA', zipCode: '90000', courseType: 'public', status: 'in_review' } });
    try {
      const ck = async (u: { id: string; email: string; name: string; role: string }) => `admin_session=${await signAdminToken({ adminId: u.id, email: u.email, name: u.name, role: u.role as 'viewer', mfa: true })}`;
      const [vc, sc, mc] = [await ck(viewer), await ck(sup), await ck(mgr)];
      checkStatus('A viewer cannot download the inquiries CSV → 403', (await api('/api/admin/inquiries?format=csv', { cookie: vc })).status, 403);
      checkStatus('…but still reads the list → 200', (await api('/api/admin/inquiries', { cookie: vc })).status, 200);
      const supCsv = await fetch(`${BASE_URL}/api/admin/inquiries?format=csv`, { headers: { cookie: sc } });
      check('Support downloads it → 200 text/csv', supCsv.status === 200 && (supCsv.headers.get('content-type') ?? '').startsWith('text/csv'));
      const body = { id: inq.id, action: 'set_expected_launch', expectedLaunchAt: '2026-12-15' };
      checkStatus('Support cannot set an expected launch → 403', (await api('/api/admin/inquiries', { method: 'PATCH', cookie: sc, body })).status, 403);
      checkStatus('A bad date → 400', (await api('/api/admin/inquiries', { method: 'PATCH', cookie: mc, body: { ...body, expectedLaunchAt: '2026-02-30' } })).status, 400);
      checkStatus('A manager sets it → 200', (await api('/api/admin/inquiries', { method: 'PATCH', cookie: mc, body })).status, 200);
      const row = await prisma.courseInquiry.findUnique({ where: { id: inq.id }, select: { expectedLaunchAt: true } });
      check('…stored as that day', row?.expectedLaunchAt?.toISOString().slice(0, 10) === '2026-12-15', JSON.stringify(row));
      const audits = await prisma.adminAuditLog.findMany({ where: { adminId: mgr.id, targetId: inq.id }, select: { action: true, before: true, after: true } });
      check('…and audited once, with the date before and after', audits.length === 1 && audits[0].action === 'inquiry_expected_launch'
        && (audits[0].after as { expectedLaunchAt?: string } | null)?.expectedLaunchAt === '2026-12-15', JSON.stringify(audits));
      checkStatus('Clearing it → 200', (await api('/api/admin/inquiries', { method: 'PATCH', cookie: mc, body: { ...body, expectedLaunchAt: null } })).status, 200);
      check('…cleared', (await prisma.courseInquiry.findUnique({ where: { id: inq.id }, select: { expectedLaunchAt: true } }))?.expectedLaunchAt === null);
      // A course built from an inquiry closes it; Onboarding still shows and sets that closed inquiry's launch date.
      await prisma.courseInquiry.update({ where: { id: inq.id }, data: { status: 'live' } });
      checkStatus('Closed inquiry: support still cannot set the launch → 403', (await api('/api/admin/inquiries', { method: 'PATCH', cookie: sc, body })).status, 403);
      checkStatus('Closed inquiry: a viewer cannot either → 403', (await api('/api/admin/inquiries', { method: 'PATCH', cookie: vc, body })).status, 403);
      checkStatus('Closed inquiry: a manager sets it → 200', (await api('/api/admin/inquiries', { method: 'PATCH', cookie: mc, body: { ...body, expectedLaunchAt: '2027-01-10' } })).status, 200);
      const closed = await prisma.courseInquiry.findUnique({ where: { id: inq.id }, select: { expectedLaunchAt: true, status: true } });
      check('…stored, and the inquiry stays closed', closed?.expectedLaunchAt?.toISOString().slice(0, 10) === '2027-01-10' && closed?.status === 'live', JSON.stringify(closed));
      check('…one audit row per save (three saves → three rows)', (await prisma.adminAuditLog.count({ where: { adminId: mgr.id, targetId: inq.id } })) === 3);
    } finally {
      await prisma.inquiryStatusEvent.deleteMany({ where: { inquiryId: inq.id } }).catch(() => {});
      await prisma.courseInquiry.delete({ where: { id: inq.id } }).catch(() => {});
      await prisma.adminAuditLog.deleteMany({ where: { adminId: { in: [viewer.id, sup.id, mgr.id] } } }).catch(() => {});
      await prisma.adminUser.deleteMany({ where: { id: { in: [viewer.id, sup.id, mgr.id] } } });
    }
  }

  console.log('\n── Admin search by GR number (BOOKING-REF) ──');
  {
    const { signAdminToken } = await import('../src/lib/admin-session');
    const c = await prisma.course.findUniqueOrThrow({ where: { id: data.courseA.id }, select: { number: true } });
    const bk = await prisma.booking.findUniqueOrThrow({ where: { id: bookingA.id }, select: { ref: true } });
    if (c.number == null || bk.ref == null) {
      check('fixtures carry GR numbers (course and booking made after the migration)', false, JSON.stringify({ c, bk }));
    } else {
      const both = await prisma.adminUser.create({ data: { name: 'Isol GR Both', email: `${TS}-gr-both@test.local`, passwordHash: 'x', role: 'support', active: true, areas: ['courses', 'golfers'], areasSetAt: new Date() } });
      const msgs = await prisma.adminUser.create({ data: { name: 'Isol GR Msgs', email: `${TS}-gr-msgs@test.local`, passwordHash: 'x', role: 'support', active: true, areas: ['messages'], areasSetAt: new Date() } });
      try {
        const ck = async (u: { id: string; email: string; name: string }) => `admin_session=${await signAdminToken({ adminId: u.id, email: u.email, name: u.name, role: 'support', mfa: true })}`;
        type SR = { results?: { type: string; id: string; sub?: string }[] };
        const search = async (q: string, cookie: string) => ((await api(`/api/admin/search?q=${encodeURIComponent(q)}`, { cookie })).body as SR).results ?? [];
        const bc = await ck(both), mc = await ck(msgs);
        const ref = `GR${c.number}-${bk.ref}`;
        for (const q of [ref, ref.toLowerCase(), `${c.number}-${bk.ref}`]) {
          const r = await search(q, bc);
          check(`Admin search "${q}" finds the booking (Golfers area)`, r.some(x => x.type === 'booking' && x.id === `booking:${bookingA.id}` && (x.sub ?? '').startsWith(ref)), JSON.stringify(r).slice(0, 300));
        }
        const rc = await search(`GR${c.number}`, bc);
        check(`Admin search "GR${c.number}" finds the course (Courses area)`, rc.some(x => x.type === 'course' && x.id === data.courseA.id), JSON.stringify(rc).slice(0, 300));
        const none1 = await search(ref, mc), none2 = await search(`GR${c.number}`, mc);
        check('…a login without Golfers or Courses gets neither', !none1.some(x => x.type === 'booking') && !none2.some(x => x.type === 'course'), JSON.stringify({ none1, none2 }).slice(0, 300));
      } finally {
        await prisma.adminAuditLog.deleteMany({ where: { adminId: { in: [both.id, msgs.id] } } }).catch(() => {});
        await prisma.adminUser.deleteMany({ where: { id: { in: [both.id, msgs.id] } } });
      }
    }
  }

  console.log('\n── Expenses: monthly budget and history (ADMIN-REDO) ──');
  {
    const { signAdminToken } = await import('../src/lib/admin-session');
    const { signOwnerToken } = await import('../src/lib/owner-session');
    const mgr = await prisma.adminUser.create({ data: { name: 'Isol Exp Manager', email: `${TS}-exp-mgr@test.local`, passwordHash: 'x', role: 'manager', active: true } });
    const savedBudget = await prisma.expenseBudget.findUnique({ where: { id: 'monthly' } });
    const fresh = await prisma.ownerSession.create({ data: { adminId: data.adminOwner.id, method: 'totp', expiresAt: new Date(Date.now() + 3600_000), stepUpAt: new Date() } });
    const stale = await prisma.ownerSession.create({ data: { adminId: data.adminOwner.id, method: 'totp', expiresAt: new Date(Date.now() + 3600_000), stepUpAt: new Date(Date.now() - 24 * 3600_000) } });
    const exp = await prisma.expense.create({ data: { name: 'Isol hosting', amountCents: 2000, cadence: 'monthly' } });
    try {
      const mc = `admin_session=${await signAdminToken({ adminId: mgr.id, email: mgr.email, name: mgr.name, role: 'manager', mfa: true })}`;
      const oc = `gr_owner=${await signOwnerToken(fresh.id, data.adminOwner.id, fresh.expiresAt)}`;
      const os = `gr_owner=${await signOwnerToken(stale.id, data.adminOwner.id, stale.expiresAt)}`;
      checkStatus('A manager cannot set the expense budget → 403', (await api('/api/admin/expenses/budget', { method: 'PUT', cookie: mc, body: { cents: 50000 } })).status, 403);
      checkStatus('…nor read an expense\'s history → 403', (await api(`/api/admin/expenses/${exp.id}/history`, { cookie: mc })).status, 403);
      const noStep = await api('/api/admin/expenses/budget', { method: 'PUT', cookie: os, body: { cents: 50000 } });
      check('The owner without a fresh second factor is asked to confirm (step_up)', noStep.status === 403 && (noStep.body as { code?: string })?.code === 'step_up', JSON.stringify(noStep.body));
      checkStatus('A bad amount → 400', (await api('/api/admin/expenses/budget', { method: 'PUT', cookie: oc, body: { cents: 12.5 } })).status, 400);
      checkStatus('An amount past the column\'s limit → 400, not 500', (await api('/api/admin/expenses/budget', { method: 'PUT', cookie: oc, body: { cents: 3_000_000_000 } })).status, 400);
      checkStatus('A body that isn\'t an object → 400, not 500', (await api('/api/admin/expenses/budget', { method: 'PUT', cookie: oc, body: 5 })).status, 400);
      for (const [method, path] of [['POST', '/api/admin/expenses'], ['PATCH', `/api/admin/expenses/${exp.id}`]] as const) {
        for (const raw of ['null', '5', '[]']) {
          const r = await fetch(`${BASE_URL}${path}`, { method, headers: { 'Content-Type': 'application/json', Cookie: oc }, body: raw });
          checkStatus(`${method} ${path.replace(exp.id, ':id')} with a body of ${raw} → 400, not 500`, r.status, 400);
        }
      }
      checkStatus('An amount past the column\'s limit → 400, not 500 (POST)', (await api('/api/admin/expenses', { method: 'POST', cookie: oc, body: { name: 'Too big', amountCents: 3_000_000_000 } })).status, 400);
      checkStatus('…and on an edit (PATCH)', (await api(`/api/admin/expenses/${exp.id}`, { method: 'PATCH', cookie: oc, body: { amountCents: 3_000_000_000 } })).status, 400);
      checkStatus('An edit with nothing in it → 400 (no empty audit row)', (await api(`/api/admin/expenses/${exp.id}`, { method: 'PATCH', cookie: oc, body: { nope: 1 } })).status, 400);
      const set = await api('/api/admin/expenses/budget', { method: 'PUT', cookie: oc, body: { cents: 50000 } });
      checkStatus('The owner sets it → 200', set.status, 200);
      const g = (await api('/api/admin/expenses', { cookie: oc })).body as { budget?: { cents: number | null; setAt: string | null } };
      check('…GET /expenses carries it', g.budget?.cents === 50000 && !!g.budget.setAt, JSON.stringify(g.budget));
      check('…and it is audited', !!(await prisma.adminAuditLog.findFirst({ where: { adminId: data.adminOwner.id, action: 'expense_budget' }, orderBy: { createdAt: 'desc' } })));
      checkStatus('Clearing it (null) → 200', (await api('/api/admin/expenses/budget', { method: 'PUT', cookie: oc, body: { cents: null } })).status, 200);
      const g2 = (await api('/api/admin/expenses', { cookie: oc })).body as { budget?: { cents: number | null; setAt: string | null } };
      check('…and it reads as no budget', g2.budget?.cents === null && g2.budget.setAt === null, JSON.stringify(g2.budget));
      await api(`/api/admin/expenses/${exp.id}`, { method: 'PATCH', cookie: oc, body: { amountCents: 2500 } });
      await api(`/api/admin/expenses/${exp.id}`, { method: 'PATCH', cookie: oc, body: { endedAt: new Date().toISOString() } });
      const unend = await api(`/api/admin/expenses/${exp.id}`, { method: 'PATCH', cookie: oc, body: { endedAt: null } });
      check('An ended expense can\'t be un-ended (start it again as a new one) → 400 ended', unend.status === 400 && (unend.body as { code?: string })?.code === 'ended', JSON.stringify(unend.body));
      const later = await api(`/api/admin/expenses/${exp.id}`, { method: 'PATCH', cookie: oc, body: { endedAt: '2099-01-01T00:00:00Z' } });
      check('…nor have its end moved later → 400 ended', later.status === 400 && (later.body as { code?: string })?.code === 'ended', JSON.stringify(later.body));
      checkStatus('…but it can be corrected earlier → 200', (await api(`/api/admin/expenses/${exp.id}`, { method: 'PATCH', cookie: oc, body: { endedAt: '2020-01-01T00:00:00Z' } })).status, 200);
      const sched = await prisma.expense.create({ data: { name: 'Isol scheduled', amountCents: 1000, cadence: 'monthly', endedAt: new Date(Date.now() + 30 * 86_400_000) } });
      try {
        checkStatus('A scheduled (future) end can still be moved later → 200', (await api(`/api/admin/expenses/${sched.id}`, { method: 'PATCH', cookie: oc, body: { endedAt: new Date(Date.now() + 60 * 86_400_000).toISOString() } })).status, 200);
        checkStatus('…or cleared → 200', (await api(`/api/admin/expenses/${sched.id}`, { method: 'PATCH', cookie: oc, body: { endedAt: null } })).status, 200);
      } finally {
        await prisma.expense.delete({ where: { id: sched.id } }).catch(() => {});
      }
      const hist = (await api(`/api/admin/expenses/${exp.id}/history`, { cookie: oc })).body as { history?: { kind: string; by: string; changes?: { field: string }[] }[] };
      check('The owner reads an expense\'s history, newest first', JSON.stringify(hist.history?.map(x => x.kind)) === JSON.stringify(['changed', 'ended', 'changed']) && hist.history?.[2].changes?.[0].field === 'amountCents', JSON.stringify(hist));
    } finally {
      await prisma.expense.delete({ where: { id: exp.id } }).catch(() => {});
      if (savedBudget) await prisma.expenseBudget.update({ where: { id: 'monthly' }, data: { cents: savedBudget.cents, setAt: savedBudget.setAt, setBy: savedBudget.setBy } });
      else await prisma.expenseBudget.deleteMany({ where: { id: 'monthly' } });
      await prisma.ownerSession.deleteMany({ where: { id: { in: [fresh.id, stale.id] } } });
      await prisma.adminAuditLog.deleteMany({ where: { adminId: mgr.id } }).catch(() => {});
      await prisma.adminUser.delete({ where: { id: mgr.id } });
    }
  }

  console.log('\n── Admin Revenue (ADMIN-REDO: GreenReserve\'s money from the ledger) ──');
  {
    const { signAdminToken } = await import('../src/lib/admin-session');
    const { signOwnerToken } = await import('../src/lib/owner-session');
    const sup = await prisma.adminUser.create({ data: { name: 'Isol Rev Support', email: `${TS}-revsup@test.local`, passwordHash: 'x', role: 'support', active: true, areas: ['messages'], areasSetAt: new Date() } });
    const mgr = await prisma.adminUser.create({ data: { name: 'Isol Rev Manager', email: `${TS}-revmgr@test.local`, passwordHash: 'x', role: 'manager', active: true, areas: ['money'], areasSetAt: new Date() } });
    const move = await prisma.moneyMove.create({ data: { courseId: data.courseA.id, what: 'round', direction: 'in', method: 'card', account: 'course', amountCents: 5150, platformFeeCents: 150, stripeId: `pi_isol_rev_${TS}`, bookingId: bookingA.id, at: new Date(Date.now() - 60_000) } });
    try {
      const sc = `admin_session=${await signAdminToken({ adminId: sup.id, email: sup.email, name: sup.name, role: 'support', mfa: true })}`;
      checkStatus('Support without Money → Revenue → 403', (await api('/api/admin/revenue?period=month', { cookie: sc })).status, 403);
      checkStatus('…and the ledger CSV → 403', (await api('/api/admin/revenue?period=month&format=csv', { cookie: sc })).status, 403);
      const mc = `admin_session=${await signAdminToken({ adminId: mgr.id, email: mgr.email, name: mgr.name, role: 'manager', mfa: true })}`;
      type Rev = { revenue?: { cents: number }; ledger?: { rows: { id: string; amountCents: number; what: string }[] }; byCourse?: { courseId: string; revenueCents: number }[]; period?: { kind: string; elapsedDays: number }; revenueSeries?: { current: number[] }; coursePayoutProblems?: unknown; payouts?: unknown };
      for (const period of ['month', 'last_month', '30d', 'year']) {
        const r = await api(`/api/admin/revenue?period=${period}`, { cookie: mc });
        const b = r.body as Rev;
        check(`Manager with Money → Revenue (${period}) → 200 with the period, revenue and series`, r.status === 200 && b.period?.kind === period && typeof b.revenue?.cents === 'number' && b.revenueSeries?.current.length === b.period?.elapsedDays, JSON.stringify({ status: r.status, period: b.period }));
        check(`…no owner-only payout fields (${period})`, !('coursePayoutProblems' in (b ?? {})) && !('payouts' in (b ?? {})), Object.keys(b ?? {}).join(','));
      }
      const legacy = (await api('/api/admin/revenue?period=custom&from=2026-11-01&to=2026-11-10', { cookie: mc })).body as { period?: { from: string; to: string } };
      check('The older page\'s custom period still says the days it was given', legacy.period?.from === '2026-11-01' && legacy.period?.to === '2026-11-10', JSON.stringify(legacy.period));
      const before = (await api('/api/admin/revenue?period=month', { cookie: mc })).body as Rev;
      const row = before.ledger?.rows.find(x => x.id === move.id);
      check('…the ledger shows the real course\'s service fee', row?.amountCents === 150 && row.what === 'Service fee collected', JSON.stringify(row));
      check('…its course\'s revenue counts it', (before.byCourse?.find(c => c.courseId === data.courseA.id)?.revenueCents ?? 0) >= 150);
      check('…and the series adds up to the headline', (before.revenueSeries?.current ?? []).reduce((a, n) => a + n, 0) === before.revenue?.cents, JSON.stringify(before.revenue));
      const csv = await fetch(`${BASE_URL}/api/admin/revenue?period=month&format=csv`, { headers: { cookie: mc } });
      check('…the CSV lists it', csv.status === 200 && (csv.headers.get('content-type') ?? '').startsWith('text/csv') && (await csv.text()).includes(`pi_isol_rev_${TS}`));
      {
        // The transactions export takes the Revenue page's own window (?period=), Eastern days:
        // a round checked in one minute before the platform month starts is last month's.
        const { startOfPlatformMonth } = await import('../src/lib/admin-day');
        const monthStart = startOfPlatformMonth(new Date());
        const saved = await prisma.booking.findUniqueOrThrow({ where: { id: bookingA.id }, select: { paymentStatus: true, roundPaymentIntentId: true, checkedInAt: true } });
        const exp = async (q: string) => { const r = await fetch(`${BASE_URL}/api/admin/transactions/export?${q}`, { headers: { cookie: mc } }); return { status: r.status, text: await r.text() }; };
        try {
          await prisma.booking.update({ where: { id: bookingA.id }, data: { paymentStatus: 'paid', roundPaymentIntentId: `pi_isol_exp_${TS}`, checkedInAt: new Date(monthStart.getTime() + 60_000) } });
          const inMonth = await exp('period=month');
          check('Export (period=month) includes a round checked in just after the platform month starts', inMonth.status === 200 && inMonth.text.includes(`pi_isol_exp_${TS}`), String(inMonth.status));
          await prisma.booking.update({ where: { id: bookingA.id }, data: { checkedInAt: new Date(monthStart.getTime() - 60_000) } });
          check('…and leaves out one a minute before (last month, Eastern)', !(await exp('period=month')).text.includes(`pi_isol_exp_${TS}`));
          check('…which period=last_month has', (await exp('period=last_month')).text.includes(`pi_isol_exp_${TS}`));
          checkStatus('…and an unknown period with no from/to → 400', (await exp('period=fortnight')).status, 400);
        } finally {
          await prisma.booking.update({ where: { id: bookingA.id }, data: saved });
        }
      }
      await prisma.course.update({ where: { id: data.courseA.id }, data: { isTest: true } });
      try {
        const after = (await api('/api/admin/revenue?period=month', { cookie: mc })).body as Rev;
        check('A test course\'s fee leaves the ledger (TEST-2)', !after.ledger?.rows.some(x => x.id === move.id));
        check('…and the headline drops by it', (before.revenue?.cents ?? 0) - (after.revenue?.cents ?? 0) === 150, JSON.stringify({ before: before.revenue, after: after.revenue }));
        check('…and the course is not in the table', !after.byCourse?.some(c => c.courseId === data.courseA.id));
        const csv2 = await fetch(`${BASE_URL}/api/admin/revenue?period=month&format=csv`, { headers: { cookie: mc } });
        check('…nor in the CSV', !(await csv2.text()).includes(`pi_isol_rev_${TS}`));
      } finally {
        await prisma.course.update({ where: { id: data.courseA.id }, data: { isTest: false } });
      }
      const live = await prisma.ownerSession.create({ data: { adminId: data.adminOwner.id, method: 'totp', expiresAt: new Date(Date.now() + 3600_000), stepUpAt: new Date() } });
      try {
        const oc = `gr_owner=${await signOwnerToken(live.id, data.adminOwner.id, live.expiresAt)}`;
        const o = (await api('/api/admin/revenue?period=month', { cookie: oc })).body as Rev;
        check('The owner gets course payout problems and payouts to courses', !!o && 'coursePayoutProblems' in o && 'payouts' in o, Object.keys(o ?? {}).join(','));
        // No course here has a readable Stripe account (test keys): nothing was checked, so it must not read as "all paid".
        const pp = (o as { coursePayoutProblems?: { rows: unknown[]; checkedCourses: number; unavailable: boolean } }).coursePayoutProblems;
        check('…and says how many courses it checked (0 here, not "all paid")', typeof pp?.checkedCourses === 'number' && (pp.checkedCourses > 0 || pp.rows.length === 0), JSON.stringify(pp));
      } finally {
        await prisma.ownerSession.delete({ where: { id: live.id } });
      }
    } finally {
      await prisma.moneyMove.delete({ where: { id: move.id } });
      await prisma.adminAuditLog.deleteMany({ where: { adminId: { in: [sup.id, mgr.id] } } }).catch(() => {});
      await prisma.adminUser.deleteMany({ where: { id: { in: [sup.id, mgr.id] } } });
    }
  }

  console.log('\n── Revenue goal (ADMIN-REDO: AdminMonthGoal) ──');
  {
    const { signAdminToken } = await import('../src/lib/admin-session');
    const { signOwnerToken } = await import('../src/lib/owner-session');
    const { platformMonthKey } = await import('../src/lib/revenue-period');
    const month = platformMonthKey(new Date());
    const [py, pm] = month.split('-').map(Number);
    const lastMonth = `${pm === 1 ? py - 1 : py}-${String(pm === 1 ? 12 : pm - 1).padStart(2, '0')}`;
    const saved = await prisma.adminMonthGoal.findUnique({ where: { month } });
    const mgr = await prisma.adminUser.create({ data: { name: 'Isol Goal Manager', email: `${TS}-goal-mgr@test.local`, passwordHash: 'x', role: 'manager', active: true, areas: ['money'], areasSetAt: new Date() } });
    const fresh = await prisma.ownerSession.create({ data: { adminId: data.adminOwner.id, method: 'totp', expiresAt: new Date(Date.now() + 3600_000), stepUpAt: new Date() } });
    const stale = await prisma.ownerSession.create({ data: { adminId: data.adminOwner.id, method: 'totp', expiresAt: new Date(Date.now() + 3600_000), stepUpAt: new Date(Date.now() - 24 * 3600_000) } });
    try {
      const mc = `admin_session=${await signAdminToken({ adminId: mgr.id, email: mgr.email, name: mgr.name, role: 'manager', mfa: true })}`;
      const oc = `gr_owner=${await signOwnerToken(fresh.id, data.adminOwner.id, fresh.expiresAt)}`;
      const os = `gr_owner=${await signOwnerToken(stale.id, data.adminOwner.id, stale.expiresAt)}`;
      const put = (cookie: string, body: unknown) => api('/api/admin/revenue-goal', { method: 'PUT', cookie, body });
      checkStatus('A manager cannot set the revenue goal → 403', (await put(mc, { month, cents: 100000 })).status, 403);
      const mg = (await api('/api/admin/revenue?period=month', { cookie: mc })).body as Record<string, unknown>;
      check('…and Revenue carries no goal for a manager', !('revenueGoal' in (mg ?? {})), Object.keys(mg ?? {}).join(','));
      const noStep = await put(os, { month, cents: 100000 });
      check('The owner without a fresh second factor is asked to confirm (step_up)', noStep.status === 403 && (noStep.body as { code?: string })?.code === 'step_up', JSON.stringify(noStep.body));
      const past = await put(oc, { month: lastMonth, cents: 100000 });
      check('A month that has ended is refused → 400 past', past.status === 400 && (past.body as { code?: string })?.code === 'past', JSON.stringify(past.body));
      checkStatus('A bad amount → 400', (await put(oc, { month, cents: 3_000_000_000 })).status, 400);
      const set = await put(oc, { month, cents: 250000 });
      check('The owner sets this month\'s goal → 200 { month, targetCents }', set.status === 200 && JSON.stringify(set.body) === JSON.stringify({ month, targetCents: 250000 }), JSON.stringify(set.body));
      check('…and it is audited', !!(await prisma.adminAuditLog.findFirst({ where: { adminId: data.adminOwner.id, action: 'revenue_goal', targetId: month } })));
      type G = { revenue?: { cents: number }; revenueGoal?: { month: string; targetCents: number | null; progressCents: number; dayOfPeriod: number; daysInPeriod: number } };
      const og = (await api('/api/admin/revenue?period=month', { cookie: oc })).body as G;
      check('…Revenue (month) gives the owner the goal, progress = revenue.cents, and the pace inputs',
        og.revenueGoal?.month === month && og.revenueGoal.targetCents === 250000 && og.revenueGoal.progressCents === og.revenue?.cents
        && og.revenueGoal.dayOfPeriod >= 0 && og.revenueGoal.dayOfPeriod <= og.revenueGoal.daysInPeriod && og.revenueGoal.daysInPeriod >= 28, JSON.stringify(og.revenueGoal));
      const ol = (await api('/api/admin/revenue?period=last_month', { cookie: oc })).body as Record<string, unknown>;
      check('…but not for another period', !('revenueGoal' in (ol ?? {})));
      checkStatus('Clearing it (null) → 200', (await put(oc, { month, cents: null })).status, 200);
    } finally {
      if (saved) await prisma.adminMonthGoal.update({ where: { month }, data: { cents: saved.cents, setById: saved.setById } });
      else await prisma.adminMonthGoal.deleteMany({ where: { month } });
      await prisma.ownerSession.deleteMany({ where: { id: { in: [fresh.id, stale.id] } } });
      await prisma.adminAuditLog.deleteMany({ where: { adminId: mgr.id } }).catch(() => {});
      await prisma.adminUser.delete({ where: { id: mgr.id } });
    }
  }

  console.log('\n── Financial analytics (ADMIN-REDO: /api/admin/finance) ──');
  {
    const { signAdminToken } = await import('../src/lib/admin-session');
    const { signOwnerToken } = await import('../src/lib/owner-session');
    const mgr = await prisma.adminUser.create({ data: { name: 'Isol Fin Manager', email: `${TS}-fin-mgr@test.local`, passwordHash: 'x', role: 'manager', active: true } });
    const live = await prisma.ownerSession.create({ data: { adminId: data.adminOwner.id, method: 'totp', expiresAt: new Date(Date.now() + 3600_000), stepUpAt: new Date() } });
    // The real shape: GreenReserve's fee on a no-show is its own booking fee, charged on the platform account.
    const savedNoShow = (await prisma.booking.findUniqueOrThrow({ where: { id: bookingA.id }, select: { noShowAt: true } })).noShowAt;
    await prisma.booking.update({ where: { id: bookingA.id }, data: { noShowAt: new Date() } });
    const fee = await prisma.moneyMove.create({ data: { courseId: data.courseA.id, what: 'booking_fee', direction: 'in', method: 'card', account: 'platform', amountCents: 150, platformFeeCents: 150, stripeId: `pi_isol_fin_${TS}`, bookingId: bookingA.id, note: 'charged separately (no-show)', at: new Date(Date.now() - 60_000) } });
    try {
      const mc = `admin_session=${await signAdminToken({ adminId: mgr.id, email: mgr.email, name: mgr.name, role: 'manager', mfa: true })}`;
      const oc = `gr_owner=${await signOwnerToken(live.id, data.adminOwner.id, live.expiresAt)}`;
      checkStatus('No session → 401', (await api('/api/admin/finance?period=m3')).status, 401);
      checkStatus('A manager cannot read financial analytics → 403', (await api('/api/admin/finance?period=m3', { cookie: mc })).status, 403);
      type Fin = { period?: { kind: string }; months?: { month: string; partial: boolean; revenue: { cents: number; bySource: Record<string, number> }; liveCourses: number | null; byCourse: { courseId: string; revenueCents: number }[] }[]; prior?: unknown; monthBefore?: unknown };
      const get = async () => (await api('/api/admin/finance?period=m3', { cookie: oc })).body as Fin;
      const a = await get();
      const cur = a.months?.at(-1);
      check('The owner gets 3 months, the last partial, with prior and the month before', a.period?.kind === 'm3' && a.months?.length === 3 && !!cur?.partial && !!a.prior && !!a.monthBefore, JSON.stringify(a).slice(0, 300));
      check('…this month counts the booking fee on a no-show under noShowLateFees, and its course', (cur?.revenue.bySource.noShowLateFees ?? 0) >= 150 && !!cur?.byCourse.some(c => c.courseId === data.courseA.id && c.revenueCents >= 150), JSON.stringify(cur).slice(0, 300));
      check('…sources add up to the total', !!cur && Object.values(cur.revenue.bySource).reduce((x, y) => x + y, 0) === cur.revenue.cents);
      check('…live courses only for the running month', typeof cur?.liveCourses === 'number' && a.months!.slice(0, -1).every(m => m.liveCourses === null));
      await prisma.course.update({ where: { id: data.courseA.id }, data: { isTest: true } });
      try {
        const b = await get();
        const cur2 = b.months?.at(-1);
        check('A test course\'s fee leaves the numbers (TEST-2)', (cur?.revenue.cents ?? 0) - (cur2?.revenue.cents ?? 0) === 150 && !cur2?.byCourse.some(c => c.courseId === data.courseA.id), JSON.stringify({ before: cur?.revenue, after: cur2?.revenue }));
      } finally {
        await prisma.course.update({ where: { id: data.courseA.id }, data: { isTest: false } });
      }
    } finally {
      await prisma.moneyMove.delete({ where: { id: fee.id } });
      await prisma.booking.update({ where: { id: bookingA.id }, data: { noShowAt: savedNoShow } });
      await prisma.ownerSession.delete({ where: { id: live.id } });
      await prisma.adminUser.delete({ where: { id: mgr.id } });
    }
  }

  console.log('\n── Support chats (SUPPORT: /api/operator/support, /api/admin/support) ──');
  {
    const { signAdminToken } = await import('../src/lib/admin-session');
    const mk = (name: string, role: string, areas?: string[]) => prisma.adminUser.create({ data: { name, email: `${TS}-sup-${name.replace(/\W/g, '').toLowerCase()}@test.local`, passwordHash: 'x', role, active: true, ...(areas ? { areas, areasSetAt: new Date() } : {}) } });
    const [viewer, noMsgs, sup] = [await mk('Sup Viewer', 'viewer'), await mk('Sup NoMsgs', 'support', ['courses']), await mk('Sup Agent', 'support')];
    const ck = async (u: { id: string; email: string; name: string; role: string }) => `admin_session=${await signAdminToken({ adminId: u.id, email: u.email, name: u.name, role: u.role as 'support', mfa: true })}`;
    const [vc, nm, sc] = [await ck(viewer), await ck(noMsgs), await ck(sup)];
    const threadBefore = await prisma.messageThread.findUnique({ where: { courseId: data.courseA.id }, select: { id: true } });
    const made: string[] = [];
    try {
      type Chat = { id: string; subject: string; state: string; dueAt: string | null; unread: number; fromGreenReserve: boolean; last: { fromUs: boolean } | null };
      checkStatus('A course without the session → 401', (await api('/api/operator/support')).status, 401);
      checkStatus('An empty first message → 400', (await api('/api/operator/support', { method: 'POST', cookie: cookieA, body: { body: '   ' } })).status, 400);
      const start = await api('/api/operator/support', { method: 'POST', cookie: cookieA, body: { body: 'Cart path question\nThe 9th is flooded — can we close it?' } });
      const chat = (start.body as { chat?: Chat }).chat;
      check('Course A starts a chat: the subject is the first line, waiting on us, due in 2 business days', start.status === 200 && chat?.subject === 'Cart path question' && chat.state === 'waiting' && !!chat.dueAt && chat.last?.fromUs === true, JSON.stringify(start.body));
      if (chat) made.push(chat.id);
      checkStatus('…and writes more in it → 200', (await api(`/api/operator/support/${chat?.id}`, { method: 'POST', cookie: cookieA, body: { body: 'Photos attached later.' } })).status, 200);
      checkStatus('Course B cannot read course A\'s chat → 404', (await api(`/api/operator/support/${chat?.id}`, { cookie: cookieB })).status, 404);
      checkStatus('…nor write in it → 404', (await api(`/api/operator/support/${chat?.id}`, { method: 'POST', cookie: cookieB, body: { body: 'hello' } })).status, 404);
      const listB = (await api('/api/operator/support', { cookie: cookieB })).body as { chats?: Chat[] };
      check('…and never sees it in its list', !!listB.chats && !listB.chats.some(c => c.id === chat?.id));
      checkStatus('Announcements can\'t be replied to → 400', (await api('/api/operator/support/greenreserve', { method: 'POST', cookie: cookieA, body: { body: 'hi' } })).status, 400);

      // A message from before chats reads as the course's one earlier-messages chat (id = the thread's id).
      const thread = await prisma.messageThread.findUniqueOrThrow({ where: { courseId: data.courseA.id }, select: { id: true } });
      const old = await prisma.message.create({ data: { threadId: thread.id, senderType: 'operator', senderId: 'x', senderName: 'Pat', body: 'Old question about rates\nfrom before chats', createdAt: new Date(Date.now() - 3600_000) } });
      const listA = (await api('/api/operator/support', { cookie: cookieA })).body as { chats?: Chat[] };
      const earlier = listA.chats?.find(c => c.id === thread.id);
      checkStatus('Course B cannot open course A\'s earlier messages by their id → 404', (await api(`/api/operator/support/${thread.id}`, { cookie: cookieB })).status, 404);
      checkStatus('…nor write into them → 404', (await api(`/api/operator/support/${thread.id}`, { method: 'POST', cookie: cookieB, body: { body: 'hello' } })).status, 404);
      check('…and nothing of A\'s was marked read by trying', (await prisma.message.findUniqueOrThrow({ where: { id: old.id } })).readAt === null);
      {
        const { signStaffToken } = await import('../src/lib/auth');
        const st = await prisma.courseStaff.create({ data: { courseId: data.courseA.id, email: `${TS}-sup-staff@test.local`, password: 'x', name: 'Isol No Messages', permissions: [], permissionsSetAt: new Date() } });
        try {
          const sk = `gr_operator=${await signStaffToken({ staffId: st.id, courseId: data.courseA.id, email: st.email })}`;
          checkStatus('Staff without Messages cannot list support → 403', (await api('/api/operator/support', { cookie: sk })).status, 403);
          checkStatus('…start a chat → 403', (await api('/api/operator/support', { method: 'POST', cookie: sk, body: { body: 'hi' } })).status, 403);
          checkStatus('…open one → 403', (await api(`/api/operator/support/${chat?.id}`, { cookie: sk })).status, 403);
          checkStatus('…or write in one → 403', (await api(`/api/operator/support/${chat?.id}`, { method: 'POST', cookie: sk, body: { body: 'hi' } })).status, 403);
        } finally {
          await prisma.courseStaff.delete({ where: { id: st.id } });
        }
      }
      check('An old message shows as the earlier-messages chat, its subject from its first line', !!earlier && earlier.subject === 'Old question about rates' && earlier.state === 'waiting', JSON.stringify(listA.chats).slice(0, 300));
      check('…and the new chat, newest activity first', listA.chats?.[0]?.id === chat?.id);

      // GreenReserve's side.
      checkStatus('A viewer cannot read Support → 403', (await api('/api/admin/support', { cookie: vc })).status, 403);
      checkStatus('Support without the Messages area → 403', (await api('/api/admin/support', { cookie: nm })).status, 403);
      type T = { id: string; courseId: string; subject: string; answered: boolean; lastFrom: string; dueAt: string | null; overdue: boolean };
      const all = (await api('/api/admin/support', { cookie: sc })).body as { threads?: T[] };
      const row = all.threads?.find(t => t.id === chat?.id);
      check('Support sees the chat: unanswered, from the course, due, not overdue', !!row && row.courseId === data.courseA.id && !row.answered && row.lastFrom === 'course' && !!row.dueAt && !row.overdue, JSON.stringify(row));
      check('…and the earlier-messages thread', !!all.threads?.some(t => t.id === thread.id));
      const found = (await api(`/api/admin/support?q=${encodeURIComponent('flooded')}`, { cookie: sc })).body as { threads?: T[] };
      check('Search matches a message\'s text', !!found.threads?.some(t => t.id === chat?.id) && !found.threads?.some(t => t.id === thread.id));
      checkStatus('Opening it → 200', (await api(`/api/admin/support/${chat?.id}`, { cookie: sc })).status, 200);
      check('…marks the course\'s messages in that chat read (not the other chat\'s)', (await prisma.message.count({ where: { chatId: chat?.id, senderType: 'operator', readAt: null } })) === 0 && (await prisma.message.findUniqueOrThrow({ where: { id: old.id } })).readAt === null);
      checkStatus('An empty reply → 400', (await api(`/api/admin/support/${chat?.id}/reply`, { method: 'POST', cookie: sc, body: { text: ' ' } })).status, 400);
      checkStatus('A viewer cannot reply → 403', (await api(`/api/admin/support/${chat?.id}/reply`, { method: 'POST', cookie: vc, body: { text: 'hi' } })).status, 403);
      const rep = await api(`/api/admin/support/${chat?.id}/reply`, { method: 'POST', cookie: sc, body: { text: 'We can close it from Schedule — here is how.' } });
      check('Support replies in that chat → 200, audited', rep.status === 200 && !!(await prisma.adminAuditLog.findFirst({ where: { adminId: sup.id, action: 'support_reply', targetId: data.courseA.id, courseId: data.courseA.id } })), JSON.stringify(rep.body));
      const afterReply = ((await api('/api/operator/support', { cookie: cookieA })).body as { chats?: Chat[] }).chats?.find(c => c.id === chat?.id);
      check('The course sees a new reply (1 unread), nothing due', afterReply?.state === 'reply' && afterReply.unread === 1 && afterReply.dueAt === null, JSON.stringify(afterReply));
      const opened = (await api(`/api/operator/support/${chat?.id}`, { cookie: cookieA })).body as { messages?: { fromUs: boolean }[] };
      check('…opens it: all three messages, ours marked as not from them', opened.messages?.length === 3 && opened.messages[2].fromUs === false);
      const settled = ((await api('/api/operator/support', { cookie: cookieA })).body as { chats?: Chat[] }).chats?.find(c => c.id === chat?.id);
      check('…and then it reads as answered', settled?.state === 'answered' && settled.unread === 0, JSON.stringify(settled));
      check('The reply landed in that chat only', (await prisma.message.count({ where: { chatId: chat?.id, senderType: 'admin' } })) === 1 && (await prisma.message.count({ where: { threadId: thread.id, chatId: null, senderType: 'admin', isBroadcast: false } })) === 0);
      await prisma.message.delete({ where: { id: old.id } });

      // Final review: overdue is per chat — a reply in one chat never hides another left unanswered.
      {
        const { buildActionQueue } = await import('../src/lib/admin-action-queue');
        // 20 days, not 10: 10 and 9 days back can both fall on a weekend and get the same reply-due time, a tie.
        const quietAt = new Date(Date.now() - 20 * 86_400_000);
        const quiet = await prisma.supportChat.create({ data: { threadId: thread.id, courseId: data.courseA.id, subject: 'Isol quiet chat', lastMessageAt: quietAt } });
        const busy = await prisma.supportChat.create({ data: { threadId: thread.id, courseId: data.courseA.id, subject: 'Isol busy chat', lastMessageAt: new Date() } });
        made.push(quiet.id, busy.id);
        await prisma.message.create({ data: { threadId: thread.id, chatId: quiet.id, senderType: 'operator', senderId: 'x', senderName: 'Pat Quiet', body: 'Nobody answered me', createdAt: quietAt } });
        await prisma.message.create({ data: { threadId: thread.id, chatId: busy.id, senderType: 'operator', senderId: 'x', senderName: 'Pat Busy', body: 'Question', createdAt: new Date(Date.now() - 9 * 86_400_000) } });
        // Newer than everything else on the thread: the course's latest message is an answer from us.
        await prisma.message.updateMany({ where: { threadId: thread.id, senderType: 'admin' }, data: { createdAt: new Date(Date.now() - 9 * 86_400_000) } });
        await prisma.message.create({ data: { threadId: thread.id, chatId: busy.id, senderType: 'admin', senderId: 'x', senderName: 'Cam', body: 'Answered', createdAt: new Date() } });
        await prisma.message.updateMany({ where: { threadId: thread.id, chatId: chat?.id, senderType: 'operator' }, data: { createdAt: new Date(Date.now() - 9 * 86_400_000) } });
        const q = await buildActionQueue();
        const row = q.rows.find(r => r.id === `msg-${thread.id}`);
        check('The action queue still raises the course for the quiet chat, though its latest message is our reply', !!row && row.why.includes('Pat Quiet') && row.href === `/admin/support?id=${quiet.id}`, JSON.stringify(row));
      }

      // Announcements read as a chat from GreenReserve (only for a live course, from when it went live).
      const live = await prisma.course.findUniqueOrThrow({ where: { id: data.courseA.id }, select: { active: true, liveStatus: true, archivedAt: true } });
      if (live.active && live.liveStatus === 'live' && !live.archivedAt) {
        const ann = await prisma.announcement.create({ data: { title: 'Isol news', body: 'Something new.', sentById: sup.id } });
        try {
          const g = ((await api('/api/operator/support', { cookie: cookieA })).body as { chats?: Chat[] }).chats?.find(c => c.id === 'greenreserve');
          check('An announcement shows as a chat from GreenReserve, unread for the owner (a new reply)', !!g && g.fromGreenReserve && g.unread >= 1 && g.state === 'reply', JSON.stringify(g));
          const og = (await api('/api/operator/support/greenreserve', { cookie: cookieA })).body as { messages?: { body: string; senderName: string }[] };
          check('…opening it shows the announcement from GreenReserve', !!og.messages?.some(m => m.body.startsWith('Isol news') && m.senderName === 'GreenReserve'));
          const g2 = ((await api('/api/operator/support', { cookie: cookieA })).body as { chats?: Chat[] }).chats?.find(c => c.id === 'greenreserve');
          check('…and marks it seen (then answered)', g2?.unread === 0 && g2.state === 'answered', JSON.stringify(g2));
        } finally {
          await prisma.announcement.delete({ where: { id: ann.id } }).catch(() => {});
        }
      } else {
        check('fixture course A is live (announcements need a live course)', false, JSON.stringify(live));
      }
    } finally {
      await prisma.message.deleteMany({ where: { chatId: { in: made } } });
      await prisma.supportChat.deleteMany({ where: { id: { in: made } } });
      if (!threadBefore) await prisma.messageThread.deleteMany({ where: { courseId: data.courseA.id } });
      await prisma.adminAuditLog.deleteMany({ where: { adminId: { in: [viewer.id, noMsgs.id, sup.id] } } }).catch(() => {});
      await prisma.adminUser.deleteMany({ where: { id: { in: [viewer.id, noMsgs.id, sup.id] } } });
    }
  }

  console.log('\n── Business analytics (ADMIN-REDO: /api/admin/business) + outreach log ──');
  {
    const { signAdminToken } = await import('../src/lib/admin-session');
    const { dayKey } = await import('../src/lib/admin-day');
    const { teeTimeInstant } = await import('../src/lib/booking-events');
    const mk = (name: string, role: string, areas?: string[]) => prisma.adminUser.create({ data: { name, email: `${TS}-biz-${name.replace(/\W/g, '').toLowerCase()}@test.local`, passwordHash: 'x', role, active: true, ...(areas ? { areas, areasSetAt: new Date() } : {}) } });
    const [sup, mgrNoCourses, mgr, mgrNoMoney] = [await mk('Biz Support', 'support'), await mk('Biz Mgr Pipeline', 'manager', ['pipeline']), await mk('Biz Mgr', 'manager'), await mk('Biz Mgr Courses', 'manager', ['courses'])];
    const ck = async (u: { id: string; email: string; name: string; role: string }) => `admin_session=${await signAdminToken({ adminId: u.id, email: u.email, name: u.name, role: u.role as 'manager', mfa: true })}`;
    const [sc, nc, mc, cc] = [await ck(sup), await ck(mgrNoCourses), await ck(mgr), await ck(mgrNoMoney)];
    type Biz = {
      cards: { liveCourses: { now: number; prior: null }; onlineBookings: { count: number; prior: number }; teeSheetFill: { pct: number | null; prior: number | null } };
      months: { month: string; partial: boolean; online: number; counter: number }[];
      value: { onlineGreenFeesCents: number; afterHours: { count: number; pctOfOnline: number | null }; paidBeforeArrival: { count: number; cents: number }; noShowLateFeesCents: number };
      joining: { entered: number; steps: { key: string; count: number }[]; inProgress: number; waitingOnUs: number };
      courses: { courseId: string; online: number; onlinePrior: number; fillPct: number | null; onlineSharePct: number | null; ourRevenueCents: number | null }[];
    };
    const get = async () => (await api('/api/admin/business?period=m3', { cookie: mc })).body as Biz;
    checkStatus('No session → 401', (await api('/api/admin/business?period=m3')).status, 401);
    checkStatus('Support cannot read business analytics → 403', (await api('/api/admin/business?period=m3', { cookie: sc })).status, 403);
    checkStatus('A manager without Courses → 403', (await api('/api/admin/business?period=m3', { cookie: nc })).status, 403);
    const before = await get();
    check('A manager with Courses reads it', !!before?.cards && Array.isArray(before.months) && before.months.length === 3, JSON.stringify(before).slice(0, 200));

    // A fresh real course with one known day: yesterday on its own clock.
    const tz = 'America/New_York';
    const day = dayKey(new Date(Date.now() - 86_400_000), tz);
    const at = (hm: string) => teeTimeInstant(tz, day, hm)!;
    const op = await prisma.courseOperator.create({ data: { name: 'Isol Biz Op', email: `${TS}-biz-op@test.local`, password: 'x' } });
    const course = await prisma.course.create({ data: { name: 'Isol Biz Course', slug: `${TS}-biz-course`, operatorId: op.id, address: '1', city: 'B', state: 'NY', zipCode: '10001', holes: 18, liveStatus: 'live', active: true, timezone: tz, cancellationHours: 24 } });
    const tt = async (time: string, status = 'available', playersAvailable = 4) => prisma.teeTime.create({ data: { courseId: course.id, date: day, time, holes: 18, greenFeeCents: 0, cartFeeCents: 0, playersAvailable, playersBooked: 0, status } });
    // 05:00 is blocked: it doesn't stretch the day's hours (the first time offered is 08:00).
    const [t5, t8, t9, t10, t11] = [await tt('05:00', 'blocked'), await tt('08:00'), await tt('09:00'), await tt('10:00', 'blocked'), await tt('11:00', 'blocked', 2)];
    const bk = (teeTimeId: string, o: Record<string, unknown>) => prisma.booking.create({ data: { teeTimeId, courseId: course.id, golferName: 'Isol Biz', golferEmail: `${TS}-biz-golfer@test.local`, players: 1, greenFeeTotal: 0, cartFeeTotal: 0, accessFeeTotal: 0, totalAmount: 0, status: 'confirmed', paymentStatus: 'manual', ...o } as never });
    // b1: online, booked 6am (before the first tee time), paid by the golfer at 7:30 before their 8:00 time.
    const b1 = await bk(t8.id, { players: 2, greenFeeTotal: 5000, source: 'online', createdAt: at('06:00'), paidAt: at('07:30'), paymentStatus: 'paid' });
    // b2: online, booked 8:30 (inside the day's offered times, 8:00–9:00; 10:00 and 11:00 are blocked), paid after its 9:00 time.
    const b2 = await bk(t9.id, { players: 1, greenFeeTotal: 3000, source: 'online', status: 'completed', createdAt: at('08:30'), paidAt: at('09:30'), paymentStatus: 'paid' });
    // b3: a walk-in on a blocked time (the time counts as exactly its players).
    const b3 = await bk(t11.id, { players: 2, source: 'walk_in', createdAt: at('10:00') });
    // b4: cancelled online — counts nowhere.
    const b4 = await bk(t8.id, { players: 1, greenFeeTotal: 9999, source: 'online', status: 'cancelled', createdAt: at('07:00') });
    // b5: a part split off b2 (PARTIAL-1 keeps the group's source): part of its group, not a booking made.
    const b5 = await bk(t9.id, { players: 0, source: 'online', status: 'completed', splitFromId: b2.id, createdAt: new Date(Date.now() - 3600_000) });
    await prisma.bookingEvent.createMany({ data: [b1, b2].map(b => ({ bookingId: b.id, courseId: course.id, type: 'checked_in' as const, actorType: 'golfer' as const })) });
    const mv = (what: string, direction: string, account: string, amountCents: number, platformFeeCents: number, bookingId: string | null, n: number) =>
      ({ courseId: course.id, what, direction, method: 'card', account, amountCents, platformFeeCents, bookingId, stripeId: `pi_isol_biz_${TS}_${n}`, at: new Date(Date.now() - 3600_000) });
    await prisma.moneyMove.createMany({ data: [
      mv('round', 'in', 'course', 5150, 150, b1.id, 1),       // b1's round: GreenReserve's 150 rides along
      mv('booking_fee', 'in', 'platform', 150, 150, b2.id, 2), // GreenReserve's own fee: revenue, not a course fee
      mv('no_show_fee', 'in', 'course', 2000, 0, b2.id, 3),
      mv('late_fee', 'in', 'course', 500, 0, b2.id, 4),
      mv('hold', 'in', 'course', 1000, 0, b1.id, 5),
      mv('hold', 'out', 'course', 1000, 0, b1.id, 6),          // refunded at check-in: nets to 0
    ] });
    // The lead through the real route, so it carries its "Lead added" (lead→lead) event.
    const made = await api('/api/admin/inquiries', { method: 'POST', cookie: mc, body: { action: 'create_lead', courseName: `Isol Biz Lead Course ${TS}`, contactName: 'Isol Biz Lead', email: `${TS}-biz-lead@test.local` } });
    const lead = { id: String((made.body as { id?: string }).id ?? '') };
    try {
      checkStatus('The test lead is created through the route', made.status, 200);
      const a = await get();
      const row = a.courses.find(c => c.courseId === course.id);
      const m = (b: Biz) => b.months.find(x => x.month === day.slice(0, 7)) ?? { online: 0, counter: 0 };
      check('Online bookings +2 (the cancelled one, the walk-in and the split-off part don\'t count)', a.cards.onlineBookings.count - before.cards.onlineBookings.count === 2, JSON.stringify(a.cards));
      check('…by month: online +2, phone & counter +1', m(a).online - m(before).online === 2 && m(a).counter - m(before).counter === 1, JSON.stringify({ a: m(a), b: m(before) }));
      check('Live courses +1', a.cards.liveCourses.now - before.cards.liveCourses.now === 1 && a.cards.liveCourses.prior === null);
      check('Green fees booked online +$80 (5000 + 3000; the cancelled one left out)', a.value.onlineGreenFeesCents - before.value.onlineGreenFeesCents === 8000);
      check('Outside tee-sheet hours +1 (booked 6am, before the 8:00 first time offered — the blocked 5:00 doesn\'t count; 8:30 is inside)', a.value.afterHours.count - before.value.afterHours.count === 1, JSON.stringify(a.value.afterHours));
      check('Paid before they arrived +1, +$50 — the course\'s share of the $51.50 (b1 paid 7:30 for 8:00; b2 paid after its time)', a.value.paidBeforeArrival.count - before.value.paidBeforeArrival.count === 1 && a.value.paidBeforeArrival.cents - before.value.paidBeforeArrival.cents === 5000, JSON.stringify(a.value.paidBeforeArrival));
      check('No-show & late fees for courses +$25 (2000 + 500; the refunded hold nets 0; our booking fee left out)', a.value.noShowLateFeesCents - before.value.noShowLateFeesCents === 2500, JSON.stringify(a.value));
      const noMoney = (await api('/api/admin/business?period=m3', { cookie: cc })).body as Biz;
      check('A manager with Courses but not Money sees the course, without our revenue (null)', noMoney.courses.some(c => c.courseId === course.id && c.ourRevenueCents === null && c.online === 2) && noMoney.courses.every(c => c.ourRevenueCents === null), JSON.stringify(noMoney.courses).slice(0, 200));
      check('The course\'s row: 2 online, none before, filled 50% (2+1+2 of 4+4+2; the empty blocked time left out), 67% online, our revenue $3', !!row && row.online === 2 && row.onlinePrior === 0 && row.fillPct === 50 && row.onlineSharePct === 67 && row.ourRevenueCents === 300, JSON.stringify(row));

      // The outreach log (inquiries add_touch): manager+ in Pipeline, allowed on a lead, validated, audited.
      const touch = (cookie: string, body: Record<string, unknown>) => api('/api/admin/inquiries', { method: 'PATCH', cookie, body: { id: lead.id, action: 'add_touch', ...body } });
      checkStatus('Support cannot log a touch → 403', (await touch(sc, { channel: 'email', direction: 'out' })).status, 403);
      checkStatus('A bad channel → 400', (await touch(mc, { channel: 'fax', direction: 'out' })).status, 400);
      checkStatus('A bad direction → 400', (await touch(mc, { channel: 'email', direction: 'sideways' })).status, 400);
      checkStatus('A time in the future → 400', (await touch(mc, { channel: 'email', direction: 'out', at: new Date(Date.now() + 86_400_000).toISOString() })).status, 400);
      checkStatus('A lead we emailed → 200 (allowed on a lead)', (await touch(nc, { channel: 'email', direction: 'out', note: 'Email 1' })).status, 200);
      check('…stored and audited', (await prisma.outreachTouch.count({ where: { inquiryId: lead.id, direction: 'out', channel: 'email', adminId: mgrNoCourses.id } })) === 1
        && !!(await prisma.adminAuditLog.findFirst({ where: { adminId: mgrNoCourses.id, action: 'inquiry_add_touch', targetId: lead.id } })));
      const detail = (await api(`/api/admin/inquiries?id=${lead.id}`, { cookie: mc })).body as { touches?: { channel: string }[] };
      check('…and read back with the inquiry', detail.touches?.length === 1 && detail.touches[0].channel === 'email', JSON.stringify(detail).slice(0, 200));
      const step = (b: Biz, k: string) => b.joining.steps.find(s => s.key === k)?.count ?? 0;
      const b2nd = await get();
      check('Courses joining: first contact this period → entered +1, Reached +1, Responded unchanged', b2nd.joining.entered - a.joining.entered === 1 && step(b2nd, 'reached') - step(a, 'reached') === 1 && step(b2nd, 'responded') === step(a, 'responded'), JSON.stringify(b2nd.joining).slice(0, 300));
      await touch(mc, { channel: 'call', direction: 'in' });
      const b3rd = await get();
      check('…their reply → Responded +1', step(b3rd, 'responded') - step(b2nd, 'responded') === 1);

      await prisma.course.update({ where: { id: course.id }, data: { isTest: true } });
      const t = await get();
      check('A test course leaves every number (TEST-2)', !t.courses.some(c => c.courseId === course.id) && t.cards.onlineBookings.count === before.cards.onlineBookings.count && t.value.noShowLateFeesCents === before.value.noShowLateFeesCents && t.value.paidBeforeArrival.count === before.value.paidBeforeArrival.count && t.cards.liveCourses.now === before.cards.liveCourses.now, JSON.stringify(t.cards));
    } finally {
      await prisma.courseInquiry.delete({ where: { id: lead.id } }).catch(() => {});
      await prisma.moneyMove.deleteMany({ where: { courseId: course.id } });
      await prisma.bookingEvent.deleteMany({ where: { courseId: course.id } });
      await prisma.booking.deleteMany({ where: { courseId: course.id } });
      await prisma.teeTime.deleteMany({ where: { courseId: course.id } });
      await prisma.course.delete({ where: { id: course.id } });
      await prisma.courseOperator.delete({ where: { id: op.id } });
      await prisma.adminAuditLog.deleteMany({ where: { adminId: { in: [sup.id, mgrNoCourses.id, mgr.id, mgrNoMoney.id] } } }).catch(() => {});
      await prisma.adminUser.deleteMany({ where: { id: { in: [sup.id, mgrNoCourses.id, mgr.id, mgrNoMoney.id] } } });
    }
    void t5; void t10; void b3; void b4; void b5;
  }

  console.log('\n── Double-tapped Book (online duplicate guard) ──');
  {
    // A no-fee course takes no card, so the booking route can be driven end to end.
    const savedFees = await prisma.course.findUniqueOrThrow({ where: { id: data.courseA.id }, select: { lateCancellationFeeCents: true, noShowFeeCents: true } });
    await prisma.course.update({ where: { id: data.courseA.id }, data: { lateCancellationFeeCents: 0, noShowFeeCents: 0 } });
    const date = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    const tt = await prisma.teeTime.create({ data: { courseId: data.courseA.id, date, time: '10:30', holes: 18, greenFeeCents: 0, cartFeeCents: 0, playersAvailable: 4, playersBooked: 0, status: 'available' } });
    try {
      const body = { teeTimeId: tt.id, players: 2, golferName: 'Tap Twice', golferEmail: `${TS}-tap@test.local`, termsAccepted: true };
      const first = await api('/api/bookings', { method: 'POST', body });
      const again = await api('/api/bookings', { method: 'POST', body: { ...body, golferEmail: body.golferEmail.toUpperCase() } });
      const f = first.body as { bookingId?: string }, a = again.body as { bookingId?: string; duplicate?: boolean };
      check('Two identical Book taps → one booking; the second gets it back (duplicate)', first.status === 200 && again.status === 200 && a.duplicate === true && a.bookingId === f.bookingId
        && (await prisma.booking.count({ where: { teeTimeId: tt.id } })) === 1, JSON.stringify({ first: first.status, f, again: again.status, a }).slice(0, 300));
      const probe = await api('/api/bookings', { method: 'POST', body: { ...body, golferEmail: '%' } });
      check('…an email that isn\'t one ("%") is refused before anything else → 400', probe.status === 400, JSON.stringify(probe.body));
      const other = await api('/api/bookings', { method: 'POST', body: { ...body, players: 1, golferName: 'Someone Else', golferEmail: `${TS}-tap@test.local` } });
      check('…someone typing that email with another name books on their own; nothing about the first booking comes back', other.status === 200 && (other.body as { bookingId?: string }).bookingId !== f.bookingId && !(other.body as { duplicate?: boolean }).duplicate, JSON.stringify(other.body).slice(0, 200));
    } finally {
      const made = (await prisma.booking.findMany({ where: { teeTimeId: tt.id }, select: { id: true } })).map(b => b.id);
      await prisma.bookingEvent.deleteMany({ where: { bookingId: { in: made } } }).catch(() => {});
      await prisma.booking.deleteMany({ where: { teeTimeId: tt.id } });
      await prisma.teeTime.delete({ where: { id: tt.id } });
      await prisma.course.update({ where: { id: data.courseA.id }, data: savedFees });
    }
  }

  console.log('\n── Admin owner auth boundary (AW-1: the owner signs in only at /cam) ──');
  {
    // (a) The employees' door never mentions an owner: the owner's correct
    // password reads exactly like a wrong one.
    const r = await api('/api/admin/login', { method: 'POST', body: { email: `${TS}-owner@test.local`, password: PASS } });
    checkStatus('Owner at /api/admin/login (correct password) → 401, like a wrong password', r.status, 401);
    check('…with no owner hint', !JSON.stringify(r.body ?? {}).toLowerCase().includes('owner'));
    const w = await api('/api/admin/login', { method: 'POST', body: { email: `${TS}-owner@test.local`, password: 'WrongPassword#1234' } });
    check('…and the same body as a wrong password', JSON.stringify(w.body) === JSON.stringify(r.body));
  }
  {
    // (b) An owner on the employees' cookie is refused — even one claiming a second factor.
    const { signAdminToken } = await import('../src/lib/admin-session');
    const withMfa = await signAdminToken({ adminId: data.adminOwner.id, email: data.adminOwner.email, name: data.adminOwner.name, role: 'owner', mfa: true });
    const r = await api('/api/admin/expenses', { cookie: `admin_session=${withMfa}` });
    checkStatus('Owner token on the employees\' cookie → owner-only endpoint → 401', r.status, 401);
  }
  {
    // (c) Only a live OwnerSession behind gr_owner opens owner-only endpoints.
    const { signOwnerToken } = await import('../src/lib/owner-session');
    const live = await prisma.ownerSession.create({ data: { adminId: data.adminOwner.id, method: 'totp', expiresAt: new Date(Date.now() + 3600_000) } });
    const r = await api('/api/admin/expenses', { cookie: `gr_owner=${await signOwnerToken(live.id, data.adminOwner.id, live.expiresAt)}` });
    checkStatus('Live owner session → owner-only endpoint → 200', r.status, 200);
    // AW-1c: a risky action needs a confirmation from the last five minutes.
    const liveCookie = `gr_owner=${await signOwnerToken(live.id, data.adminOwner.id, live.expiresAt)}`;
    const su = await api('/api/admin/owner-devices', { method: 'DELETE', cookie: liveCookie, body: {} });
    checkStatus('Owner session never confirmed → remove a device → 403', su.status, 403);
    check('…asking to confirm (code step_up)', (su.body as { code?: string })?.code === 'step_up');
    await prisma.ownerSession.update({ where: { id: live.id }, data: { stepUpAt: new Date(Date.now() - 6 * 60_000) } });
    const su2 = await api('/api/admin/owner-devices', { method: 'DELETE', cookie: liveCookie, body: {} });
    check('Confirmed six minutes ago → still asked to confirm', su2.status === 403 && (su2.body as { code?: string })?.code === 'step_up');
    await prisma.ownerSession.update({ where: { id: live.id }, data: { stepUpAt: new Date() } });
    const su3 = await api('/api/admin/owner-devices', { method: 'DELETE', cookie: liveCookie, body: {} });
    checkStatus('Just confirmed → the request goes through (no such device → 404)', su3.status, 404);
    await prisma.ownerSession.update({ where: { id: live.id }, data: { revokedAt: new Date() } });
    const r2 = await api('/api/admin/expenses', { cookie: `gr_owner=${await signOwnerToken(live.id, data.adminOwner.id, live.expiresAt)}` });
    checkStatus('Revoked owner session (cookie still valid) → 401', r2.status, 401);
    const old = await prisma.ownerSession.create({ data: { adminId: data.adminOwner.id, method: 'totp', expiresAt: new Date(Date.now() - 1000) } });
    const r3 = await api('/api/admin/expenses', { cookie: `gr_owner=${await signOwnerToken(old.id, data.adminOwner.id, new Date(Date.now() + 3600_000))}` });
    checkStatus('Expired owner session (cookie claims longer) → 401', r3.status, 401);
    const r4 = await api('/api/admin/expenses', { cookie: `gr_owner=${await signOwnerToken(live.id, data.adminViewer?.id ?? 'someone-else', live.expiresAt)}` });
    checkStatus('Owner session id under another admin\'s name → 401', r4.status, 401);
    // AW-4b: the owner adds and removes a goal (a fresh live session; the one above is revoked).
    const g = await prisma.ownerSession.create({ data: { adminId: data.adminOwner.id, method: 'totp', expiresAt: new Date(Date.now() + 3600_000) } });
    const gc = `gr_owner=${await signOwnerToken(g.id, data.adminOwner.id, g.expiresAt)}`;
    const add = await api('/api/admin/goals', { method: 'POST', cookie: gc, body: { metric: 'fees', target: 12.5, dueDate: '2099-01-01' } });
    checkStatus('Owner adds a goal → 200', add.status, 200);
    const gid = (add.body as { id?: string })?.id ?? '';
    const stored = await prisma.adminGoal.findUnique({ where: { id: gid } });
    check('…a fees target is kept in cents', stored?.target === 1250);
    const list = await api('/api/admin/goals', { cookie: gc });
    check('Owner reads Goals with canEdit', list.status === 200 && (list.body as { canEdit?: boolean })?.canEdit === true);
    // BRAIN-1a: a delete needs a reason; the record keeps who, what and why.
    const bare = await api(`/api/admin/goals?id=${encodeURIComponent(gid)}`, { method: 'DELETE', cookie: gc });
    check('Removing a goal without a reason → 400 reason_required', bare.status === 400 && (bare.body as { code?: string })?.code === 'reason_required');
    check('…and the goal is still there', !!(await prisma.adminGoal.findUnique({ where: { id: gid } })));
    const del = await api(`/api/admin/goals?id=${encodeURIComponent(gid)}&reason=${encodeURIComponent('Set by mistake')}`, { method: 'DELETE', cookie: gc });
    checkStatus('Owner removes the goal with a reason → 200', del.status, 200);
    const rec = await prisma.adminAuditLog.findFirst({ where: { action: 'goal_delete', targetId: gid } });
    check('…recorded with the reason and the goal as it was', rec?.reason === 'Set by mistake' && (rec?.before as { target?: number } | null)?.target === 1250 && rec?.adminId === data.adminOwner.id);
    const added = await prisma.adminAuditLog.findFirst({ where: { action: 'goal_add', targetId: gid } });
    check('…and its creation was recorded too', !!added);
    // The Audit page: owner only.
    const au = await api('/api/admin/audit', { cookie: gc });
    check('Owner reads the audit record', au.status === 200 && Array.isArray((au.body as { entries?: unknown[] })?.entries) && ((au.body as { entries: { action: string }[] }).entries).some(e => e.action === 'goal_delete'));
    await prisma.adminAuditLog.deleteMany({ where: { targetId: gid } });
  }
  {
    // AW-1b: an employee can't list, add or remove the owner's passkeys.
    const r = await api('/api/admin/passkeys', { cookie: viewerCookie });
    checkStatus('Employee → owner passkeys → 403', r.status, 403);
  }
  {
    // AW-1c: an employee can't see or remove the owner's devices, or confirm as the owner.
    const r = await api('/api/admin/owner-devices', { cookie: viewerCookie });
    checkStatus('Employee → owner devices → 403', r.status, 403);
    const s = await api('/api/cam/step-up', { cookie: viewerCookie });
    checkStatus('Employee → owner step-up → 401', s.status, 401);
  }
  {
    // AW-3b: Ask reads platform data — the same support+ door as search, and nobody signed out.
    const v = await api('/api/admin/ask', { method: 'POST', cookie: viewerCookie, body: { question: 'which courses are live?' } });
    checkStatus('Viewer → Ask → 403', v.status, 403);
    const n = await api('/api/admin/ask', { method: 'POST', body: { question: 'which courses are live?' } });
    checkStatus('Signed out → Ask → 401', n.status, 401);
  }
  {
    // AW-1b/c: the passkey step signs in only right after the password step —
    // never on a trusted device alone (the pending marker is the gate).
    const { sha256 } = await import('../src/lib/owner-session');
    const token = `isoltest-device-${TS}`;
    await prisma.ownerDevice.create({ data: { adminId: data.adminOwner.id, tokenHash: sha256(token), approvedAt: new Date() } });
    await prisma.adminUser.update({ where: { id: data.adminOwner.id }, data: { twoFactorCode: null, twoFactorCodeExpiry: null, twoFactorAttempts: 0 } });
    const fake = { id: 'x', rawId: 'x', type: 'public-key', response: { clientDataJSON: '', authenticatorData: '', signature: '' }, clientExtensionResults: {} };
    const body = { step: 'passkey', email: data.adminOwner.email, response: fake };
    const a = await api('/api/cam/login', { method: 'POST', cookie: `gr_owner_device=${token}`, body });
    check('Passkey step, trusted device, no password step → 400 start over', a.status === 400 && /start over/.test(String((a.body as { error?: string })?.error)) && !/passkey/.test(String((a.body as { error?: string })?.error)));
    await prisma.adminUser.update({ where: { id: data.adminOwner.id }, data: { twoFactorCode: 'totp-pending', twoFactorCodeExpiry: new Date(Date.now() + 600_000) } });
    const b = await api('/api/cam/login', { method: 'POST', cookie: `gr_owner_device=${token}`, body });
    check('…with the password step done, the same request reaches the passkey check', b.status === 400 && /passkey/.test(String((b.body as { error?: string })?.error)));
    await prisma.adminUser.update({ where: { id: data.adminOwner.id }, data: { twoFactorCode: null, twoFactorCodeExpiry: null, twoFactorAttempts: 0 } });

    // OWNER-DEVICE-REDIRECT (Cam 2026-12-06): the employee sign-in, asked for by an approved owner device while signed
    // out, is a real 307 to the owner's door (no form first); every other browser gets the page exactly as before.
    const page = async (path: string, cookie?: string) => {
      const res = await fetch(`${BASE_URL}${path}`, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
      await res.text();
      return { status: res.status, location: res.headers.get('location') };
    };
    const dev = `gr_owner_device=${token}`;
    const to = (r: { location: string | null }) => (r.location ? new URL(r.location, BASE_URL).pathname + new URL(r.location, BASE_URL).search : null);
    const l1 = await page('/admin/login', dev);
    check('Approved owner device → /admin/login → 307 /admin/cam', l1.status === 307 && to(l1) === '/admin/cam');
    const l2 = await page('/admin?source=app', dev);
    check('Approved owner device → /admin?source=app → 307 /admin/cam?source=app', l2.status === 307 && to(l2) === '/admin/cam?source=app');
    const l3 = await page('/admin/login?reason=session_ended', dev);
    check('Approved owner device → /admin/login?reason=… → 307 /admin/cam (nothing else carried)', l3.status === 307 && to(l3) === '/admin/cam');
    const l4 = await page('/admin/cam?source=app', dev);
    check('Approved owner device → /admin/cam itself renders (no loop)', l4.status === 200);
    const l5 = await page('/admin/forgot-password', dev);
    check('Approved owner device → /admin/forgot-password renders', l5.status === 200);
    for (const [label, cookie] of [['no cookie', undefined], ['forged device', 'gr_owner_device=isoltest-forged-device']] as const) {
      const r = await page('/admin/login', cookie);
      check(`${label} → /admin/login → the employee form (200, no redirect)`, r.status === 200 && !r.location);
    }
    await prisma.ownerDevice.update({ where: { tokenHash: sha256(token) }, data: { revokedAt: new Date() } });
    const l6 = await page('/admin/login', dev);
    check('Revoked owner device → /admin/login → the employee form', l6.status === 200 && !l6.location);
    await prisma.ownerDevice.update({ where: { tokenHash: sha256(token) }, data: { revokedAt: null } });
    await prisma.adminUser.update({ where: { id: data.adminOwner.id }, data: { role: 'manager' } });
    const l7 = await page('/admin/login', dev);
    check('Demoted owner’s device → /admin/login → the employee form', l7.status === 200 && !l7.location);
    await prisma.adminUser.update({ where: { id: data.adminOwner.id }, data: { role: 'owner' } });
    const l8 = await page('/admin', `${viewerCookie}; ${dev}`);
    check('Signed-in employee on an approved owner device → /admin is not sent to the owner door', !(l8.status === 307 && to(l8)?.startsWith('/admin/cam')));
  }

  console.log('\n── Member cross-course session isolation ─────────────────────────');
  {
    const { signMemberSessionToken } = await import('../src/lib/member-session');
    // Create a valid member token for course A — verify it cannot access course B routes
    const tokenA = await signMemberSessionToken({ membershipId: 'fake-member-id', courseId: data.courseA.id, email: 'member@test.local' });
    const memberCookieA = `gr_member=${tokenA}`;
    const futureDate = new Date();
    futureDate.setDate(futureDate.getDate() + 60);
    const dateStr = futureDate.toISOString().split('T')[0];

    const rTimes = await api(`/api/member/${data.courseB.slug}/tee-times?date=${dateStr}`, { cookie: memberCookieA });
    checkStatus('Member A cookie → Course B tee-times → 401', rTimes.status, 401);

    const rSession = await api(`/api/member/${data.courseB.slug}/session`, { cookie: memberCookieA });
    checkStatus('Member A cookie → Course B session → 401', rSession.status, 401);

  }

  // ── Team (Cam 2026-11-17): owner only, and never across courses ──────────
  console.log('\n── Team ──');
  {
    const { signStaffToken } = await import('../src/lib/auth');
    // A Manager-level staff login (every key but refund rounds) still can't touch Team.
    const st = await prisma.courseStaff.create({ data: { courseId: courseA.id, email: `${TS}-team-staff@test.local`, password: 'x', name: 'Isol Team Staff', permissions: ['settings.edit', 'money.refund', 'analytics.view'], permissionsSetAt: new Date() } });
    try {
      const sk = `gr_operator=${await signStaffToken({ staffId: st.id, courseId: courseA.id, email: st.email })}`;
      checkStatus('Before Team, their own keys give them Analytics → 200', (await api('/api/operator/analytics', { cookie: sk })).status, 200);
      checkStatus('Staff cannot read Team → 403', (await api('/api/operator/team', { cookie: sk })).status, 403);
      checkStatus('…add a role → 403', (await api('/api/operator/team/roles', { method: 'POST', cookie: sk, body: { fromSuggested: 'manager' } })).status, 403);
      checkStatus('…invite → 403', (await api('/api/operator/staff/invite', { method: 'POST', cookie: sk, body: { name: 'X', email: `${TS}-team-x@test.local` } })).status, 403);
      checkStatus('…or change their own access → 403', (await api('/api/operator/staff', { method: 'PATCH', cookie: sk, body: { id: st.id, permissions: ['money.refund_rounds'] } })).status, 403);
      checkStatus('…or read the history → 403', (await api('/api/operator/team/history', { cookie: sk })).status, 403);
      checkStatus('…and the old way to add staff is gone for everyone (audit 2026-11-24 L9) → 405', (await api('/api/operator/staff', { method: 'POST', cookie: sk, body: { name: 'X', email: `${TS}-team-z@test.local` } })).status, 405);
      checkStatus('Logged out → 401', (await api('/api/operator/team')).status, 401);

      const made = await api('/api/operator/team/roles', { method: 'POST', cookie: cookieA, body: { fromSuggested: 'starter' } });
      const roleA = (made.body as { role?: { id: string } }).role?.id ?? '';
      check('Owner A adds a Suggested role', made.status === 200 && !!roleA, made.text.slice(0, 200));
      checkStatus('Owner A puts the staff login in it', (await api('/api/operator/staff', { method: 'PATCH', cookie: cookieA, body: { id: st.id, roleId: roleA } })).status, 200);
      const teamA = (await api('/api/operator/team', { cookie: cookieA })).body as { people?: { id: string }[]; roles?: { id: string }[] };
      check('Owner A sees them on Team', !!teamA.people?.some(p => p.id === st.id) && !!teamA.roles?.some(r => r.id === roleA));
      const teamB = (await api('/api/operator/team', { cookie: cookieB })).body as { people?: { id: string }[]; roles?: { id: string }[] };
      check('Owner B sees none of A\'s people or roles', !!teamB.people && !teamB.people.some(p => p.id === st.id) && !teamB.roles?.some(r => r.id === roleA));
      checkStatus('Owner B cannot change A\'s role → 404', (await api('/api/operator/team/roles', { method: 'PATCH', cookie: cookieB, body: { id: roleA, permissions: ['money.refund'] } })).status, 404);
      checkStatus('…delete it → 404', (await api('/api/operator/team/roles', { method: 'DELETE', cookie: cookieB, body: { id: roleA } })).status, 404);
      checkStatus('…invite into it → 400', (await api('/api/operator/staff/invite', { method: 'POST', cookie: cookieB, body: { name: 'X', email: `${TS}-team-y@test.local`, roleId: roleA } })).status, 400);
      checkStatus('…change A\'s person → 404', (await api('/api/operator/staff', { method: 'PATCH', cookie: cookieB, body: { id: st.id, permissions: ['money.refund'] } })).status, 404);
      checkStatus('…disable them → 404', (await api('/api/operator/staff', { method: 'PATCH', cookie: cookieB, body: { id: st.id, active: false } })).status, 404);
      checkStatus('…send them a reset link → 404', (await api('/api/operator/staff/reset-link', { method: 'POST', cookie: cookieB, body: { id: st.id } })).status, 404);
      checkStatus('…preview an invite with A\'s role → 404', (await api(`/api/operator/staff/invite/preview?roleId=${roleA}`, { cookie: cookieB })).status, 404);
      checkStatus('…remove them → 404', (await api('/api/operator/staff', { method: 'DELETE', cookie: cookieB, body: { id: st.id } })).status, 404);
      const histB = (await api(`/api/operator/team/history?target=${st.id}`, { cookie: cookieB })).body as { changes?: unknown[] };
      check('…and reads none of their history', Array.isArray(histB.changes) && histB.changes.length === 0);
      const after = await prisma.courseStaff.findUniqueOrThrow({ where: { id: st.id } });
      check('A\'s person is untouched by B', after.active && !after.removedAt && after.roleId === roleA);
      // The role now gates the staff login: Starter has no Settings, so a settings write is refused.
      checkStatus('In the Starter role they keep the tee sheet (weather read → 200)', (await api('/api/operator/weather', { cookie: sk })).status, 200);
      checkStatus('…and lose Analytics on their next request (not in Starter) → 403', (await api('/api/operator/analytics', { cookie: sk })).status, 403);
      checkStatus('Owner A disables them', (await api('/api/operator/staff', { method: 'PATCH', cookie: cookieA, body: { id: st.id, active: false } })).status, 200);
      checkStatus('…and their session stops at once → 401', (await api('/api/operator/weather', { cookie: sk })).status, 401);
      checkStatus('Owner A turns them back on', (await api('/api/operator/staff', { method: 'PATCH', cookie: cookieA, body: { id: st.id, active: true } })).status, 200);
      checkStatus('…and the old cookie stays dead (they sign in again) → 401', (await api('/api/operator/weather', { cookie: sk })).status, 401);
      const fresh = await prisma.courseStaff.findUniqueOrThrow({ where: { id: st.id }, select: { sessionVersion: true } });
      const sk2 = `gr_operator=${await signStaffToken({ staffId: st.id, courseId: courseA.id, email: st.email, sv: fresh.sessionVersion })}`;
      checkStatus('…while a new sign-in works → 200', (await api('/api/operator/weather', { cookie: sk2 })).status, 200);
      const oldList = await api('/api/operator/staff', { cookie: cookieA });
      check('Owner A still lists staff on the old Settings screen → 200', oldList.status === 200 && Array.isArray(oldList.body) && (oldList.body as { id: string }[]).some(p => p.id === st.id), oldList.text.slice(0, 200));
      checkStatus('…Owner B\'s list never shows A\'s person', ((await api('/api/operator/staff', { cookie: cookieB })).body as { id: string }[]).some(p => p.id === st.id) ? 1 : 0, 0);
      checkStatus('…staff can\'t list it → 403', (await api('/api/operator/staff', { cookie: sk2 })).status, 403);
      checkStatus('Owner A removes them', (await api('/api/operator/staff', { method: 'DELETE', cookie: cookieA, body: { id: st.id } })).status, 200);
      checkStatus('…and their session dies → 401', (await api('/api/operator/weather', { cookie: sk2 })).status, 401);
      const gone = await prisma.courseStaff.findUniqueOrThrow({ where: { id: st.id } });
      check('…the row stays for history, its address freed', !!gone.removedAt && gone.email.endsWith(`#removed:${st.id}`));
    } finally {
      await prisma.courseStaff.delete({ where: { id: st.id } });
      await prisma.courseRole.deleteMany({ where: { courseId: { in: [courseA.id, courseB.id] } } });
      await prisma.teamChange.deleteMany({ where: { courseId: { in: [courseA.id, courseB.id] } } });
      await prisma.staffPermissionChange.deleteMany({ where: { courseId: { in: [courseA.id, courseB.id] } } });
    }
  }

  // ── Summary ────────────────────────────────────────────────────────────────

  await cleanup(data);

  const failures = results.filter(r => !r.pass);
  console.log(`\n${'─'.repeat(60)}`);
  console.log(`Passed: ${results.length - failures.length}/${results.length}`);

  if (failures.length > 0) {
    console.log('\n❌ FAILURES (each is a real vulnerability):');
    failures.forEach(f => {
      const wantStr = Array.isArray(f.want) ? f.want.join(' or ') : String(f.want ?? '');
      const detail = f.got !== undefined ? ` (got ${f.got}, want ${wantStr})` : '';
      console.log(`   • ${f.name}${detail}${f.note ? ` — ${f.note}` : ''}`);
    });
    console.log('\n❌ ISOLATION TEST FAILED');
    process.exit(1);
  } else {
    console.log('\n✅ ISOLATION TEST PASSED');
    process.exit(0);
  }
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
}).finally(() => prisma.$disconnect());
