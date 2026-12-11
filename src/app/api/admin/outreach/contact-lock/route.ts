// OUTREACH-LOCK (Cam 2026-12-02, lanes/build.md "Outreach page"): the contact lock beside the Outreach title.
//   GET  whether outreach may contact courses (and who changed it, when). Pipeline area, viewer+, like the page's data.
//   PUT  { allowed: true, confirm: 'ALLOW' } turns contact on; { allowed: false } turns it off. Owner only (owner
//        sign-in with its second factor). Turning it ON also needs a fresh "confirm it's you" that the change uses up
//        (freshStepUpRequired, the same as a company-document delete); turning it OFF never waits on one, so the owner
//        can always stop outreach at once. Every change writes its audit row in the same transaction (lib/outreach-lock).
import { NextRequest, NextResponse } from 'next/server';
import { resolveAdminSession, areaGate, requireOwner, ownerGateError, freshStepUpRequired } from '@/lib/admin-session';
import { outreachLockState, outreachContactAllowed, setOutreachContact, validateLockChange, type LockInput } from '@/lib/outreach-lock';
import { signedOut, outreachRole, readJson } from '../gate';

export async function GET() {
  const session = await resolveAdminSession();
  if (!session) return signedOut();
  const noArea = areaGate(session, 'pipeline');
  if (noArea) return noArea;
  const denied = outreachRole(session, false);
  if (denied) return denied;
  return NextResponse.json({ lock: await outreachLockState() });
}

export async function PUT(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return signedOut();
  const noArea = areaGate(session, 'pipeline');
  if (noArea) return noArea;
  if (!requireOwner(session)) {
    return NextResponse.json({ error: session.role === 'owner' ? ownerGateError(session) : 'Only the owner can turn contact with courses on or off.' }, { status: 403 });
  }
  const v = validateLockChange((await readJson(req)) as LockInput | null);
  if ('error' in v) return NextResponse.json({ error: v.error }, { status: 400 });
  // Turning it on is the risky direction: a fresh confirm, used up by this change. Asked last, so a refused body
  // never spends it; skipped when contact is already on (nothing changes, no confirm to spend).
  if (v.allowed && !(await outreachContactAllowed())) {
    const ask = await freshStepUpRequired(session);
    if (ask) return ask;
  }
  const r = await setOutreachContact(session, v.allowed);
  return NextResponse.json({ lock: r.state, changed: r.changed });
}
