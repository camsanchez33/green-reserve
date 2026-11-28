import type { ReactNode } from 'react';
import Link from 'next/link';
import MarketingHeader from '@/components/home/MarketingHeader';
import { Card } from '@/components/ui/Card';

// The shared frame for /privacy and /terms (Cam 2026-11-27: "make it look better and more organized"; the words
// themselves are for Cam and his lawyer). The marketing header on top, the global footer below (layout.tsx), a title
// with the version and date the page states, a sticky "On this page" list (a collapsible one on a phone), and a reading
// column of about 68 characters. Layout only: it never touches the legal text it wraps.

export type TocItem = { id: string; n?: string; title: string };

const DOCS = [
  { href: '/terms', label: 'Terms of Service' },
  { href: '/privacy', label: 'Privacy Policy' },
  { href: '/operator-agreement', label: 'Operator Agreement' },
];

function Toc({ items }: { items: TocItem[] }) {
  return (
    <ol className="space-y-0.5 text-sm">
      {items.map(it => (
        <li key={it.id}>
          <a href={`#${it.id}`} className="flex gap-2 rounded-md px-2 py-1.5 text-ink-soft hover:text-ink hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-pine">
            <span className="w-6 shrink-0 tabular-nums text-ink-faint">{it.n ? `${it.n}.` : ''}</span>
            <span>{it.title}</span>
          </a>
        </li>
      ))}
    </ol>
  );
}

export function LegalPage({ current, title, version, toc, summary, children }: {
  current: '/terms' | '/privacy';
  title: string;
  /** The version and date line the page states, verbatim. */
  version: string;
  toc: TocItem[];
  summary: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="bg-paper min-h-screen">
      <MarketingHeader variant="solid" bookHref="/demo" />
      <main className="mx-auto w-[min(1080px,calc(100%-32px))] pt-10 pb-20 sm:pt-14">
        <header className="mb-10">
          <nav aria-label="Legal documents" className="mb-6 flex flex-wrap gap-x-6 gap-y-1 text-sm">
            {DOCS.map(d => d.href === current
              ? <span key={d.href} aria-current="page" className="py-1 font-medium text-pine border-b-2 border-pine">{d.label}</span>
              : <Link key={d.href} href={d.href} className="py-1 text-ink-soft border-b-2 border-transparent hover:text-ink hover:border-line-strong">{d.label}</Link>)}
          </nav>
          <h1 className="text-3xl sm:text-4xl font-serif font-semibold tracking-tight text-ink mb-3">{title}</h1>
          <p className="text-ink-soft text-sm">{version}</p>
        </header>

        <div className="lg:grid lg:grid-cols-[220px_minmax(0,68ch)] lg:justify-center lg:gap-16">
          <aside>
            <Card className="lg:hidden mb-8">
              <details>
                <summary className="flex min-h-[44px] cursor-pointer items-center px-4 text-sm font-semibold text-ink">On this page</summary>
                <div className="px-2 pb-3"><Toc items={toc} /></div>
              </details>
            </Card>
            <nav aria-label="On this page" className="hidden lg:block sticky top-24 max-h-[calc(100vh-8rem)] overflow-y-auto">
              <p className="px-2 pb-2 text-xs font-semibold text-ink-soft">On this page</p>
              <Toc items={toc} />
            </nav>
          </aside>

          <div className="min-w-0">
            {summary}
            <div className="text-ink-soft leading-[1.7]">{children}</div>
          </div>
        </div>
      </main>
    </div>
  );
}

/** The plain-English box at the top; the words are the page's own. */
export function Summary({ lines, note }: { lines: string[]; note: string }) {
  return (
    <Card role="region" aria-labelledby="short-version" className="p-6 mb-12">
      <h2 id="short-version" className="text-[15px] font-semibold text-ink mb-4">The short version</h2>
      <ul className="space-y-2.5 text-sm text-ink-soft leading-relaxed">
        {lines.map((line, i) => (
          <li key={i} className="flex gap-2.5">
            <span className="text-ink-faint shrink-0" aria-hidden="true">—</span>
            <span>{line}</span>
          </li>
        ))}
      </ul>
      <p className="mt-5 pt-4 border-t border-line-soft text-xs text-ink-soft leading-relaxed">{note}</p>
    </Card>
  );
}

/** A numbered section: the number sits in its own column, the text keeps the reading width. */
export function LegalSection({ id, n, title, children }: { id: string; n?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className={`scroll-mt-24 py-8 border-t border-line first:border-t-0`}>
      <h2 id={`${id}-h`} className="flex gap-3 text-xl font-semibold text-ink mb-4">
        {n && <span className="w-7 shrink-0 tabular-nums text-pine">{n}.</span>}
        <span>{title}</span>
      </h2>
      <div className={`space-y-3 ${n ? 'sm:pl-10' : ''}`}>{children}</div>
    </section>
  );
}

export function LegalSub({ n, title, children }: { n: string; title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="flex gap-3 text-sm font-semibold text-ink mb-1">
        <span className="shrink-0 tabular-nums text-pine">{n}</span>
        <span>{title}</span>
      </h3>
      <div className="space-y-2">{children}</div>
    </div>
  );
}
