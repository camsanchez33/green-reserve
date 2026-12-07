// AGREEMENT_SPEC AG-2 — the signing service. Server only.
//
//   recordSigning()          the rows (one transaction), legal name, timeline
//   deliverAgreementPdfs()   PDFs → private Blob → pdfUrl, then the email
//   retryMissingAgreementPdfs()  the hourly cron's courtesy-copy retry
//
// The row IS the record. A PDF that fails to render never undoes a signing;
// it is logged and retried, and the admin Records tab shows the row either way.
import { put } from '@vercel/blob';
import { privateBlobToken } from './private-blob';
import { prisma } from '@/lib/prisma';
import { loadDocument, signableDocuments, type AgreementDocument, type LoadedDocument } from './agreements';
import { agreementStatus } from './agreement-gate';
import { logAgreementAccepted } from './course-timeline';
import { renderAgreementPdf } from './agreement-pdf';
import { sendSignedAgreementsEmail, sendSignedAgreementPdfFollowupEmail } from './email';
import { ADMIN_EMAIL } from '@/lib/contact';

export type SignInput = {
  courseId: string;
  signerEmail: string;
  ip: string;
  userAgent: string;
  legalName: string;
  signerName: string;
  signerTitle: string;
  /** which documents the signer ticked — keyed by document id */
  accept: Partial<Record<AgreementDocument, boolean>>;
  /** cheap evidence of presentation — keyed by document id */
  scrolledToEnd: Partial<Record<AgreementDocument, boolean>>;
  authorityAttested: boolean;
  marketingOptOut: boolean;
};

export type SignResult = {
  ok: true;
  signed: { id: string; document: AgreementDocument; version: string }[];
  /** already on file at the current version — no duplicate row written */
  alreadyCurrent: AgreementDocument[];
} | { ok: false; status: number; error: string };

const DOC_LABEL: Record<AgreementDocument, string> = {
  operator_agreement: 'the Operator Agreement',
  brand_license: 'the Brand License',
  accuracy_attestation: 'the Accuracy Attestation',
};

export async function recordSigning(input: SignInput): Promise<SignResult> {
  const legalName = input.legalName.trim().slice(0, 200);
  const signerName = input.signerName.trim().slice(0, 120);
  const signerTitle = input.signerTitle.trim().slice(0, 120);
  if (legalName.length < 2) return { ok: false, status: 400, error: 'Enter the course’s legal name.' };
  if (signerName.length < 2) return { ok: false, status: 400, error: 'Enter your name.' };
  if (signerTitle.length < 2) return { ok: false, status: 400, error: 'Enter your title.' };

  const docs = signableDocuments();
  if (docs.length === 0) return { ok: false, status: 503, error: `No agreements are ready to sign right now. Contact ${ADMIN_EMAIL}.` };
  const status = await agreementStatus(input.courseId);
  // A document is signed now when the course has no row for its current
  // version and needs one — including a re-acceptance bump, where an older row
  // still counts as "signed" for the gate but is not this version.
  const alreadyCurrent = status.documents.filter(d => !d.needsSigning).map(d => d.document);
  const toSign = docs.filter(d => !alreadyCurrent.includes(d.document));

  for (const d of toSign) {
    if (input.accept[d.document] !== true) return { ok: false, status: 400, error: `Tick ${DOC_LABEL[d.document]} to continue.` };
    if (input.scrolledToEnd[d.document] !== true) return { ok: false, status: 400, error: `Read ${DOC_LABEL[d.document]} to the end before signing.` };
  }
  if (toSign.some(d => d.document === 'operator_agreement') && !input.authorityAttested) {
    return { ok: false, status: 400, error: 'Confirm that you are authorized to sign on behalf of the course.' };
  }

  if (toSign.length === 0) {
    // Re-signing when everything is current is a no-op with a friendly
    // message, never a duplicate row. The legal name still updates.
    await prisma.course.update({ where: { id: input.courseId }, data: { legalName } });
    return { ok: true, signed: [], alreadyCurrent };
  }

  let rows: { id: string; document: AgreementDocument; version: string }[];
  try {
  rows = await prisma.$transaction(async tx => {
    const created: { id: string; document: AgreementDocument; version: string }[] = [];
    for (const d of toSign) {
      const row = await tx.agreementAcceptance.create({
        data: {
          courseId: input.courseId, document: d.document, version: d.version, textHash: d.hash,
          signerName, signerTitle, signerEmail: input.signerEmail,
          authorityAttested: d.document === 'operator_agreement' ? input.authorityAttested : false,
          marketingOptOut: d.document === 'brand_license' ? input.marketingOptOut : false,
          ip: input.ip.slice(0, 64), userAgent: input.userAgent.slice(0, 300),
        },
        select: { id: true, document: true, version: true },
      });
      created.push({ id: row.id, document: row.document as AgreementDocument, version: row.version });
    }
    await tx.course.update({ where: { id: input.courseId }, data: { legalName } });
    return created;
  });
  } catch (e) {
    // A concurrent signing got there first (unique on course+document+version):
    // that one is the record; this one is a no-op, never a duplicate.
    if ((e as { code?: string }).code === 'P2002') return { ok: true, signed: [], alreadyCurrent: docs.map(d => d.document) };
    throw e;
  }

  // The timeline line stays as history for the admin Documents tab.
  const oa = rows.find(r => r.document === 'operator_agreement');
  if (oa) await logAgreementAccepted(input.courseId, input.signerEmail, oa.version);

  return { ok: true, signed: rows, alreadyCurrent };
}

