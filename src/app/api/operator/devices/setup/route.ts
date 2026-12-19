import { NextRequest, NextResponse } from 'next/server';
import { resolveDashboardSession, requirePermission, STAFF_FORBIDDEN } from '@/lib/session';
import { readCounterDevice } from '@/lib/counter-device';
import { COUNTER_DEVICE_COOKIE } from '@/lib/counter-session';
import { counterModeOn } from '@/lib/counter-mode';
import { DEVICE_COOKIE, currentDevice } from '@/lib/operator-device';
import { setupDevices } from '@/lib/setup-devices';
import { countersFromSetupOnce } from '@/lib/counter-admin';
import { windowsInstallerUrl, WINDOWS_DOWNLOAD_PATH } from '@/lib/desktop-download';

// #802: setup's Set up your devices. GET → { counters, counterDevices, ownDevices, tabletsOn, windowsDownload }
// (lib/setup-devices): the course's real counter devices and the owner's own, which the page polls while it is open
// so a device paired elsewhere shows up by itself. The course owner's alone, like Team → Counters (COUNTER-MODE
// point 5): `settings.edit`, then owner only, so a staff login and a counter session get 403. Only this session's
// course; never a token or a PIN. windowsDownload: GreenReserve's own /download/windows while the signed, pinned Windows
// installer is offered (lib/desktop-download), else null; never a github.com address.
// `?first=1` (the page's first read): the course's counters are made from setup's answers if it has none yet, as Team →
// Counters' first read does (lib/counter-admin countersFromSetupOnce, the owner's only), so an owner who goes straight to
// this step still sees them; madeFromSetup says how many, so setup's frame reads its own view again. Not on the polls.
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const denied = requirePermission(session, 'settings.edit'); if (denied) return denied;
  if (session.isStaff || !session.operatorId) return NextResponse.json({ error: STAFF_FORBIDDEN }, { status: 403 });
  const madeFromSetup = req.nextUrl.searchParams.get('first') === '1' ? await countersFromSetupOnce(session.courseId) : 0;
  const [counterHere, deviceHere] = await Promise.all([
    readCounterDevice(req.cookies.get(COUNTER_DEVICE_COOKIE)?.value, new Date(), { courseId: session.courseId }),
    currentDevice(session, req.cookies.get(DEVICE_COOKIE)?.value),
  ]);
  const [list, windowsDownload] = await Promise.all([
    setupDevices(session, { counterDeviceId: counterHere?.id ?? null, deviceId: deviceHere?.id ?? null }),
    windowsInstallerUrl(),
  ]);
  if (!list) return NextResponse.json({ error: STAFF_FORBIDDEN }, { status: 403 });
  return NextResponse.json({ ...list, madeFromSetup, tabletsOn: counterModeOn(), windowsDownload: windowsDownload ? WINDOWS_DOWNLOAD_PATH : null }, { headers: { 'Cache-Control': 'no-store' } });
}
