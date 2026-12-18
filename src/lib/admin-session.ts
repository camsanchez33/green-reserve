import { ADMIN_AREAS, hasArea, type AdminArea } from './admin-areas';
import { randomUUID } from 'crypto';
import { SignJWT, jwtVerify, errors as joseErrors } from 'jose';
import { cookies } from 'next/headers';
import { prisma } from './prisma';
import { ownerSessionFromCookie, consumeStepUp, STEP_UP_MINUTES, FRESH_STEP_UP_MINUTES } from './owner-session';
import { NextResponse } from 'next/server';

const rawSecret =
  process.env.JWT_SECRET ||
  (process.env.NODE_ENV !== 'production' ? 'dev-secret-change-me' : undefined);
if (!rawSecret) {
  throw new Error('JWT_SECRET is not set — refusing to start');
}
const secret = new TextEncoder().encode(rawSecret);

export interface AdminSession {
  adminId: string;
  email: string;
  name: string;
  role: string;
  /**
   * True only for sessions minted by a /cam sign-in (AW-1: an OwnerSession behind the gr_owner cookie),
   * i.e. after a second factor was actually presented. Absent on every other
   * path. Owner-only gates assert this, which turns "owner sessions are
   * 2FA-backed" from an inference into an enforced invariant.
   */
  mfa?: boolean;
  /** AW-1c: the owner's OwnerSession row, and when it last proved a second factor. */
  ownerSessionId?: string;
  ownerDeviceId?: string | null;
  stepUpAt?: Date | null;
  /** An explicit confirm not yet used by an action that needs a fresh one (never true from the sign-in itself). */
  stepUpFresh?: boolean;
  /**
   * AW-11: the areas this employee can open (lib/admin-areas.ts). null = every
   * area (the owner, or an employee whose areas were never set). Read from the
   * row on every request, like role, so a change takes effect at once.
   */
  areas?: string[] | null;
  /**
   * Audit 2026-11-24 M5: AdminUser.sessionVersion when this employee token was minted. A password
   * change, reset or sign-out bumps the row, and resolveAdminSession refuses a token whose sv no longer
   * matches, so a copied cookie dies with it (it used to live out its 12h). Tokens without one count as 0.
   */
  sv?: number;
  /** The employee token's own expiry (seconds), so a re-issued cookie keeps the 12h absolute limit. */
  exp?: number;
}

/**
 * Thrown when the session store itself is unreachable. Distinct from "no
 * session" so a route can answer 503 rather than logging everyone out.
 */
export class AdminSessionUnavailable extends Error {
  constructor() { super('Admin session store unavailable'); this.name = 'AdminSessionUnavailable'; }
}

// Defined in admin-roles.ts (client-safe) and re-exported here so existing
// server-side imports are unchanged. This module is server-only — it pulls in
// prisma and next/headers — so client components must import from admin-roles.
export { OWNER_ONLY, MANAGER_PLUS, SUPPORT_PLUS, VIEWER_PLUS } from './admin-roles';

/**
 * The owner gate. Role alone is not enough — the session must also carry the
 * mfa claim, so a password-only owner session (minted before this shipped, or
 * by any future path that skips the second factor) cannot reach owner-only
 * surfaces.
 */
export function requireOwner(session: AdminSession): boolean {
  return session.role === 'owner' && session.mfa === true;
}

export function requireRole(session: AdminSession, roles: string[]): boolean {
  // An owner-only role list is the owner gate by another name — route it
  // through requireOwner so a call site that reaches for requireRole(…,
  // OWNER_ONLY) can't accidentally skip the second-factor assertion.
  if (roles.length === 1 && roles[0] === 'owner') return requireOwner(session);
  return roles.includes(session.role);
}

/**
 * Error copy for a failed owner gate. An owner who fails it holds a session
 * that predates (or skipped) the second factor — tell them exactly how to fix
 * it rather than showing a bare "Forbidden" they can't act on.
 */
/**
 * AW-11: the second check every area route makes after its role check. Returns
 * null to go ahead, or the 403 that tells the employee which area they lack
 * (code: 'area', so a page can say "ask the owner for Money").
 */
export function areaGate(session: AdminSession, area: AdminArea): NextResponse | null {
  if (hasArea(session, area)) return null;
  const label = ADMIN_AREAS.find(a => a.key === area)?.label ?? area;
  return NextResponse.json({ error: `Your login doesn’t include ${label}. Ask the owner to add it on Team.`, code: 'area', area }, { status: 403 });
}

export function ownerGateError(session: AdminSession): string {
  return session.role === 'owner'
    ? 'Owner sign-in required — sign in again.'
    : 'Forbidden — owner only';
}

/**
 * AW-1c (Cam 2026-10-21: risky actions re-confirmed with the passkey): the
 * owner must have proved a second factor in the last STEP_UP_MINUTES before a
 * risky action. Returns null to go ahead, or the 403 the admin pages turn into
 * a "Confirm it's you" prompt (code: 'step_up'). Employees have no second
 * factor and are unaffected (their own role gates still apply).
 */
