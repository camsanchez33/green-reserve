// Child of agreement-pdf-followup-db-test.ts (bundled to ESM: agreement-sign pulls in @react-pdf/renderer).
// Real database and real PDF renderer; Resend is stubbed at fetch, and the private Blob store is a local HTTP server
// (@vercel/blob uses undici's own fetch, so it is pointed there with VERCEL_BLOB_API_URL).
import { createServer } from 'http';
process.env.RESEND_API_KEY = 're_test_fake';
process.env.BLOB_PRIVATE_READ_WRITE_TOKEN = 'vercel_blob_rw_teststore_fakefakefakefake';
const mails: { to: string[]; cc: string[]; subject: string; attachments: { filename: string; content: string }[] }[] = [];
const puts: string[] = [];
const failFor = new Set<string>();
const blobServer = createServer((req, res) => {
  req.on('data', () => {}).on('end', () => {
    const pathname = decodeURIComponent(new URL(req.url ?? '', 'http://x').searchParams.get('pathname') ?? '');
    if (req.method === 'PUT') puts.push(pathname);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ url: `https://teststore.private.blob.vercel-storage.com/${pathname}`, downloadUrl: `https://teststore.private.blob.vercel-storage.com/${pathname}?download=1`, pathname, contentType: 'application/pdf', contentDisposition: 'inline', etag: 'e' }));
  });
});
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
// Resend's idempotency, as Resend does it: a key it has accepted before returns the first response and sends nothing;
// the same key with a different payload is refused (409). Every key seen is recorded, accepted or not.
const keys: string[] = [];
const accepted = new Map<string, { body: string; id: string }>();
globalThis.fetch = (async (u: unknown, init?: { body?: unknown; method?: string; headers?: HeadersInit }) => {
  const url = String(u instanceof Request ? u.url : u);
  if (/resend\.com/.test(url)) {
    const raw = String(init?.body ?? '{}');
    const b = JSON.parse(raw);
    const key = new Headers(init?.headers).get('Idempotency-Key');
    if (key) keys.push(key);
    const prior = key ? accepted.get(key) : undefined;
    if (prior) return prior.body === raw ? json({ id: prior.id }) : json({ name: 'invalid_idempotent_request', message: 'same key, different payload' }, 409);
    const to: string[] = Array.isArray(b.to) ? b.to : [b.to];
    if (to.some(a => failFor.has(a))) return json({ name: 'validation_error', message: 'refused' }, 422);
    mails.push({ to, cc: Array.isArray(b.cc) ? b.cc : b.cc ? [b.cc] : [], subject: b.subject, attachments: b.attachments ?? [] });
    const id = `em_${mails.length}`;
    if (key) accepted.set(key, { body: raw, id });
    return json({ id });
  }
  return json({ error: `unstubbed fetch ${url}` }, 500);
}) as typeof fetch;

import { prisma } from '../src/lib/prisma';
import { signableDocuments } from '../src/lib/agreements';
import { retryMissingAgreementPdfs } from '../src/lib/agreement-sign';
import { ADMIN_EMAIL } from '../src/lib/contact';