const pdfFilename = (title: string, version: string) => `${title.replace(/[^A-Za-z0-9]+/g, '-')}-v${version}.pdf`;

/** Render one acceptance's PDF from its row. `permanent` = it will never render (missing version, or the file on disk is not the text that was signed). */
async function renderRow(row: NonNullable<Awaited<ReturnType<typeof loadRow>>>): Promise<{ pdf: Buffer; doc: LoadedDocument } | { permanent: string }> {
  let doc: LoadedDocument;
  try { doc = loadDocument(row.document as AgreementDocument, row.version); } catch { return { permanent: `no ${row.document} ${row.version} on disk` }; }
  if (doc.hash !== row.textHash && row.textHash) {
    // The file on disk is not the text that was signed — never render a
    // different text under a signature. Leave pdfUrl empty; the row stands.
    console.error(`agreement pdf: hash mismatch for ${row.id} (${row.document} ${row.version})`);
    return { permanent: 'hash mismatch' };
  }
  const pdf = await renderAgreementPdf(doc, {
    courseName: row.course.name, legalName: row.course.legalName,
    signerName: row.signerName, signerTitle: row.signerTitle, signerEmail: row.signerEmail,
    acceptedAt: row.acceptedAt, ip: row.ip, acceptanceId: row.id,
    authorityAttested: row.authorityAttested, marketingOptOut: row.marketingOptOut, legacy: row.legacy,
  });
  return { pdf, doc };
}
const loadRow = (id: string) => prisma.agreementAcceptance.findUnique({ where: { id }, include: { course: { select: { name: true, legalName: true, isTest: true } } } });

/**
 * Render one acceptance's PDF and store it privately; returns the Blob URL and the bytes. `followupOwed` (the hourly
 * retry) records, in the same write as the URL, that the signed email said "will follow" and a follow-up is owed.
 */
async function renderAndStore(acceptanceId: string, opts: { followupOwed?: boolean } = {}): Promise<{ url: string; pdf: Buffer } | null> {
  const row = await loadRow(acceptanceId);
  if (!row) return null;
  const rendered = await renderRow(row);
  if ('permanent' in rendered) { await giveUp(row.id, rendered.permanent); return null; }
  // Private store only (lib/private-blob). Unset = leave pdfUrl empty; the
  // hourly cron retries PDFs once the store exists, and the signature stands.
  const token = privateBlobToken();
  if (!token) { console.error(`agreement pdf: private Blob store not configured, ${acceptanceId} pending`); return null; }
  const blob = await put(`agreements/${row.courseId}/${row.document}-${row.version}-${row.id}.pdf`, rendered.pdf, {
    access: 'private', contentType: 'application/pdf', addRandomSuffix: false, allowOverwrite: true, token,
  });
  await prisma.agreementAcceptance.update({
    where: { id: row.id },
    data: { pdfUrl: blob.url, ...(opts.followupOwed && !row.pdfFollowupSentAt && !row.course.isTest ? { pdfFollowupDueAt: new Date() } : {}) },
  });
  return { url: blob.url, pdf: rendered.pdf };
}

