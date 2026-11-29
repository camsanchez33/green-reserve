import Image from 'next/image';
import s from '@/app/home.module.css';

// A real screenshot of the product (public/home/shots, taken by
// scripts/screenshots/capture.ts) in the homepage demo's laptop or phone
// frame — the homepage feature rows and /teesheet. A server component.

const SIZE = { laptop: { width: 2160, height: 1350 }, phone: { width: 1170, height: 2532 } } as const;

// `height` is for a crop of a screenshot (its own height; the width is the screenshot's).
export default function ProductShot({ shot, device, alt, height }: { shot: string; device: 'laptop' | 'phone'; alt: string; height?: number }) {
  const img = <Image src={`/home/shots/${shot}.png`} alt={alt} {...SIZE[device]} {...(height ? { height } : {})} loading="lazy"
    sizes={device === 'laptop' ? '(max-width: 1000px) 100vw, 720px' : '300px'} />;
  if (device === 'phone') return <div className={`${s.shot} ${s.shotPhone}`}><div className={s.phone}>{img}</div></div>;
  return <div className={s.shot}><div className={s.laptopScreen}>{img}</div><div className={s.laptopBase} /></div>;
}