export function stepUpRequired(session: AdminSession): NextResponse | null {
  if (session.role !== 'owner') return null;
  const at = session.stepUpAt ? new Date(session.stepUpAt).getTime() : 0;
  if (at && Date.now() - at < STEP_UP_MINUTES * 60_000) return null;
  return NextResponse.json({ error: 'Confirm it’s you to do this.', code: 'step_up' }, { status: 403 });
}

/**
 * Company docs (Cam 2026-11-17, "delete needs a fresh second-factor check"):
 * stricter than stepUpRequired, for a delete that can't be undone. The owner
 * must have confirmed it's them explicitly (/api/cam/step-up sets
 * stepUpFresh; the sign-in never does) within FRESH_STEP_UP_MINUTES, and the
 * confirm is used up by the action, so each delete asks again. Only an owner
 * session can pass; the answer is the same 403 code 'step_up', so stepUpFetch
 * and StepUpDialog handle it unchanged. Call it last, right before the action:
 * a refused action must not spend the confirm.
 */
export async function freshStepUpRequired(session: AdminSession): Promise<NextResponse | null> {
  const ask = NextResponse.json({ error: 'Confirm it’s you to do this.', code: 'step_up' }, { status: 403 });
  if (session.role !== 'owner' || !session.mfa || !session.ownerSessionId || !session.stepUpAt || !session.stepUpFresh) return ask;
  const at = new Date(session.stepUpAt);
  if (Date.now() - at.getTime() >= FRESH_STEP_UP_MINUTES * 60_000) return ask;
  // Atomic: two requests carrying the same confirm can't both use it.
  if (!(await consumeStepUp(session.ownerSessionId, at))) return ask;
  return null;
}

/** `expiresAt` (seconds): keep an existing session's end when re-issuing it — no renewal past 12h. */
export async function signAdminToken(payload: AdminSession, expiresAt?: number) {
  const { exp: _exp, ...claims } = payload;
  return new SignJWT({ ...claims, type: 'admin_session' })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime(expiresAt ?? '12h')
    .sign(secret);
}

/**
 * Audit 2026-11-24 M5: employee sign-out ends the session on the server too, so a copied cookie stops
 * working (it only cleared the browser's). Only a token that is still live bumps the version: an old,
 * dead cookie can't sign anyone else out. Never throws (sign-out must always work).
 */
export async function endEmployeeSession(token: string | undefined): Promise<void> {
  if (!token) return;
  let c: { type?: string; adminId?: string; sv?: unknown };
  try { c = (await jwtVerify(token, secret, { algorithms: ['HS256'] })).payload as typeof c; }
  catch { return; } // expired or bad token: nothing to end
  if (c.type !== 'admin_session' || typeof c.adminId !== 'string') return;
  try {
    await prisma.adminUser.updateMany({ where: { id: c.adminId, sessionVersion: typeof c.sv === 'number' ? c.sv : 0 }, data: { sessionVersion: { increment: 1 } } });
  } catch (err) {
    // Sign-out still answers success; the failure is logged, since a copied cookie would stay live.
    console.error(JSON.stringify({ ev: 'admin.logout_revoke.fail', adminId: c.adminId, error: err instanceof Error ? err.message : String(err) }));
  }
}


/**
 * MP-2 fix-now #9: `active` used to be checked at LOGIN ONLY, so deactivating an
 * admin left them with full access for up to 12h — the control did not do what
 * its label promised. It is now re-checked on every request.
 *
 * This costs one indexed findUnique per admin request. Measured admin endpoints
 * run 112–440ms, so a primary-key lookup is noise, and correctness on "this
 * person is fired" outranks it. MP-3's AdminUser.sessionVersion replaces this
 * with a cheaper claim comparison.
 *
 * Role is read from that same row (MP-2d), so a demotion also takes effect at
 * once. `mfa` remains a claim: it records how this session was authenticated,
 * which no later row change retroactively alters.
 */
