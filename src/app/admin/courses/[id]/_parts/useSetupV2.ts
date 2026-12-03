'use client';

// Onboarding v2, PR 6: the course's v2 setup (GET /api/admin/course-setup?courseId=) and its two actions, Send again
// and Email them a reminder. 'loading' until the GET answers; 'off' on anything but 200 (the switch is off, the
// course has no v2 setup, or this login can't read it), and then the Setup tab is the old one, untouched.
import { useCallback, useEffect, useState } from 'react';
import { loadSetupV2, SETUP_API, type SetupV2Status } from '@/app/admin/setup-v2';

export type SetupV2State = {
  mode: 'loading' | 'off' | 'on';
  data: SetupV2Status | null;
  reload: () => Promise<void>;
  /** Send again: the owner (no staffId) or that manager. Key of the row being sent, while it is. */
  resend: (staffId: string | null) => Promise<void>;
  resendBusy: string | null;
  remind: () => Promise<void>;
  remindBusy: boolean;
  /** The last action's outcome, keyed to where it shows ('link' or 'remind'). */
  msg: { where: 'link' | 'remind'; ok: boolean; text: string } | null;
};

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; body: Record<string, unknown> }> {
  try {
    const r = await fetch(SETUP_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const b = ((await r.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    return { ok: r.ok, body: r.ok ? b : { ...b, error: typeof b.error === 'string' ? b.error : `Something went wrong (${r.status}).` } };
  } catch {
    return { ok: false, body: { error: 'Network error. Nothing was sent.' } };
  }
}

export function useSetupV2(courseId: string): SetupV2State {
  const [mode, setMode] = useState<SetupV2State['mode']>('loading');
  const [data, setData] = useState<SetupV2Status | null>(null);
  const [resendBusy, setResendBusy] = useState<string | null>(null);
  const [remindBusy, setRemindBusy] = useState(false);
  const [msg, setMsg] = useState<SetupV2State['msg']>(null);

  const reload = useCallback(async () => {
    const d = await loadSetupV2(courseId);
    setData(d);
    setMode(d ? 'on' : 'off');
  }, [courseId]);
  useEffect(() => { setMode('loading'); reload(); }, [reload]);

  const resend = useCallback(async (staffId: string | null) => {
    setResendBusy(staffId ?? 'owner'); setMsg(null);
    const r = await post({ action: 'resend', courseId, ...(staffId ? { staffId } : {}) });
    setResendBusy(null);
    const to = String(r.body.sentTo ?? '');
    setMsg({ where: 'link', ok: r.ok, text: !r.ok ? String(r.body.error) : r.body.alreadySetUp ? `They already chose a password, so ${to || 'they'} got a sign-in email instead` : `Setup link sent to ${to}` });
    if (r.ok) await reload();
  }, [courseId, reload]);

  const remind = useCallback(async () => {
    setRemindBusy(true); setMsg(null);
    const r = await post({ action: 'remind', courseId });
    setRemindBusy(false);
    // Sent: the reload shows "Reminder sent <day> · another after …" on the step itself.
    setMsg(r.ok ? null : { where: 'remind', ok: false, text: String(r.body.error) });
    await reload();
  }, [courseId, reload]);

  return { mode, data, reload, resend, resendBusy, remind, remindBusy, msg };
}
