import { NextRequest, NextResponse } from 'next/server';
import { resolveDashboardSession, requirePermission } from '@/lib/session';
import { DEVICE_COOKIE, listDevices } from '@/lib/operator-device';

// DEVICE-NAMES (Cam 2026-12-07): the course's named dashboard devices, for Team → Devices. Owner only (lib/operator-device):
// a staff login gets 403. Only this session's course's devices; never a token or its hash.
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const denied = requirePermission(session, 'sheet.view'); if (denied) return denied;
  const r = await listDevices(session, req.cookies.get(DEVICE_COOKIE)?.value);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ devices: r.devices });
}
