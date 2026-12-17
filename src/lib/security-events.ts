// SEC-3 (Cam 2026-10-26, "security has to be insane"; chose "log events" and
// "email + Problems"): every security outcome — a sign-in that failed or
// worked, a lockout, a wrong second factor, a rate limit tripped, a new owner
// device — is one SecurityEvent row. Admin → Security reads them (owner only);
// the hourly check (admin-checks.ts) turns an attack into a Problem, which is
// emailed once. Rows older than 90 days are deleted by that same check.
//
// Recording never blocks or fails a sign-in: it is awaited (CLAUDE.md gotcha 6
// — never fire-and-forget) but any error is swallowed and logged. It costs one
// or two RateLimit upserts (the per-address cap) plus the INSERT per outcome. It never
// stores a password, code or token — only the email typed, the IP and the browser.
import { after } from 'next/server';
import { prisma } from './prisma';
import { evidentiaryIp, rateLimit } from './rate-limit';
import { NOT_REMOVED } from './admin-removed';

export type SecurityKind = 'signin_failed' | 'signin_ok' | 'locked_out' | 'second_factor_failed' | 'step_up_failed' | 'rate_limited' | 'new_device' | 'password_changed'
  // Team (Cam 2026-11-17): a course owner invited, disabled, re-enabled or removed a staff login, or sent it a reset link.
  | 'access_changed'
  // Audit 2026-11-24 M6: the owner's authenticator app was set up or replaced, or the recovery codes were.
  | 'second_factor_changed'
  // Audit 2026-11-24 M7: someone asked for an admin password-reset link (sent or not).
  | 'reset_requested'
  // Onboarding v2 (Build 2026-12-03): a course owner or manager opened their setup link (lib/setup-link).
  | 'setup_link_opened'
  // Cam 2026-12-05: GreenReserve admin changed a course owner's sign-in email (admin onboarding, Who's setting it up).
  | 'account_email_changed'
  // SETUP-LINK-CODE (Cam 2026-12-07): the 6-digit code a setup link needs was emailed, or typed back right
  // (a wrong one is 'second_factor_failed').
  | 'setup_code_sent' | 'setup_code_verified'
  // …or its email could not be sent (the person saw "We couldn't send the code").
  | 'setup_code_send_failed'
  // DEVICE-NAMES (2026-12-07): a dashboard computer or tablet was started (first sign-in on it) or removed by the owner.
  // Names and renames are not logged. Its own kind, not 'new_device' (that is the admin owner's approved devices).
  | 'dashboard_device'
  // COUNTER-MODE part 3 (2026-12-07): a counter tablet's PIN session was ended by its Lock button or the 7-minute idle
  // lock. Routine (many a day per tablet), so it is left out of the recent-failures read like signin_ok.
  | 'counter_locked'
  // COUNTER-MODE part 4a: a manager's (or the owner's) PIN approved one action for a counter session (lib/counter-approval).
  | 'counter_approved'
  // SECURITY-CHECKER (2026-12-11): the checker took an allowlisted step on its own (lib/security-checker), the owner
  // undid one, or the owner approved a fix or said not now. Each also has its own record (SecurityAction, the audit log).
  | 'checker_action' | 'checker_undo' | 'checker_decision';
export type SecuritySurface = 'admin' | 'owner' | 'course' | 'golfer' | 'member';

export const SECURITY_KEEP_DAYS = 90;
/** Failed attempts from one address in an hour that make a Problem. */
export const BURST_PER_IP = 20;
/** Failed attempts across all addresses in an hour that make a Problem (spread-out guessing). */
export const BURST_TOTAL = 100;
/** Rows one address can add in an hour (security audit: a flood must not grow the table without bound). Well above BURST_PER_IP. */
export const MAX_EVENTS_PER_IP_HOUR = 200;

const FAILED_KINDS: SecurityKind[] = ['signin_failed', 'locked_out', 'second_factor_failed', 'step_up_failed'];

