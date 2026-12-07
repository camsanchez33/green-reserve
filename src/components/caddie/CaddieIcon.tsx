// CADDIE (Cam 2026-12-07: "a cute cartoon icon"; reverses the 2026-09-30 no-cartoon rule for Caddie only): the ONE
// place Caddie's picture lives. This is a PLACEHOLDER (a round face under a golf cap) while the real icon is designed:
// to swap it, replace the <svg> below and keep the props. It draws in currentColor, so the parent sets its colour.
export default function CaddieIcon({ className = 'w-6 h-6', title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"
      role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      {title ? <title>{title}</title> : null}
      {/* face */}
      <circle cx="16" cy="18" r="9" />
      {/* cap and brim */}
      <path d="M7.5 15.5c.6-5 4.2-8 8.5-8s7.9 3 8.5 8" fill="currentColor" fillOpacity={0.18} />
      <path d="M7 15.5h13.5c2.2 0 3.8.5 5 1.3" />
      <circle cx="16" cy="7" r="1.1" fill="currentColor" stroke="none" />
      {/* eyes, cheeks and smile */}
      <circle cx="12.6" cy="19" r="1.05" fill="currentColor" stroke="none" />
      <circle cx="19.4" cy="19" r="1.05" fill="currentColor" stroke="none" />
      <circle cx="10.6" cy="22" r="1.2" fill="currentColor" fillOpacity={0.25} stroke="none" />
      <circle cx="21.4" cy="22" r="1.2" fill="currentColor" fillOpacity={0.25} stroke="none" />
      <path d="M13.6 22.6c1.3 1.2 3.5 1.2 4.8 0" />
    </svg>
  );
}
