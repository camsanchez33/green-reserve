import { NextRequest, NextResponse } from 'next/server';
import { removePerson, setAccess, setActive, updateDetails } from '@/lib/team';
import { jsonBody, teamOwner, teamResponse } from '@/lib/team-route';

// Team (Cam 2026-11-17): a person on the course's team. Owner only, every
// method (lib/team-route): who works here and what each person may do is never
// a staff decision (STAFF_POLICY_SPEC A2). The Team page reads GET /api/operator/team.
// Everything goes through lib/team, which writes the audit log (TeamChange),
// StaffPermissionChange per person whose keys change, and securityEvent when
// sign-in is affected.

// ── The old Settings → Staff list (GET) and its Add (POST) are gone: Team reads GET /api/operator/team, and invites
// through POST /staff/invite (DECISIONS "Team roles": both old handlers go once StaffPermissions.tsx is deleted).

// Audit 2026-11-24 L9: the old screen's Add (POST, a temporary password shown once) is gone. Nothing
// calls it since Team's Invite (POST /staff/invite, lib/team.ts invitePerson) replaced it, and it had no
// cap, so a course login could use it to test which emails are logins anywhere on the platform.

// PATCH { id, roleId?, permissions? | areas?, active?, name?, phone? }
//   roleId moves them to that role (their own changes are cleared unless permissions/areas come too);
//   permissions is the WHOLE set they should have — stored as their own changes against their role;
//   active false = Disable (listed, signed out), true = turn back on.
export async function PATCH(req: NextRequest) {
  const g = await teamOwner(req, { write: true }); if ('error' in g) return g.error;
  const body = await jsonBody(req);
  const access = 'roleId' in body || 'permissions' in body || 'areas' in body;
  const details = 'name' in body || 'phone' in body;
  const hasActive = 'active' in body;
  if (!access && !details && !hasActive) return NextResponse.json({ error: 'Nothing to change.' }, { status: 400 });
  if (hasActive && typeof body.active !== 'boolean') return NextResponse.json({ error: 'active must be true or false.' }, { status: 400 });
  let permissions: unknown;
  if (details) { const r = await updateDetails(g.ctx, body.id, body); if (!r.ok) return teamResponse(r); }
  if (access) { const r = await setAccess(g.ctx, body.id, body); if (!r.ok) return teamResponse(r); permissions = r.permissions; }
  if (hasActive) { const r = await setActive(g.ctx, body.id, body.active as boolean); if (!r.ok) return teamResponse(r); }
  return NextResponse.json({ success: true, ...(permissions ? { permissions } : {}) });
}

// DELETE { id } — Remove: off the list and signed out for good; their past check-ins, sales and notes keep their name.
export async function DELETE(req: NextRequest) {
  const g = await teamOwner(req, { write: true }); if ('error' in g) return g.error;
  return teamResponse(await removePerson(g.ctx, (await jsonBody(req)).id));
}
