import Link from 'next/link';
import Image from 'next/image';
import s from '@/app/home.module.css';

// One slim header for every marketing page (home, the seven feature pages, /contact). Logo left; on the right
// Features, Pricing (the Payments page holds the fee list), Contact and the Book a call button. On a phone it
// collapses to the logo plus Book a call. `overlay` sits transparent over the home hero; `solid` is the plain bar.
// `bookHref` is where the button goes: #demo on pages that carry the Book a call block, /demo elsewhere (it
// redirects to Cal.com, tagged source=homepage).
export default function MarketingHeader({ variant, bookHref = '#demo' }: { variant: 'overlay' | 'solid'; bookHref?: string }) {
  const overlay = variant === 'overlay';
  return (
    <header className={overlay ? `${s.mh} ${s.mhOverlay}` : `${s.mh} ${s.mhSolid}`}>
      <div className={s.mhIn}>
        <Link href="/" aria-label="GreenReserve home" className={s.mhLogoLink}>
          <Image src={overlay ? '/brand/logo-cream.svg' : '/brand/logo.svg'} unoptimized alt="" width={128} height={24} priority className={s.mhLogo} />
        </Link>
        <nav aria-label="Site" className={s.mhNav}>
          <Link href="/#features" className={s.mhLink}>Features</Link>
          <Link href="/features/payments" className={s.mhLink}>Pricing</Link>
          <Link href="/contact" className={s.mhLink}>Contact</Link>
          <a href={bookHref} className={`${s.btn} ${s.mhBtn} ${overlay ? s.cream : ''}`}>Book a call</a>
        </nav>
      </div>
    </header>
  );
}
