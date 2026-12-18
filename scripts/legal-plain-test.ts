// LEGAL-PLAIN (Cam 2026-11-30): "for the operator agreement, privacy and terms I don't know if we need the shortened
// version ... very neat and legal, very straightforward ... like you are reading a doctor's form. And we don't need
// the past versions, only the ones from when we first start, which will be December 1st."
// Each public legal page has no summary block, states one "Effective" date (December 12, 2026 for /terms and /privacy
// since LEGAL-1211; December 1, 2026 for /operator-agreement), and lists no previous versions;
// each agreement has one version on disk (the unpublished shop-fee draft aside). Source and render checks; with
// LEGAL_PAGES_URL set (a running `next dev`), the served pages are checked too. Run: npx tsx scripts/legal-plain-test.ts
import { readFileSync } from 'fs';
import { listVersions, loadDocument } from '../src/lib/agreements';
import { CURRENT_TERMS_VERSION, effectiveLabel, CURRENT_TERMS_EFFECTIVE } from '../src/lib/terms';

let failed = 0;
const check = (label: string, ok: boolean, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` — ${detail}`}`); if (!ok) failed++; };
const read = (p: string) => readFileSync(p, 'utf8');

const PAGES = ['src/app/terms/page.tsx', 'src/app/privacy/page.tsx', 'src/app/operator-agreement/page.tsx'];
const frame = read('src/app/privacy/_legal/LegalPage.tsx');

// ── Source: no summary, no version history, one frame ──
for (const p of PAGES) {
  const s = read(p);
  check(`${p}: no summary block`, !/short version|plain-English|Summary\b|summary=/.test(s) && !/\.summary\b/.test(s));
  check(`${p}: lists no previous versions`, !/\(current\)/.test(s) && !/v20\d\d-\d\d/.test(s) && !/id="changes"|id: 'changes'|Changes to th/.test(s) && !/CURRENT_TERMS_VERSION|SHOP_FEE_TERMS_VERSION/.test(s));
  check(`${p}: uses the plain legal frame`, s.includes('<LegalPage ') && s.includes('effective='));
}
check('the frame has no summary slot, card, shadow, rounded box or accent number', !/export function Summary|summary\??:|<Card|shadow-|rounded-|text-pine|bg-paper/.test(frame));
check('the frame is one narrow column of near-black text on white, 16-17px', frame.includes('max-w-[712px]') && frame.includes('bg-white') && frame.includes('text-[16.5px]') && frame.includes('text-ink'));
check('the frame prints plainly (no header, footer or contents in print)', frame.includes('@media print') && frame.includes('body > footer') && frame.includes('.legal-noprint'));
check('the agreement summary is gone from the loader and the signing screen', !/summary/.test(read('src/lib/agreements.ts')) && !/summary/.test(read('src/components/dashboard/SignAgreements.tsx')) && !/summary: d\.summary/.test(read('src/app/api/operator/sign/route.ts')));

// /operator-agreement wears the frame's own header, so the global Nav stays off it and MainOffset adds no gap.
check('Nav.tsx shows no global bar on /operator-agreement', read('src/components/Nav.tsx').includes("pathname === '/privacy' || pathname === '/terms' || pathname === '/operator-agreement') return null;"));
check('MainOffset.tsx gives /operator-agreement no top offset', /pathname === '\/terms' \|\|\s*pathname === '\/operator-agreement' \|\|/.test(read('src/components/MainOffset.tsx')));

// ── The dates the pages state ──
check('/terms: the current version is 2026-12-12 (LEGAL-1211), effective December 12, 2026', CURRENT_TERMS_VERSION === '2026-12-12' && effectiveLabel(CURRENT_TERMS_EFFECTIVE) === 'Effective December 12, 2026');
check('/privacy states Effective December 12, 2026 (LEGAL-1211)', read('src/app/privacy/page.tsx').includes('effective="Effective December 12, 2026"'));
const oa = loadDocument('operator_agreement');
check('/operator-agreement renders v2027-01-01, effective 2026-12-18 (Cam made it official that day)', oa.version === '2027-01-01' && oa.effectiveAt === '2026-12-18' && !oa.draft);

// ── One version of each document on disk ──
check('Operator Agreement: 2027-01-01 and 2026-12-01 are the versions that are not drafts', listVersions('operator_agreement').filter(v => !loadDocument('operator_agreement', v).draft).join() === '2027-01-01,2026-12-01');
// CONTRACT-PLANS: 2027-01-01 (contract plans and launch bonus) is final: Cam waived counsel review on 2026-12-18.
check('Operator Agreement: the only other file is the unpublished 2026-12 shop-fee draft; 2027-01-01 records Cam’s counsel waiver', listVersions('operator_agreement').join() === '2027-01-01,2026-12-01,2026-12' && loadDocument('operator_agreement', '2026-12').draft && !loadDocument('operator_agreement', '2027-01-01').draft && /by Cam/.test(loadDocument('operator_agreement', '2027-01-01').counselWaived));
check('Brand License and Accuracy Attestation: one version each, 2026-12-01', listVersions('brand_license').join() === '2026-12-01' && listVersions('accuracy_attestation').join() === '2026-12-01');
check('no document a course signs names an earlier version', ['operator_agreement', 'brand_license', 'accuracy_attestation'].every(d => !/v20\d\d-\d\d(?!-\d\d)/.test(loadDocument(d as 'operator_agreement').markdown)));

// ── The served pages (optional) ──
(async () => {
  // Its own variable, not TEST_URL: CI sets TEST_URL for every script in the pure loop before any server is up, so
  // reading it here made this test fetch a server that isn't running yet.
  const base = process.env.LEGAL_PAGES_URL;
  if (!base) { console.log('SKIP  served pages (set LEGAL_PAGES_URL to a running next dev)'); }
  else {
    const SHOWS: Record<string, string> = { '/terms': 'Effective December 12, 2026', '/privacy': 'Effective December 12, 2026', '/operator-agreement': 'Effective December 1, 2026' };
    for (const path of ['/terms', '/privacy', '/operator-agreement']) {
      const html = await (await fetch(base + path)).text();
      const text = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
      check(`${path}: shows "${SHOWS[path]}"`, text.includes(SHOWS[path]));
      check(`${path}: no summary block`, !/The short version|plain-English summary/i.test(text));
      check(`${path}: lists no previous versions`, !/\(current\)|Changes to th(is|ese)|Previous versions?|v20\d\d-\d\d/i.test(text), (text.match(/.{40}(\(current\)|Changes to th|v20\d\d-\d\d).{40}/i) || [''])[0]);
      check(`${path}: keeps the site footer`, /<footer/.test(html));
    }
  }
  console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
})();
