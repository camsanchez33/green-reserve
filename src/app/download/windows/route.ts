import { NextResponse } from 'next/server';
import { windowsInstallerUrl } from '@/lib/desktop-download';

// #802 (Beast 2026-12-18): GreenReserve's own address for the Windows desktop app. It sends the browser to the pinned,
// published, signed installer (lib/desktop-download: DESKTOP_DOWNLOAD_ON, DESKTOP_DOWNLOAD_TAG and the latest published
// release must all agree), so the setup page never shows a github.com address. Nothing is offered → 404. Public: the
// installer is no secret, and the app it installs still needs a sign-in. Never cached, so turning it off is immediate.
export const dynamic = 'force-dynamic';

export async function GET() {
  const url = await windowsInstallerUrl();
  if (!url) return NextResponse.json({ error: 'The Windows app isn’t available yet.' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return NextResponse.redirect(url, { status: 302, headers: { 'Cache-Control': 'no-store' } });
}
