import { NextRequest, NextResponse } from 'next/server';
import { requireAgreementCurrent } from '@/lib/agreement-required';
import { put, del, list, get } from '@vercel/blob';
import { prisma } from '@/lib/prisma';
import { resolveDashboardSession, STAFF_FORBIDDEN } from '@/lib/session';
import { ADMIN_EMAIL } from '@/lib/contact';
import { isBlobStoreUrl } from '@/lib/blob-url';
import { privateBlobToken } from '@/lib/private-blob';
import { encodeCrop, decodeCrop } from '@/lib/image-crop';

// Course branding image upload (logo / hero photo) via Vercel Blob.
// Requires BLOB_READ_WRITE_TOKEN in the environment (auto-set when a Blob
// store is connected to the project in the Vercel dashboard).

const MAX_BYTES = 8 * 1024 * 1024; // 8MB — the client downscales large images before upload
const ALLOWED_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function fieldFor(kind: string) {
  return kind === 'logo' ? 'logoUrl' : 'heroImageUrl';
}

// #777: the picture as first chosen is kept beside the framed one, so Adjust can move and zoom it again (not the
// already-cropped copy). It is found by its path, never stored on the course: `courses/<id>/<kind>-original-<ts>-
// <crop>.<ext>`, the crop in the name so Adjust starts where the course left it. Only this course's prefix is read.
// The original sits on the PRIVATE store (Cam 2026-12-17: "yes private"): golfers never need it and it holds what
// the course framed out. Without the private store set up, no original is kept and Adjust opens the framed picture.
const originalPrefix = (courseId: string, kind: string) => `courses/${courseId}/${kind}-original-`;

async function originalsOf(courseId: string, kind: string, token?: string) {
  try { return (await list({ prefix: originalPrefix(courseId, kind), limit: 100, ...(token ? { token } : {}) })).blobs; }
  catch { return []; }
}

async function dropOriginals(courseId: string, kind: string, keep?: string) {
  const token = privateBlobToken();
  if (token) {
    const old = (await originalsOf(courseId, kind, token)).filter(b => b.url !== keep).map(b => b.url);
    if (old.length) { try { await del(old, { token }); } catch { /* best-effort cleanup, never blocks the save */ } }
  }
  // Originals kept on the public store before they moved to the private one (PR #784's first hours) go too.
  const pub = (await originalsOf(courseId, kind)).map(b => b.url);
  if (pub.length) { try { await del(pub); } catch { /* best-effort cleanup */ } }
}

// The picture Adjust opens: the kept original (with its crop in X-Crop), or, for a logo or banner uploaded before
// originals were kept, the saved picture itself. Streamed through here so the editor's canvas is same-origin.
export async function GET(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (session.isStaff) return NextResponse.json({ error: STAFF_FORBIDDEN }, { status: 403 });

  const kind = new URL(req.url).searchParams.get('kind') === 'logo' ? 'logo' : 'hero';
  const field = fieldFor(kind);
  const course = (await prisma.course.findUnique({ where: { id: session.courseId }, select: { [field]: true } })) as Record<string, string> | null;
  const current = course?.[field] || '';
  if (!current) return NextResponse.json({ error: 'Nothing to adjust yet.' }, { status: 404 });

  // An original counts only if it is not older than the saved picture (both names carry the same Date.now() when saved together): a
  // cleanup that once failed must never let Adjust bring back an earlier picture.
  const stamp = (path: string, after: string) => Number(new RegExp(`${after}(\\d+)`).exec(path)?.[1] ?? 0);
  const savedAt = stamp(new URL(current, 'https://x').pathname, `/${kind}-`);
  const token = privateBlobToken();
  const newest = (token ? await originalsOf(session.courseId, kind, token) : [])
    .filter(b => stamp(b.pathname, '-original-') >= savedAt)
    .sort((a, b) => stamp(b.pathname, '-original-') - stamp(a.pathname, '-original-'))[0];
  // The saved picture is only fetched when it is in our own Blob store (it always is; this keeps the fetch ours).
  const CANT_OPEN = NextResponse.json({ error: 'Could not open the picture — try again.' }, { status: 502 });
  let body: ReadableStream<Uint8Array>, type: string;
  if (newest && token) {
    const r = await get(newest.url, { access: 'private', token }).catch(() => null);
    if (!r || r.statusCode !== 200 || !r.stream) return CANT_OPEN;
    body = r.stream; type = r.blob.contentType || 'image/jpeg';
  } else {
    if (!isBlobStoreUrl(current)) return NextResponse.json({ error: 'This picture can’t be adjusted. Choose it again with Replace.' }, { status: 404 });
    const r = await fetch(current, { cache: 'no-store', redirect: 'error' }).catch(() => null);
    if (!r || !r.ok || !r.body) return CANT_OPEN;
    body = r.body; type = r.headers.get('content-type') || 'image/jpeg';
  }
  const crop = newest ? decodeCrop(newest.pathname.slice(originalPrefix(session.courseId, kind).length)) : null;
  return new NextResponse(body, { headers: {
    'Content-Type': type,
    'Cache-Control': 'private, no-store',
    ...(crop ? { 'X-Crop': encodeCrop(crop) } : {}),
  } });
}

