import type { Metadata } from 'next';

// AW-1: the owner's sign-in is linked from nowhere and kept out of search results. OWNER-DOOR-IN-APP (Cam 2026-12-04):
// it lives at /admin/cam, inside the installable admin app (scope /admin); /cam redirects here.
export const metadata: Metadata = { title: 'Sign in', robots: { index: false, follow: false, nocache: true } };

export default function CamLayout({ children }: { children: React.ReactNode }) {
  return children;
}
