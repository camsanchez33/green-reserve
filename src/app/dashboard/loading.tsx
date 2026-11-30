// SHELL-SPEED (Cam 2026-11-30, "even if it doesn't immediately show, it shows something new"): what a tap shows
// while the next page's code and server response are on their way. The sidebar is the layout's, so it stays; this is
// the opening page's grey outline beside it (nothing for the pages without the sidebar). It also lets Next prefetch
// each dashboard page up to here, so the tap lands at once.
import { DashboardRouteSkeleton } from '@/components/dashboard/PageSkeletons';

export default function DashboardLoading() {
  return <DashboardRouteSkeleton />;
}
