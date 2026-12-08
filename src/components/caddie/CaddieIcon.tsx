// CADDIE (Cam 2026-12-07: "a cute cartoon icon", then "literally use that guy that i sent"): the ONE place Caddie's
// picture lives. It is Cam's own mascot image, a golf-ball character, used as-is with its transparent background.
// Two files in public/brand: caddie-face.png (192px, the round ball face cut from the image) for the 24–28px sizes the
// widget uses, where the arms and shoes turn to mush, and caddie-full.png (512px, the whole character) for 48px and up.
// Full colour, so it reads the same on both looks.
export default function CaddieIcon({ className = 'w-6 h-6', title, crop = 'face' }: { className?: string; title?: string; crop?: 'face' | 'full' }) {
  const src = crop === 'full' ? '/brand/caddie-full.png' : '/brand/caddie-face.png';
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a tiny fixed asset; next/image adds nothing here
    <img src={src} alt={title ?? ''} aria-hidden={title ? undefined : true} draggable={false}
      className={className + ' object-contain select-none'} />
  );
}
