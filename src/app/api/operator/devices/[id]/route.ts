import { NextRequest, NextResponse } from 'next/server';
import { resolveDashboardSession, requirePermission } from '@/lib/session';
import { DEVICE_COOKIE, renameDevice, removeDevice } from '@/lib/operator-device';

// DEVICE-NAMES (Cam 2026-12-07): rename or remove one of this course's devices (Team → Devices).
// PATCH { name }: the owner any of the course's devices; a staff login only the one it is on now.
// DELETE: owner only. The device's cookie stops being recognised and its next sign-in asks for a name again;
// nobody is signed out. Another course's device is 404 (every write is scoped to the session's course).
export const dynamic = 'force-dynamic';

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const denied = requirePermission(session, 'sheet.view'); if (denied) return denied;
  // COUNTER-MODE part 3: a counter session renames nothing (a counter tablet is named in Team → Counters).
  if (session.counter) return NextResponse.json({ error: 'A counter tablet is named by the owner in Team → Counters.' }, { status: 403 });
  const { id } = await params;
  const body = (await req.json().catch(() => null)) as { name?: unknown } | null;
  const r = await renameDevice(req, session, req.cookies.get(DEVICE_COOKIE)?.value, id, body?.name);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ success: true, id: r.id, name: r.name });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const denied = requirePermission(session, 'sheet.view'); if (denied) return denied;
  const { id } = await params;
  const r = await removeDevice(req, session, id);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ success: true, id: r.id });
}
