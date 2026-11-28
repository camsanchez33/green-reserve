import Link from 'next/link';
import Image from 'next/image';
import ProductShot from './ProductShot';
import { featureHref } from './features';
import { OVERVIEW, type OverviewItem } from './overview-data';
import s from '@/app/home.module.css';

// "What's in GreenReserve." (Cam 2026-11-28, a combo of rows and grid): the tee sheet leads as one wide row, then the
// other six features in a two-column grid of cards with a medium screenshot, heading, bullets and a link.
function Bullets({ items, n }: { items: string[]; n: number }) {
  return <ul className={s.ovBullets}>{items.slice(0, n).map(b => <li key={b}>{b}</li>)}</ul>;
}

function Lead({ it }: { it: OverviewItem }) {
  return (
    <div className={s.ovRow}>
      <div className={s.ovShot}><ProductShot shot={`features/${it.shot}`} device="laptop" alt={it.alt} /></div>
      <div className={s.ovTxt}>
        <h3 className={s.display}>{it.title}</h3>
        <Bullets items={it.bullets} n={5} />
        <Link className={s.ovLink} href={featureHref(it.slug)}>See the full page<span className={s.sr}> for {it.title.toLowerCase()}</span></Link>
      </div>
    </div>
  );
}

export default function HomeOverview() {
  const [lead, ...rest] = OVERVIEW;
  return (
    <div className={s.ovStack}>
      <Lead it={lead} />
      <div className={s.ovGrid}>
        {rest.map(it => (
          <Link key={it.slug} href={featureHref(it.slug)} className={s.ovCard}>
            <div className={s.ovThumb}><Image src={`/home/shots/features/${it.shot}.png`} alt={it.alt} width={2160} height={1350} loading="lazy" sizes="(max-width: 880px) 100vw, 560px" /></div>
            <h3 className={s.display}>{it.title}</h3>
            <Bullets items={it.bullets} n={4} />
            <span className={s.ovLink}>See the full page<span className={s.sr}> for {it.title.toLowerCase()}</span></span>
          </Link>
        ))}
      </div>
    </div>
  );
}
