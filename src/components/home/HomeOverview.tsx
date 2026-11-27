'use client';
import { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import ProductShot from './ProductShot';
import { featureHref } from './features';
import { OVERVIEW, type OverviewItem } from './overview-data';
import s from '@/app/home.module.css';

// "What's in GreenReserve." One component, three layouts while Cam picks (temporary ?ov=a|b|c on Home, read in
// HomeContent; the two not chosen get deleted before shipping): a Tabs, b Rows, c Grid.
export type OverviewVariant = 'a' | 'b' | 'c';

function Bullets({ items, n }: { items: string[]; n: number }) {
  return <ul className={s.ovBullets}>{items.slice(0, n).map(b => <li key={b}>{b}</li>)}</ul>;
}

function Tabs() {
  const [i, setI] = useState(0);
  const it = OVERVIEW[i];
  return (
    <div>
      <div className={s.ovTabs} role="tablist" aria-label="Features">
        {OVERVIEW.map((o, k) => (
          <button key={o.slug} type="button" role="tab" id={`ov-tab-${o.slug}`} aria-selected={k === i} aria-controls="ov-panel"
            className={k === i ? `${s.ovTab} ${s.ovTabOn}` : s.ovTab} onClick={() => setI(k)}>{o.tab}</button>
        ))}
      </div>
      <div className={s.ovPanel} role="tabpanel" id="ov-panel" aria-labelledby={`ov-tab-${it.slug}`}>
        <div className={s.ovShot}><ProductShot shot={`features/${it.shot}`} device="laptop" alt={it.alt} /></div>
        <div className={s.ovTxt}>
          <h3 className={s.display}>{it.title}</h3>
          <Bullets items={it.bullets} n={5} />
          <Link className={s.ovLink} href={featureHref(it.slug)}>See the full page<span className={s.sr}> for {it.title.toLowerCase()}</span></Link>
        </div>
      </div>
    </div>
  );
}

function Rows() {
  return (
    <div className={s.ovRows}>
      {OVERVIEW.map((it: OverviewItem, k) => (
        <div key={it.slug} className={k % 2 ? `${s.ovRow} ${s.ovRowFlip}` : s.ovRow}>
          <div className={s.ovShot}><ProductShot shot={`features/${it.shot}`} device="laptop" alt={it.alt} /></div>
          <div className={s.ovTxt}>
            <h3 className={s.display}>{it.title}</h3>
            <Bullets items={it.bullets} n={5} />
            <Link className={s.ovLink} href={featureHref(it.slug)}>See the full page<span className={s.sr}> for {it.title.toLowerCase()}</span></Link>
          </div>
        </div>
      ))}
    </div>
  );
}

function Grid() {
  return (
    <div className={s.ovGrid}>
      {OVERVIEW.map(it => (
        <Link key={it.slug} href={featureHref(it.slug)} className={s.ovCard}>
          <div className={s.ovThumb}><Image src={`/home/shots/features/${it.shot}.png`} alt={it.alt} width={2160} height={1350} loading="lazy" sizes="(max-width: 560px) 100vw, 380px" /></div>
          <h3 className={s.display}>{it.title}</h3>
          <Bullets items={it.bullets} n={3} />
          <span className={s.ovLink}>See more<span className={s.sr}> about {it.title.toLowerCase()}</span></span>
        </Link>
      ))}
    </div>
  );
}

export default function HomeOverview({ variant }: { variant: OverviewVariant }) {
  return variant === 'b' ? <Rows /> : variant === 'c' ? <Grid /> : <Tabs />;
}