/**
 * The courtesy copies: PDFs to Blob, then one email to the operator with the
 * PDFs attached and a copy to the admin inbox. Any failure is logged, never thrown —
 * the caller has already answered the signer.
 */
export async function deliverAgreementPdfs(courseId: string, acceptanceIds: string[]): Promise<void> {
  if (acceptanceIds.length === 0) return;
  const attachments: { filename: string; content: Buffer }[] = [];
  const summary: { title: string; version: string }[] = [];
  const pending: string[] = [];
  for (const id of acceptanceIds) {
    const row = await prisma.agreementAcceptance.findUnique({ where: { id }, select: { document: true, version: true, textHash: true } });
    if (!row) continue;
    let title = row.document;
    try { title = loadDocument(row.document as AgreementDocument, row.version).title; } catch { /* keep id */ }
    summary.push({ title, version: row.version });
    try {
      const stored = await renderAndStore(id);
      if (!stored) { pending.push(title); continue; }
      attachments.push({ filename: pdfFilename(title, row.version), content: stored.pdf });
    } catch (e) {
      console.error(`agreement pdf: render/store failed for ${id}:`, e);
      pending.push(title);
    }
  }
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { name: true, legalName: true, operator: { select: { name: true, email: true } } } });
  if (!course?.operator) return;
  const first = await prisma.agreementAcceptance.findFirst({ where: { id: { in: acceptanceIds } }, select: { signerName: true, signerEmail: true, acceptedAt: true } });
  try {
    await sendSignedAgreementsEmail({
      operatorName: course.operator.name, operatorEmail: course.operator.email,
      courseName: course.name, legalName: course.legalName,
      signerName: first?.signerName ?? '', signerEmail: first?.signerEmail ?? course.operator.email,
      acceptedAt: first?.acceptedAt ?? new Date(),
      documents: summary, pending, attachments,
    });
  } catch (e) {
    console.error('agreement pdf: signed-agreements email failed:', e);
  }
}

const STALE_CLAIM_MS = 15 * 60_000;
const MAX_ATTEMPTS = 8;

/** A permanent error (it will never render): stop retrying it, so it cannot hold a slot. The signature stands. */
async function giveUp(id: string, why: string) {
  console.error(`agreement pdf: giving up on ${id}: ${why}`);
  await prisma.agreementAcceptance.updateMany({ where: { id }, data: { pdfGaveUpAt: new Date() } });
}

/** A failed try: count it and back off (30 min doubling, capped at 6 h); after MAX_ATTEMPTS give up. */
async function noteFailure(id: string) {
  const r = await prisma.agreementAcceptance.update({ where: { id }, data: { pdfAttempts: { increment: 1 } }, select: { pdfAttempts: true } });
  if (r.pdfAttempts >= MAX_ATTEMPTS) { await giveUp(id, `${r.pdfAttempts} failed attempts`); return; }
  const wait = Math.min(6 * 3600_000, 30 * 60_000 * 2 ** (r.pdfAttempts - 1));
  await prisma.agreementAcceptance.update({ where: { id }, data: { pdfNextAttemptAt: new Date(Date.now() + wait) } });
}

/**
 * The follow-up for a document the signed email called "still being prepared": one email to the operator (copy to the
 * admin inbox) with the PDF attached. The claim (claimedAt) stops two runs both sending and is reclaimable once it is
 * older than 15 minutes, so a run killed mid-send cannot strand the row; the sent stamp is written only after the email
 * was accepted. A failed send releases the claim and the row backs off. If the stamp write fails after Resend took the
 * email (or the run dies between the two), the retry sends again with the same Resend idempotency key, which Resend
 * dedupes for 24 hours, so the operator still gets one copy.
 */
