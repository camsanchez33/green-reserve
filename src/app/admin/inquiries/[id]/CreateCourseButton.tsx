'use client';

// Onboarding v2, PR 6 (lanes/build.md "Onboarding v2 — build plan", "Admin, one place"): at Said yes (or an inbound
// inquiry), one button that makes the course, its owner login and setup, and emails the setup link
// (POST /api/admin/course-setup create_and_send), then opens the course's Setup tab. Renders nothing until the route
// says it is on (setupV2On: GET ?probe=1 answers 200 {on:true}), nor for a login below manager or without both the
// Pipeline area (the POST's gate) and the Courses area (the Setup tab it lands on), nor for an inquiry that can't be set up (canCreateFrom, the route's own rule). The old inquiry actions stay
// until PR 8.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Modal, ModalActions } from '@/components/ui/Modal';
import { INPUT } from '@/components/ui/field';
import { useAdminSession } from '@/lib/admin-session-context';
import { MANAGER_PLUS } from '@/lib/admin-roles';
import { SETUP_API, setupV2On, canCreateFrom, createBody, createOutcome, type CreateForm } from '@/app/admin/setup-v2';

type Inq = { id: string; status: string; source?: string | null; builtCourseId: string | null; courseName: string; city: string; state: string; contactName: string; email: string };

const FIELDS: [keyof CreateForm, string, string][] = [
  ['courseName', 'Course name', 'text'], ['city', 'Town', 'text'], ['state', 'State', 'text'],
  ['ownerName', 'Owner name', 'text'], ['ownerEmail', 'Owner email', 'email'],
];

export function CreateCourseButton({ inq, className }: { inq: Inq; className: string }) {
  const router = useRouter();
  const session = useAdminSession();
  // create_and_send is manager+ in the Pipeline area, and it lands on the course's Setup tab, which needs the
  // Courses area (course-detail): so both areas, or the login would make a course it can't open.
  const manager = MANAGER_PLUS.includes(session.role) && session.areas.includes('pipeline') && session.areas.includes('courses');
  const [on, setOn] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ text: string; href: string | null } | null>(null);
  const [form, setForm] = useState<CreateForm>({ courseName: '', city: '', state: '', ownerName: '', ownerEmail: '' });
  const eligible = manager && canCreateFrom(inq);

  useEffect(() => { if (eligible) setupV2On().then(setOn); }, [eligible]);
  if (!eligible || !on) return null;

  const start = () => {
    setForm({ courseName: inq.courseName ?? '', city: inq.city ?? '', state: inq.state ?? '', ownerName: inq.contactName ?? '', ownerEmail: inq.email ?? '' });
    setErr(null); setOpen(true);
  };
  const submit = async () => {
    setBusy(true); setErr(null);
    let status = 0; let body = null;
    try {
      const r = await fetch(SETUP_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(createBody(inq.id, form)) });
      status = r.status; body = await r.json().catch(() => null);
    } catch { /* status 0: the outcome says something went wrong */ }
    const o = createOutcome(status, body);
    if ('go' in o) { router.push(o.go); return; }
    setBusy(false); setErr({ text: o.error, href: o.href });
  };
  const filled = FIELDS.every(([k]) => form[k].trim());

  return (
    <>
      <button type="button" onClick={start} className={className}>Create course and send setup link</button>
      {open && (
        <Modal title="Create course and send setup link" onClose={() => !busy && setOpen(false)} dismissable={!busy}>
          <div className="space-y-3">
            {FIELDS.map(([k, label, type]) => (
              <label key={k} className="block">
                <span className="block text-[13px] font-semibold text-ink mb-1">{label}</span>
                <input type={type} className={`${INPUT} w-full`} value={form[k]} disabled={busy} maxLength={k === 'ownerEmail' ? 200 : 120}
                  onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} />
              </label>
            ))}
          </div>
          {err && (
            <p className="mt-3 text-sm text-bad" role="alert">
              {err.text}{err.href && <> <a className="font-medium underline" href={err.href}>Open its Setup tab</a></>}
            </p>
          )}
          <ModalActions onCancel={() => setOpen(false)} onConfirm={submit} confirmLabel="Create and send" working={busy} disabled={!filled} />
        </Modal>
      )}
    </>
  );
}
