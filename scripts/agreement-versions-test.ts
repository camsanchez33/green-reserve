// AG-3: the operator-agreement version on disk and the seed's re-acceptance gate.
import { loadDocument, currentVersion, signableDocuments, seedGateError, listVersions, DOCUMENT_DIR } from '../src/lib/agreements';
import { publishDates, REACCEPT_WINDOW_DAYS, reacceptPublishError } from '../src/lib/agreement-publish';
import { readFileSync } from 'fs';
import { createHash } from 'node:crypto';
import { namesShopFee } from '../src/lib/shop-fee';

let failed = 0;
function check(name: string, ok: boolean, detail = '') {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` — ${detail}`}`);
}

const cur = loadDocument('operator_agreement', '2026-12-01');
const v2027 = loadDocument('operator_agreement');
// LEGAL-PLAIN (Cam 2026-11-30): one version of each document, effective December 1, 2026. The Operator Agreement is
// the v2026-11 text unchanged (only the label, the date and the version history moved); the 2026-12 shop-fee draft
// stays on disk unpublished and sorts below it, so it can never become what courses sign.
check('current operator agreement is v2027-01-01, effective 2026-12-18 (Cam made it official that day)', currentVersion('operator_agreement') === '2027-01-01' && v2027.effectiveAt === '2026-12-18', currentVersion('operator_agreement'));
check('the signable (non-draft) operator agreements on disk are v2027-01-01 and v2026-12-01', listVersions('operator_agreement').filter(v => !loadDocument('operator_agreement', v).draft).join() === '2027-01-01,2026-12-01', listVersions('operator_agreement').join());
check('v2027-01-01 asks courses to re-accept and passes the seed gate on Cam\'s waiver', v2027.reacceptRequired === true && !v2027.draft && /by Cam/.test(v2027.counselWaived) && seedGateError(v2027) === null, String(seedGateError(v2027)));
check('the first version asks no one to re-accept (no course signed before it)', cur.reacceptRequired === false && seedGateError(cur) === null);
check('v2026-12-01 is not a draft; v2027-01-01 is what courses now sign', !cur.draft && signableDocuments().some(d => d.document === 'operator_agreement' && d.version === '2027-01-01'));
check('v2026-12-01 keeps the waiver, not a review', cur.counselReviewed === '' && cur.counselWaived.includes('Cam'), JSON.stringify([cur.counselReviewed, cur.counselWaived]));
check('v2026-12-01 lists no versions: no changelog, no "(current)", no earlier version named', !/Changes to this agreement/.test(cur.markdown) && !/\(current\)/.test(cur.markdown) && !/v20\d\d-\d\d/.test(cur.markdown));
check('v2026-12-01 has no short version in its front matter', !/^summary:/m.test(readFileSync('legal/documents/operator-agreement/2026-12-01.md', 'utf8')));
check('v2026-12-01 never says re-acceptance is not required', !/not required to re-accept/.test(cur.markdown));
check('v2026-12-01: 1% covers dues and initiation fees', /1% of membership dues and of any initiation fee/.test(cur.markdown));
check('v2026-12-01: GreenReserve LLC under New York law, no placeholder or New Jersey', /GreenReserve LLC/.test(cur.markdown) && /laws of the State of New York/.test(cur.markdown) && !/New Jersey|\{\{/.test(cur.markdown));
check('v2026-12-01: cash at the counter carries no fee', /No GreenReserve fee is charged when a golfer pays for the round in cash/.test(cur.markdown));
check('v2026-12-01: no fee on pro-shop items (the shop fee is not in it)', /GreenReserve charges no fee on pro-shop items your staff add to a round today/.test(cur.markdown) && !/1% of each card payment for pro-shop items/.test(cur.markdown));
check('v2026-12-01: signed, not "connected"', /By signing it/.test(cur.markdown) && !/By connecting/.test(cur.markdown));
// The body is exactly v2026-11's, minus its version history, with one approved change: the section 3 no-show clause
// carries the end-of-day rule (NS-MIDNIGHT, Cam-approved 2026-11-30). Only that clause and dates/labels changed.
// Pinned by hash so it runs in a shallow CI clone: V2026_11_BODY_SHA256 is sha256 of v2026-11's body (front matter
// stripped) without its "### Changes to this agreement" section, computed from commit a2b84c56 on 2026-11-30.
const V2026_11_BODY_SHA256 = '756e5ab704672f537308c35cdd46dc30e63b295ccc62617bf9145cc5513677a7';
const NO_SHOW_CLAUSE_V2026_11 = "- **No-show:** a booking can be marked a no-show by your staff, or automatically a set number of minutes after the tee time if you use that setting. A no-show fee is charged after the end of that day (midnight at the course), or when the booking is cancelled if that is sooner, so a golfer who checks in before then is not charged. If a no-show was marked in error, your staff can reverse it, and the no-show fee and the booking fee taken for it are refunded.";
const NO_SHOW_CLAUSE_DEC_1 = "- **No-show:** a booking that is not checked in or paid by the end of its day (midnight at the course) counts as a no-show. A booking can also be marked a no-show earlier by your staff, or automatically a set number of minutes after the tee time if you use that setting. A no-show is charged the no-show fee in your policy, less any cutoff hold already charged, plus GreenReserve's booking fee, after the end of that day (midnight at the course), or when the booking is cancelled if that is sooner, so a golfer who checks in or pays before then is not charged. Bookings your staff enter by phone or at the counter, which carry no fee and no card, are marked a no-show but never charged. A no-show charge taken while the round is being paid is refunded. If a no-show was marked in error, your staff can reverse it, and the no-show fee and the booking fee taken for it are refunded.";
check('v2026-12-01 carries the end-of-day no-show clause once, and not the old one', cur.markdown.split(NO_SHOW_CLAUSE_DEC_1).length === 2 && !cur.markdown.includes(NO_SHOW_CLAUSE_V2026_11));
check('v2026-12-01 body = v2026-11 body without its version history plus exactly that clause change, word for word',
  createHash('sha256').update(cur.markdown.replace(NO_SHOW_CLAUSE_DEC_1, NO_SHOW_CLAUSE_V2026_11)).digest('hex') === V2026_11_BODY_SHA256);
// SHOP-FEE-1 + LEGAL-PLAIN: a YYYY-MM label at or after SHOP_FEE_FIRST_VERSION switches the 1% shop fee on for every
// course that signs it, so any such file must actually say so; a version without the fee is labelled YYYY-MM-DD.
for (const v of listVersions('operator_agreement').filter(namesShopFee)) {
  check(`operator agreement ${v} names the shop fee, so it carries the 1% pro-shop fee sentence`, /\*\*1% of each card payment for pro-shop items\*\*/.test(loadDocument('operator_agreement', v).markdown));
  // #749 (RANGE-TAX): the bucket fee has no switch of its own; it charges wherever the shop fee does (lib/shop-fee
  // shopFeeOn), so every version that names the fee must also cover range-ball buckets bought with a round.
  const md = loadDocument('operator_agreement', v).markdown;
  check(`operator agreement ${v} names the shop fee, so it covers range-ball buckets bought with a round, card only`,
    /range-ball buckets bought with it/.test(md) && /Range-ball buckets count as pro-shop items for this fee/.test(md)
    && /Pro-shop items and range-ball buckets paid in cash, at your counter, by check or on a member's account carry no GreenReserve fee/.test(md)
    && /never charged on the rest of the round \(green fees, carts, or the \$1\.50 per player above\)/.test(md) && !/never charged on the round itself/.test(md));
}
check('every operator agreement without the shop fee sentence has a label namesShopFee rejects', listVersions('operator_agreement').every(v => namesShopFee(v) || !/1% of each card payment for pro-shop items/.test(loadDocument('operator_agreement', v).markdown)));
const bl = loadDocument('brand_license');
check('the Brand License the agreement points to is signable alongside it, one version, effective 2026-12-01', currentVersion('brand_license') === '2026-12-01' && listVersions('brand_license').join() === '2026-12-01' && bl.effectiveAt === '2026-12-01' && !bl.draft && signableDocuments().some(d => d.document === 'brand_license'));
check('the Brand License names GreenReserve LLC and offers no settings opt-out that does not exist', /GreenReserve LLC/.test(bl.markdown) && !/dashboard settings/.test(bl.markdown));
check('the Accuracy Attestation is one version, effective 2026-12-01, still a draft (never presented)', listVersions('accuracy_attestation').join() === '2026-12-01' && loadDocument('accuracy_attestation').draft);
check('no document file carries a short version', (['operator_agreement', 'brand_license', 'accuracy_attestation'] as const).every(d => listVersions(d).every(v => !/^summary:/m.test(readFileSync(`legal/documents/${DOCUMENT_DIR[d]}/${v}.md`, 'utf8')))));
check('v2026-12-01: a no-show fee can also be charged on cancel', /or when the booking is cancelled if that is sooner/.test(cur.markdown));
check('v2026-12-01 passes the seed gate', seedGateError(cur) === null, String(seedGateError(cur)));

const base = { document: 'operator_agreement' as const, version: 'x', reacceptRequired: true, counselReviewed: '', counselWaived: '', draft: false };
check('gate refuses a re-accept bump with neither review nor waiver', seedGateError(base) !== null);
check('gate accepts a counsel review date', seedGateError({ ...base, counselReviewed: '2026-10-01' }) === null);
check('gate accepts a recorded waiver', seedGateError({ ...base, counselWaived: '2026-10-12 by Cam' }) === null);
check('gate refuses a draft even when waived', seedGateError({ ...base, counselWaived: 'x', draft: true }) !== null);
check('no gate when re-acceptance is not required', seedGateError({ ...base, reacceptRequired: false }) === null);

const now = new Date('2026-10-12T15:00:00.000Z');
const bump = publishDates({ reacceptRequired: true, effectiveAt: '2026-10-01' }, now);
check('a re-accept bump takes effect at publish time, not the file date', bump.effectiveAt.getTime() === now.getTime());
check('a re-accept bump gets a 30-day window', REACCEPT_WINDOW_DAYS === 30 && bump.reacceptBy?.toISOString() === '2026-11-11T15:00:00.000Z', String(bump.reacceptBy?.toISOString()));
const minor = publishDates({ reacceptRequired: false, effectiveAt: '2026-09-01' }, now);
check('a minor version keeps its file date and has no window', minor.effectiveAt.toISOString() === '2026-09-01T00:00:00.000Z' && minor.reacceptBy === null);

check('re-accept: current operator agreement may publish', reacceptPublishError('operator_agreement', '2027-01-01', true, currentVersion('operator_agreement')) === null);
check('re-accept: the older v2026-12-01 may not', reacceptPublishError('operator_agreement', '2026-12-01', true, currentVersion('operator_agreement')) !== null);
check('re-accept: a version that is not current may not (the 2026-12 shop-fee draft sorts below 2026-12-01)', reacceptPublishError('operator_agreement', '2026-12', true, currentVersion('operator_agreement')) !== null);
check('re-accept: other documents may not', reacceptPublishError('brand_license', '2026-09', true, '2026-09') !== null);
check('no re-accept: any version may publish', reacceptPublishError('brand_license', '2026-01', false, '2026-09') === null);

const chase = readFileSync('src/app/api/cron/chase-onboarding/route.ts', 'utf8');
check('a live course missing only the Brand License is not chased as "still waiting to go live"', chase.includes("const oa = agreements.documents.find(d => d.document === 'operator_agreement');") && chase.includes('if (!oa || oa.signed) continue;') && !chase.includes('if (agreements.missing.length === 0) continue;'));

if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log('agreement-versions: all passed');
