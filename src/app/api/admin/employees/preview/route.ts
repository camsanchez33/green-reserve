import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveAdminSession, requireRole, OWNER_ONLY, ownerGateError } from '@/lib/admin-session';
import { emailTaken, readNewPerson, setupEmailPreview } from '@/lib/admin-team';

// Admin Team (#769): POST { name, email, role, areas } → { to, toName, from, subject, html }. The setup email
// exactly as "Add and send" will send it, drawn by the same builder with a dead link, so the Add dialog shows
// the owner what goes out before it goes. Owner only. A read: it saves nothing and sends nothing (a POST only
// so the address typed stays out of the URL). The same input checks as the add, so a bad or taken address is
// said here, before the last step.
export async function POST(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!requireRole(session, OWNER_ONLY)) return NextResponse.json({ error: ownerGateError(session) }, { status: 403 });

  const read = readNewPerson(await req.json().catch(() => null));
  if (!read.ok) return NextResponse.json({ error: read.error }, { status: 400 });
  const existing = await prisma.adminUser.findUnique({ where: { email: read.person.email }, select: { id: true } });
  if (existing) return NextResponse.json({ error: emailTaken(read.person.email) }, { status: 409 });

  return NextResponse.json(setupEmailPreview(session, read.person));
}
