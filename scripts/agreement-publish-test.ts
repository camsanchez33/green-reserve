// AG-3 publish against a real database (CI has Postgres, migrated): the Admin →
// System button and the seed script share publishAgreementVersion().
import { prisma } from '../src/lib/prisma';
import { publishAgreementVersion } from '../src/lib/agreement-publish';
import { loadDocument } from '../src/lib/agreements';

let failed = 0;
function check(name: string, ok: boolean, detail = '') {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` — ${detail}`}`);
}

// LEGAL-PLAIN (Cam 2026-11-30): one version of each document, 2026-12-01, which asks no one to re-accept. The 30-day
// re-accept window itself is pinned without a file in agreement-versions-test (publishDates / reacceptPublishError).
const KEYS = [
  { document: 'operator_agreement', version: '2026-12-01' },
  { document: 'brand_license', version: '2026-12-01' },
];

async function main() {
  // Leave whatever was there before exactly as it was.
  const before = await prisma.agreementVersion.findMany({ where: { OR: KEYS } });
  await prisma.agreementVersion.deleteMany({ where: { OR: KEYS } });
  try {
    const now = new Date('2026-11-30T15:00:00.000Z');
    const r = await publishAgreementVersion('operator_agreement', '2026-12-01', now);
    check('publishes the current version', r.ok && r.created === true, JSON.stringify(r));
    const row = await prisma.agreementVersion.findUnique({ where: { document_version: { document: 'operator_agreement', version: '2026-12-01' } } });
    check('stores the file hash', row?.textHash === loadDocument('operator_agreement', '2026-12-01').hash);
    check('takes effect on its file date, December 1, with no re-accept window (no course signed before it)',
      row?.effectiveAt.toISOString() === '2026-12-01T00:00:00.000Z' && row?.reacceptBy === null,
      `${row?.effectiveAt.toISOString()} ${row?.reacceptBy?.toISOString()}`);
    check('no re-acceptance, so nothing is waived', r.ok && r.created === true && r.waived === false);

    const again = await publishAgreementVersion('operator_agreement', '2026-12-01');
    check('publishing again creates nothing', again.ok && again.created === false, JSON.stringify(again));

    const race = await Promise.all([1, 2, 3].map(() => publishAgreementVersion('brand_license', '2026-12-01')));
    const rows = await prisma.agreementVersion.count({ where: { document: 'brand_license', version: '2026-12-01' } });
    check('three publishes at once make one row', rows === 1 && race.every(x => x.ok), JSON.stringify(race));

    await prisma.agreementVersion.update({ where: { document_version: { document: 'brand_license', version: '2026-12-01' } }, data: { textHash: 'not-the-file' } });
    const changed = await publishAgreementVersion('brand_license', '2026-12-01');
    check('a file changed after publishing is refused', !changed.ok && changed.status === 409, JSON.stringify(changed));

    const retired = await publishAgreementVersion('operator_agreement', '2026-11');
    check('a retired version (no longer on disk) is a 404', !retired.ok && retired.status === 404, JSON.stringify(retired));
    const draft = await publishAgreementVersion('operator_agreement', '2026-12');
    check('the 2026-12 shop-fee draft cannot be published', !draft.ok && draft.status === 409, JSON.stringify(draft));

    const bogusDoc = await publishAgreementVersion('toString', '2026-12-01');
    check('an unknown document is a 400, not a crash', !bogusDoc.ok && bogusDoc.status === 400, JSON.stringify(bogusDoc));
    const bogusVersion = await publishAgreementVersion('operator_agreement', '../../etc/passwd');
    check('a version not on disk is a 404', !bogusVersion.ok && bogusVersion.status === 404, JSON.stringify(bogusVersion));
  } finally {
    await prisma.agreementVersion.deleteMany({ where: { OR: KEYS } });
    for (const b of before) {
      const { id: _id, ...data } = b;
      await prisma.agreementVersion.create({ data });
    }
  }
}

main()
  .then(async () => {
    await prisma.$disconnect();
    if (failed) { console.error(`${failed} failed`); process.exit(1); }
    console.log('agreement-publish: all passed');
  })
  .catch(async e => { console.error(e); await prisma.$disconnect(); process.exit(1); });
