import type { Metadata } from 'next';

// Only redirects live here now (OWNER-DOOR-IN-APP); kept out of search results as before.
export const metadata: Metadata = { robots: { index: false, follow: false, nocache: true } };

export default function OldCamLayout({ children }: { children: React.ReactNode }) {
  return children;
}
