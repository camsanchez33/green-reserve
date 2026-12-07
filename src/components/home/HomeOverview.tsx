import Link from 'next/link';
import Image from 'next/image';
import { featureHref } from './features';
import { OVERVIEW, type OverviewItem } from './overview-data';
import s from '@/app/home.module.css';

// "What's in GreenReserve." (Cam 2026-11-28, a combo of rows and grid): the tee sheet and the golfer booking page lead as two half-width cards, then the
// other six features in a two-column grid of cards with a medium screenshot, heading, bullets and a link.
function Bullets({ items, n }: { items: string[]; n: number }) {
  return <ul className={s.ovBullets}>{items.slice(0, n).map(b => <li key={b}>{b}</li>)}</ul>;
}

function Lead({ it }: { it: OverviewItem }) {
  return (
    <div className={s.ovLead}>
      <div className={s.ovThumb}><Image src={`/home/shots/features/${it.shot}.png`} alt={it.alt} width={it.pos ? 1170 : 2160} height={it.pos ? 2532 : 1350} sizes="(max-width: 880px) 100vw, 640px" style={it.pos ? { objectPosition: it.pos } : undefined} /></div>
      <h3 className={s.display}>{it.title}</h3>
      <Bullets items={it.bullets} n={5} />
      <Link className={s.ovLink} href={featureHref(it.slug)}>See the full page<span className={s.sr}> for {it.title.toLowerCase()}</span></Link>
    </div>
  );
}

export default function HomeOverview() {
  const [lead, lead2, ...rest] = OVERVIEW;
  return (
    <div className={s.ovStack}>
      <div className={s.ovLeads}><Lead it={lead} /><Lead it={lead2} /></div>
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