export async function resolveAdminSession(): Promise<AdminSession | null> {
  // AW-1: the owner signs in at /cam only, and only the gr_owner cookie (backed
  // by a live OwnerSession row) makes an owner session. Its second factor was
  // proved at /cam, so mfa is true.
  let owner: Awaited<ReturnType<typeof ownerSessionFromCookie>>;
  try { owner = await ownerSessionFromCookie(); }
  catch (err) {
    console.error(JSON.stringify({ ev: 'owner_session.db_unavailable', error: err instanceof Error ? err.message : String(err) }));
    throw new AdminSessionUnavailable();
  }
  if (owner) return { adminId: owner.admin.id, email: owner.admin.email, name: owner.admin.name, role: 'owner', mfa: true, ownerSessionId: owner.id, ownerDeviceId: owner.deviceId, stepUpAt: owner.stepUpAt, stepUpFresh: owner.stepUpFresh };

  const cookieStore = await cookies();
  const token = cookieStore.get('admin_session')?.value;
  if (!token) return null;

  // Step 1 — verify the token. A bad/expired/tampered token is simply "no
  // session"; its catch must NOT extend over the DB read below.
  let claims: (AdminSession & { type: string }) | null = null;
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    claims = payload as unknown as AdminSession & { type: string };
  } catch { return null; }
  if (!claims || claims.type !== 'admin_session') return null;

  // Step 2 — is the account still active? (MP-2 fix-now #9.)
  //
  // MP-2b put this inside the JWT try/catch, so the rethrow below was swallowed
  // by that catch two lines later and the whole thing was inert — a Postgres
  // blip still became a 401 and still logged every admin out. It is outside now,
  // which is the difference between the fix existing and not.
  // MP-2d B2: role comes from the ROW, not the token. MP-2c selected only
  // `active` and returned claims.role, so a demoted admin kept their old
  // privileges for up to 12h — and employees/route.ts blocks self-modification
  // but not changing ANOTHER owner's role, so a demoted owner could demote the
  // real owner back and mint a fresh owner account. The row was already on the
  // wire; this costs nothing. (mfa stays a claim: it records how this session
  // was authenticated, which no later row change can retroactively alter.)
  let admin: { active: boolean; role: string; areas: string[]; areasSetAt: Date | null; sessionVersion: number } | null;
  try {
    admin = await prisma.adminUser.findUnique({
      where: { id: claims.adminId },
      select: { active: true, role: true, areas: true, areasSetAt: true, sessionVersion: true },
    });
  } catch (err) {
    console.error(JSON.stringify({ ev: 'admin_session.db_unavailable', adminId: claims.adminId, error: err instanceof Error ? err.message : String(err) }));
    throw new AdminSessionUnavailable();
  }

  // Deleted or deactivated since the token was minted — the session is over.
  if (!admin || !admin.active) return null;
  // AW-1: the employees' cookie never carries the owner (an old owner token, or an
  // employee promoted to owner, signs in again at /cam).
  if (admin.role === 'owner') return null;
  // M5: a password change, reset or sign-out since this token was minted ends it.
  if ((typeof claims.sv === 'number' ? claims.sv : 0) !== admin.sessionVersion) return null;

  return { adminId: claims.adminId, email: claims.email, name: claims.name, role: admin.role, mfa: claims.mfa === true, areas: admin.areasSetAt ? admin.areas : null, sv: admin.sessionVersion, exp: typeof claims.exp === 'number' ? claims.exp : undefined };
}

/**
 * What a set-password link was sent for (Admin Team, #769): 'setup' = the setup email the owner's Add someone
 * sends (48 hours); 'owner_reset' = the owner's Reset password (1 hour). None = Forgot password, or the sign-in
 * that still holds an old temporary password (24 hours, as before). It only chooses words: the page's greeting
 * and the security record. What makes a link work is unchanged: the signature, its expiry, and its hash being
 * the one stored on the row (one use; a newer link, or turning the person off, replaces or clears it).
 */
export type AdminLinkKind = 'setup' | 'owner_reset';
export type AdminSetPasswordClaims = { adminId: string; email: string; type: string; kind?: AdminLinkKind };

export async function signAdminSetPasswordToken(payload: { adminId: string; email: string; kind?: AdminLinkKind }, ttl: string = '24h') {
  return new SignJWT({ ...payload, type: 'admin_set_password' })
    .setProtectedHeader({ alg: 'HS256' })
    // Its own id, so two links made in the same second are never the same link: sending again always replaces the old one.
    .setJti(randomUUID())
    .setExpirationTime(ttl)
    .sign(secret);
}

const linkClaims = (payload: unknown): AdminSetPasswordClaims | null => {
  const p = payload as Partial<AdminSetPasswordClaims> | null;
  if (!p || p.type !== 'admin_set_password' || typeof p.adminId !== 'string' || typeof p.email !== 'string') return null;
  return { adminId: p.adminId, email: p.email, type: p.type, ...(p.kind === 'setup' || p.kind === 'owner_reset' ? { kind: p.kind } : {}) };
};

export async function verifyAdminSetPasswordToken(token: string): Promise<AdminSetPasswordClaims | null> {
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    return linkClaims(payload);
  } catch { return null; }
}

/**
 * The same check, but it tells a link that has run out from one that was never ours, so the page can say
 * "this link has expired" plainly. An expired link's claims are still genuine: jose checks the signature
 * before the expiry. Never use the 'expired' claims to let anyone in.
 */
export async function readAdminSetPasswordToken(token: string): Promise<{ state: 'ok' | 'expired'; claims: AdminSetPasswordClaims } | { state: 'bad' }> {
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    const claims = linkClaims(payload);
    return claims ? { state: 'ok', claims } : { state: 'bad' };
  } catch (err) {
    if (err instanceof joseErrors.JWTExpired) {
      const claims = linkClaims(err.payload);
      if (claims) return { state: 'expired', claims };
    }
    return { state: 'bad' };
  }
}
