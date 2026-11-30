import type { Metadata } from 'next';
import { previewFor } from '@/lib/seo';
import { loadDocument } from '@/lib/agreements';
import { LegalPage, LEGAL_MARKDOWN, type TocItem } from '@/app/privacy/_legal/LegalPage';

export const metadata: Metadata = {
  title: 'Operator Agreement',
  description: 'The agreement between GreenReserve and golf courses listing on the platform — fees, liability, data, and termination.',
  // Link previews carry this page's own title, not the homepage's.
  ...previewFor('Operator Agreement | GreenReserve', 'The agreement between GreenReserve and golf courses listing on the platform — fees, liability, data, and termination.'),
};

// AG-1: this page renders legal/documents/operator-agreement/<current>.md —
// the same Markdown a course signs and the PDF is made from. Edit the
// Markdown (as a new version), never this file, to change the agreement.
// LEGAL-PLAIN (Cam 2026-11-30): the plain legal-document frame shared with /terms and /privacy; no summary, one
// version (2026-12-01) and no list of past versions.

function effectiveDay(iso: string) {
  const d = new Date(iso + 'T12:00:00Z');
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'long', day: 'numeric', year: 'numeric' });
}

/** The contents list from the document's own numbered headings ("## 1. Title"), each given an anchor. Display only:
 *  the signed text and its hash are the Markdown file, untouched. */
function withAnchors(html: string): { html: string; toc: TocItem[] } {
  const toc: TocItem[] = [];
  const out = html.replace(/<h2>(\d+)\.\s+([\s\S]*?)<\/h2>/g, (_m, n: string, title: string) => {
    const id = `section-${n}`;
    toc.push({ id, n, title: title.replace(/&#39;/g, "'").replace(/&amp;/g, '&') });
    return `<h2 id="${id}" class="scroll-mt-24">${n}. ${title}</h2>`;
  });
  return { html: out, toc };
}

export default function OperatorAgreementPage() {
  const doc = loadDocument('operator_agreement');
  const { html, toc } = withAnchors(doc.html);
  return (
    <LegalPage title={doc.title} effective={`Effective ${effectiveDay(doc.effectiveAt)}`} toc={toc}
      footnote={<>Document hash (sha256) {doc.hash} — the exact text a course signs is archived by this hash.</>}>
      <div className={LEGAL_MARKDOWN} dangerouslySetInnerHTML={{ __html: html }} />
    </LegalPage>
  );
}
