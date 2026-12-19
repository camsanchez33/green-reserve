import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveCounterSession, liveOperatorSession } from '@/lib/session';
import { counterMustOpen, counterClosedToday } from '@/lib/counter-register';
import { markCounterDeviceInstalled, readCounterDevice } from '@/lib/counter-device';
import { COUNTER_DEVICE_COOKIE, COUNTER_SESSION_COOKIE, CLEAR_COOKIE, counterLanding } from '@/lib/counter-session';

// COUNTER-MODE part 3: what the PIN pad page (/dashboard/counter) shows. No session needed: the device cookie alone
// says which counter this tablet is, and nothing here is more than the course's and counter's names.
//   { paired: false, gone }            no working counter device here (gone: it had one, now removed or expired;
//                                      its dead cookies are cleared)
//   { paired: true, course, counter, unlocked, landing, openRegister, closedToday }   unlocked = this device has a live
//                                      PIN session in this browser; part 4a: openRegister (asked with ?open=1) = that session must open
//                                      today's register first (lib/counter-register), closedToday = this cash
//                                      counter's own register (part 4b) was closed out today (the pad says "Closed for today")
// The page polls it while unlocked to notice a session ended elsewhere (device removed, a new PIN on the pad). It
// never renews the session (only /api/counter/activity does).
// #794: `signedIn` = this browser's email login is live and is this tablet's (lib/paired-login). The dashboard polls it
// as it polls `unlocked`; the PIN pad ends such a login on arrival (the pad means locked), as it locks a PIN session.
// #802: `?app=1` (the pad runs as the installed app) records that this device has the app, once (lib/counter-device);
// only the device whose cookie this is, and only a label on the owner's device list.
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const token = req.cookies.get(COUNTER_DEVICE_COOKIE)?.value;
  const device = await readCounterDevice(token);
  if (!device) {
    const res = NextResponse.json({ paired: false, gone: !!token }, { headers: { 'Cache-Control': 'no-store' } });
    if (token) { res.cookies.set(COUNTER_DEVICE_COOKIE, '', CLEAR_COOKIE); res.cookies.set(COUNTER_SESSION_COOKIE, '', CLEAR_COOKIE); }
    return res;
  }
  if (!device.installedAt && req.nextUrl.searchParams.get('app') === '1') await markCounterDeviceInstalled(device.id);
  const [course, live, login] = await Promise.all([
    prisma.course.findUnique({ where: { id: device.courseId }, select: { name: true } }),
    resolveCounterSession(),
    liveOperatorSession(),
  ]);
  const unlocked = !!live?.counter && live.counter.deviceId === device.id;
  const signedIn = !!login && login.cd === device.id;
  const [openRegister, closedToday] = await Promise.all([
    // Only the open-the-register pop-up asks (?open=1): the 30-second idle check's reads stay as light as before.
    unlocked && live && req.nextUrl.searchParams.get('open') === '1' ? counterMustOpen(live) : false,
    unlocked ? false : counterClosedToday(device.courseId, { id: device.counterId, takesCash: device.counter.takesCash }),
  ]);
  return NextResponse.json({
    paired: true, course: course?.name ?? '', counter: device.name || device.counter.name, unlocked, signedIn, landing: counterLanding(device.counter.tabs),
    openRegister, closedToday,
  }, { headers: { 'Cache-Control': 'no-store' } });
}
