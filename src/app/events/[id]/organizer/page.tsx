// Event setup, simpler (Cam 2026-12-02, lanes/build.md "Event setup, simpler"): the organizer's page.
// The link the course sends the organizer (#730's organizerUrl) opens here. No account: the token in the
// link is the key, checked by lib/event-organizer (constant time; a replaced link shows nothing about the
// event). Server-rendered; OrganizerPanel is the one client island and talks to /api/event-organizer/[id].
// The organizer's bill is paid on the existing event pay page (/pay/event/[id]); nothing is charged here.
import type { Metadata } from 'next';
import { CourseHeaderBar } from '@/components/CourseHeaderBar';
import { lookSiteVars, lookBandHex } from '@/components/golfer/look';
import { LookBackground } from '@/components/golfer/useLookBackground';
import { organizerView } from '@/lib/event-organizer';
import OrganizerPanel from './OrganizerPanel';

export const dynamic = 'force-dynamic';
// The token is in the URL: never indexed, and never sent on to another site as a referrer.
export const metadata: Metadata = { title: 'Your event', robots: { index: false, follow: false }, referrer: 'no-referrer' };

const CARD_L = 'bg-card rounded-lg shadow-card';

export default async function OrganizerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ token?: string | string[] }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const token = typeof sp.token === 'string' ? sp.token : '';
  const view = token ? await organizerView(id, token) : null;
  if (!view) {
    // Wrong or replaced link: nothing about the event or its course.
    return (
      <main className="min-h-screen bg-paper flex items-center justify-center px-4">
        <div className={`${CARD_L} p-6 max-w-sm text-center`}>
          <h1 className="font-serif text-[24px] font-semibold text-ink">This link isn’t valid</h1>
          <p className="text-sm text-ink-soft mt-2">It may have been replaced by a newer one. Ask the course for a new link.</p>
        </div>
      </main>
    );
  }
  const lc = { booking_look: view.course.booking_look.accent ? { look: view.course.booking_look.look, accent: view.course.booking_look.accent } : null, brand_color: view.course.brandColor };
  return (
    <>
      <LookBackground course={lc} />
      <main style={lookSiteVars(lc)} className="min-h-screen bg-paper">
        <CourseHeaderBar courseName={view.course.name} accent={lookBandHex(lc)} logoUrl={view.course.logoUrl} photoUrl={view.course.photoUrl} />
        <div className="max-w-xl mx-auto px-4 py-8 space-y-5">
          <OrganizerPanel eventId={id} token={token} initial={JSON.parse(JSON.stringify(view))} />
        </div>
      </main>
    </>
  );
}
