import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';

// Fail closed: in production a missing JWT_SECRET must never silently fall
// back to a publicly known dev secret (forged tokens would verify).
const rawSecret =
  process.env.JWT_SECRET ||
  (process.env.NODE_ENV !== 'production' ? 'dev-secret-change-me' : undefined);
if (!rawSecret) {
  throw new Error('JWT_SECRET is not set — refusing to sign/verify tokens in production');
}
const secret = new TextEncoder().encode(rawSecret);

const OPERATOR_TTL = '7d';
const OPERATOR_MAX_AGE = 60 * 60 * 24 * 7;

// ── Operator auth ─────────────────────────────────────────────────────────────
export async function signToken(payload: { operatorId: string; email: string; sv?: number }) {
  return new SignJWT({ ...payload, type: 'operator' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(OPERATOR_TTL)
    .sign(secret);
}

/** `sv`: CourseStaff.sessionVersion at sign-in (Team, Cam 2026-11-17); resolveDashboardSession refuses a mismatch. */
export async function signStaffToken(payload: { staffId: string; courseId: string; email: string; sv?: number }) {
  return new SignJWT({ ...payload, type: 'staff' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(OPERATOR_TTL)
    .sign(secret);
}

export async function verifyToken(token: string) {
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    return payload;
  } catch { return null; }
}

// ── Pending 2FA tokens ───────────────────────────────────────────────────────
// Short-lived token issued after a correct password when the operator has 2FA
// enabled — does NOT grant dashboard access on its own, only lets /api/auth/2fa/verify
// know which operator is mid-login.
export async function signPendingTwoFactorToken(payload: { operatorId: string }) {
  return new SignJWT({ ...payload, type: 'pending_2fa' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(secret);
}

// Returns session for both operators and staff — unified shape
// #794 (Beast 2026-12-18): `cd` and `st` are set only on an email login made in a browser that is a working counter
// tablet (lib/paired-login): `cd` is that counter device's id, `st` when the login was signed in (ms). Such a token
// expires 7 minutes 30 seconds after it was last renewed (only POST /api/counter/activity renews it) and is never
// renewed by the sliding refresh below; lib/session checks it against the tablet's device cookie on every request.
export type DashboardSession =
  | { kind: 'operator'; operatorId: string; email: string; sv?: number; cd?: string; st?: number }
  | { kind: 'staff'; staffId: string; courseId: string; email: string; sv?: number; cd?: string; st?: number };

/** The login a verified gr_operator payload names, else null. A `cd` without a numeric `st` (or the other way) is null. */
function dashboardSessionOf(payload: Record<string, unknown>): DashboardSession | null {
  const paired = payload.cd !== undefined || payload.st !== undefined;
  if (paired && (typeof payload.cd !== 'string' || !payload.cd || typeof payload.st !== 'number')) return null;
  const pair = paired ? { cd: payload.cd as string, st: payload.st as number } : {};
  const sv = typeof payload.sv === 'number' ? payload.sv : undefined;
  if (payload.type === 'operator') return { kind: 'operator', operatorId: payload.operatorId as string, email: payload.email as string, sv, ...pair };
  if (payload.type === 'staff') return { kind: 'staff', staffId: payload.staffId as string, courseId: payload.courseId as string, email: payload.email as string, sv, ...pair };
  return null;
}

export async function getOperatorSession(): Promise<DashboardSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get('gr_operator')?.value;
  if (!token) return null;
  const payload = await verifyToken(token);
  if (!payload) return null;
  const session = dashboardSessionOf(payload);
  if (!session) return null;
  // #794: a counter tablet's email login is renewed only by someone touching the screen, never by the sliding refresh.
  if (session.cd) return session;

  if (payload.type === 'operator') {
    const p = payload as { operatorId: string; email: string; sv?: number; iat?: number; exp?: number };
    // Sliding renewal: reissue token when >50% of TTL has elapsed
    await maybeRefreshOperatorToken(p, cookieStore);
  } else {
    const p = payload as { staffId: string; courseId: string; email: string; sv?: number; iat?: number; exp?: number };
    await maybeRefreshStaffToken(p, cookieStore);
  }
  return session;
}

/**
 * #794: the login in a gr_operator token, read without the cookie jar (the sign-in funnel and Lock). With
 * `expiredWithinMs`, a token whose expiry passed less than that long ago still reads (Lock records the idle lock of a
 * login whose 7.5 minutes just ran out). The signature and type are always checked.
 */
export async function readDashboardToken(token: string | null | undefined, now = new Date(), opts: { expiredWithinMs?: number } = {}): Promise<DashboardSession | null> {
  if (!token || typeof token !== 'string' || token.length > 4000) return null;
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'], currentDate: now, ...(opts.expiredWithinMs ? { clockTolerance: Math.ceil(opts.expiredWithinMs / 1000) } : {}) });
    return dashboardSessionOf(payload);
  } catch { return null; }
}

/**
 * #794: the gr_operator token for an email login on a counter tablet (lib/paired-login): the same login's claims
 * (type, ids, email, sv) plus `cd` (the device) and `st` (sign-in time, ms), expiring at `expMs`. Nothing else from
 * the earlier token is carried.
 */
export async function signPairedLoginToken(s: DashboardSession & { cd: string; st: number }, now: Date, expMs: number): Promise<string> {
  const claims = s.kind === 'operator'
    ? { type: 'operator', operatorId: s.operatorId, email: s.email, sv: s.sv, cd: s.cd, st: s.st }
    : { type: 'staff', staffId: s.staffId, courseId: s.courseId, email: s.email, sv: s.sv, cd: s.cd, st: s.st };
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt(Math.floor(now.getTime() / 1000))
    .setExpirationTime(Math.floor(expMs / 1000))
    .sign(secret);
}

async function maybeRefreshOperatorToken(
  p: { operatorId: string; email: string; sv?: number; iat?: number; exp?: number },
  cookieStore: Awaited<ReturnType<typeof cookies>>
) {
  if (!p.iat || !p.exp) return;
  const elapsed = Date.now() / 1000 - p.iat;
  const total = p.exp - p.iat;
  if (elapsed / total < 0.5) return;
  try {
    const newToken = await signToken({ operatorId: p.operatorId, email: p.email, sv: p.sv });
    cookieStore.set('gr_operator', newToken, {
      httpOnly: true, secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax', maxAge: OPERATOR_MAX_AGE, path: '/',
    });
  } catch { /* silently skip in server-component page context */ }
}

async function maybeRefreshStaffToken(
  p: { staffId: string; courseId: string; email: string; sv?: number; iat?: number; exp?: number },
  cookieStore: Awaited<ReturnType<typeof cookies>>
) {
  if (!p.iat || !p.exp) return;
  const elapsed = Date.now() / 1000 - p.iat;
  const total = p.exp - p.iat;
  if (elapsed / total < 0.5) return;
  try {
    // Carries the token's own sv: a refresh never makes a dead token live (resolveDashboardSession still compares it).
    const newToken = await signStaffToken({ staffId: p.staffId, courseId: p.courseId, email: p.email, sv: p.sv });
    cookieStore.set('gr_operator', newToken, {
      httpOnly: true, secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax', maxAge: OPERATOR_MAX_AGE, path: '/',
    });
  } catch { /* silently skip in server-component page context */ }
}

// ── Golfer auth: retired (Cam 2026-11-18) ──────────────────────────────────────
// No GreenReserve-wide golfer accounts yet: the gr_golfer session, its OTP sign-in and the member set-password
// invite are gone. Sign-in is per course (gr_member, lib/member-session); everyone else books as a guest and
// manages a booking with its emailed link. GolferAccount stays as the internal record behind older bookings
// and memberships; nothing creates one now.

// ── Staff password reset (SD-9c) ───────────────────────────────────────────────
// CourseStaff has no resetToken columns, and a schema change is blocked while
// previews are broken. So the reset link is a 1-hour JWT carrying a fingerprint
// of the staff member's CURRENT password hash: the moment the password changes,
// the fingerprint stops matching and the link is dead — single-use by
// construction, no column needed. Its type ('staff_reset') is on no session
// allowlist, so it can never stand in for a login cookie.
// Web Crypto, not node:crypto, so this file stays importable anywhere.
async function passwordFingerprint(hash: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(hash));
  return Array.from(new Uint8Array(digest).slice(0, 12), b => b.toString(16).padStart(2, '0')).join('');
}

/** `ttl`: '1h' for a reset; Team's invite link uses 48h (lib/team-welcome INVITE_LINK_TTL). Either way it dies once a password is set.
 *  It also carries the person's sessionVersion, so Disable and Remove (which bump it) kill it for good: turning someone back on
 *  never revives a link sent before (Team security audit 2026-12-11). */
export async function signStaffResetToken(staff: { id: string; password: string; sessionVersion: number }, ttl: '1h' | '48h' = '1h') {
  return new SignJWT({ staffId: staff.id, pf: await passwordFingerprint(staff.password), sv: staff.sessionVersion, type: 'staff_reset' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(ttl)
    .sign(secret);
}

/** The staffId if the link is genuine, unexpired, the password has not changed since it was sent, and the person has not been
 *  disabled or removed since (sessionVersion). A link from before the version was carried (none in it, at most 48 hours old)
 *  is checked by the password alone, as before. */
export async function verifyStaffResetToken(token: string, current: (staffId: string) => Promise<{ password: string; sessionVersion: number } | null>): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    const p = payload as { staffId?: string; pf?: string; sv?: unknown; type?: string };
    if (p.type !== 'staff_reset' || !p.staffId || !p.pf) return null;
    const row = await current(p.staffId);
    if (!row || (await passwordFingerprint(row.password)) !== p.pf) return null;
    if (p.sv !== undefined && p.sv !== row.sessionVersion) return null;
    return p.staffId;
  } catch { return null; }
}
