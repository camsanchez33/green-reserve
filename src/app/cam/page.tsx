import { redirect } from 'next/navigation';

// OWNER-DOOR-IN-APP (Cam 2026-12-04): the owner's sign-in moved inside the installable admin app, to /admin/cam, so
// the installed app (scope /admin) can sign the owner in. An old bookmark of /cam lands there.
export const dynamic = 'force-dynamic';
export default function OldOwnerDoor() {
  redirect('/admin/cam');
}
