import { redirect } from 'next/navigation';
import { resolveAdminSession } from '@/lib/admin-session';
import CamSignIn from './CamSignIn';

// OWNER-DOOR-IN-APP (review): the installed owner app opens here (start_url ?source=app). With a live owner session it
// goes straight in, decided on the server so the sign-in form is never drawn first (OPEN-SMOOTH: the launch screen hands
// to the admin's splash). Only from the app's launch, so a deliberate visit (the two-factor setup's "sign in again
// within 5 minutes") still shows the form. A session that fails to resolve shows the form, never an error.
export const dynamic = 'force-dynamic';

export default async function CamSignInPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if ((await searchParams).source === 'app') {
    const session = await resolveAdminSession().catch(() => null);
    if (session?.role === 'owner') redirect('/admin');
  }
  return <CamSignIn />;
}
