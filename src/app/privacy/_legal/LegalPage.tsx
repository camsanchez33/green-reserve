import type { ReactNode } from 'react';
import MarketingHeader from '@/components/home/MarketingHeader';

// The shared frame for /terms, /privacy and /operator-agreement. LEGAL-PLAIN (Cam 2026-11-30: "very neat and legal,
// very straightforward, not visually appealing — like you are reading a doctor's form"): the site header on top and
// the global footer below (layout.tsx); between them one narrow column of near-black text on white, the title, one
// "Effective <date>" line, a plain numbered contents list, and numbered sections whose headings are the text colour,
// only slightly larger and bolder. No summary, no version history, no cards, panels, shadows or rounded boxes, no
// accent colour beyond underlined links. Prints as a plain document. Layout only: it never touches the legal text.

export type TocItem = { id: string; n?: string; title: string };

// Print: drop the site header, the footer and the contents list; plain black on white, URLs left as underlined text.
const PRINT_CSS = `@media print {
  body { background: #fff !important; }
  body > nav, body > footer, .legal-noprint { display: none !important; }
  .legal-doc { width: auto !important; max-width: none !important; padding: 0 !important; color: #000 !important; font-size: 11pt; line-height: 1.5; }
  .legal-doc h2, .legal-doc h3 { break-after: avoid; }
  .legal-doc section { break-inside: auto; }
}`;

function Toc({ items }: { items: TocItem[] }) {
  return (
    <nav aria-labelledby="legal-contents" className="legal-noprint mb-10">
      <h2 id="legal-contents" className="text-[16px] font-semibold mb-2">Contents</h2>
      <ol className="space-y-1">
        {items.map(it => (
          <li key={it.id}>
            <a href={`#${it.id}`} className="underline underline-offset-2 hover:no-underline">
              {it.n ? `${it.n}. ` : ''}{it.title}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function LegalPage({ title, effective, toc, children, footnote }: {
  title: string;
  /** The page's only date line, verbatim: 'Effective December 1, 2026'. */
  effective: string;
  /** Optional plain contents list (numbered links to the sections). */
  toc?: TocItem[];
  children: ReactNode;
  /** An optional last line under the text (the Operator Agreement's document hash). */
  footnote?: ReactNode;
}) {
  return (
    <div className="bg-white min-h-screen">
      <style>{PRINT_CSS}</style>
      <div className="legal-noprint"><MarketingHeader variant="solid" bookHref="/demo" /></div>
      <article className="legal-doc mx-auto w-full max-w-[712px] px-4 pt-10 pb-20 sm:pt-14 text-[16.5px] leading-[1.65] text-ink">
        <header className="mb-8">
          <h1 className="text-[28px] sm:text-[32px] leading-tight font-semibold mb-2">{title}</h1>
          <p>{effective}</p>
        </header>
        {toc && toc.length > 0 && <Toc items={toc} />}
        <div className="legal-body [&_a]:text-ink [&_a]:font-normal [&_a]:underline [&_a]:underline-offset-2">{children}</div>
        {footnote && <p className="mt-12 text-[13px] text-ink-soft break-words">{footnote}</p>}
      </article>
    </div>
  );
}

/** A numbered section: "1. The service", the heading in the text colour, a little larger and bolder. */
export function LegalSection({ id, n, title, children }: { id: string; n?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-24 mt-9 first:mt-0">
      <h2 id={`${id}-h`} className="text-[18px] font-semibold mb-3">{n ? `${n}. ` : ''}{title}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

export function LegalSub({ n, title, children }: { n: string; title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="text-[16.5px] font-semibold mb-1">{n} {title}</h3>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

/** Tailwind for Markdown-rendered legal text (the Operator Agreement): the same look as LegalSection. */
export const LEGAL_MARKDOWN =
  '[&_h2]:text-[18px] [&_h2]:font-semibold [&_h2]:mt-9 [&_h2]:mb-3 [&_h3]:text-[16.5px] [&_h3]:font-semibold [&_h3]:mt-8 [&_h3]:mb-2 ' +
  '[&_p]:mb-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:mb-3 [&_li]:mb-1.5 [&_a]:underline [&_a]:underline-offset-2 [&_hr]:hidden';
