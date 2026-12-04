import { redirect } from 'next/navigation';

// OWNER-DOOR-IN-APP (Cam 2026-12-04): a device-approval email sent before the move links here; pass its token on.
export const dynamic = 'force-dynamic';
export default async function OldDeviceApproval({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = (await searchParams).token;
  const token = typeof t === 'string' ? t : '';
  redirect(token ? `/admin/cam/approve?token=${encodeURIComponent(token)}` : '/admin/cam');
}