export async function securityEvent(req: Request | null, e: { kind: SecurityKind; surface: SecuritySurface; email?: string | null; accountId?: string | null; detail?: string }): Promise<void> {
  try {
    const ip = req ? evidentiaryIp(req).slice(0, 64) : '';
    // An address already throttled is recorded once per 10 minutes per door,
    // not on every refused request; and no address adds more than
    // MAX_EVENTS_PER_IP_HOUR rows an hour (the attack is already on record).
    if (e.kind === 'rate_limited' && !(await rateLimit(`secev:rl:${e.surface}:${ip}`, 1, 600))) return;
    // A password change is never capped (Cam 2026-11-16): every caller is already behind a session and the
    // current password, owner step-up, a single-use link or ADMIN_SECRET, and it may be the only record.
    // The same for access_changed: only a signed-in course owner causes one; and account_email_changed: only admin.
    // dashboard_device too, so a device row never spends the address's budget and hides that address's failures. What
    // bounds it instead: a device START at sign-in needs a correct password (plus the owner's code), under the per-address
    // sign-in limit (login:op, 20 per 10 minutes); a start on the ribbon's read needs a live session and is capped per
    // person (device:adopt, 1 a minute, 5 a day); a removal needs the signed-in course owner (lib/operator-device).
    if (ip && e.kind !== 'password_changed' && e.kind !== 'access_changed' && e.kind !== 'second_factor_changed' && e.kind !== 'account_email_changed' && e.kind !== 'dashboard_device' && !e.kind.startsWith('checker_') && !(await rateLimit(`secev:ip:${ip}`, MAX_EVENTS_PER_IP_HOUR, 3600))) return;
    await prisma.securityEvent.create({
      data: {
        kind: e.kind,
        surface: e.surface,
        ip,
        userAgent: (req?.headers.get('user-agent') ?? '').slice(0, 300),
        email: String(e.email ?? '').trim().toLowerCase().slice(0, 200),
        accountId: e.accountId ?? null,
        detail: (e.detail ?? '').slice(0, 200),
      },
    });
    if (FAILED_KINDS.includes(e.kind)) spikeProbe('signins', ip);
    else if (e.kind === 'new_device' && e.surface === 'owner') spikeProbe('owner_device', ip);
  } catch (err) {
    console.error(JSON.stringify({ ev: 'security_event.fail', kind: e.kind, surface: e.surface, error: err instanceof Error ? err.message : String(err) }));
  }
}

/**
 * SECURITY-CHECKER (2026-12-11): a failed sign-in or a new owner device may be a spike, so the checker looks right
 * away (lib/security-checker probeSpike), after the reply is sent: after() keeps the function alive until it is
 * done, so nothing is fire-and-forget, and the sign-in's answer and timing don't change. Outside a request (a script,
 * a test) after() throws and the probe is skipped; the checker's hourly watch runs the same rules.
 */
function spikeProbe(source: 'signins' | 'owner_device', ip: string) {
  try {
    after(async () => {
      try {
        const { probeSpike } = await import('./security-checker');
        await probeSpike(source, ip);
      } catch (err) {
        console.error(JSON.stringify({ ev: 'security_checker.probe_fail', source, error: err instanceof Error ? err.message : String(err) }));
      }
    });
  } catch { /* not inside a request */ }
}

/**
 * A refused set-password or reset link. These doors take no email and have no rate limit of their
 * own, so without this cap a few hundred junk links a second would spend the address's
 * MAX_EVENTS_PER_IP_HOUR and hide its later sign-ins and lockouts. BURST_PER_IP rows still make
 * the burst Problem, so the attack stays on record.
 */
export async function linkRefusalEvent(req: Request, e: { surface: SecuritySurface; email?: string | null; accountId?: string | null; detail: string }): Promise<void> {
  try {
    if (!(await rateLimit(`secev:link:${evidentiaryIp(req).slice(0, 64)}`, BURST_PER_IP, 3600))) return;
  } catch { /* rateLimit fails open; recording never blocks a reply */ }
  await securityEvent(req, { kind: 'signin_failed', ...e });
}

const HOUR = 60 * 60 * 1000;

/** What the hourly check turns into Problems. Plain words only — no IPs or emails (Problems is open to employees). */
export async function securityFindings(now = new Date()): Promise<{ key: string; title: string; detail: string }[]> {
  const since = new Date(now.getTime() - HOUR);
  const failed = { kind: { in: FAILED_KINDS }, createdAt: { gte: since, lte: now } };
  const [byIp, total, lockouts] = await Promise.all([
    prisma.securityEvent.groupBy({ by: ['ip'], where: failed, _count: { _all: true }, orderBy: { _count: { ip: 'desc' } }, take: 5 }),
    prisma.securityEvent.count({ where: failed }),
    prisma.securityEvent.findMany({ where: { kind: 'locked_out', surface: { in: ['admin', 'owner'] }, createdAt: { gte: since, lte: now } }, select: { accountId: true, surface: true }, distinct: ['accountId'] }),
  ]);
  const out: { key: string; title: string; detail: string }[] = [];
  const hot = byIp.filter(r => r._count._all >= BURST_PER_IP);
  if (hot.length) {
    const top = hot[0]._count._all;
    out.push({ key: 'security:burst-ip', title: 'Someone is guessing sign-ins', detail: `${top} failed sign-in attempts from one address in the last hour${hot.length > 1 ? ` (${hot.length} addresses over ${BURST_PER_IP})` : ''}. See Security for the address and the accounts tried.` });
  }
  if (total >= BURST_TOTAL && !hot.length) {
    out.push({ key: 'security:burst-total', title: 'Unusual number of failed sign-ins', detail: `${total} failed sign-in attempts in the last hour, spread across many addresses. See Security.` });
  }
  for (const l of lockouts) {
    out.push({ key: `security:lockout:${l.accountId ?? 'unknown'}`, title: l.surface === 'owner' ? 'The owner account was locked out' : 'An admin account was locked out', detail: 'Five wrong passwords in a row. If that wasn’t a person on the team, see Security.' });
  }
  return out;
}

/** The hourly check's housekeeping: nothing older than 90 days is kept, nor
 *  the unknown-email sign-in counters and event caps past their use (lib/login-guard). */
