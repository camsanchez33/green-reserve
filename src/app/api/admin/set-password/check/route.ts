import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readAdminSetPasswordToken } from '@/lib/admin-session';
import { tokenMatches } from '@/lib/token-hash';
import { linkRefusalEvent } from '@/lib/security-events';
import { adminSignInPath } from '@/lib/admin-team-words';
import { isRemovedAdmin } from '@/lib/admin-removed';

// Admin Team (#769): POST { token } → what /admin/set-password should show for this link, before any password
// is typed. A working link answers { ok: true, kind, firstName, email, signInPath } so a new person is greeted by
// name and told what happens next; a dead one answers { ok: false, why, kind } so the page says plainly that it
// has expired or was already used and who to ask (no dead end). It changes nothing: the link is spent only by
// POST /api/admin/set-password, which makes every one of these checks again.
//
// Nothing here is new to the caller: a name is given only to someone holding a link we signed that is still the
// one stored for that account, and the link itself already carries the address. Every refusal is a security
// event, capped per address like the set-password door's (linkRefusalEvent).
export async function POST(req: NextRequest) {
  const { token } = ((await req.json().catch(() => null)) ?? {}) as { token?: unknown };
  if (typeof token !== 'string' || !token) return NextResponse.json({ error: 'token required' }, { status: 400 });

  const read = await readAdminSetPasswordToken(token);
  if (read.state === 'bad') {
    await linkRefusalEvent(req, { surface: 'admin', detail: 'set password page opened, bad link' });
    return NextResponse.json({ ok: false, why: 'bad', kind: null });
  }
  const { claims } = read;
  const kind = claims.kind ?? null;
  const dead = async (why: 'expired' | 'used' | 'off' | 'bad', detail: string, surface: 'admin' | 'owner' = 'admin') => {
    await linkRefusalEvent(req, { surface, email: claims.email, accountId: claims.adminId, detail });
    return NextResponse.json({ ok: false, why, kind });
  };
  if (read.state === 'expired') return dead('expired', 'set password page opened, link expired');

  const admin = await prisma.adminUser.findUnique({
    where: { id: claims.adminId },
    select: { name: true, email: true, role: true, active: true, setPasswordToken: true, setPasswordTokenExpiry: true },
  });
  // #779: a removed login answers exactly as one that is gone (never "turned off").
  if (!admin || isRemovedAdmin(admin)) return dead('bad', 'set password page opened, account no longer exists');
  const surface = admin.role === 'owner' ? 'owner' as const : 'admin' as const;
  if (!admin.active) return dead('off', 'set password page opened, account deactivated', surface);
  if (!tokenMatches(token, admin.setPasswordToken)) return dead('used', 'set password page opened, link already used or replaced', surface);
  if (admin.setPasswordTokenExpiry && admin.setPasswordTokenExpiry < new Date()) return dead('expired', 'set password page opened, link expired', surface);

  return NextResponse.json({
    ok: true,
    kind,
    firstName: admin.name.trim().split(/\s+/)[0] || '',
    email: admin.email,
    signInPath: adminSignInPath(admin.role),
  });
}
