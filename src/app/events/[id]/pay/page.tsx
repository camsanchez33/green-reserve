// Event setup, simpler (Cam 2026-12-02, lanes/build.md "Event setup, simpler"): the players' pay page.
// The one link the course sends its players (#731's playersPayUrl) opens here. No account: the token in the
// link is the key (lib/event-players-pay, constant time). A player types the email the course has for them,
// types back the code emailed to it (#750), and is sent to their OWN pay link on the existing event pay page (/pay/event/[id]: a direct charge on the
// course's Stripe account through recordMove()). This page never charges, adds a player or shows anyone else.
import type { Metadata } from 'next';
import { CourseHeaderBar } from '@/components/CourseHeaderBar';
import { lookSiteVars, lookBandHex } from '@/components/golfer/look';
import { LookBackground } from '@/components/golfer/useLookBackground';
import { playersPayView } from '@/lib/event-players-pay';
import FindMe from './FindMe';
import { EVENT_FEE_LABEL } from '@/lib/booking-fees';
import { FeesAndTaxes } from '@/components/golfer/FeesAndTaxes';
import { PayTotalProvider, YouPayLine } from './PayTotal';

export const dynamic = 'force-dynamic';
// The token is in the URL: never indexed, and never sent on to another site as a referrer.
export const metadata: Metadata = { title: 'Pay for your event', robots: { index: false, follow: false }, referrer: 'no-referrer' };

const CARD_L = 'bg-card rounded-lg shadow-card';
const KIND: Record<string, string> = { outing: 'Outing', tournament: 'Tournament', league: 'League', other: 'Event' };
const usd = (c: number) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default async function PlayersPayPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ token?: string | string[] }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const token = typeof sp.token === 'string' ? sp.token : '';
  const view = token ? await playersPayView(id, token) : null;
  if (!view) {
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
  const closedLine = view.closedReason === 'This event was cancelled.' ? `${view.course.name} cancelled this event.`
    : view.closedReason ? `${view.course.name} isn’t taking payments for this event online. Ask the course how to pay.`
    : 'This event has already happened.';
  return (
    <>
      <LookBackground course={lc} />
      <main style={lookSiteVars(lc)} className="min-h-screen bg-paper">
        <CourseHeaderBar courseName={view.course.name} accent={lookBandHex(lc)} logoUrl={view.course.logoUrl} photoUrl={view.course.photoUrl} />
        {/* #755 review: "You pay" is one player's price, so it is left out while several players on one email are listed. */}
        <PayTotalProvider>
        <div className="max-w-xl mx-auto px-4 py-8 space-y-5">
          <div className={`${CARD_L} p-5`}>
            <h1 className="font-serif text-[30px] font-semibold text-ink leading-tight">{view.name}</h1>
            <p className="text-[14px] text-ink mt-2">{KIND[view.kind] ?? 'Event'} · {view.dateLabel} · from {view.startLabel}</p>
            <ul className="divide-y divide-line-soft mt-4 text-[14px]">
              <li className="flex justify-between gap-3 py-2"><span className="text-ink-soft">Entry</span><span className="text-ink tabular-nums">{usd(view.priceCents)}</span></li>
              {view.feeCents > 0 && <li className="py-2"><FeesAndTaxes rows={[{ label: EVENT_FEE_LABEL, value: usd(view.feeCents) }]} total={usd(view.feeCents)} summaryClassName="text-ink-soft" valueClassName="text-ink" /></li>}
              <YouPayLine label={usd(view.priceCents + view.feeCents)} />
              {view.includes.length > 0 && <li className="flex justify-between gap-3 py-2"><span className="text-ink-soft">Included</span><span className="text-ink text-right">{view.includes.join(', ')}</span></li>}
            </ul>
            {view.terms.length > 0 && (
              <div className="mt-3">
                <p className="text-[13px] font-semibold text-ink">{view.course.name}’s terms</p>
                <ul className="text-[13px] text-ink-soft space-y-1 mt-1">{view.terms.map((t, i) => <li key={i} className="whitespace-pre-line">{t}</li>)}</ul>
              </div>
            )}
          </div>
          {view.open
            ? <FindMe eventId={id} token={token} courseName={view.course.name} coursePhone={view.course.phone} />
            : <div className={`${CARD_L} p-5`}><p className="text-sm text-ink">{closedLine}</p></div>}
        </div>
        </PayTotalProvider>
      </main>
    </>
  );
}