export async function purgeOldSecurityEvents(now = new Date()): Promise<number> {
  const r = await prisma.securityEvent.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - SECURITY_KEEP_DAYS * 24 * HOUR) } } });
  await prisma.rateLimit.deleteMany({ where: { OR: [
    { key: { startsWith: 'login-unknown' }, windowStart: { lt: new Date(now.getTime() - 30 * 24 * HOUR) } },
    { key: { startsWith: 'secev:' }, windowStart: { lt: new Date(now.getTime() - 2 * HOUR) } },
    // AUDIT-1: every other counter once its window can't matter (the longest rateLimit window is 30 days).
    { windowStart: { lt: new Date(now.getTime() - 31 * 24 * HOUR) } },
  ] } });
  return r.count;
}

/** Admin → Security: the last 30 days. Owner only (it names IPs and the emails typed). */
export async function securityOverview(now = new Date()) {
  const since30 = new Date(now.getTime() - 30 * 24 * HOUR);
  const since24 = new Date(now.getTime() - 24 * HOUR);
  const failed30 = { kind: { in: FAILED_KINDS }, createdAt: { gte: since30 } };
  const [byKind24, byKind30, topIps, topEmails, recentAll, passwordChanges, dashboardDevices, lockedNow] = await Promise.all([
    prisma.securityEvent.groupBy({ by: ['kind'], where: { createdAt: { gte: since24 } }, _count: { _all: true } }),
    prisma.securityEvent.groupBy({ by: ['kind'], where: { createdAt: { gte: since30 } }, _count: { _all: true } }),
    prisma.securityEvent.groupBy({ by: ['ip'], where: failed30, _count: { _all: true }, orderBy: { _count: { ip: 'desc' } }, take: 10 }),
    prisma.securityEvent.groupBy({ by: ['email'], where: { ...failed30, email: { not: '' } }, _count: { _all: true }, orderBy: { _count: { email: 'desc' } }, take: 10 }),
    prisma.securityEvent.findMany({ where: { createdAt: { gte: since30 }, kind: { notIn: ['signin_ok', 'password_changed', 'access_changed', 'second_factor_changed', 'account_email_changed', 'dashboard_device', 'counter_locked', 'counter_approved'] } }, orderBy: { createdAt: 'desc' }, take: 100 }),
    // Password and access changes are read on their own, so 100 newer failures can never push one off the page,
    // and a burst of owner changes can never push a failure off it.
    prisma.securityEvent.findMany({ where: { createdAt: { gte: since30 }, kind: { in: ['password_changed', 'access_changed', 'second_factor_changed', 'account_email_changed'] } }, orderBy: { createdAt: 'desc' }, take: 100 }),
    // DEVICE-NAMES: dashboard devices on their own short read, so a burst of new devices pushes off neither failures nor changes.
    prisma.securityEvent.findMany({ where: { createdAt: { gte: since30 }, kind: 'dashboard_device' }, orderBy: { createdAt: 'desc' }, take: 20 }),
    lockedAccountsNow(now),
  ]);
  const recent = [...recentAll, ...passwordChanges, ...dashboardDevices].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const count = (rows: { kind: string; _count: { _all: number } }[]) => Object.fromEntries(rows.map(r => [r.kind, r._count._all])) as Partial<Record<SecurityKind, number>>;
  return {
    last24h: count(byKind24),
    last30d: count(byKind30),
    topIps: topIps.map(r => ({ ip: r.ip, failed: r._count._all })),
    topEmails: topEmails.map(r => ({ email: r.email, failed: r._count._all })),
    recent: recent.map(r => ({ at: r.createdAt.toISOString(), kind: r.kind, surface: r.surface, ip: r.ip, email: r.email, detail: r.detail, browser: r.userAgent })),
    lockedNow,
  };
}

/** Accounts whose lockout hasn't run out yet, on every door that has one. */
export async function lockedAccountsNow(now = new Date()) {
  const where = { lockoutUntil: { gt: now } };
  const [admins, operators, staff, golfers] = await Promise.all([
    // #779: a login removed from the admin Team is never listed (its lockout is cleared when it is removed).
    prisma.adminUser.findMany({ where: { ...where, ...NOT_REMOVED }, select: { email: true, role: true, lockoutUntil: true } }),
    prisma.courseOperator.findMany({ where, select: { email: true, lockoutUntil: true } }),
    prisma.courseStaff.findMany({ where, select: { email: true, lockoutUntil: true } }),
    prisma.golferAccount.findMany({ where, select: { email: true, lockoutUntil: true } }),
  ]);
  return [
    ...admins.map(a => ({ who: a.role === 'owner' ? 'Owner' : 'Admin', email: a.email, until: a.lockoutUntil!.toISOString() })),
    ...operators.map(a => ({ who: 'Course owner', email: a.email, until: a.lockoutUntil!.toISOString() })),
    ...staff.map(a => ({ who: 'Course staff', email: a.email, until: a.lockoutUntil!.toISOString() })),
    ...golfers.map(a => ({ who: 'Golfer', email: a.email, until: a.lockoutUntil!.toISOString() })),
  ];
}