async function sendPdfFollowup(id: string, pdf?: Buffer): Promise<boolean> {
  const now = new Date();
  const claim = await prisma.agreementAcceptance.updateMany({
    where: { id, pdfFollowupSentAt: null, pdfFollowupDueAt: { not: null }, OR: [{ pdfFollowupClaimedAt: null }, { pdfFollowupClaimedAt: { lt: new Date(now.getTime() - STALE_CLAIM_MS) } }] },
    data: { pdfFollowupClaimedAt: now },
  });
  if (claim.count === 0) return false;
  try {
    const row = await loadRow(id);
    if (!row) throw new Error('acceptance not found');
    const course = await prisma.course.findUnique({ where: { id: row.courseId }, select: { operator: { select: { email: true } } } });
    const to = course?.operator?.email;
    if (!to) throw new Error('course has no operator email');
    let attachment = pdf;
    if (!attachment) {
      const rendered = await renderRow(row);
      if ('permanent' in rendered) { await prisma.agreementAcceptance.updateMany({ where: { id }, data: { pdfFollowupClaimedAt: null } }); await giveUp(id, rendered.permanent); return false; }
      attachment = rendered.pdf;
    }
    let title: string = row.document;
    try { title = loadDocument(row.document as AgreementDocument, row.version).title; } catch { /* keep id */ }
    await sendSignedAgreementPdfFollowupEmail({
      acceptanceId: id, operatorEmail: to, courseName: row.course.name, legalName: row.course.legalName,
      signerName: row.signerName, acceptedAt: row.acceptedAt, title, version: row.version,
      attachment: { filename: pdfFilename(title, row.version), content: attachment },
    });
    await prisma.agreementAcceptance.update({ where: { id }, data: { pdfFollowupSentAt: new Date() } });
    return true;
  } catch (e) {
    console.error(`agreement pdf: follow-up email failed for ${id}:`, e);
    await prisma.agreementAcceptance.updateMany({ where: { id }, data: { pdfFollowupClaimedAt: null } });
    await noteFailure(id);
    return false;
  }
}

/**
 * Hourly: acceptances still without a PDF (render failed, or Blob was down) get another go, and each one that was
 * pending when the signed email went out gets its PDF follow-up once stored (also a follow-up that is owed but unsent:
 * the PDF stored, the email failed or the run died). Signed before the fix: pdfUrl is null, so they are picked up here
 * like any other pending row. One bad row cannot hold the queue: rows that failed are backed off, permanent errors
 * (hash mismatch, missing version) and rows past MAX_ATTEMPTS are given up, fresh rows come first, and test courses
 * get their PDF stored but never a follow-up.
 */
export async function retryMissingAgreementPdfs(limit = 10): Promise<{ tried: number; stored: number; followups: number }> {
  if (!privateBlobToken()) { console.error('agreement pdf: private Blob store not configured, retry skipped'); return { tried: 0, stored: 0, followups: 0 }; }
  const now = new Date();
  const twoMinutesAgo = new Date(now.getTime() - 2 * 60_000);
  const rows = await prisma.agreementAcceptance.findMany({
    where: {
      legacy: false, pdfGaveUpAt: null,
      AND: [
        { OR: [{ pdfNextAttemptAt: null }, { pdfNextAttemptAt: { lte: now } }] },
        { OR: [
          { pdfUrl: null, acceptedAt: { lt: twoMinutesAgo } },
          { pdfFollowupDueAt: { not: null }, pdfFollowupSentAt: null, course: { isTest: false },
            OR: [{ pdfFollowupClaimedAt: null }, { pdfFollowupClaimedAt: { lt: new Date(now.getTime() - STALE_CLAIM_MS) } }] },
        ] },
      ],
    },
    select: { id: true, pdfUrl: true }, orderBy: [{ pdfAttempts: 'asc' }, { acceptedAt: 'asc' }], take: limit,
  });
  let stored = 0, followups = 0;
  for (const r of rows) {
    try {
      let pdf: Buffer | undefined;
      if (!r.pdfUrl) {
        const done = await renderAndStore(r.id, { followupOwed: true });
        if (!done) { await noteFailureUnlessGivenUp(r.id); continue; }
        stored++; pdf = done.pdf;
      }
      if (await sendPdfFollowup(r.id, pdf)) followups++;
    } catch (e) { console.error(`agreement pdf retry failed for ${r.id}:`, e); await noteFailure(r.id).catch(() => {}); }
  }
  return { tried: rows.length, stored, followups };
}

async function noteFailureUnlessGivenUp(id: string) {
  const r = await prisma.agreementAcceptance.findUnique({ where: { id }, select: { pdfGaveUpAt: true } });
  if (r && !r.pdfGaveUpAt) await noteFailure(id);
}