export async function POST(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (session.isStaff) return NextResponse.json({ error: STAFF_FORBIDDEN }, { status: 403 });
  const agreementBlock = await requireAgreementCurrent(session.courseId); if (agreementBlock) return agreementBlock; // AG-3 §3

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json({ error: `Image storage is not configured yet. Contact ${ADMIN_EMAIL}.` }, { status: 503 });
  }

  const form = await req.formData();
  const file = form.get('file');
  const kind = form.get('kind') === 'logo' ? 'logo' : 'hero';
  const original = form.get('original');
  const crop = decodeCrop(typeof form.get('crop') === 'string' ? (form.get('crop') as string) : '');

  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'No file provided' }, { status: 400 });
  }
  const ext = ALLOWED_TYPES[file.type];
  if (!ext) {
    return NextResponse.json({ error: 'Only JPEG, PNG, or WebP images are allowed' }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: 'Image must be under 8MB' }, { status: 400 });
  }

  // The original is optional (an old browser, or one too big to send beside the framed picture): without it the
  // save still goes through and Adjust later opens the framed picture.
  const origExt = original instanceof File ? ALLOWED_TYPES[original.type] : undefined;
  const keepOriginal = original instanceof File && !!origExt && original.size <= MAX_BYTES && !!crop;

  const field = fieldFor(kind);
  const previous = (await prisma.course.findUnique({ where: { id: session.courseId }, select: { [field]: true } })) as Record<string, string> | null;

  const now = Date.now();
  const blob = await put(`courses/${session.courseId}/${kind}-${now}.${ext}`, file, {
    access: 'public',
  });

  await prisma.course.update({
    where: { id: session.courseId },
    data: { [field]: blob.url },
  });

  if (previous?.[field]) {
    try { await del(previous[field]); } catch { /* best-effort cleanup, never blocks the upload */ }
  }

  // Keep this original and drop any older one. Without a new original the old ones go too: they belong to a
  // picture that is no longer the course's.
  let kept: string | undefined;
  const token = privateBlobToken();
  if (keepOriginal && crop && token) {
    try {
      kept = (await put(`${originalPrefix(session.courseId, kind)}${now}-${encodeCrop(crop)}.${origExt}`, original as File, { access: 'private', token, contentType: (original as File).type, addRandomSuffix: true })).url;
    } catch { /* the framed picture is saved; Adjust will open it instead */ }
  }
  await dropOriginals(session.courseId, kind, kept);

  return NextResponse.json({ url: blob.url });
}

// Remove a branding image: clears the URL and deletes the underlying blob.
export async function DELETE(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (session.isStaff) return NextResponse.json({ error: STAFF_FORBIDDEN }, { status: 403 });
  const agreementBlock = await requireAgreementCurrent(session.courseId); if (agreementBlock) return agreementBlock; // AG-3 §3

  const kind = new URL(req.url).searchParams.get('kind') === 'logo' ? 'logo' : 'hero';
  const field = fieldFor(kind);
  const previous = (await prisma.course.findUnique({ where: { id: session.courseId }, select: { [field]: true } })) as Record<string, string> | null;

  await prisma.course.update({
    where: { id: session.courseId },
    data: { [field]: '' },
  });

  if (previous?.[field]) {
    try { await del(previous[field]); } catch { /* best-effort cleanup */ }
  }
  await dropOriginals(session.courseId, kind);

  return NextResponse.json({ ok: true });
}
