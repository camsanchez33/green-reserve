'use client';
// /admin/inquiries/[id] — one course, by its inquiry. One page per course (Cam 2026-12-04), for EVERY course
// (RETIRE-OLD-INQUIRY, Cam 2026-12-06: "Retire it"): a course of the old setup-sheet era opens this same page, with its
// sheet answers read-only and Set live, the same approval as every course (CoursePath, OldSetup). The address is the
// one Pipeline, Onboarding, Golf courses, Messages, the checks and the emails already link to, so no link breaks; the
// old record's own query parameters (focus.ts) are taken off the address and lead to the part of the page that does
// that job. The page reads and shows its own loading, not-found and errors.
import { Suspense, useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { CoursePath } from './CoursePath';
import { pageFocus, hasOldParams } from './focus';

function Pick() {
  const { id } = useParams() as { id: string };
  const q = useSearchParams();
  const router = useRouter();
  const [focus] = useState(() => pageFocus(q));
  const old = hasOldParams(q);
  useEffect(() => { if (old) router.replace(`/admin/inquiries/${encodeURIComponent(id)}`); }, [old, id, router]);
  return <CoursePath key={id} inquiryId={id} focus={focus} />;
}

export default function InquiryPage() {
  return (
    <Suspense fallback={null}>
      <Pick />
    </Suspense>
  );
}
