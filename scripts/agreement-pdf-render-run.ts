// Child of agreement-pdf-render-test.ts (bundled to ESM). Exit 0 only when every document renders a real PDF.
import { renderAgreementPdf } from '../src/lib/agreement-pdf';
import { currentDocuments } from '../src/lib/agreements';

(async () => {
  const docs = currentDocuments();
  let bad = docs.length === 0 ? 1 : 0;
  console.log(`${docs.length ? 'PASS' : 'FAIL'}  there is a document on disk`);
  for (const doc of docs) {
    try {
      const sig = {
        courseName: 'Pine Hollow', legalName: 'Pine Hollow Golf LLC', signerName: 'Pat Doe', signerTitle: 'Owner', signerEmail: 'pat@pinehollow.test',
        acceptedAt: new Date('2026-12-01T15:00:00Z'), ip: '203.0.113.9', acceptanceId: 'acc_test',
        authorityAttested: true, marketingOptOut: false, legacy: false,
      };
      const pdf = await renderAgreementPdf(doc, sig);
      // The follow-up retry re-renders and re-sends under the same Resend idempotency key: the bytes must not change.
      await new Promise(r => setTimeout(r, 1100));
      const again = await renderAgreementPdf(doc, sig);
      const same = pdf.equals(again);
      console.log(`${same ? 'PASS' : 'FAIL'}  ${doc.document} v${doc.version}: rendering twice gives the same bytes`);
      if (!same) bad++;
      const good = Buffer.isBuffer(pdf) && pdf.length > 2000 && pdf.subarray(0, 5).toString() === '%PDF-' && pdf.subarray(-1024).toString('latin1').includes('%%EOF');
      console.log(`${good ? 'PASS' : 'FAIL'}  ${doc.document} v${doc.version}: a real PDF buffer (${pdf.length} bytes)`);
      if (!good) bad++;
    } catch (e) { console.log(`FAIL  ${doc.document} v${doc.version}: ${e}`); bad++; }
  }
  process.exit(bad ? 1 : 0);
})();
