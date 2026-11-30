// SHELL-SPEED (Cam 2026-11-30): what a tap in the admin shows while the next page's code and server response are on
// their way: the rail with the tapped page lit, its title and its grey outline (nothing on the sign-in pages). It also
// lets Next prefetch each admin page up to here, so the tap lands at once.
import { AdminRouteSkeleton } from '@/components/admin/AdminSkeletons';

export default function AdminLoading() {
  return <AdminRouteSkeleton />;
}