const TAG = 'pdffollowup';
let failed = 0;
const check = (label: string, ok: boolean, detail?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` — ${JSON.stringify(detail)}`}`); if (!ok) failed++; };

async function cleanup() {
  const courses = await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } });
  await prisma.agreementAcceptance.deleteMany({ where: { courseId: { in: courses.map(c => c.id) } } });
  await prisma.course.deleteMany({ where: { slug: { startsWith: TAG } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

async function main() {
  await new Promise<void>(r => blobServer.listen(0, '127.0.0.1', r));
  process.env.VERCEL_BLOB_API_URL = `http://127.0.0.1:${(blobServer.address() as { port: number }).port}`;
  await cleanup();
  const docs = signableDocuments();
  const [d1, d2] = docs;
  const old = new Date(Date.now() - 10 * 60_000);
  const mk = async (n: string) => {
    const op = await prisma.courseOperator.create({ data: { name: `Op ${n}`, email: `${TAG}-${n}@test.local`, password: 'x' } });
    const course = await prisma.course.create({ data: { name: `Pine ${n}`, legalName: `Pine ${n} LLC`, slug: `${TAG}-${n}`, operatorId: op.id, address: '1', city: 'X', state: 'CA', zipCode: '9', holes: 18, timezone: 'UTC' } });
    return { op, course };
  };
  const row = (courseId: string, d: typeof d1, extra: Record<string, unknown> = {}) => prisma.agreementAcceptance.create({ data: { courseId, document: d.document, version: d.version, textHash: d.hash, signerName: 'Pat Doe', signerTitle: 'Owner', signerEmail: 'pat@x.test', acceptedAt: old, ...extra } });

  // A: signed before the fix — pdfUrl null, the signed email said "will follow". B: already delivered with the PDF
  // attached. C: a legacy migrated row. D: a second pending row whose follow-up email will fail once.
  const A = await mk('a'), B = await mk('b'), C = await mk('c'), D = await mk('d');
  const ra = await row(A.course.id, d1);
  const rb = await row(B.course.id, d1, { pdfUrl: 'https://teststore.private.blob.vercel-storage.com/already.pdf' });
  const rc = await row(C.course.id, d1, { legacy: true });
  const rd = await row(D.course.id, d2);
  const fresh = await row(A.course.id, d2, { acceptedAt: new Date() }); // signed seconds ago: deliverAgreementPdfs still owns it
  failFor.add(D.op.email);

  const r1 = await retryMissingAgreementPdfs();
  const a1 = await prisma.agreementAcceptance.findUnique({ where: { id: ra.id } });
  const mailA = mails.filter(m => m.to.includes(A.op.email));
  check('retry stores the pending PDF (A) and the failing one (D)', r1.stored === 2 && !!a1?.pdfUrl && puts.length === 2, { r1, puts });
  check('exactly one follow-up goes out, to the operator, copy to the admin inbox', r1.followups === 1 && mailA.length === 1 && mailA[0].cc.includes(ADMIN_EMAIL), { r1, mails });
  check('subject is "Your signed <title> PDF"', /^Your signed .+ PDF/.test(mailA[0]?.subject ?? '') && (mailA[0]?.subject ?? '').includes(d1.title), mailA[0]?.subject);
  const att = mailA[0]?.attachments ?? [];
  check('the PDF is attached (real %PDF bytes)', att.length === 1 && att[0].filename.endsWith('.pdf') && Buffer.from(att[0].content, 'base64').subarray(0, 5).toString() === '%PDF-', att.map(a => a.filename));
  check('A is stamped sent only after the email', !!a1?.pdfFollowupDueAt && !!a1?.pdfFollowupSentAt, a1);
  check('B (already delivered), C (legacy) and the fresh row are untouched',
    (await prisma.agreementAcceptance.findMany({ where: { id: { in: [rb.id, rc.id, fresh.id] } } })).every(r => !r.pdfFollowupDueAt && !r.pdfFollowupSentAt) && !mails.some(m => m.to.includes(B.op.email) || m.to.includes(C.op.email)));
  const d1row = await prisma.agreementAcceptance.findUnique({ where: { id: rd.id } });
  check('D: stored, follow-up refused by Resend, so owed but not marked sent', !!d1row?.pdfUrl && !!d1row.pdfFollowupDueAt && d1row.pdfFollowupSentAt === null, d1row);

  check('D backs off: one attempt counted, next try in the future', d1row?.pdfAttempts === 1 && !!d1row.pdfNextAttemptAt && d1row.pdfNextAttemptAt > new Date(), d1row);
  const r2 = await retryMissingAgreementPdfs();
  check('next run: D is backed off (not retried), no duplicate to A, no second upload', mails.filter(m => m.to.includes(A.op.email)).length === 1 && puts.length === 2 && r2.tried === 0 && r2.followups === 0, { r2, puts });

  failFor.clear();
  await prisma.agreementAcceptance.update({ where: { id: rd.id }, data: { pdfNextAttemptAt: new Date(Date.now() - 1000) } }); // the backoff has passed
  const r3 = await retryMissingAgreementPdfs();
  const mailD = mails.filter(m => m.to.includes(D.op.email));
  check('once Resend accepts, D gets its one follow-up without re-uploading', r3.followups === 1 && mailD.length === 1 && puts.length === 2, { r3, mailD: mailD.length, puts: puts.length });

  const before = mails.length;
  const r4 = await retryMissingAgreementPdfs();
  check('the run after that sends nothing', r4.followups === 0 && mails.length === before && puts.length === 2, { r4 });

  // Two runs at once never both send (the claim is atomic).
  const E = await mk('e');
  const re = await row(E.course.id, d1);
  await Promise.all([retryMissingAgreementPdfs(), retryMissingAgreementPdfs()]);
  check('two overlapping runs send one follow-up', mails.filter(m => m.to.includes(E.op.email)).length === 1, mails.filter(m => m.to.includes(E.op.email)).length);
  void re;

  // A run killed mid-send leaves a claim and no sent stamp: a fresh claim is respected, a stale one (over 15 minutes) is taken over.
  const F = await mk('f'), G = await mk('g');
  const url = 'https://teststore.private.blob.vercel-storage.com/x.pdf';
  const rf = await row(F.course.id, d1, { pdfUrl: url, pdfFollowupDueAt: old, pdfFollowupClaimedAt: new Date(Date.now() - 20 * 60_000) });
  const rg = await row(G.course.id, d1, { pdfUrl: url, pdfFollowupDueAt: old, pdfFollowupClaimedAt: new Date(Date.now() - 60_000) });
  await retryMissingAgreementPdfs();
  const fAfter = await prisma.agreementAcceptance.findUnique({ where: { id: rf.id } });
  check('a stale claim is taken over: one follow-up, stamped sent after', mails.filter(m => m.to.includes(F.op.email)).length === 1 && !!fAfter?.pdfFollowupSentAt, fAfter);
  check('a fresh claim (another run is mid-send) is left alone', mails.filter(m => m.to.includes(G.op.email)).length === 0, rg.id);

  // A test course gets its PDF stored but never a follow-up.
  const T = await mk('t');
  await prisma.course.update({ where: { id: T.course.id }, data: { isTest: true } });
  const rt = await row(T.course.id, d1);
  await retryMissingAgreementPdfs();
  const tAfter = await prisma.agreementAcceptance.findUnique({ where: { id: rt.id } });
  check('test course: PDF stored, no follow-up owed or sent', !!tAfter?.pdfUrl && !tAfter.pdfFollowupDueAt && !tAfter.pdfFollowupSentAt && !mails.some(m => m.to.includes(T.op.email)), tAfter);

  // Starvation: 12 rows that can never render (the signed text is not what is on disk), older than a good pending row.
  const S = await mk('s');
  const bad: string[] = [];
  for (let i = 0; i < 12; i++) {
    const c = await mk(`bad${i}`);
    bad.push((await row(c.course.id, d1, { textHash: 'not-the-signed-text', acceptedAt: new Date(Date.now() - 3_600_000 - i * 1000) })).id);
  }
  void S;
  const good = await mk('good');
  const rgood = await row(good.course.id, d1, { acceptedAt: new Date(Date.now() - 30 * 60_000) });
  const t0 = mails.length;
  await retryMissingAgreementPdfs(); await retryMissingAgreementPdfs();
  const badRows = await prisma.agreementAcceptance.findMany({ where: { id: { in: bad } } });
  const goodAfter = await prisma.agreementAcceptance.findUnique({ where: { id: rgood.id } });
  check('permanent errors (hash mismatch) are given up on, not retried forever', badRows.every(b => !!b.pdfGaveUpAt && !b.pdfUrl), badRows.map(b => b.pdfGaveUpAt));
  check('…so 12 bad rows cannot hold the 10 slots: the good row behind them is done', !!goodAfter?.pdfUrl && mails.length === t0 + 1 && mails[mails.length - 1].to.includes(good.op.email), { goodAfter, sent: mails.length - t0 });
  const again = await retryMissingAgreementPdfs();
  check('given-up rows are not picked again', again.tried === 0, again);

  // Every follow-up carries Resend's idempotency key for its acceptance.
  check('the follow-up send carries the idempotency key agreement-pdf-followup/<id>', keys.includes(`agreement-pdf-followup/${ra.id}`) && keys.every(k => /^agreement-pdf-followup\/\S+$/.test(k)), keys);

  // Resend accepted the email but the sent stamp could not be written (simulated by a trigger that rejects the stamp
  // for this row only). The next run sends again under the same key, and Resend (the stub, like Resend) dedupes it.
  const H = await mk('h');
  const rh = await row(H.course.id, d1, { pdfUrl: url, pdfFollowupDueAt: old });
  await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION pdffollowup_block_stamp() RETURNS trigger AS $$ BEGIN
    IF NEW.id = '${rh.id}' AND NEW."pdfFollowupSentAt" IS NOT NULL AND OLD."pdfFollowupSentAt" IS NULL THEN RAISE EXCEPTION 'stamp write failed (test)'; END IF;
    RETURN NEW; END $$ LANGUAGE plpgsql`);
  await prisma.$executeRawUnsafe(`CREATE TRIGGER pdffollowup_block_stamp BEFORE UPDATE ON "AgreementAcceptance" FOR EACH ROW EXECUTE FUNCTION pdffollowup_block_stamp()`);
  const hKey = `agreement-pdf-followup/${rh.id}`;
  try {
    await retryMissingAgreementPdfs();
  } finally {
    await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS pdffollowup_block_stamp ON "AgreementAcceptance"`);
    await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS pdffollowup_block_stamp()`);
  }
  const h1 = await prisma.agreementAcceptance.findUnique({ where: { id: rh.id } });
  check('stamp write failed after the send: one email out, not stamped, claim released, backed off',
    mails.filter(m => m.to.includes(H.op.email)).length === 1 && !h1?.pdfFollowupSentAt && !h1?.pdfFollowupClaimedAt && h1?.pdfAttempts === 1, h1);
  await prisma.agreementAcceptance.update({ where: { id: rh.id }, data: { pdfNextAttemptAt: new Date(Date.now() - 1000) } });
  await retryMissingAgreementPdfs();
  const h2 = await prisma.agreementAcceptance.findUnique({ where: { id: rh.id } });
  check('next run re-sends under the same key (same payload, so Resend dedupes): still one email, now stamped sent',
    keys.filter(k => k === hKey).length === 2 && mails.filter(m => m.to.includes(H.op.email)).length === 1 && !!h2?.pdfFollowupSentAt, { keys: keys.filter(k => k === hKey), h2 });

  // The retry cap: a row that has failed 7 times fails once more, is given up, and is not tried again.
  const K = await mk('k');
  const rk = await row(K.course.id, d1, { pdfUrl: url, pdfFollowupDueAt: old, pdfAttempts: 7 });
  failFor.add(K.op.email);
  const kTriesBefore = keys.filter(k => k === `agreement-pdf-followup/${rk.id}`).length;
  await retryMissingAgreementPdfs();
  const k1 = await prisma.agreementAcceptance.findUnique({ where: { id: rk.id } });
  check('cap: the 8th failure gives the row up', k1?.pdfAttempts === 8 && !!k1.pdfGaveUpAt && !k1.pdfFollowupSentAt, k1);
  await prisma.agreementAcceptance.update({ where: { id: rk.id }, data: { pdfNextAttemptAt: null } });
  await retryMissingAgreementPdfs();
  const k2 = await prisma.agreementAcceptance.findUnique({ where: { id: rk.id } });
  check('cap: a given-up row is not tried on the next run', k2?.pdfAttempts === 8 && keys.filter(k => k === `agreement-pdf-followup/${rk.id}`).length === kTriesBefore + 1, { k2, tries: keys.filter(k => k === `agreement-pdf-followup/${rk.id}`).length - kTriesBefore });

  // Backoff grows: 30 min, then 60, then 120 after each successive failure.
  const L = await mk('l');
  const rl = await row(L.course.id, d1, { pdfUrl: url, pdfFollowupDueAt: old });
  failFor.add(L.op.email);
  const waits: number[] = [];
  for (let i = 0; i < 3; i++) {
    const t = Date.now();
    await retryMissingAgreementPdfs();
    const l = await prisma.agreementAcceptance.findUnique({ where: { id: rl.id } });
    waits.push(Math.round(((l?.pdfNextAttemptAt?.getTime() ?? 0) - t) / 60_000));
    await prisma.agreementAcceptance.update({ where: { id: rl.id }, data: { pdfNextAttemptAt: new Date(Date.now() - 1000) } });
  }
  check('backoff grows: about 30, 60, then 120 minutes', waits[0] === 30 && waits[1] === 60 && waits[2] === 120, waits);
  failFor.clear();
  blobServer.close();
}

main()
  .then(async () => { await cleanup(); await prisma.$disconnect(); if (failed) { console.error(`${failed} failed`); process.exit(1); } console.log('agreement-pdf-followup: all passed'); process.exit(0); })
  .catch(async e => { console.error(e); await cleanup().catch(() => {}); await prisma.$disconnect(); process.exit(1); });
