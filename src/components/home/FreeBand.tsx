import Link from 'next/link';
import s from '@/app/home.module.css';

// "Free for your course." — the compact band above Book a call on Home and every feature page. The three sentences are
// legal/LQ-2_FEE_COPY.md's allowed sentences, word for word; the Payments page carries the full list.
export default function FreeBand() {
  return (
    <section className={s.freeBand} aria-labelledby="freeBandH">
      <div className={`${s.wrap} ${s.freeBandIn}`}>
        <div className={s.freeBandHead}>
          <h2 id="freeBandH" className={s.display}>Free for your course.</h2>
          <Link href="/features/payments">How golfers pay</Link>
        </div>
        <p>No setup fee, no monthly fee, no commission on your green fees.</p>
        <p>Golfers pay $1.50 per player on each online booking, added to your price.</p>
        <p>Stripe&apos;s standard card-processing fee applies to the payment, the same as any card you take today. GreenReserve charges you nothing on top of it.</p>
      </div>
    </section>
  );
}
