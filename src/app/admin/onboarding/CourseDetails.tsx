'use client';
// COURSE-IDENTITY (Cam 2026-12-07: "shouldnt be waiting on green reserve and i cant even change it from where i am"):
// the course's name, full address, time zone and phone, editable by admin right where Cam looks — the Pipeline
// course view's Setup and the course page's Setup tab. Reads and saves through /api/admin/course-settings (manager+
// with the Courses area to save, support+ to read: the route's own gates), which checks the address and records
// every change in the admin audit log. The booking link follows the name only while the course has never gone live
// (lib/course-identity). One field at a time, edited in place in its row.
import { useCallback, useEffect, useState } from 'react';
import { INPUT } from '@/components/ui/field';
import { useAdminSession } from '@/lib/admin-session-context';
import { MANAGER_PLUS } from '@/lib/admin-roles';
import { US_TIMEZONES } from '@/lib/course-time';
import { US_STATES, TAX_ADDRESS_NOTICE, taxAddressKey } from '@/lib/course-identity';
import x from './setup.module.css';
import { Card, Row } from './SetupCourse';
import { send } from './SetupDialogs';

type Details = { name: string; address: string; city: string; state: string; zipCode: string; timezone: string; phone: string; slug: string; firstWentLiveAt: string | null };
type Field = 'name' | 'address' | 'timezone' | 'phone';

const str = (v: unknown) => (v == null ? '' : String(v));

export function CourseDetails({ courseId, onSaved }: { courseId: string; onSaved?: () => void }) {
  const session = useAdminSession();
  const canEdit = MANAGER_PLUS.includes(session.role) && session.areas.includes('courses');
  const [d, setD] = useState<Details | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [edit, setEdit] = useState<Field | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  // Sales tax on and a new state or ZIP: the route answers 409 with the sentence to confirm; Save then confirms it.
  const [confirmTax, setConfirmTax] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/admin/course-settings?courseId=${encodeURIComponent(courseId)}`, { cache: 'no-store' });
      if (!r.ok) { setLoadErr(r.status === 403 ? 'Course details need the Courses area.' : 'Course details didn’t load.'); return; }
      const c = await r.json() as Record<string, unknown>;
      setD({ name: str(c.name), address: str(c.address), city: str(c.city), state: str(c.state), zipCode: str(c.zipCode), timezone: str(c.timezone) || 'America/New_York', phone: str(c.phone), slug: str(c.slug), firstWentLiveAt: c.firstWentLiveAt ? str(c.firstWentLiveAt) : null });
      setLoadErr('');
    } catch { setLoadErr('Course details didn’t load.'); }
  }, [courseId]);
  useEffect(() => { load(); }, [load]);

  const open = (f: Field) => {
    if (!d) return;
    setErr(''); setConfirmTax(''); setEdit(f);
    setForm(f === 'address' ? { address: d.address, city: d.city, state: d.state.toUpperCase(), zipCode: d.zipCode } : { [f]: d[f] });
  };
  const save = async () => {
    setBusy(true); setErr('');
    const key = taxAddressKey(form.state, form.zipCode);
    const r = await send('/api/admin/course-settings', 'PATCH', { courseId, ...form, ...(confirmTax && confirmTax === key ? { confirmTaxAddress: key } : {}) });
    setBusy(false);
    if (!r.ok && r.body.confirm === 'taxAddress') { setErr(''); setConfirmTax(key); return; }
    if (!r.ok) { setErr(String(r.body.error)); return; }
    setConfirmTax('');
    setEdit(null); await load(); onSaved?.();
  };

  if (loadErr) return <div className={x.col}><Card title="Course details"><Row k="Details"><span className={x.muted}>{loadErr}</span></Row></Card></div>;
  if (!d) return null;
  const address = [d.address, [d.city, [d.state, d.zipCode].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(', ');
  const tz = US_TIMEZONES.find(z => z.id === d.timezone)?.label ?? d.timezone;
  const editBtn = (f: Field) => (canEdit && edit !== f ? <button type="button" className={x.lnk} onClick={() => open(f)}>Edit</button> : null);
  const input = (k: string, label: string, extra: Record<string, unknown> = {}) => (
    <label className={x.f}>{label}<input className={`${INPUT} w-full`} value={form[k] ?? ''} disabled={busy} onChange={e => setForm(v => ({ ...v, [k]: e.target.value }))} {...extra} /></label>
  );
  // The confirm holds only for the very state and ZIP the route asked about.
  const taxAsk = edit === 'address' && !!confirmTax && confirmTax === taxAddressKey(form.state, form.zipCode);
  const editor = (body: React.ReactNode) => (
    <div className={x.form} style={{ padding: '6px 0 0' }}>
      {body}
      {err && <p className={x.err} role="alert" style={{ margin: 0 }}>{err}</p>}
      {taxAsk && <p className={x.note} role="alert" style={{ margin: 0 }}>{TAX_ADDRESS_NOTICE}</p>}
      <div className={x.acts}>
        <button type="button" className={x.ghost} onClick={save} disabled={busy}>{busy ? 'Saving…' : taxAsk ? 'Confirm and save' : 'Save'}</button>
        <button type="button" className={x.lnk} onClick={() => setEdit(null)} disabled={busy}>Cancel</button>
      </div>
    </div>
  );
  // Wrapped in the setup page's column, so its row grid (label, value, action) holds on the course page's Setup tab too.
  return (
    <div className={x.col}>
    <Card title="Course details" foot={<p className={x.note}>{d.firstWentLiveAt ? 'Its booking link stays the same when the name changes: the course has been live.' : 'Before the course first goes live, its booking link follows the name.'} Every change is kept on the timeline with what it was before.</p>}>
      <Row k="Name" end={editBtn('name')}>
        {edit === 'name' ? editor(input('name', 'Name', { maxLength: 120, autoFocus: true })) : d.name}
      </Row>
      <Row k="Address" end={editBtn('address')}>
        {edit === 'address' ? editor(<>
          {input('address', 'Street address', { maxLength: 200, autoFocus: true, autoComplete: 'off' })}
          {input('city', 'City', { maxLength: 100, autoComplete: 'off' })}
          <div className={x.two}>
            <label className={x.f}>State
              <select className={`${INPUT} w-full`} value={form.state ?? ''} disabled={busy} onChange={e => setForm(v => ({ ...v, state: e.target.value }))}>
                <option value="" disabled />
                {US_STATES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            {input('zipCode', 'ZIP code', { maxLength: 10, inputMode: 'numeric', autoComplete: 'off' })}
          </div>
        </>) : address || <span className={x.muted}>Not set</span>}
      </Row>
      <Row k="Time zone" end={editBtn('timezone')}>
        {edit === 'timezone' ? editor(
          <label className={x.f}>Time zone
            <select className={`${INPUT} w-full`} value={form.timezone ?? ''} disabled={busy} onChange={e => setForm(v => ({ ...v, timezone: e.target.value }))}>
              {US_TIMEZONES.map(z => <option key={z.id} value={z.id}>{z.label}</option>)}
            </select>
          </label>) : tz}
      </Row>
      <Row k="Phone" end={editBtn('phone')}>
        {edit === 'phone' ? editor(input('phone', 'Phone', { maxLength: 40, type: 'tel', autoFocus: true })) : d.phone || <span className={x.muted}>Not set</span>}
      </Row>
      <Row k="Booking link"><span className={x.muted}>/courses/{d.slug}</span></Row>
    </Card>
    </div>
  );
}
